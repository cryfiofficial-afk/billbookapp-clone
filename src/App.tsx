import { Fragment, useEffect, useRef, useState } from 'react'
import { Ellipsis, HandCoins, House, Plus, Users } from 'lucide-react'
import { Stack } from './ui.tsx'
import { onConflict, useCloud } from './cloud.ts'
import { commit, getMeta, getState, onSaveError, staffMode, useStore } from './store.ts'
import { Toaster, toast, visited } from './ui.tsx'
import { MENU } from './menu.ts'
import type { DocType } from './domain/types.ts'
import { DOC } from './domain/types.ts'
import { runAutos } from './domain/ledger.ts'
import { today } from './domain/util.ts'
import { Home } from './screens/Home.tsx'
import { AllDeals, DocForm, DocList } from './screens/Docs.tsx'
import { DocView } from './screens/DocView.tsx'
import { Pos } from './screens/Pos.tsx'
import { Parties, PartyPage, TransporterPage } from './screens/Parties.tsx'
import { Godowns, ItemPage, Items } from './screens/Items.tsx'
import { CashBank, Expenses, Payments } from './screens/Money.tsx'
import { Reports } from './screens/Reports.tsx'
import { StaffList, StaffPage } from './screens/Staff.tsx'
import { Autos, Marketing, Reminders } from './screens/Grow.tsx'
import { OnlineStore, OrderPage, SharedBill, SharedLedger, SharedShop, UpiLink } from './screens/Share.tsx'
import { Calculator } from './screens/Calculator.tsx'
import { lockOn, onReturn } from './native.ts'
import { Grow, Lock, LockCover, More, Settings, Unlock, Welcome } from './screens/Settings.tsx'

// The five places at the bottom of a phone
const TABS = [['', 'Dashboard', House], ['parties', 'Parties', Users], ['items', 'Items', Stack], ['grow', 'For You', HandCoins], ['more', 'More', Ellipsis]] as const
const OWNER = ['reports', 'cash', 'expenses', 'staff', 'settings', 'autos'] // hidden in staff mode
const parse = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { path: p.split('/'), q: new URLSearchParams(q), key: location.hash } }

/** Shows nothing. Kept apart from App, so the sync every few seconds does not redraw the whole screen. */
function AutoBills({ at }: { at: string }) {
  const s = useStore()
  // Repeating bills are made on opening, after the newest records have arrived from the other devices.
  const { phase } = useCloud(), ready = !getMeta() || phase !== 'busy', said = useRef('')
  useEffect(() => {
    if (!ready || !s.business || !s.autos.length) return
    try { const r = runAutos(getState(), today()); if (r.state !== getState()) commit(r.state); if (r.failed.length && said.current !== r.failed.join()) { said.current = r.failed.join(); toast(`An automated bill could not be made. ${r.failed[0]}`, true) } else if (r.made.length) toast(`${r.made.length} automated ${r.made.length === 1 ? 'bill was' : 'bills were'} made`) } catch (e) { toast(`An automated bill could not be made. ${(e as Error).message}`, true) }
  }, [ready, s.autos, at])
  return null
}

