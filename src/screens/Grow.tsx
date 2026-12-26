// Automated bills, WhatsApp marketing and reminders.
import { useState } from 'react'
import { Check, MessageCircle, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, DateField, Empty, Field, Form, Grid, Group, Modal, NumInput, Page, Picker, SearchBox, Stepper, act } from '../ui.tsx'
import type { Auto, Every, Party, State } from '../domain/types.ts'
import { derive, saveAuto, saveParty } from '../domain/ledger.ts'
import { calcBill } from '../domain/calc.ts'
import { addDays, daysBetween, money, niceDate, qtyText, today, uid } from '../domain/util.ts'
import { lineFor } from './Docs.tsx'
import { remind, waLink } from './Parties.tsx'

/* ---------- Automated bills ---------- */
const EVERY: [Every, string][] = [['day', 'Every day'], ['week', 'Every week'], ['month', 'Every month'], ['quarter', 'Every 3 months'], ['year', 'Every year']]
const word = { active: 'Active', paused: 'Paused', stopped: 'Stopped' }
function AutoForm({ start, onClose }: { start: Auto; onClose: () => void }) {
  const s = useStore(), b = s.business!, [a, set] = useState(start), up = (x: Partial<Auto>) => set({ ...a, ...x }), p = s.parties.find(x => x.id === a.partyId), used = !!a.last
  const total = calcBill({ lines: a.lines, disc: 0, taxed: b.reg === 'regular', interstate: !!p && p.state !== b.state, roundOff: true }).total, line = (i: number, x: object) => up({ lines: a.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) })
  return <Modal title={start.partyName ? `Automated bill for ${start.partyName}` : 'New automated bill'} onClose={onClose}><Form onSave={() => { if (act(x => saveAuto(x, { ...a, partyName: p?.name ?? '', next: used ? a.next : a.start }), 'Automated bill saved')) onClose() }}><div className="grid">
    <Group label="Customer" wide>{p ? <div className="chosen"><span>{p.name}</span><button type="button" className="btn small" onClick={() => up({ partyId: '' })}>Change</button></div> : <Picker placeholder="Find customer" options={s.parties.filter(x => x.kind === 'customer' && !x.off).map(x => ({ id: x.id, name: x.name, meta: x.phone }))} onPick={partyId => up({ partyId })} />}</Group>
    <Group label="Items" wide><ul className="rows">{a.lines.map((l, i) => <li key={i} className="autoline"><span>{l.name}</span><Stepper name={l.name} value={l.qty} onChange={qty => line(i, { qty })} /><div className="ot"><NumInput aria-label={`Price of ${l.name}`} moneyValue value={l.rate} onChange={rate => line(i, { rate })} /></div><button type="button" className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => up({ lines: a.lines.filter((_, j) => j !== i) })}><Trash2 /></button></li>)}</ul><Picker placeholder="Add item" options={s.items.filter(i => !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: money(i.salePrice) }))} onPick={id => up({ lines: [...a.lines, lineFor(s.items.find(i => i.id === id)!, 'sale', b, a.partyId)] })} /></Group>
    <Group label="How often?"><Choice label="How often?" value={a.every} disabled={used} options={EVERY} onChange={every => up({ every })} /></Group><Field label="Days to pay"><NumInput value={a.days} onChange={v => up({ days: Math.max(0, Math.floor(v)) })} /></Field>
    <Group label="First bill"><DateField label="First bill" value={a.start} onChange={v => { if (!used) up({ start: v }) }} /></Group><Group label="Last date"><DateField label="Last date" none="No end" value={a.end} onChange={end => up({ end })} /></Group></div>
    {used && <p className="note">Bills were already made from this, so the first date and how often cannot change. Stop this one and make a new one instead.</p>}
    <div className="modal-foot"><b className="grow">{money(total)} each time</b><button className="btn primary">Save</button></div></Form></Modal>
}
export function Autos() {
  const s = useStore(), [f, setF] = useState<Auto | null>(null), set = (a: Auto, status: Auto['status']) => act(x => saveAuto(x, { ...a, status, ...(status === 'active' && a.next < today() ? { next: today() } : {}) }), `${a.partyName}: ${word[status].toLowerCase()}`)
  return <Page title="Automated Bills" sub="Bills that repeat are made for you" actions={<button className="btn primary" onClick={() => setF({ id: uid(), partyId: '', partyName: '', lines: [], every: 'month', start: today(), end: '', next: today(), last: '', days: s.business!.dueDays, status: 'active' })}><Plus />Create automated bill</button>}>
    <section className="card">{s.autos.length ? <Grid heads={[{ h: 'Customer' }, { h: 'How often', wide: true }, { h: 'Last bill', wide: true }, { h: 'Next bill' }, { h: 'Status', r: true }, { h: '', r: true }]} rows={s.autos.slice().reverse().map(a => ({ id: a.id, off: a.status === 'stopped', cells: [<b key="n">{a.partyName}</b>, EVERY.find(e => e[0] === a.every)![1], niceDate(a.last) || 'None yet', a.status === 'active' && (!a.end || a.next <= a.end) ? niceDate(a.next) : '', word[a.status], a.status !== 'stopped' && <span key="b" className="btns"><button className="btn small" onClick={() => set(a, a.status === 'active' ? 'paused' : 'active')}>{a.status === 'active' ? 'Pause' : 'Start again'}</button><button className="btn small" onClick={() => set(a, 'stopped')}>Stop</button><button className="icon-btn" aria-label={`Edit bill for ${a.partyName}`} onClick={() => setF(a)}><Pencil /></button></span>] }))} /> : <Empty title="No automated bills" text="Good for customers who buy the same thing every week or month. The bill is made when you open Galla on or after that day." />}</section>
    {f && <AutoForm start={f} onClose={() => setF(null)} />}</Page>
}

