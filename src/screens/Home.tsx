import { Plus } from 'lucide-react'
import { useStore } from '../store.ts'
import { Badge, Empty, Page } from '../ui.tsx'
import { DOC } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { derive, statusOf } from '../domain/ledger.ts'
import { stockValue } from '../domain/reports.ts'
import { money, monthName, niceDate, qtyText, today } from '../domain/util.ts'

const short = (p: number) => { const r = p / 100, [d, u] = r >= 1e7 ? [1e7, ' Cr'] : r >= 1e5 ? [1e5, ' L'] : r >= 1e3 ? [1e3, 'K'] : [1, '']; return `₹${Number((r / d).toFixed(1))}${u}` }

export function Home() {
  const s = useStore(), d = derive(s), now = today()
  const bal = [...d.balance.values()]
  const collect = bal.reduce((a, v) => a + Math.max(0, v), 0), pay = -bal.reduce((a, v) => a + Math.min(0, v), 0)
  const [y, m] = now.split('-').map(Number)
  const months = Array.from({ length: 6 }, (_, i) => { const t = new Date(y, m - 6 + i, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}` })
  const live = s.docs.filter(x => !x.cancelled && (x.type === 'sale' || x.type === 'saleReturn'))
  const totals = months.map(k => live.reduce((a, x) => a + (x.date.startsWith(k) ? (x.type === 'sale' ? 1 : -1) * calc(x).total : 0), 0))
  const max = Math.max(...totals, 1)
  const todaySales = live.reduce((a, x) => a + (x.date === now ? (x.type === 'sale' ? 1 : -1) * calc(x).total : 0), 0)
  const overdue = s.docs.filter(x => x.type === 'sale' && statusOf(s, x, now) === 'Overdue')
  const low = s.items.filter(i => i.kind === 'product' && !i.archived && (d.stock.get(i.id) ?? 0) <= i.lowStock)
  const recent = s.docs.filter(x => DOC[x.type].pay).reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)
  return <Page title="Home" actions={<><a className="btn" href="#/new/purchase">Add purchase</a><a className="btn primary" href="#/new/sale"><Plus />New invoice</a></>}>
    <section className="figures" aria-label="Key figures">
      <a href="#/parties"><span>To collect</span><b className="in">{money(collect)}</b></a>
      <a href="#/parties"><span>To pay</span><b className="out">{money(pay)}</b></a>
      <a href="#/money"><span>Cash and bank</span><b>{money(d.cash + d.bank)}</b></a>
      <a href="#/reports/stock"><span>Stock value</span><b>{money(stockValue(s))}</b></a>
    </section>
    <div className="split">
      <section className="card">
        <h2>Sales, last 6 months</h2>
        <p className="sub">{todaySales ? `${money(todaySales)} billed today` : 'Nothing billed today yet'}. Includes GST, less returns.</p>
        <div className="bars" role="img" aria-label={months.map((k, i) => `${monthName(k)} ${money(totals[i])}`).join(', ')}>
          {months.map((k, i) => <div key={k} className="bar" tabIndex={0}><span className="tip">{monthName(k)} {k.slice(0, 4)}<b>{money(totals[i])}</b></span>
            <em>{totals[i] ? short(totals[i]) : ''}</em>
            <i style={{ height: `${Math.max(0, totals[i]) / max * 100}%` }} /><span>{monthName(k)}</span></div>)}
        </div>
      </section>
      <section className="card">
        <h2>Needs attention</h2>
        {!overdue.length && !low.length && <p className="sub">No overdue invoices, and stock is above your alert levels.</p>}
        <ul className="rows">
          {overdue.slice(0, 4).map(x => <li key={x.id}><a href={`#/doc/${x.id}`}><span>{x.partyName}<small>{x.number}, due {niceDate(x.dueDate)}</small></span><b className="out">{money(d.due.get(x.id)!)}</b></a></li>)}
          {low.slice(0, 4).map(i => <li key={i.id}><a href="#/items"><span>{i.name}<small>Low stock, alert at {i.lowStock}</small></span><b>{qtyText(d.stock.get(i.id) ?? 0)} {i.unit}</b></a></li>)}
        </ul>
        {overdue.length > 4 && <a className="link" href="#/reports/outstanding">See all {overdue.length} overdue invoices</a>}
      </section>
    </div>
    <section className="card">
      <h2>Recent bills</h2>
      {recent.length ? <ul className="rows">{recent.map(x => <li key={x.id}><a href={`#/doc/${x.id}`}><span>{x.partyName}<small>{DOC[x.type].label} {x.number}, {niceDate(x.date)}</small></span><Badge s={statusOf(s, x, now)} /><b>{money(calc(x).total)}</b></a></li>)}</ul>
        : <Empty title="No bills yet" text="Make your first invoice. You can add the customer and items as you go."><a className="btn primary" href="#/new/sale">New invoice</a></Empty>}
    </section>
  </Page>
}
