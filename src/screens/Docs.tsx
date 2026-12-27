import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, FileCog, Plus, Printer, ScanLine, Search, Square, SquareCheckBig, Trash2 } from 'lucide-react'
import { commit, getState, staffMode, useStore } from '../store.ts'
import { Badge, Choice, DateField, Empty, Field, Fold, Form, Grid, Group, Modal, NumInput, Page, Picker, SearchBox, Seg, Stepper, Switch, go, goBack, toast, useGuard, usePhone } from '../ui.tsx'
import { DOC, GST_RATES, optOf, settles, stockQty, titled, unitWord } from '../domain/types.ts'
import type { Business, Doc, DocType, Item, Line, Mode, Party } from '../domain/types.ts'
import { calc, calcBill } from '../domain/calc.ts'
import { derive, lastPrices, nextNumber, placeKey, priceFor, saveDoc, statusOf } from '../domain/ledger.ts'
import type { Draft } from '../domain/ledger.ts'
import { cmp, STATES, addDays, money, niceDate, qtyText, stockText, today } from '../domain/util.ts'
import { PartyForm, StateSelect } from './Parties.tsx'
import { ItemForm } from './Items.tsx'
import { PayWith } from './Money.tsx'
import { TransportFields } from './Transport.tsx'
import { RangePick, allTime } from './Reports.tsx'
import { Sheet } from './DocView.tsx'
import { Deals, Letter, allDeals } from './Cards.tsx'
import { PartyBox } from './PickParty.tsx'
import { BillBoxes } from './Settings.tsx'
import { isApp, printPage, scanCode } from '../native.ts'

const SAY: Record<DocType, { about: string; pays: [string, string, string] }> = {
  sale: { about: 'Bills you gave to customers', pays: ['Paid full', 'Paid some', 'Will pay later'] },
  quote: { about: 'Tell a customer your price before they buy', pays: ['', '', ''] },
  proforma: { about: 'Sent before the real invoice', pays: ['', '', ''] },
  challan: { about: 'Goes with the goods, before the invoice. Stock changes when you make the invoice', pays: ['', '', ''] },
  saleReturn: { about: 'Goods that customers gave back', pays: ['Gave all money back', 'Gave some back', 'Reduce what they owe'] },
  creditNote: { about: 'Reduces what a customer owes, without goods coming back', pays: ['Gave all money back', 'Gave some back', 'Reduce what they owe'] },
  purchase: { about: 'Goods you bought from suppliers', pays: ['Paid full', 'Paid some', 'Pay later'] },
  po: { about: 'Goods you asked a supplier to send', pays: ['', '', ''] },
  purchaseReturn: { about: 'Goods you gave back to a supplier', pays: ['Got all money back', 'Got some back', 'Reduce what we owe'] },
  debitNote: { about: 'Reduces what you owe a supplier, without goods going back', pays: ['Got all money back', 'Got some back', 'Reduce what we owe'] },
}

const found = new WeakMap<Doc, string>()
/** Everything a bill can be found by. Kept, so typing in the search box stays quick. */
const words = (d: Doc) => { let t = found.get(d); if (t === undefined) found.set(d, (t = `${d.number} ${d.partyName} ${d.partyPhone} ${d.refNo} ${d.poNo ?? ''} ${d.lines.map(l => l.name).join(' ')}`.toLowerCase())); return t }
type Paid = 'all' | 'paid' | 'unpaid' | 'cancelled'
export function DocList({ type }: { type: DocType }) {
  const s = useStore(), now = today(), due = derive(s).due, k = DOC[type], bill = type === 'sale' || type === 'purchase'
  const [q, setQ] = useState(''), [f, setF] = useState<Paid>('all'), [range, setRange] = useState(allTime), [sel, setSel] = useState<string[] | null>(null)
  const all = s.docs.filter(d => d.type === type), inTime = all.filter(d => d.date >= range.from && d.date <= range.to && (!q || words(d).includes(q.toLowerCase())))
  const left = (d: Doc) => due.get(d.id) ?? 0, live = inTime.filter(d => !d.cancelled), total = live.reduce((a, d) => a + calc(d).total, 0), unpaid = live.reduce((a, d) => a + left(d), 0)
  const list = inTime.filter(d => f === 'all' || (f === 'cancelled' ? d.cancelled : !d.cancelled && (f === 'paid') === (left(d) <= 0))).sort((a, b) => cmp(b.date, a.date) || b.seq - a.seq)
  const phone = usePhone(), [find, setFind] = useState(false), make = <a className="btn primary" href={`#/new/${type}`}><Plus />{type === 'sale' ? 'Bill / Invoice' : `Create ${k.simple}`}</a>, card = (v: Paid, l: string, n: number, c = '') => <button type="button" aria-pressed={f === v} onClick={() => setF(f === v ? 'all' : v)}><span>{l}</span><b className={c}>{money(n)}</b></button>
  const tick = (id: string) => setSel(x => x!.includes(id) ? x!.filter(y => y !== id) : [...x!, id])
  return <Page title={k.simples} sub={SAY[type].about} tools={phone && all.length > 0 && <button type="button" className="icon-btn" aria-label="Search" aria-expanded={find} onClick={() => { setFind(!find); setQ('') }}><Search /></button>} actions={<>{list.length > 0 && k.side === 'sale' && <button className="btn" onClick={() => setSel(sel ? null : [])}><Printer />{sel ? 'Stop choosing' : 'Print many'}</button>}{make}</>}>
    {sel && <style>{'@page{size:A4;margin:10mm;@top-left{content:" "}@bottom-left{content:" "}}'}</style>}
    {all.length > 0 && <>{bill && <section className="figures">{card('all', type === 'sale' ? 'Total Sales' : 'Total Purchases', total)}{card('paid', 'Paid', total - unpaid, 'in')}{card('unpaid', 'Unpaid', unpaid, 'out')}</section>}
      <div className="filters">{(!phone || find) && <SearchBox value={q} onChange={setQ} label="Find by party, number or item" />}<RangePick value={range} onChange={setRange} all />{all.some(d => d.cancelled) && <div className="chips"><button aria-pressed={f === 'cancelled'} onClick={() => setF(f === 'cancelled' ? 'all' : 'cancelled')}>Cancelled</button></div>}</div></>}
    {sel && <div className="note picked"><span>{sel.length} chosen</span><button className="btn small" onClick={() => setSel(list.map(d => d.id))}>Choose all {list.length}</button><button className="btn small primary" disabled={!sel.length} onClick={() => printPage(toast, 'Invoices')}>Print or save PDF</button></div>}
    {phone && !sel && list.length > 0 ? <Deals list={list} /> : <section className="card noprint">{list.length ? <Grid heads={[{ h: k.side === 'sale' ? 'Customer' : 'Supplier' }, { h: 'Date', wide: true }, { h: 'Number', wide: true }, ...(bill ? [{ h: 'Due by', wide: true }] : []), { h: 'Amount', r: true }, { h: 'Status', r: true }]} rows={list.map(d => ({ id: d.id, ...(sel ? { run: () => tick(d.id) } : { href: `#/doc/${d.id}` }), off: d.cancelled && !sel, cells: () => [<>{sel && (sel.includes(d.id) ? <SquareCheckBig className="tick" aria-label="Chosen" /> : <Square className="tick" aria-label="Not chosen" />)}{d.partyName}<small className="thin">{niceDate(d.date)}, {d.number}</small></>, niceDate(d.date), d.number, ...(bill ? [left(d) > 0 && !d.cancelled ? niceDate(d.dueDate) : ''] : []), <>{money(calc(d).total)}{left(d) > 0 && left(d) < calc(d).total && !d.cancelled && <small>{money(left(d))} left</small>}</>, <Badge key="s" s={statusOf(s, d, now)} />] }))} />
      : all.length ? <Empty title="Nothing found" text="Try another name, or choose other dates." /> : <Empty title="Nothing here yet" text={`${SAY[type].about}.`}>{!phone && make}</Empty>}</section>}
    {sel && <div className="many">{s.docs.filter(d => sel.includes(d.id)).map(d => <Sheet key={d.id} d={d} b={s.business!} due={left(d)} />)}</div>}
  </Page>
}

