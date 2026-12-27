import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import QRCode from 'qrcode'
import { MessageCircle, Printer } from 'lucide-react'
import { getState, useStore } from '../store.ts'
import { Choice, Empty, Field, Form, Grid, Group, Page, SearchBox, Stepper, go, toast } from '../ui.tsx'
import type { Business, Doc, Line, Party } from '../domain/types.ts'
import { optOf, unitWord } from '../domain/types.ts'
import { derive, partyLedger } from '../domain/ledger.ts'
import { fromLink, toLink } from '../domain/files.ts'
import type { Shared } from '../domain/files.ts'
import { newBusiness } from '../domain/demo.ts'
import { money, niceDate, qtyText, today } from '../domain/util.ts'
import { waLink } from './Parties.tsx'
import { Sheet, payTo } from './DocView.tsx'
import { lineFor, startFrom, withQty } from './Docs.tsx'
import { SITE, openLink } from '../native.ts'

const address = async (v: Shared) => `${SITE}/#/${v.t}/${await toLink(v)}`
export const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast('Copied') } catch { toast('Could not copy. Please try again.', true) } }
const send = (phone: string, text: string) => openLink(toast, waLink(phone, text))

/** The bill, without what the goods cost us or who sold them. */
export async function billLink(d: Doc, shop: Business, due: number) {
  const o = optOf(shop), b = { ...shop, ...payTo(shop, d, getState().accounts), phone: o.hidePhone ? '' : shop.phone, email: o.hideEmail ? '' : shop.email }
  const { name, tagline, phone, email, address: at, state, gstin, reg, upi, bank, terms, signatory, theme, opt } = b
  const { staffId, autoId, reason, ...rest } = d
  void staffId; void autoId; void reason
  return address({ t: 'bill', due, b: { name, tagline, phone, email, address: at, state, gstin, reg, upi, bank, terms, signatory, theme, opt: { design: opt?.design, mrp: opt?.mrp, receiver: opt?.receiver } as Business['opt'] }, d: { ...rest, lines: d.lines.map(l => ({ ...l, cost: 0 })) } })
}
export async function shareBill(d: Doc, b: Business, due: number, text: string) { send(d.partyPhone, `${text}\n\nSee the bill: ${await billLink(d, b, due)}`) }
export async function shareLedger(s: { business: Business | null } & Parameters<typeof partyLedger>[0], p: Party) {
  const b = s.business!, all = partyLedger(s, p), rows = all.slice(-60), bal = derive(s).balance.get(p.id) ?? 0
  const url = await address({ t: 'ledger', n: b.name, w: p.name, on: today(), bal, u: b.upi, r: rows.map(r => [r.date, r.label, r.debit, r.credit, r.balance]) })
  send(p.phone, `Hello ${p.name}, here is your statement from ${b.name}. ${bal > 0 ? `Balance to pay: ${money(bal)}.` : bal < 0 ? `We have to pay you ${money(-bal)}.` : 'Nothing is pending.'}\n\n${url}`)
}