/* ---------- WhatsApp marketing ---------- */
const TEMPLATES: [string, string, string][] = [
  ['offer', 'Offer', 'Hello {name}, we have a special offer at {shop} this week. Please visit us or reply here to order.'],
  ['new', 'New stock', 'Hello {name}, new stock has come to {shop}. Reply here and we will send you photos and prices.'],
  ['deepavali', 'Deepavali wishes', 'Dear {name}, {shop} wishes you and your family a happy and bright Deepavali.'],
  ['pongal', 'Pongal wishes', 'Dear {name}, {shop} wishes you and your family a happy Pongal.'],
  ['year', 'New Year wishes', 'Dear {name}, {shop} wishes you a happy New Year. Thank you for your support.'],
  ['thanks', 'Thank you', 'Dear {name}, thank you for buying from {shop}. We hope to see you again soon.'],
  ['miss', 'Come back', 'Hello {name}, we have not seen you for some time. {shop} has new items for you. Please visit us.'],
  ['due', 'Payment reminder', 'Hello {name}, this is a reminder from {shop}. Your balance is {balance}. Thank you.'],
]
export function Marketing() {
  const s = useStore(), d = derive(s), [t, setT] = useState('offer'), [text, setText] = useState(TEMPLATES[0][2]), [who, setWho] = useState<'all' | 'owe' | 'quiet'>('all'), [cat, setCat] = useState(''), [q, setQ] = useState(''), [sent, setSent] = useState<string[]>([])
  const last = new Map<string, string>(); for (const x of s.docs) if (x.type === 'sale' && !x.cancelled && x.date > (last.get(x.partyId) ?? '')) last.set(x.partyId, x.date)
  const cats = [...new Set(s.parties.map(p => p.category))].filter((c): c is string => !!c), old = addDays(today(), -60)
  const people = s.parties.filter(p => p.kind === 'customer' && !p.off && (!cat || p.category === cat) && p.name.toLowerCase().includes(q.toLowerCase()) && (who === 'all' || (who === 'owe' ? (d.balance.get(p.id) ?? 0) > 0 : (last.get(p.id) ?? '') < old))).sort((a, b) => a.name.localeCompare(b.name)), can = people.filter(p => p.phone.replace(/\D/g, '').length >= 10)
  const fill = (p: Party) => text.replaceAll('{name}', p.name).replaceAll('{shop}', s.business!.name).replaceAll('{balance}', money(Math.max(0, d.balance.get(p.id) ?? 0)))
  return <Page title="WhatsApp Marketing" sub="Send wishes and offers to your customers">
    <section className="card"><div className="grid"><Group label="Message"><Choice label="Message" value={t} options={TEMPLATES.map(([v, l]) => [v, l])} onChange={v => { setT(v); setText(TEMPLATES.find(x => x[0] === v)![2]); setSent([]) }} /></Group><Group label="Customers"><Choice label="Customers" value={who} options={[['all', 'All customers'], ['owe', 'Those who have to pay'], ['quiet', 'Did not buy for 60 days']]} onChange={setWho} /></Group>
      <Field label="Change the words if you like" hint="{name}, {shop} and {balance} are filled in for each person" wide><textarea rows={4} value={text} onChange={e => setText(e.target.value)} /></Field>{cats.length > 0 && <Group label="Category"><Choice label="Category" value={cat} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} /></Group>}</div></section>
    <SearchBox value={q} onChange={setQ} label="Find a customer" />
    <section className="card"><p className="sub">Press WhatsApp for one person, press send there, then come back for the next. {sent.length > 0 && `${sent.length} opened.`}{people.length > can.length && ` ${people.length - can.length} have no phone number.`}</p>{can.length ? <ul className="rows">{can.map(p => <li key={p.id}><span>{sent.includes(p.id) && <Check className="tick" aria-label="Opened" />}{p.name}<small>{p.phone}</small></span><a className="btn small" href={`sms:${p.phone}?body=${encodeURIComponent(fill(p))}`} onClick={() => setSent(x => [...new Set([...x, p.id])])}><MessageSquare />SMS</a><a className="btn small wa" target="_blank" rel="noreferrer" href={waLink(p.phone, fill(p))} onClick={() => setSent(x => [...new Set([...x, p.id])])}><MessageCircle />WhatsApp</a></li>)}</ul> : <Empty title="Nobody to send to" text="Add phone numbers to your customers first." />}</section></Page>
}

