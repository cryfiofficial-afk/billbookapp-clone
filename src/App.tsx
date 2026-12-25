import { Fragment, useEffect, useState } from 'react'
import { BarChart3, Home as HomeIcon, LayoutGrid, Package, Plus, ReceiptIndianRupee, Settings as Cog, ShoppingCart, Truck, Users, Wallet } from 'lucide-react'
import { onConflict } from './cloud.ts'
import { onSaveError, useStore } from './store.ts'
import { Toaster, toast } from './ui.tsx'
import type { DocType } from './domain/types.ts'
import { DOC } from './domain/types.ts'
import { Home } from './screens/Home.tsx'
import { DocForm, DocList } from './screens/Docs.tsx'
import { DocView } from './screens/DocView.tsx'
import { Pos } from './screens/Pos.tsx'
import { Parties, PartyPage, TransporterPage } from './screens/Parties.tsx'
import { Items } from './screens/Items.tsx'
import { Money } from './screens/Money.tsx'
import { Reports } from './screens/Reports.tsx'
import { More, Settings, Welcome } from './screens/Settings.tsx'

// Group, link, name, icon, and where it shows: both, only on a computer, or only on a phone
const NAV = [
  ['', '', 'Home', HomeIcon, 'both'],
  ['Sales', 'docs/sale', 'Bills', ReceiptIndianRupee, 'both'], ['Sales', 'parties', 'People', Users, 'both after'], ['Sales', 'parties/transporter', 'Transporters', Truck, 'wide'],
  ['Stock', 'items', 'Items and stock', Package, 'wide'], ['Stock', 'docs/purchase', 'Purchases', ShoppingCart, 'wide'],
  ['Accounts', 'money', 'Money', Wallet, 'wide'], ['Accounts', 'reports', 'Reports', BarChart3, 'wide'],
  ['Setup', 'settings', 'Settings', Cog, 'wide'], ['Setup', 'more', 'More', LayoutGrid, 'thin after'],
] as const
const parse = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { path: p.split('/'), q: new URLSearchParams(q), key: location.hash } }

export function App() {
  const s = useStore()
  const [r, setR] = useState(parse)
  useEffect(() => {
    const f = () => { setR(parse()); window.scrollTo(0, 0) }
    addEventListener('hashchange', f)
    onSaveError(m => toast(m, true))
    onConflict(n => toast(`${n.slice(0, 3).join(', ')} also changed on another device. That version was kept, so check it.`, true))
    return () => removeEventListener('hashchange', f)
  }, [])
  if (!s.business) return <><Welcome /><Toaster /></>

  const [a, b = ''] = r.path
  const type = (b in DOC ? b : 'sale') as DocType
  const doc = a === 'doc' || a === 'edit' ? s.docs.find(d => d.id === b) : undefined
  const party = a === 'party' ? s.parties.find(p => p.id === b) : undefined
  const screen =
    a === 'docs' ? <DocList key={type} type={type} />
    : a === 'new' ? <DocForm key={r.key} type={type} from={r.q.get('from') ?? ''} party={r.q.get('party') ?? ''} />
    : a === 'edit' && doc && !doc.cancelled ? <DocForm key={r.key} type={doc.type} edit={doc} />
    : a === 'doc' && doc ? <DocView key={doc.id} doc={doc} />
    : a === 'pos' ? <Pos />
    : a === 'parties' ? <Parties key={b} show={b} />
    : party?.kind === 'transporter' ? <TransporterPage key={party.id} party={party} /> : party ? <PartyPage key={party.id} party={party} />
    : a === 'items' ? <Items key={b} show={b} />
    : a === 'money' ? <Money key={b} open={b} />
    : a === 'reports' ? <Reports key={b} id={b} />
    : a === 'settings' ? <Settings /> : a === 'more' ? <More /> : <Home />
  const side = doc ? DOC[doc.type].side : DOC[type].side
  const here = ['docs', 'new', 'edit', 'doc'].includes(a) ? `docs/${side}` : party?.kind === 'transporter' || b === 'transporter' ? 'parties/transporter' : a === 'party' ? 'parties' : a
  return <div className="app">
    <nav className="nav" aria-label="Main">
      <a className="brand" href="#/"><img src="/icon.svg" alt="" /><span>{s.business.name}</span></a>
      <a className="counter" href="#/new/sale"><Plus aria-hidden /><span>New bill</span></a>
      {NAV.map(([group, h, l, I, on], i) => <Fragment key={h}>{group && group !== NAV[i - 1][0] && <h2>{group}</h2>}<a className={on} href={`#/${h}`} aria-current={here === h ? 'page' : undefined}><I aria-hidden /><span>{l}</span></a></Fragment>)}
    </nav>
    <main>{screen}</main><Toaster />
  </div>
}