const SORTS: [string, string][] = [['', 'All transactions'], ...(['sale', 'quote', 'proforma', 'challan', 'saleReturn', 'creditNote'] as DocType[]).map((x): [string, string] => [x, DOC[x].simples]), ['in', 'Received Payments'], ...(['purchase', 'po', 'purchaseReturn', 'debitNote'] as DocType[]).map((x): [string, string] => [x, DOC[x].simples]), ['out', 'Payments Out'], ['expense', 'Expenses'], ['cancelled', 'Cancelled Invoices']]
/** Every kind of paper in one list, newest first. */
export function AllDeals({ start = '' }: { start?: string }) {
  const s = useStore(), staff = !!staffMode(), [kind, setKind] = useState(start), [range, setRange] = useState(allTime), [q, setQ] = useState(''), [n, setN] = useState(40)
  const list = allDeals(s, kind, !staff).filter(x => x.date >= range.from && x.date <= range.to && (!q.trim() || x.text().toLowerCase().includes(q.trim().toLowerCase())))
  return <Page title={start ? 'Recover Deleted Invoices' : 'Transactions'} back={start ? '#/more' : '#/'}><RangePick value={range} onChange={setRange} all />
    <label className="bigsearch"><Search aria-hidden /><input autoComplete="off" aria-label="Find by party or number" placeholder="Find by party or number" value={q} onChange={e => setQ(e.target.value)} /></label>
    <div className="pills"><Choice label="Transaction Type" face={<>{kind ? SORTS.find(x => x[0] === kind)![1] : 'Transaction Type'}<ChevronDown aria-hidden /></>} value={kind} options={SORTS.filter(x => !staff || x[0] !== 'expense')} onChange={setKind} /></div>
    {list.length ? <ul className="deals">{list.slice(0, n).map(x => x.el())}</ul> : <section className="card"><Empty title={kind === 'cancelled' ? 'No cancelled invoices' : 'Nothing found'} text={kind === 'cancelled' ? 'Invoices you cancel are kept here. Open one and choose Make a copy to use it again.' : 'Try another type, name or date.'} /></section>}
    {list.length > n && <button type="button" className="btn" onClick={() => setN(n + 60)}>Show more</button>}</Page>
}

export const lineFor = (i: Item, type: DocType, b: Business, partyId = ''): Line => {
  const buy = DOC[type].side === 'purchase'
  return { itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, qty: 1, rate: buy ? i.purchasePrice : priceFor(i, partyId, 1), inclusive: buy ? b.reg !== 'regular' : i.inclusive, disc: buy ? 0 : i.disc ?? 0, gst: i.gst, cost: i.purchasePrice, ...(i.mrp ? { mrp: i.mrp } : {}), ...(i.about && !buy ? { about: i.about } : {}) }
}
/** Changes the quantity, and the price with it if the price was the automatic one. */
export const withQty = (l: Line, qty: number, i: Item | undefined, partyId: string): Line => {
  const per = l.per || 1, auto = (q: number) => (i ? Math.round(priceFor(i, partyId, q * per) * per) : -1)
  return { ...l, qty, ...(i && l.rate === auto(l.qty) ? { rate: auto(qty) } : {}) }
}
export const blank = (type: DocType, b: Business): Draft => ({
  type, date: today(), dueDate: type === 'sale' || type === 'purchase' ? addDays(today(), b.dueDays) : type === 'quote' ? addDays(today(), 7) : '', partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '',
  stateCode: b.state, interstate: false, taxed: DOC[type].side === 'purchase' || b.reg === 'regular', lines: [], disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '',
})
export const withParty = (p: Party, b: Business) => ({ partyId: p.id, partyName: p.name, partyPhone: p.phone, partyGstin: p.gstin, partyAddress: p.address, stateCode: p.state, interstate: p.state !== b.state })
const charge = (gst: number, name = ''): Line => ({ itemId: '', name, hsn: '', unit: 'OTH', qty: 1, rate: 0, inclusive: false, disc: 0, gst, cost: 0 })

