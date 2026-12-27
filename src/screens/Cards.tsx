import { useState } from 'react'
import type { ReactNode } from 'react'
import { CalendarClock, ClipboardList, FileMinus2, FileOutput, FilePlus2, FileText, MessageCircle, Plus, ReceiptIndianRupee, Share2, ShoppingCart, Truck, Undo2, Wallet, Zap } from 'lucide-react'
import { staffMode, useStore } from '../store.ts'
import { Badge, Modal } from '../ui.tsx'
import { DOC, titled } from '../domain/types.ts'
import type { Business, Doc, Expense, Payment, State } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { derive, statusOf } from '../domain/ledger.ts'
import { money, niceDate, today } from '../domain/util.ts'
import { PaymentForm, Receipt } from './Money.tsx'
import { shareBill } from './Share.tsx'

const hue = (n: string) => [...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7) % 7
export const Letter = ({ name, picture, round, tint }: { name: string; picture?: string; round?: boolean; tint?: boolean }) => picture ? <img className="letter" src={picture} alt="" /> : <i className={`letter${round ? ' round' : ''}${tint ? ` t${hue(name)}` : ''}`} aria-hidden>{(name.trim()[0] ?? '?').toUpperCase()}</i>

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
export const dueText = (due: string, now: string) => { const n = days(now, due), d = (x: number) => `${x} ${x === 1 ? 'day' : 'days'}`; return n > 0 ? `${d(n)} to due` : n < 0 ? `${d(-n)} overdue` : 'Due today' }
const dueSoon = (due: string, now: string) => days(now, due) <= 1
/** Asks for the money of one bill. The link opens the bill, with a UPI pay button. */
export const askPay = (d: Doc, b: Business, due: number) => shareBill(d, b, due, `Hello ${d.partyName}, ${money(due)} is due to ${b.name} for ${DOC[d.type].simple.toLowerCase()} ${d.number}, ${niceDate(d.date)}.${b.upi ? ` You can pay by UPI to ${b.upi}.` : ''} Thank you.`)

export function DocCard({ d, party = true }: { d: Doc; party?: boolean }) {
  const s = useStore(), now = today(), left = derive(s).due.get(d.id) ?? 0, k = DOC[d.type], [pay, setPay] = useState(false), open = !d.cancelled && !!k.pay && left > 0, no = `${titled(d.type)} #${d.number}`
  const when = <small>{niceDate(d.date)}{open && d.dueDate && <em className={dueSoon(d.dueDate, now) ? 'out' : ''}> - {dueText(d.dueDate, now)}</em>}</small>, sum = <b className="amt">{money(calc(d).total)}</b>, tag = <Badge s={statusOf(s, d, now)} />
  return <li className={d.cancelled ? 'deal off' : 'deal'}><a className="stack" href={`#/doc/${d.id}`}><b className="two">{party ? d.partyName : no}</b><span className="row">{party ? <small className="no">{no}</small> : when}{sum}</span><span className="row">{party ? when : <small>{open && left < calc(d).total ? `${money(left)} left` : ''}</small>}{tag}</span>{party && open && left < calc(d).total && <small>{money(left)} left to pay</small>}</a>
    {open && <div className="deal-acts"><button type="button" onClick={() => setPay(true)}><RupeeDown />Record Manually</button>{k.pay === 'in' && d.partyId && <button type="button" className="wa" onClick={() => void askPay(d, s.business!, left)}><MessageCircle aria-hidden />Share Payment Link</button>}</div>}
    {pay && k.pay && <PaymentForm dir={k.pay} partyId={d.partyId} docId={d.id} onClose={() => setPay(false)} />}</li>
}
/** One payment number, which may cover several bills. */
export function PayCard({ list, party = true }: { list: Payment[]; party?: boolean }) {
  const [open, set] = useState(false), p = list[0], no = `${p.dir === 'in' ? 'Received Payment' : 'Paid Payment'} #${p.number}`
  const when = <small>{niceDate(p.date)}</small>, sum = <b className="amt">{money(list.reduce((a, x) => a + x.amount, 0))}</b>
  return <li className="deal"><button type="button" className="row-btn stack" onClick={() => set(true)}><b className="two">{party ? p.partyName : no}</b><span className="row">{party ? <small className="no">{no}</small> : when}{sum}</span><span className="row">{party ? when : <small />}<small>{p.mode}</small></span></button>
    <div className="deal-acts end"><button type="button" onClick={() => set(true)}><Share2 aria-hidden />Send Receipt</button></div>{open && <Receipt list={list} onClose={() => set(false)} />}</li>
}
export const ExpenseCard = ({ e }: { e: Expense }) => <li className="deal"><a className="stack" href="#/expenses"><b className="two">{e.category}</b><span className="row"><small className="no">Expense{e.number && ` #${e.number}`}</small><b className="amt">{money(e.amount)}</b></span><small>{niceDate(e.date)}</small></a></li>
/** Payments of one number together, in the order they were made. */
export const byNumber = (list: Payment[]) => { const m = new Map<string, Payment[]>(); for (const p of list) m.set(p.number, [...(m.get(p.number) ?? []), p]); return [...m.values()] }
export const Deals = ({ list, children }: { list: Doc[]; children?: ReactNode }) => { const [n, set] = useState(40); return <><ul className="deals">{list.slice(0, n).map(d => <DocCard key={d.id} d={d} />)}{children}</ul>{list.length > n && <button type="button" className="btn" onClick={() => set(n + 60)}>Show more</button>}</> }

