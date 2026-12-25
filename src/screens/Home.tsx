import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, FilePlus2, MessageCircle, Package, ShoppingCart, Zap } from 'lucide-react'
import { useStore } from '../store.ts'
import { Badge, Empty, Page, Seg } from '../ui.tsx'
import { DOC, unitWord } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { derive, statusOf } from '../domain/ledger.ts'
import { addDays, isoDate, money, monthName, niceDate, qtyText, today } from '../domain/util.ts'
import { remind, waLink } from './Parties.tsx'

const short = (p: number) => { const r = p / 100, [d, u] = r >= 1e7 ? [1e7, ' Cr'] : r >= 1e5 ? [1e5, ' L'] : r >= 1e3 ? [1e3, 'K'] : [1, '']; return `₹${Number((r / d).toFixed(1))}${u}` }
const TILES = [
  ['new/sale', 'Make a bill', FilePlus2], ['pos', 'Quick cash sale', Zap], ['money/in', 'Money received', ArrowDownToLine],
  ['money/out', 'Money paid', ArrowUpFromLine], ['new/purchase', 'Goods bought', ShoppingCart], ['items', 'Check stock', Package],
] as const
const RANGES: ['1' | '7' | '30' | '90' | '365', string][] = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']]

export function Home() {
  const s = useStore(), d = derive(s), now = today(), [span, setSpan] = useState<(typeof RANGES)[number][0]>('30')
  const bal = [...d.balance.values()]
  const collect = bal.reduce((a, v) => a + Math.max(0, v), 0), pay = -bal.reduce((a, v) => a + Math.min(0, v), 0)
  const days = Number(span), from = addDays(now, 1 - days), inRange = (x: { date: string }) => x.date >= from && x.date <= now
  const sales = s.docs.filter(x => !x.cancelled && (x.type === 'sale' || x.type === 'saleReturn') && inRange(x)).map(x => ({ date: x.date, bill: x.type === 'sale', amt: (x.type === 'sale' ? 1 : -1) * calc(x).total }))
  const sold = sales.reduce((a, x) => a + x.amt, 0), bills = sales.filter(x => x.bill).length
  // Money from customers, less refunds given to them
  const kind = new Map(s.parties.map(p => [p.id, p.kind]))
  const got = s.payments.filter(p => inRange(p) && (!p.partyId || kind.get(p.partyId) === 'customer')).reduce((a, p) => a + (p.dir === 'in' ? p.amount : -p.amount), 0)
  // One bar per day up to a month, per week for 90 days, per month for a year
  const step = days <= 30 ? 1 : 7
  const bars = days === 365
    ? Array.from({ length: 12 }, (_, i) => { const [y, m] = now.split('-').map(Number), k = isoDate(new Date(y, m - 12 + i, 1)).slice(0, 7); return { name: `${monthName(k)} ${k.slice(0, 4)}`, tick: monthName(k), v: sales.reduce((a, x) => a + (x.date.startsWith(k) ? x.amt : 0), 0) } })
    : Array.from({ length: Math.ceil(days / step) }, (_, i, n = Math.ceil(days / step)) => { const end = addDays(now, -(n - 1 - i) * step), start = addDays(end, 1 - step), show = days === 7 || (n - 1 - i) % (days === 30 ? 7 : 4) === 0
      return { name: step === 1 ? niceDate(end) : `${niceDate(start)} to ${niceDate(end)}`, tick: show ? niceDate(end).slice(0, -5) : '', v: sales.reduce((a, x) => a + (x.date >= start && x.date <= end ? x.amt : 0), 0) } })
  const max = Math.max(...bars.map(x => x.v), 1)
  const overdue = s.docs.filter(x => x.type === 'sale' && statusOf(s, x, now) === 'Overdue').sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const low = s.items.filter(i => i.kind === 'product' && !i.archived && (d.stock.get(i.id) ?? 0) <= i.lowStock)
  const recent = s.docs.filter(x => DOC[x.type].pay).reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
  return <Page title="Home" sub={`Your shop on ${niceDate(now)}`}>
    <nav className="tasks" aria-label="What do you want to do?">{TILES.map(([h, l, I]) => <a key={h} href={`#/${h}`}><I aria-hidden />{l}</a>)}</nav>
    <div className="home-seg"><Seg label="Show" value={span} options={RANGES} onChange={setSpan} /></div>
    <section className="figures" aria-label="Your money">
      <a href="#/docs/sale"><span>Sales (with GST)</span><b>{money(sold)}</b><small>{bills} {bills === 1 ? 'bill' : 'bills'}</small></a>
      <a href="#/money"><span>Money received</span><b className="in">{money(got)}</b><small>from customers</small></a>
      <a href="#/parties/owe"><span>You will get</span><b className="in">{money(collect)}</b><small>from customers</small></a>
      <a href="#/parties/pay"><span>You have to pay</span><b className="out">{money(pay)}</b><small>to suppliers</small></a>
      <a href="#/money"><span>Cash in hand</span><b>{money(d.cash)}</b><small>in the shop now</small></a>
      <a href="#/money"><span>Money in bank</span><b>{money(d.bank)}</b><small>in the bank now</small></a>
    </section>
    {days > 1 && <section className="card"><h2>Sales over time</h2>
      {bars.some(x => x.v) ? <><div className="bars" role="img" aria-label={bars.filter(x => x.v).map(x => `${x.name} ${money(x.v)}`).join(', ')}>
        {bars.map(x => <div key={x.name} className="bar" tabIndex={0}><span className="tip">{x.name}<b>{money(x.v)}</b></span>{bars.length <= 13 && x.v > 0 && <em>{short(x.v)}</em>}<i style={{ height: `${Math.max(0, x.v) / max * 100}%` }} /></div>)}</div>
        <div className="axis" aria-hidden>{bars.map(x => <span key={x.name}>{x.tick}</span>)}</div></> : <Empty title="" text="No sales in this time." />}</section>}
      {overdue.length > 0 && <><h2 className="label">Late payments</h2><section className="card">
        <ul className="rows">{overdue.slice(0, 4).map(x => { const due = d.due.get(x.id)!; return <li key={x.id} className="with-act"><a href={`#/doc/${x.id}`}><span>{x.partyName}<small>Should have paid by {niceDate(x.dueDate)}</small></span><b className="out">{money(due)}</b></a><a className="btn small wa" target="_blank" rel="noreferrer" href={waLink(x.partyPhone, remind(s.business!, x.partyName, due))} aria-label={`Remind ${x.partyName} on WhatsApp`}><MessageCircle />Remind</a></li> })}</ul>
        {overdue.length > 4 && <a className="btn" href="#/reports/outstanding">See all {overdue.length}</a>}</section></>}
      {low.length > 0 && <><h2 className="label">Stock is getting low</h2><section className="card">
        <ul className="rows">{low.slice(0, 4).map(i => <li key={i.id}><a href="#/items/low"><span>{i.name}</span><b className="out">{qtyText(d.stock.get(i.id) ?? 0)} {unitWord(i.unit)} left</b></a></li>)}</ul>
        {low.length > 4 && <a className="btn" href="#/items/low">See all {low.length}</a>}</section></>}
    <h2 className="label">Latest bills</h2>
    <section className="card">
      {recent.length ? <><ul className="rows">{recent.map(x => <li key={x.id}><a href={`#/doc/${x.id}`}><span>{x.partyName}<small>{DOC[x.type].simple}, {niceDate(x.date)}</small></span><span className="bal"><b>{money(calc(x).total)}</b><Badge s={statusOf(s, x, now)} /></span></a></li>)}</ul><a className="btn" href="#/docs/sale">See all bills</a></>
        : <Empty title="No bills yet" text="Press “Make a bill” to start. You can add the customer and items as you go." />}
    </section>
  </Page>
}