/** Hands lines from another screen (an online order) to the next new bill. */
let waiting: Pick<Draft, 'lines' | 'notes' | 'partyId'> & { who?: string } | null = null
export const startFrom = (x: typeof waiting) => { waiting = x }

/** All items on one screen, to tap and add. For phones. */
function AddItems({ lines, price, stock, total, sale, onAdd, onQty, onRemove, onEdit, onCreate, onSave, onClose }: { onRemove: (id: string) => void; lines: Line[]; price: (i: Item) => number; stock: Map<string, number>; total: number; sale: boolean; onAdd: (i: Item) => void; onQty: (id: string, n: number) => void; onEdit: (i: Item) => void; onCreate: (name: string) => void; onSave: () => void; onClose: () => void }) {
  const s = useStore(), [q, setQ] = useState(''), [shown, setShown] = useState(60), k = q.trim().toLowerCase(), live = s.items.filter(i => !i.archived), list = live.filter(i => `${i.name} ${i.sku} ${i.category} ${Object.values(i.fields ?? {}).join(' ')}`.toLowerCase().includes(k)).sort((a, b) => a.name.localeCompare(b.name)), n = lines.length
  const scan = () => scanCode().then(c => { if (!c) return; const i = live.find(x => x.sku.toLowerCase() === c.toLowerCase()); if (i) { onAdd(i); toast(`${i.name} added`) } else { setQ(c); toast(`No item has the code ${c}.`, true) } }, e => toast((e as Error).message, true))
  return <Modal full look="pick-items" title="Add Items" onClose={onClose} head={<><label className="bigsearch"><Search aria-hidden /><input autoComplete="off" aria-label="Search by Item Name" placeholder="Search by Item Name" value={q} onChange={e => setQ(e.target.value)} /></label>{isApp && <button type="button" className="icon-btn" aria-label="Scan barcode" onClick={() => void scan()}><ScanLine /></button>}</>}>
    <div className="new-item"><button type="button" className="pill" onClick={() => onCreate(q.trim())}><Plus aria-hidden />Create New Item</button></div>
    <ul className="wares">{list.slice(0, shown).map(i => { const l = lines.find(x => x.itemId === i.id), have = stock.get(i.id) ?? 0; return <li key={i.id}><Letter tint name={i.name} picture={i.picture} /><span><b>{i.name}</b><button type="button" className="rate" aria-label={`Price of ${i.name}`} onClick={() => { if (!l) onAdd(i); onEdit(i) }}><u>{money(l ? l.rate : price(i))}/{l ? l.unit : i.unit}</u><ChevronDown aria-hidden /></button>{i.kind === 'product' && <small className={have <= i.lowStock ? 'low' : ''}>Stock: {stockText(have)}{i.unit}</small>}</span>
      {l ? <div className="have"><button type="button" className="edit" aria-label={`Edit ${i.name}`} onClick={() => onEdit(i)}>Edit</button><Stepper name={i.name} value={l.qty} onChange={v => onQty(i.id, v)} onRemove={() => onRemove(i.id)} /></div> : <button type="button" className="add" onClick={() => onAdd(i)} aria-label={`Add ${i.name}`}>Add<Plus aria-hidden /></button>}</li> })}</ul>
    {!list.length && <Empty title="Nothing found" text="Try a shorter name, or create it as a new item." />}{list.length > shown && <button type="button" className="btn" onClick={() => setShown(shown + 100)}>Show more</button>}
    {n > 0 && <div className="picked-bar"><p><span>{n} {n === 1 ? 'item' : 'items'}</span><b>{money(total)}</b></p><div><button type="button" onClick={onClose}><b>Add more details</b><small>Additional charges, Round off...</small></button><button type="button" className="btn primary" onClick={onSave}>{sale ? 'Generate Bill' : 'Save'}</button></div></div>}</Modal>
}
export function DocForm({ type, edit, from = '', party = '' }: { type: DocType; edit?: Doc; from?: string; party?: string }) {
  const s = useStore(), b = s.business!, k = DOC[type], say = SAY[type], buy = k.side === 'purchase', isReturn = type === 'saleReturn' || type === 'purchaseReturn', isNote = type === 'creditNote' || type === 'debitNote', cashOk = type === 'sale' || type === 'saleReturn', o = optOf(b)
  const [d, set] = useState<Draft>(() => {
    if (edit) return edit
    const src = s.docs.find(x => x.id === from), p = s.parties.find(x => x.id === party), base = blank(type, b)
    if (from === 'order' && waiting) { const w = waiting, q = s.parties.find(x => x.id === w.partyId); return { ...base, ...(q ? withParty(q, b) : {}), lines: w.lines, notes: w.notes } }
    const terms = s.parties.find(x => x.id === src?.partyId)?.creditDays
    if (src) return { ...base, ...(k.pay && base.dueDate && terms ? { dueDate: addDays(base.date, terms) } : {}), partyId: src.partyId, partyName: src.partyName, partyPhone: src.partyPhone, partyGstin: src.partyGstin, partyAddress: src.partyAddress, stateCode: src.stateCode, interstate: src.interstate, taxed: src.taxed, lines: isNote ? [charge(src.lines[0]?.gst ?? 0, 'Price difference')].map(l => ({ ...l, hsn: src.lines[0]?.hsn ?? '' })) : src.lines, disc: isNote ? 0 : src.disc, linkedId: src.type === type ? '' : src.id, ...(isReturn || isNote ? { godown: src.godown } : { transport: src.transport, shipTo: src.shipTo, poNo: src.poNo, fields: src.fields, notes: src.notes, godown: src.godown }) }
    return p ? { ...base, ...withParty(p, b), ...(k.pay && base.dueDate && p.creditDays ? { dueDate: addDays(base.date, p.creditDays) } : {}) } : base
  })
  // On a computer nothing is chosen at first, so credit is never given by accident. On a phone a bill starts unpaid, and the money is recorded after it.
  const phone = usePhone(), [cash, setCash] = useState(!phone || !!edit || (!!from && from !== 'order')), [editing, setEditing] = useState(''), [when, setWhen] = useState(false), [quick, setQuick] = useState(false)
  const [how, setHow] = useState<'full' | 'part' | 'later' | ''>(edit || phone ? 'later' : ''), [paid, setPaid] = useState(0), [way, setWay] = useState<{ mode: Mode; acc: string }>({ mode: 'Cash', acc: '' }), [pts, setPts] = useState(0), [offBy, setOffBy] = useState<'pc' | 'rs'>('pc'), [more, setMore] = useState(-1)
  const [newParty, setNewParty] = useState<string | null>(() => (!edit && from === 'order' && waiting && !waiting.partyId ? waiting.who || null : null)), [newItem, setNewItem] = useState<string | null>(null)
  const [items, setItems] = useState(false), [first] = useState(d), [leave, setLeave] = useState(false)
  const [num, setNum] = useState(edit?.number ?? '')
  useGuard((d !== first || num !== (edit?.number ?? '')) && d.lines.length > 0, () => setLeave(true))
  const up = (x: Partial<Draft>) => set(o => ({ ...o, ...x }))
  const line = (i: number, x: Partial<Line>) => up({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) })
  const c = calcBill(d), der = derive(s), st = der.stock, itemOf = (id: string) => s.items.find(x => x.id === id), who = s.parties.find(x => x.id === d.partyId)
  const already = edit ? s.payments.filter(p => p.docId === edit.id).reduce((a, p) => a + settles(p), 0) : 0
  // Money already set against this bill from an advance or a payment on account
  const cleared = edit && (type === 'sale' || type === 'purchase') ? Math.max(0, calc(edit).total - already - (der.due.get(edit.id) ?? 0)) : 0
  const walkIn = !d.partyId && cashOk, left = Math.max(0, c.total - already - cleared), ask = !!k.pay && !walkIn && left > 0
  const points = type === 'sale' && !edit && o.loyalty ? Math.min(der.points.get(d.partyId) ?? 0, Math.floor(left / 100)) : 0, used = Math.min(pts, points)
  const pay = !k.pay ? 0 : walkIn || how === 'full' ? left - used * 100 : how === 'part' ? paid : 0
  const pick = (p?: Party) => p ? up({ ...withParty(p, b), shipTo: '', ...(k.pay && d.dueDate ? { dueDate: addDays(d.date, p.creditDays || b.dueDays) } : {}), ...(buy ? {} : { lines: d.lines.map(l => { const i = itemOf(l.itemId), per = l.per || 1; return i && l.rate === Math.round(priceFor(i, '', l.qty * per) * per) ? { ...l, rate: Math.round(priceFor(i, p.id, l.qty * per) * per) } : l }) }) }) : up({ shipTo: '', partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: b.state, interstate: false })
  const addItem = (i: Item) => set(o => { const at = o.lines.findIndex(l => l.itemId === i.id); return { ...o, lines: at >= 0 ? o.lines.map((l, j) => (j === at ? (buy ? { ...l, qty: l.qty + 1 } : withQty(l, l.qty + 1, i, o.partyId)) : l)) : [...o.lines, lineFor(i, type, b, o.partyId)] } })
  const setQty = (i: number, qty: number) => line(i, buy ? { qty } : withQty(d.lines[i], qty, itemOf(d.lines[i].itemId), d.partyId))
  const usual = (i: Item, per: number, qty: number) => Math.round((buy ? i.purchasePrice : priceFor(i, d.partyId, qty * per)) * per)
  const setUnit = (i: number, alt: boolean) => { const l = d.lines[i], it = itemOf(l.itemId)!, per = alt ? 1 / it.altRate! : 1; line(i, { unit: alt ? it.altUnit! : it.unit, per: alt ? per : undefined, rate: l.rate === usual(it, l.per || 1, l.qty) ? usual(it, per, l.qty) : Math.round((l.rate / (l.per || 1)) * per) }) }
  const save = (again = false) => {
    if (!d.partyId && (!cashOk || !cash)) { setItems(false); return toast(buy ? 'Choose the supplier first.' : 'Choose the party first.', true) }
    if (!d.lines.length) return toast('Add at least one item.', true)
    if (ask && !how) return toast('Choose how much is paid, under Payment.', true)
    if (ask && how === 'part' && !paid) return toast('Enter how much was paid.', true)
    try { const r = saveDoc(getState(), d, [{ amount: pay, ...way }, ...(used ? [{ amount: 0, mode: 'Cash' as Mode, disc: used * 100, pts: used }] : [])], num); commit(r.state); toast(`Saved. Number ${r.doc.number}`); go(again ? `/new/${type}?n=${r.doc.id}` : `/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) }
  }
  const locked = (isReturn || isNote) && !!d.linkedId
  const people = s.parties.filter(p => p.kind !== 'transporter' && !p.off).sort((x, y) => Number(y.kind === (buy ? 'supplier' : 'customer')) - Number(x.kind === (buy ? 'supplier' : 'customer')) || x.name.localeCompare(y.name))
  const full = d.lines.length > 0 || !!edit, balance = der.balance.get(d.partyId) ?? 0, dueIn = d.dueDate ? Math.round((Date.parse(d.dueDate) - Date.parse(d.date)) / 864e5) : 0
  const detail = (l: Line, i: number) => { const it = itemOf(l.itemId), seen = o.lastPrices ? lastPrices(s, d.partyId, l.itemId, k.side === 'sale' ? 'sale' : 'purchase').filter(x => x.unit === l.unit) : []
    const lots = o.batch && it ? [...der.batches].filter(([key, v]) => key.startsWith(`${it.id}|`) && (v.qty > 0 || key.endsWith(`|${l.batch}`))).map(([key, v]) => ({ no: key.slice(it.id.length + 1), ...v })).sort((x, y) => (x.exp || '9').localeCompare(y.exp || '9')) : []
    return <div className="lmore grid">
                {seen.length > 0 && <Group label="Last prices for this party. Tap to use" wide><div className="chips">{seen.map((x, j) => <button type="button" key={j} onClick={() => line(i, { rate: x.rate, inclusive: x.inclusive })}>{money(x.rate)}<small>{niceDate(x.date)}</small></button>)}</div></Group>}
                {it?.altUnit && !!it.altRate && <Group label="Billed in" wide><Seg label="Billed in" value={l.per ? 'alt' : 'main'} options={[['main', unitWord(it.unit)], ['alt', unitWord(it.altUnit)]]} onChange={v => setUnit(i, v === 'alt')} /></Group>}
                <Field label="Discount %"><NumInput aria-label={`Discount on ${l.name}`} value={l.disc} onChange={v => line(i, { disc: v })} /></Field>
                {o.free && l.itemId && <Field label="Free quantity"><NumInput value={l.free ?? 0} onChange={v => line(i, { free: Math.abs(v) || undefined })} /></Field>}
                {d.taxed && <><Group label="GST rate"><Choice label={`GST on ${l.name || 'this charge'}`} value={String(l.gst)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST (0%)'])} onChange={v => line(i, { gst: Number(v) })} /></Group>
                  {<Field label={l.itemId && it?.kind !== 'service' ? 'HSN code' : 'SAC code'}><input inputMode="numeric" maxLength={8} autoComplete="off" value={l.hsn} onChange={e => line(i, { hsn: e.target.value.replace(/\D/g, '') })} /></Field>}
                  <Group label="The price you typed is" wide><Seg label="The price you typed is" value={l.inclusive ? 'in' : 'ex'} options={[['in', 'With GST'], ['ex', 'Without GST']]} onChange={v => line(i, { inclusive: v === 'in' })} /></Group></>}
                {o.batch && l.itemId && (k.stock > 0 && !isReturn ? <><Field label="Batch number"><input autoComplete="off" value={l.batch ?? ''} onChange={e => line(i, { batch: e.target.value.trim() || undefined })} /></Field><Group label="Made on"><DateField label="Made on" none="Not known" value={l.mfg ?? ''} onChange={v => line(i, { mfg: v })} /></Group><Group label="Expires on"><DateField label="Expires on" none="No expiry" value={l.exp ?? ''} onChange={v => line(i, { exp: v })} /></Group></>
                  : lots.length > 0 && <Group label="Batch"><Choice label="Batch" value={l.batch ?? ''} options={[['', 'No batch'], ...lots.map((x): [string, string, string] => [x.no, x.no, `${qtyText(x.qty)} in stock${x.exp ? `, expires ${niceDate(x.exp)}` : ''}`])]} onChange={v => line(i, { batch: v || undefined, exp: lots.find(x => x.no === v)?.exp, mfg: lots.find(x => x.no === v)?.mfg })} /></Group>)}
                {o.serial && l.itemId && <Field label="Serial or IMEI numbers" hint="One in each line, or with commas" wide><textarea rows={2} value={l.serials ?? ''} onChange={e => line(i, { serials: e.target.value || undefined })} /></Field>}
                {l.itemId && <Field label="Description to print" wide><textarea rows={2} value={l.about ?? ''} onChange={e => line(i, { about: e.target.value || undefined })} /></Field>}</div> }
  const auto = edit?.number ?? nextNumber(s, type, d.date || today()).number, number = num.trim().toUpperCase() || auto
  const numberBox = <Field label={type === 'sale' ? 'Invoice number' : `${k.simple} number`} hint={edit ? undefined : 'Given by itself. Change it only if you want another number.'}><input autoComplete="off" autoCapitalize="characters" maxLength={type === 'sale' || isReturn || isNote ? 16 : 24} placeholder={auto} value={num} onChange={e => setNum(e.target.value.toUpperCase())} /></Field>
  return <Page title={`${edit ? 'Edit' : 'Create'} ${type === 'sale' ? 'Bill / Invoice' : k.simple}`} sub={phone ? undefined : edit ? number : `Number ${number}`} back={edit ? `#/doc/${edit.id}` : `#/docs/${type}`} tools={phone && !staffMode() && <button type="button" className="icon-btn" aria-label="Quick invoice settings" onClick={() => setQuick(true)}><FileCog /></button>}>
    <Form className={phone ? 'bill strips' : 'bill'} onSave={() => save()}>
      {phone && <section className="row"><div><b className="num">{titled(type)} #{number}</b><span>{niceDate(d.date)}{d.dueDate && (type === 'quote' || !!d.partyId || !cash) && <small className="inl"> - {type === 'quote' ? `valid for ${dueIn} day(s)` : `${dueIn} day(s) to due`}</small>}</span></div><button type="button" className="mini-btn" aria-label="Edit number and date" onClick={() => setWhen(true)}>Edit</button></section>}
      <section className="card"><div className="row"><h2 className="part">{phone ? <>Party Name <i>*</i></> : buy ? 'Bill From' : 'Bill To'}</h2>{phone && d.partyId && <small>Current Balance: <b>{money(Math.abs(balance))}</b> {balance < 0 ? <ArrowUp className="out" aria-hidden /> : <ArrowDown className="in" aria-hidden />}</small>}</div>
        <div className="grid">
          <div className="wide">{phone ? <PartyBox name={d.partyId ? d.partyName : cash && cashOk ? (type === 'sale' ? 'Cash Sale' : 'Cash customer') : ''} about={d.partyId ? [d.partyPhone, d.partyGstin].filter(Boolean).join(', ') : cash && cashOk ? (type === 'sale' ? 'Paid in full now' : 'Money given back now') : undefined} kind={buy ? 'supplier' : 'customer'} cash={cashOk} locked={locked} onPick={p => { setCash(!p); pick(p) }} /> : <>
            {(d.partyId || cashOk) && <div className="chosen"><span>{d.partyId ? d.partyName : 'Cash customer'}<small>{d.partyId ? [d.partyPhone, d.partyGstin, STATES[d.stateCode]].filter(Boolean).join(', ') : type === 'sale' ? 'No name needed. They pay the full amount now.' : 'No name needed. You give the money back now.'}{!phone && d.partyId && !!der.balance.get(d.partyId) && <em className={der.balance.get(d.partyId)! > 0 ? 'in' : 'out'}>{der.balance.get(d.partyId)! > 0 ? `They owe you ${money(der.balance.get(d.partyId)!)}` : `You owe them ${money(-der.balance.get(d.partyId)!)}`}</em>}</small></span>{d.partyId && !locked && <button type="button" className="btn small" onClick={() => pick()}>Change</button>}</div>}
            {!d.partyId && !locked && <>{cashOk && <p className="or-line">{type === 'sale' ? 'or choose a name, if they will pay later or need a GST bill' : 'or choose the name of the customer'}</p>}<Picker placeholder={buy ? 'Find supplier' : 'Find customer'} createLabel={buy ? 'Add new supplier' : 'Add new customer'} options={people.map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={id => pick(s.parties.find(p => p.id === id))} onCreate={setNewParty} /></>}</>}
          </div>
          {!phone && numberBox}
          {!phone && <Group label="Date"><DateField label="Date" value={d.date} onChange={v => up({ date: v, ...(d.dueDate ? { dueDate: addDays(v, dueIn) } : {}) })} /></Group>}
          {!phone && type === 'quote' && <Group label="Valid till"><DateField label="Valid till" none="No last date" value={d.dueDate} onChange={v => up({ dueDate: v })} /></Group>}
          {buy && <Field label="Number on supplier’s bill"><input value={d.refNo} autoComplete="off" onChange={e => up({ refNo: e.target.value })} /></Field>}
          {!!who?.ship?.length && !buy && <Group label="Deliver to"><Choice label="Deliver to" value={d.shipTo ?? ''} options={[['', 'Billing address', who.address], ...who.ship.map((a): [string, string] => [a, a])]} onChange={v => up({ shipTo: v })} /></Group>}
          {(o.godown || s.godowns.length > 0) && !isNote && type !== 'po' && type !== 'quote' && <Group label={k.stock > 0 ? 'Goods go into' : 'Goods go from'}><Choice label="Godown" value={d.godown ?? ''} options={[['', 'Main location'], ...s.godowns.map((g): [string, string] => [g.id, g.name])]} onChange={v => up({ godown: v })} /></Group>}
        </div>
        {edit && already > 0 && <p className="note">{already > c.total ? d.partyId ? `${money(already)} is already paid. The extra ${money(already - c.total)} stays as an advance for ${d.partyName}.` : `${money(already)} was paid. ${money(already - c.total)} is counted as given back.` : `${money(already)} is already paid on this bill, and stays on it. If you change the name, the money moves to the new name.`}</p>}
        {type === 'sale' && !!who?.creditLimit && (der.balance.get(who.id) ?? 0) + left - pay > who.creditLimit && !edit && <p className="note bad">With this bill, {who.name} will owe {money((der.balance.get(who.id) ?? 0) + left - pay)}. The credit limit is {money(who.creditLimit)}.</p>}
        {d.taxed && d.interstate && <p className="note">{STATES[d.stateCode]} is outside your state, so this uses IGST.</p>}
      </section>

      <section className="card"><h2 className="part">{isReturn ? 'Items returned' : isNote ? 'What is it for?' : 'Items'}</h2>
        {isReturn && d.linkedId && <p className="sub">Set how many are returned. Remove the items that are not.</p>}
        {!!d.lines.length && <div className="lines">
          {d.lines.map((l, i) => { const it = itemOf(l.itemId), have = s.godowns.length ? der.at.get(placeKey(l.itemId, d.godown)) : st.get(l.itemId), short = k.stock < 0 && !edit && it?.kind === 'product' && have !== undefined && stockQty(l) > have
            return <div className="line" key={i}>
              <div className="lname">{l.itemId ? <b>{l.name}</b> : <input aria-label="Name of this charge" placeholder="Like packing or freight" value={l.name} onChange={e => line(i, { name: e.target.value })} />}{short && <small className="err">You have only {qtyText(have / (l.per || 1))} {unitWord(l.unit)} {d.godown ? 'there' : 'in stock'}</small>}{l.batch && <small>Batch {l.batch}{l.exp && `, expires ${niceDate(l.exp)}`}{l.exp && l.exp < d.date && <em className="out"> Expired</em>}</small>}</div>
              <Group label={l.itemId ? `Quantity (${unitWord(l.unit)})` : 'Quantity'}><Stepper name={l.name} value={l.qty} onChange={v => setQty(i, v)} /></Group>
              <Field label="Price"><NumInput aria-label={`Price of ${l.name}`} moneyValue value={l.rate} onChange={v => line(i, { rate: v })} /></Field>
              <div className="lamt"><b>{money(c.lines[i].total)}</b>{d.taxed && <small>{l.gst ? `with ${l.gst}% GST` : 'no GST'}{l.disc > 0 && `, ${qtyText(l.disc)}% off`}</small>}</div>
              <div className="lbtns"><button type="button" className="mini" aria-expanded={more === i} aria-label={`More for ${l.name || 'this charge'}`} onClick={() => setMore(more === i ? -1 : i)}>{d.taxed ? 'GST, discount' : 'Discount'}<ChevronDown aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Remove ${l.name || 'this charge'}`} onClick={() => { setMore(-1); up({ lines: d.lines.filter((_, j) => j !== i) }) }}><Trash2 /></button></div>
              {more === i && detail(l, i)}
            </div> })}</div>}
        {!(isReturn && d.linkedId) && <div className="add-line">{phone && !isNote ? <button type="button" className="btn add-items" onClick={() => setItems(true)}>Add Items</button> : <Picker placeholder="Find or scan an item" createLabel="Add new item" options={s.items.filter(i => !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: `${money(buy ? i.purchasePrice : priceFor(i, d.partyId, 1))}${i.kind === 'product' ? `, ${qtyText(st.get(i.id) ?? 0)} ${unitWord(i.unit)} in stock` : ''}` }))} onPick={id => addItem(s.items.find(i => i.id === id)!)} onCreate={setNewItem} />}
          {(!phone || full || isNote) && <button type="button" className="btn" onClick={() => up({ lines: [...d.lines, charge(d.taxed ? 18 : 0)] })}><Plus />Additional Charges</button>}</div>}
      </section>

      {k.pay && c.total > 0 && <section className="card"><h2 className="part">Payment</h2>
        {already + cleared > 0 && <p className="sub">{money(already + cleared)} is already recorded on this. {money(left)} is left.</p>}
        {ask && <Seg label="How much is paid?" value={how} options={[['full', say.pays[0]], ['part', say.pays[1]], ['later', already + cleared ? 'Nothing more now' : say.pays[2]]]} onChange={setHow} />}
        {walkIn && left > 0 && <p className="sub">{type === 'sale' ? 'Take' : 'Give back'} {money(left)} now.</p>}
        {points > 0 && <div className="grid"><Field label="Use reward points" hint={`${who!.name} can use up to ${points}. 1 point = ₹1`}><NumInput value={used} onChange={v => setPts(Math.max(0, Math.floor(v)))} /></Field></div>}
        <div className="grid">
          {ask && how === 'part' && <Field label="How much?"><NumInput moneyValue aria-label="How much was paid" value={paid} onChange={setPaid} /></Field>}
          {left > 0 && (walkIn || how === 'full' || how === 'part') && <PayWith value={way} onChange={setWay} />}
          {ask && (type === 'sale' || type === 'purchase') && (how === 'part' || how === 'later') && <Group label={buy ? 'You will pay the rest by' : 'They will pay the rest by'}><DateField label="Pay by" none="No fixed date" value={d.dueDate} onChange={v => up({ dueDate: v })} /></Group>}
        </div></section>}

      {(!phone || full) && !isNote && type !== 'quote' && type !== 'po' && <Fold title="Transport" about={d.transport?.name || 'Transporter, LR number and vehicle'} open={!!d.transport}><TransportFields value={d.transport} onChange={transport => up({ transport })} /></Fold>}

      {(!phone || full) && <Fold title="Discount, notes and more" about="Only if you need it" open={!!edit && !!(d.disc || d.notes || d.poNo || d.tcs)}><div className="grid">
        <div><Field label={offBy === 'pc' ? 'Discount on the whole bill (%)' : 'Discount on the whole bill (₹)'} hint={d.disc > 0 ? `${money(calcBill({ ...d, disc: 0, roundOff: false }).total - calcBill({ ...d, roundOff: false }).total)} less` : undefined}>{offBy === 'pc' ? <NumInput value={Number(d.disc.toFixed(4))} onChange={v => up({ disc: v })} /> : <NumInput moneyValue value={Math.round((calcBill({ ...d, disc: 0, roundOff: false }).total * d.disc) / 100)} onChange={v => { const g = calcBill({ ...d, disc: 0, roundOff: false }).total; up({ disc: g ? Math.min(100, (v / g) * 100) : 0 }) }} />}</Field><Seg label="Discount in" value={offBy} options={[['pc', '%'], ['rs', '₹']]} onChange={setOffBy} /></div>
        {!buy && d.taxed && <Group label="State where goods go" hint={d.interstate ? 'Outside your state: IGST' : 'Same state: CGST and SGST'}><StateSelect label="State where goods go" value={d.stateCode} disabled={isReturn && !!d.linkedId} onChange={v => up({ stateCode: v, interstate: v !== b.state })} /></Group>}
        {o.po && <Field label="PO number"><input autoComplete="off" value={d.poNo ?? ''} onChange={e => up({ poNo: e.target.value })} /></Field>}
        {o.eway && !buy && <Field label="E-way bill number"><input inputMode="numeric" autoComplete="off" value={d.ewayNo ?? ''} onChange={e => up({ ewayNo: e.target.value })} /></Field>}
        {s.staff.some(x => !x.off) && !buy && <Group label="Sold by"><Choice label="Sold by" value={d.staffId ?? ''} options={[['', 'Not set'], ...s.staff.filter(x => !x.off).map((x): [string, string] => [x.id, x.name])]} onChange={v => up({ staffId: v })} /></Group>}
        {s.accounts.some(a => !a.off) && !buy && <Group label="Bank to print"><Choice label="Bank to print" value={d.account ?? ''} options={[['', 'Main bank'], ...s.accounts.filter(a => !a.off).map((a): [string, string] => [a.id, a.name])]} onChange={v => up({ account: v })} /></Group>}
        {type === 'sale' && <Field label="TCS (%)" hint="Only if your accountant asks for it"><NumInput value={d.tcs ?? 0} onChange={v => up({ tcs: v || undefined })} /></Field>}
        {o.docFields.map(f => <Field key={f} label={f}><input autoComplete="off" value={d.fields?.[f] ?? ''} onChange={e => up({ fields: { ...d.fields, [f]: e.target.value } })} /></Field>)}
        <Field label="Note to print" wide><textarea rows={2} value={d.notes} onChange={e => up({ notes: e.target.value })} /></Field>
        <div className="wide"><Switch on={d.roundOff} onChange={v => up({ roundOff: v })}>Round the total to full rupees</Switch></div>
      </div></Fold>}

      {(!phone || full) && <div className="savebar"><div className="sums">{c.discount > 0 && <small>Discount {money(c.discount)}</small>}{c.tax > 0 && <small>{d.interstate ? 'IGST' : 'GST'} {money(c.tax)} included</small>}<span>Total</span><b>{money(c.total)}</b>{ask && pay > 0 && left - pay > 0 && <small className="err">{money(left - pay)} left to pay</small>}</div>
        {!edit && <button type="button" className="btn again" onClick={() => save(true)}>Save and new</button>}<button className="btn primary big">{type === 'sale' && !edit ? 'Generate Bill' : 'Save'}</button></div>}
    </Form>
    {newParty !== null && <PartyForm kind={buy ? 'supplier' : 'customer'} name={newParty} onClose={() => setNewParty(null)} onSaved={id => pick(getState().parties.find(p => p.id === id))} />}
    {items && <AddItems lines={d.lines} total={c.total} sale={type === 'sale' && !edit} price={i => (buy ? i.purchasePrice : priceFor(i, d.partyId, 1))} stock={st} onAdd={addItem} onEdit={i => setEditing(i.id)} onQty={(id, v) => { const at = d.lines.findIndex(l => l.itemId === id); setQty(at, v) }} onRemove={id => up({ lines: d.lines.filter(l => l.itemId !== id) })} onCreate={setNewItem} onSave={() => save()} onClose={() => setItems(false)} />}
    {editing && d.lines.map((l, i) => l.itemId === editing && <Modal key={i} title={l.name} onClose={() => setEditing('')}><div className="grid"><Group label={`Quantity (${unitWord(l.unit)})`}><Stepper name={l.name} value={l.qty} onChange={v => setQty(i, v)} /></Group><Field label="Price"><NumInput moneyValue value={l.rate} onChange={v => line(i, { rate: v })} /></Field></div>{detail(l, i)}
      <div className="modal-foot"><button type="button" className="btn danger" onClick={() => { setEditing(''); up({ lines: d.lines.filter((_, j) => j !== i) }) }}>Remove</button><button type="button" className="btn primary" onClick={() => setEditing('')}>Done, {money(c.lines[i].total)}</button></div></Modal>)}
    {when && <Modal title="Edit number and date" onClose={() => setWhen(false)}><div className="grid"><div className="wide">{numberBox}</div><Group label="Date" wide><DateField label="Date" value={d.date} onChange={v => up({ date: v, ...(d.dueDate ? { dueDate: addDays(v, dueIn) } : {}) })} /></Group>{(type === 'sale' || type === 'purchase' || type === 'quote') && <><Field label={type === 'quote' ? 'Valid for (days)' : 'Days to pay'}><NumInput value={dueIn} onChange={v => up({ dueDate: addDays(d.date, Math.max(0, Math.floor(v))) })} /></Field><Group label={type === 'quote' ? 'Valid till' : 'Due date'}><DateField label={type === 'quote' ? 'Valid till' : 'Due date'} none="No fixed date" value={d.dueDate} onChange={v => up({ dueDate: v })} /></Group></>}</div><div className="modal-foot"><button type="button" className="btn primary big" onClick={() => setWhen(false)}>Done</button></div></Modal>}
    {quick && <Modal title="Quick Invoice Settings" onClose={() => setQuick(false)}><BillBoxes /><div className="modal-foot"><button type="button" className="btn primary big" onClick={() => setQuick(false)}>Done</button></div></Modal>}
    {leave && <Modal title="Leave without saving?" onClose={() => setLeave(false)}><p>What you typed on this bill will be lost.</p><div className="modal-foot"><button type="button" className="btn danger" onClick={() => goBack(edit ? `#/doc/${edit.id}` : `#/docs/${type}`, true)}>Leave</button><button type="button" className="btn primary" onClick={() => setLeave(false)}>Keep working</button></div></Modal>}
    {newItem !== null && <ItemForm name={newItem} onClose={() => setNewItem(null)} onSaved={addItem} />}
  </Page>
}
