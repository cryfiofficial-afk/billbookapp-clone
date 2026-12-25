import { useEffect, useState } from 'react'
import { BarChart3, Home as HomeIcon, Package, ReceiptIndianRupee, ScanBarcode, Settings as Cog, ShoppingCart, Users, Wallet } from 'lucide-react'
import { onConflict } from './cloud.ts'
import { onSaveError, useStore } from './store.ts'
import { Toaster, toast } from './ui.tsx'
import type { DocType } from './domain/types.ts'
import { DOC } from './domain/types.ts'
import { Home } from './screens/Home.tsx'
import { DocForm, DocList } from './screens/Docs.tsx'
import { DocView } from './screens/DocView.tsx'
import { Pos } from './screens/Pos.tsx'
import { Parties, PartyPage } from './screens/Parties.tsx'
import { Items } from './screens/Items.tsx'
import { Money } from './screens/Money.tsx'
import { Reports } from './screens/Reports.tsx'
import { Settings, Welcome } from './screens/Settings.tsx'

const NAV = [
  ['', 'Home', HomeIcon], ['docs/sale', 'Sales', ReceiptIndianRupee], ['docs/purchase', 'Purchases', ShoppingCart], ['parties', 'Parties', Users],
  ['items', 'Items', Package], ['money', 'Money', Wallet], ['reports', 'Reports', BarChart3], ['settings', 'Settings', Cog],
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
    : a === 'parties' ? <Parties />
    : party ? <PartyPage key={party.id} party={party} />
    : a === 'items' ? <Items />
    : a === 'money' ? <Money />
    : a === 'reports' ? <Reports key={b} id={b} />
    : a === 'settings' ? <Settings /> : <Home />
  const side = doc ? DOC[doc.type].side : DOC[type].side
  const here = ['docs', 'new', 'edit', 'doc'].includes(a) ? `docs/${side}` : a === 'party' ? 'parties' : a
  return <div className="app">
    <nav className="nav" aria-label="Main">
      <a className="brand" href="#/"><img src="/icon.svg" alt="" /><span>Galla<small>{s.business.name}</small></span></a>
      <a className="counter" href="#/pos"><ScanBarcode /><span>Counter sale</span></a>
      {NAV.map(([h, l, I]) => <a key={h} href={`#/${h}`} aria-current={here === h ? 'page' : undefined}><I aria-hidden /><span>{l}</span></a>)}
    </nav>
    <main>{screen}</main><Toaster />
  </div>
}