/** Every bill, payment and expense as cards, newest first. `kind` keeps only one sort. */
export function allDeals(s: State, kind = '', expenses = true) {
  const docs = s.docs.filter(x => (kind === 'cancelled' ? x.cancelled : kind ? x.type === kind : true)).map(x => ({ date: x.date, text: `${x.partyName} ${x.number}`, el: <DocCard key={x.id} d={x} /> }))
  const pays = kind && kind !== 'in' && kind !== 'out' ? [] : byNumber(s.payments.filter(p => (kind ? p.dir === kind : !p.docId || s.docs.find(x => x.id === p.docId)?.date !== p.date))).map(l => ({ date: l[0].date, text: `${l[0].partyName} ${l[0].number}`, el: <PayCard key={l[0].number} list={l} /> }))
  const costs = expenses && (!kind || kind === 'expense') ? s.expenses.map(e => ({ date: e.date, text: `${e.category} ${e.number ?? ''}`, el: <ExpenseCard key={e.id} e={e} /> })) : []
  return [...docs, ...pays, ...costs].reverse().sort((a, b) => b.date.localeCompare(a.date))
}
/** Rupee with an arrow: money coming in, or going out. */
const rupee = (d: string) => () => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={`M2.500 5h10M2.500 9.500h10M3 14h2.200a4.600 4.600 0 0 0 0-9M3 14l6 6${d}`} /></svg>
export const RupeeDown = rupee('M18.500 5v10M15 11.500l3.500 3.500 3.500-3.500'), RupeeUp = rupee('M18.500 15V5M15 8.500 18.500 5 22 8.500')

const NEW = [
  ['Sales Transactions', 'green', [['new/sale', 'Bill / Invoice', ReceiptIndianRupee], ['payments/in/new', 'Received Payment', RupeeDown], ['new/saleReturn', 'Sales Return', Undo2], ['new/creditNote', 'Credit Note', FileMinus2], ['new/quote', 'Quotation /Estimate', FileText], ['new/challan', 'Delivery Challan', Truck], ['new/proforma', 'Proforma Invoice', FileOutput], ['autos', 'Automated Bill', CalendarClock], ['pos', 'Counter', Zap]]],
  ['Purchase Transactions', 'blue', [['new/purchase', 'Purchase', ShoppingCart], ['payments/out/new', 'Payment Out', RupeeUp], ['new/purchaseReturn', 'Purchase Return', Undo2], ['new/debitNote', 'Debit Note', FilePlus2], ['new/po', 'Purchase Order', ClipboardList], ['expenses/new', 'Expense', Wallet]]],
] as const
/** The round plus button: every kind of paper, in one place. */
export function QuickAdd({ party = '' }: { party?: string }) {
  const [open, set] = useState(false), staff = !!staffMode()
  return <><button type="button" className="btn plus" aria-label="Create something else" aria-haspopup="dialog" onClick={() => set(true)}><Plus /></button>
    {open && <Modal light look="quick" title="Sales Transactions" onClose={() => set(false)}>{NEW.map(([g, tone, list], n) => <section key={g} className={tone}>{n > 0 && <h2>{g}</h2>}<nav aria-label={g}>{list.filter(x => !staff || !/^(expenses|autos)/.test(x[0])).map(([h, l, I]) => <a key={h} className={h === 'pos' ? 'gold' : h === 'expenses/new' ? 'red' : ''} href={`#/${h}${party && h.startsWith('new/') ? `?party=${party}` : ''}`} onClick={() => set(false)}><i><I aria-hidden /></i>{l}</a>)}</nav></section>)}</Modal>}</>
}