/* ---------- Things to do ---------- */
export interface Todo { id: string; kind: 'pay' | 'visit' | 'birthday' | 'low' | 'expiry' | 'topay'; text: string; about: string; href: string; wa?: string; late?: boolean; done?: () => void }
export function todos(s: State, on: string): Todo[] {
  const d = derive(s), b = s.business!, soon = addDays(on, 30), out: Todo[] = []
  for (const p of s.parties) {
    for (const v of p.visits ?? []) if (!v.done && v.date <= on) out.push({ id: v.id, kind: 'visit', text: v.title, about: `${p.name}, ${niceDate(v.date)}${v.time ? `, ${v.time}` : ''}`, href: `#/party/${p.id}`, late: v.date < on, done: () => act(x => { const q = x.parties.find(y => y.id === p.id)!; return saveParty(x, { ...q, visits: q.visits!.map(y => (y.id === v.id ? { ...y, done: true } : y)) }) }, 'Done') })
    if (p.dob && p.dob.slice(5) === on.slice(5)) out.push({ id: `b${p.id}`, kind: 'birthday', text: `Birthday of ${p.name}`, about: 'Today', href: `#/party/${p.id}`, wa: waLink(p.phone, `Dear ${p.name}, ${b.name} wishes you a very happy birthday.`) })
  }
  for (const x of s.docs) if ((x.type === 'sale' || x.type === 'purchase') && !x.cancelled && x.dueDate && x.dueDate <= on && (d.due.get(x.id) ?? 0) > 0) { const due = d.due.get(x.id)!, n = daysBetween(x.dueDate, on), sale = x.type === 'sale'; out.push({ id: x.id, kind: sale ? 'pay' : 'topay', text: `${sale ? 'Collect' : 'Pay'} ${money(due)} ${sale ? 'from' : 'to'} ${x.partyName}`, about: `${x.number}, ${n ? `${n} ${n === 1 ? 'day' : 'days'} late` : 'due today'}`, href: `#/doc/${x.id}`, late: n > 0, ...(sale ? { wa: waLink(x.partyPhone, remind(b, x.partyName, due)) } : {}) }) }
  for (const [k, v] of d.batches) if (v.qty > 0 && v.exp && v.exp <= soon) { const [id, no] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)], i = s.items.find(x => x.id === id); if (i) out.push({ id: k, kind: 'expiry', text: `${i.name}, batch ${no}`, about: `${qtyText(v.qty)} left, ${v.exp < on ? 'expired' : 'expires'} ${niceDate(v.exp)}`, href: `#/item/${id}`, late: v.exp < on }) }
  for (const i of s.items) if (i.kind === 'product' && !i.archived && (d.stock.get(i.id) ?? 0) <= i.lowStock) out.push({ id: i.id, kind: 'low', text: i.name, about: `${qtyText(d.stock.get(i.id) ?? 0)} left`, href: `#/item/${i.id}` })
  return out
}
const KIND: Record<Todo['kind'], string> = { visit: 'Appointments', birthday: 'Birthdays', pay: 'Payments to collect', topay: 'Payments to make', expiry: 'Expiry', low: 'Low stock' }
export function Reminders() {
  const s = useStore(), all = todos(s, today()), kinds = (Object.keys(KIND) as Todo['kind'][]).filter(k => all.some(t => t.kind === k)), [f, setF] = useState<Todo['kind'] | 'all'>('all')
  return <Page title="Reminders" sub="What needs you today">{kinds.length > 1 && <div className="chips"><button aria-pressed={f === 'all'} onClick={() => setF('all')}>All {all.length}</button>{kinds.map(k => <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>{KIND[k]} {all.filter(t => t.kind === k).length}</button>)}</div>}
    {all.length ? kinds.filter(k => f === 'all' || f === k).map(k => <section className="card" key={k}><h2>{KIND[k]}</h2><TodoRows list={all.filter(t => t.kind === k)} /></section>) : <section className="card"><Empty title="All done" text="Late payments, birthdays, appointments and low stock will show here." /></section>}</Page>
}
export function TodoRows({ list }: { list: Todo[] }) {
  const [n, setN] = useState(20)
  return <><ul className="rows">{list.slice(0, n).map(t => <li key={t.id} className="with-act"><a href={t.href}><span>{t.text}<small className={t.late ? 'out' : ''}>{t.about}</small></span></a>{t.wa && <a className="btn small wa" target="_blank" rel="noreferrer" href={t.wa} aria-label={`WhatsApp: ${t.text}`}><MessageCircle />WhatsApp</a>}{t.done && <button className="btn small" onClick={t.done}><Check />Done</button>}</li>)}</ul>{list.length > n && <button className="btn" onClick={() => setN(n + 50)}>Show more</button>}</>
}