export function App() {
  const s = useStore()
  const [r, setR] = useState(parse), [locked, setLocked] = useState(lockOn), [cover, setCover] = useState(false)
  useEffect(() => {
    visited()
    const f = () => { visited(); setR(parse()); window.scrollTo(0, 0) }
    addEventListener('hashchange', f)
    onSaveError(m => toast(m, true))
    onConflict(n => toast(`${n.slice(0, 3).join(', ')} also changed on another device. That version was kept, so check it.`, true))
    return () => removeEventListener('hashchange', f)
  }, [])
  // Away for more than a minute: ask again, on top of the screen, so a half-made bill stays as it was.
  useEffect(() => onReturn(() => { if (lockOn()) setCover(true) }), [])
  const code = r.path[1] ?? ''
  if (r.path[0] === 'bill') return <><SharedBill key={code} code={code} /><Toaster /></>
  if (r.path[0] === 'ledger') return <><SharedLedger key={code} code={code} /><Toaster /></>
  if (r.path[0] === 'shop') return <><SharedShop key={code} code={code} /><Toaster /></>
  if (locked) return <><Lock onOpen={() => setLocked(false)} /><Toaster /></>
  if (!s.business) return <><Welcome /><Toaster /></>

  const [a, b = '', c = ''] = r.path, staff = staffMode()
  const type = (b in DOC ? b : 'sale') as DocType
  const doc = a === 'doc' || a === 'edit' ? s.docs.find(d => d.id === b) : undefined
  const party = a === 'party' ? s.parties.find(p => p.id === b) : undefined
  const item = a === 'item' ? s.items.find(i => i.id === b) : undefined, person = a === 'staff' ? s.staff.find(p => p.id === b) : undefined
  const screen =
    staff && OWNER.includes(a) ? <Unlock />
    : a === 'docs' && b === 'all' ? <AllDeals key={c} start={c} /> : a === 'calculator' ? <Calculator /> : a === 'help' ? <Settings page="help" />
    : a === 'docs' ? <DocList key={type} type={type} />
    : a === 'new' ? <DocForm key={r.key} type={type} from={r.q.get('from') ?? ''} party={r.q.get('party') ?? ''} />
    : a === 'edit' && doc && !doc.cancelled ? <DocForm key={r.key} type={doc.type} edit={doc} />
    : a === 'doc' && doc ? <DocView key={doc.id} doc={doc} print={r.q.has('print')} />
    : a === 'pos' ? <Pos />
    : a === 'parties' ? <Parties key={b} show={b} />
    : party?.kind === 'transporter' ? <TransporterPage key={party.id} party={party} /> : party ? <PartyPage key={party.id} party={party} />
    : a === 'items' ? <Items key={b} show={b} />
    : item ? <ItemPage key={item.id} item={item} /> : a === 'godowns' ? <Godowns />
    : a === 'payments' ? <Payments key={r.key} dir={b === 'out' ? 'out' : 'in'} open={c === 'new'} />
    : a === 'cash' ? <CashBank /> : a === 'expenses' ? <Expenses key={b} open={b === 'new'} />
    : person ? <StaffPage key={person.id} staff={person} /> : a === 'staff' ? <StaffList />
    : a === 'autos' ? <Autos /> : a === 'marketing' ? <Marketing /> : a === 'reminders' ? <Reminders />
    : a === 'store' ? <OnlineStore /> : a === 'order' ? <OrderPage key={b} code={b} />
    : a === 'reports' ? <Reports key={r.key} id={b} party={r.q.get('party') ?? ''} />
    : a === 'settings' ? <Settings key={b + c} page={b} part={c} /> : a === 'upi' ? <UpiLink /> : a === 'more' ? <More /> : a === 'grow' ? <Grow /> : <Home />
  const kind = doc?.type ?? type
  const here = b === 'all' ? '' : ['docs', 'new', 'edit', 'doc'].includes(a) ? `docs/${kind}` : party?.kind === 'transporter' || b === 'transporter' ? 'parties/transporter' : a === 'party' ? 'parties' : a === 'item' ? 'items' : a === 'payments' ? `payments/${b}` : a
  return <div className="app">
    <nav className="nav" aria-label="Main">
      <a className="brand" href="#/"><img src="/icon.svg" alt="" /><span>{s.business.name}</span></a>
      <a className="counter" href="#/new/sale"><Plus aria-hidden /><span>Create Sales Invoice</span></a>
      {MENU.map(([group, items]) => { const list = items.filter(x => !staff || x[4]); return list.length > 0 && <Fragment key={group}>{group && <h2>{group}</h2>}{list.map(([h, l, I]) => <a key={h} href={`#/${h}`} aria-current={here === h ? 'page' : undefined}><I aria-hidden /><span>{l}</span></a>)}</Fragment> })}
    </nav>
    {!b && TABS.some(t => t[0] === a) && <nav className="tabbar" aria-label="Places">{TABS.map(([h, l, I]) => <a key={h} href={`#/${h}`} aria-current={a === h ? 'page' : undefined}><I aria-hidden />{l}</a>)}</nav>}
    <main>{screen}</main><AutoBills at={r.key} /><Toaster />{cover && <LockCover onOpen={() => setCover(false)} />}
  </div>
}