/* ---------- Online store ---------- */
export function OnlineStore() {
  const s = useStore(), b = s.business!, live = s.items.filter(i => !i.archived && i.online !== false).sort((a, c) => a.name.localeCompare(c.name)), cats = [...new Set(live.map(i => i.category))].filter(Boolean), [cat, setCat] = useState(''), [url, setUrl] = useState('')
  const list = live.filter(i => !cat || i.category === cat)
  useEffect(() => { let on = true; void address({ t: 'shop', n: b.name, p: b.phone, i: list.map(i => [i.name, i.salePrice, i.unit, i.id]) }).then(u => { if (on) setUrl(u) }); return () => { on = false } }, [s.items, cat, b.name, b.phone])
  const text = `${b.name}\nSee our items and prices, and send your order on WhatsApp:\n${url}`
  return <Page title="Online Store" sub="Customers see your items and send the order to your WhatsApp">
    <section className="card">{!b.phone ? <Empty title="Add your phone number first" text="Orders come to this number on WhatsApp."><a className="btn primary" href="#/settings/business">Open settings</a></Empty> : !list.length ? <Empty title="No items to show" text="Add items first, and keep “Show in the online catalogue” on."><a className="btn primary" href="#/items">Items</a></Empty> : <>
      <div className="grid">{cats.length > 0 && <Group label="Which items?"><Choice label="Category" value={cat} options={[['', 'All items'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} /></Group>}</div>
      <p><b>{list.length}</b> items are in this link, with the prices of today. If you change a price, share the link again.</p>
      {url.length > 6000 && <p className="note bad">This link is long and WhatsApp may cut it. Choose one category at a time.</p>}
      <div className="actions left"><a className="btn primary" target="_blank" rel="noreferrer" href={waLink('', text)}><MessageCircle />Share on WhatsApp</a><button className="btn" onClick={() => void copy(url)}>Copy link</button><a className="btn" target="_blank" rel="noreferrer" href={url}>See how it looks</a></div></>}</section>
    <section className="card"><h2>How it works</h2><ul className="steps"><li>You share the link with customers.</li><li>They choose items and press Send order. WhatsApp opens with the order.</li><li>You press the link in that message. The order opens here as a new invoice.</li></ul></section></Page>
}

/* ---------- What the other person sees. No sign-in, and nothing is sent to a server. ---------- */
const Open = ({ children }: { children: ReactNode }) => <main className="visit">{children}<p className="sub made">Made with Galla</p></main>
function useShared<T extends Shared['t']>(kind: T, code: string) {
  const [v, set] = useState<Extract<Shared, { t: T }> | null | 'bad'>(null)
  useEffect(() => { fromLink(code).then(x => set(x?.t === kind ? x as Extract<Shared, { t: T }> : 'bad'), () => set('bad')) }, [code])
  return v
}
const Broken = () => <Open><section className="card"><Empty title="This link is not complete" text="Ask for the link again, and press the whole link." /></section></Open>
export function SharedBill({ code }: { code: string }) {
  const v = useShared('bill', code)
  if (!v) return null
  if (v === 'bad' || !v.d?.lines) return <Broken />
  const b: Business = { ...newBusiness(), ...v.b, logo: undefined, sign: undefined }
  return <Open><style>{'@page{size:A4;margin:10mm;@top-left{content:" "}}'}</style><div className="actions noprint">{v.due > 0 && b.upi && <a className="btn primary" href={`upi://pay?pa=${encodeURIComponent(b.upi)}&pn=${encodeURIComponent(b.name)}&am=${(v.due / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(v.d.number)}`}>Pay {money(v.due)} by UPI</a>}<button className="btn" onClick={() => print()}><Printer />Print or save PDF</button></div><div className="paper"><Sheet d={v.d} b={b} due={v.due} /></div></Open>
}
export function SharedLedger({ code }: { code: string }) {
  const v = useShared('ledger', code)
  if (!v) return null
  if (v === 'bad' || !v.r) return <Broken />
  return <Open><h1>{v.n}</h1><p className="sub">Statement for {v.w}, as of {niceDate(v.on)}</p><section className="card summary"><span className="bal"><b>{money(Math.abs(v.bal))}</b><small>{v.bal > 0 ? 'You have to pay' : v.bal < 0 ? 'You will get' : 'Nothing pending'}</small></span>{v.bal > 0 && v.u && <a className="btn primary" href={`upi://pay?pa=${encodeURIComponent(v.u)}&pn=${encodeURIComponent(v.n)}&am=${(v.bal / 100).toFixed(2)}&cu=INR`}>Pay by UPI</a>}</section>
    <section className="card"><Grid first={100} heads={[{ h: 'Details' }, { h: 'Bill', r: true }, { h: 'Paid', r: true }, { h: 'Balance', r: true }]} rows={v.r.map((r, i) => ({ id: String(i), cells: [<>{r[1]}<small>{niceDate(r[0])}</small></>, r[2] ? money(r[2]) : '', r[3] ? money(r[3]) : '', money(r[4])] }))} /></section></Open>
}
export function SharedShop({ code }: { code: string }) {
  const v = useShared('shop', code), [n, setN] = useState<Record<string, number>>({}), [q, setQ] = useState(''), [who, setWho] = useState(''), [msg, setMsg] = useState('')
  if (!v) return null
  if (v === 'bad' || !v.i) return <Broken />
  const picked = v.i.filter(i => n[i[3]] > 0), total = picked.reduce((a, i) => a + Math.round(i[1] * n[i[3]]), 0)
  const order = async () => { const url = await address({ t: 'order', w: who.trim(), m: msg.trim(), i: picked.map(i => [i[3], n[i[3]]]) }); send(v.p, `New order from ${who.trim()}\n${picked.map(i => `${i[0]} × ${qtyText(n[i[3]])} ${unitWord(i[2])}`).join('\n')}\nTotal: about ${money(total)}${msg.trim() ? `\n${msg.trim()}` : ''}\n\nOpen in Galla: ${url}`) }
  return <Open><h1>{v.n}</h1><p className="sub">Choose what you want, then send the order on WhatsApp.</p><SearchBox value={q} onChange={setQ} label="Find an item" />
    <section className="card"><ul className="rows">{v.i.filter(i => i[0].toLowerCase().includes(q.toLowerCase())).map(i => <li key={i[3]}><span>{i[0]}<small>{money(i[1])}{i[2] !== 'OTH' && ` for one ${unitWord(i[2])}`}</small></span>{n[i[3]] === undefined ? <button className="btn small" onClick={() => setN({ ...n, [i[3]]: 1 })}>Add</button> : <Stepper name={i[0]} value={n[i[3]]} onChange={x => setN({ ...n, [i[3]]: x })} onRemove={() => { const m = { ...n }; delete m[i[3]]; setN(m) }} />}</li>)}</ul></section>
    {picked.length > 0 && <Form className="card" onSave={() => void order()}><div className="grid"><Field label="Your name"><input required autoComplete="name" value={who} onChange={e => setWho(e.target.value)} /></Field><Field label="Message"><input autoComplete="off" value={msg} onChange={e => setMsg(e.target.value)} placeholder="If you want" /></Field></div><div className="modal-foot"><b className="grow">{picked.length} {picked.length === 1 ? 'item' : 'items'}, {money(total)}</b><button className="btn primary big"><MessageCircle />Send order</button></div></Form>}</Open>
}
/** The owner opens an order link: it becomes a new invoice or quotation, with our own prices. */
export function OrderPage({ code }: { code: string }) {
  const s = useStore(), v = useShared('order', code)
  if (!v) return null
  if (v === 'bad' || !Array.isArray(v.i)) return <Broken />
  const p = s.parties.find(x => x.kind === 'customer' && x.name.toLowerCase() === String(v.w).toLowerCase()), lines = v.i.flatMap(([id, qty]): Line[] => { const i = s.items.find(x => x.id === id && !x.archived); return i && Number.isFinite(qty) && qty > 0 ? [withQty(lineFor(i, 'sale', s.business!, p?.id), qty, i, p?.id ?? '')] : [] })
  const make = (type: 'sale' | 'quote') => { startFrom({ lines, notes: '', partyId: p?.id ?? '', who: String(v.w ?? '') }); go(`/new/${type}?from=order`) }
  return <Page title={`Order from ${v.w || 'a customer'}`} sub={v.m || undefined} back="#/"><section className="card">{lines.length ? <Grid heads={[{ h: 'Item' }, { h: 'Quantity', r: true }, { h: 'Price', r: true }]} rows={lines.map((l, i) => ({ id: String(i), cells: [l.name, `${qtyText(l.qty)} ${unitWord(l.unit)}`, money(l.rate)] }))} /> : <Empty title="No items found" text="These items are not in your list any more." />}{lines.length < v.i.length && lines.length > 0 && <p className="note">{v.i.length - lines.length} items are not in your list any more, so they are left out.</p>}</section>
    {lines.length > 0 && <div className="actions"><button className="btn primary" onClick={() => make('sale')}>Make sales invoice</button><button className="btn" onClick={() => make('quote')}>Make quotation</button></div>}</Page>
}

/** The shop's own UPI code, to show at the counter or send. The money goes straight to the shop's bank. */
export function UpiLink() {
  const b = useStore().business!, [src, set] = useState('')
  useEffect(() => { let on = true; if (b.upi) void QRCode.toDataURL(`upi://pay?pa=${encodeURIComponent(b.upi)}&pn=${encodeURIComponent(b.name)}&cu=INR`, { margin: 0, width: 440 }).then(x => { if (on) set(x) }); return () => { on = false } }, [b.upi, b.name])
  return <Page title="UPI Payment Link" tools={b.upi && <a className="mini-btn" href="#/settings/business">Edit</a>}>{!b.upi ? <section className="card"><Empty title="Add your UPI ID first" text="Then customers can scan and pay you directly."><a className="btn primary" href="#/settings/business">Open settings</a></Empty></section>
    : <section className="card upi">{src && <img src={src} alt={`UPI QR code of ${b.name}`} />}<b>{b.upi}</b><p className="sub">Scan the QR code using any UPI app</p><button type="button" className="btn primary big" onClick={() => send('', `Pay ${b.name} by UPI.\nUPI ID: ${b.upi}`)}>Share payment link</button></section>}</Page>
}
