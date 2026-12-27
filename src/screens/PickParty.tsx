import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, CirclePlus, Contact, Search, UserRound } from 'lucide-react'
import { useStore } from '../store.ts'
import { Empty, Modal, Tabs, toast } from '../ui.tsx'
import type { Party, State } from '../domain/types.ts'
import { derive } from '../domain/ledger.ts'
import { cmp, money } from '../domain/util.ts'
import { canContact, pickContact } from '../native.ts'
import { PartyForm } from './Parties.tsx'

/** The party whose bill or payment was last. Newest dealings come first in lists. */
const lasts = new WeakMap<State, Map<string, string>>()
export function lastDeal(s: State) {
  let m = lasts.get(s)
  if (!m) {
    lasts.set(s, (m = new Map()))
    for (const list of [s.docs, s.payments]) for (const d of list) if (d.partyId && d.date > (m.get(d.partyId) ?? '')) m.set(d.partyId, d.date)
  }
  const at = m
  return (p: Party) => at.get(p.id) ?? ''
}
/** Choose a party from a full list. `cash` adds Cash Sale, for a buyer who needs no name. */
export function PickParty({ kind, cash, onPick, onClose }: { kind: 'customer' | 'supplier'; cash?: boolean; onPick: (p?: Party) => void; onClose: () => void }) {
  const s = useStore(), bal = derive(s).balance, last = lastDeal(s), [q, setQ] = useState(''), [tab, setTab] = useState<'all' | 'phone'>('all'), [add, setAdd] = useState<{ name: string; phone: string } | null>(null), k = q.trim().toLowerCase()
  const list = s.parties.filter(p => p.kind !== 'transporter' && !p.off && `${p.name} ${p.phone}`.toLowerCase().includes(k)).sort((a, b) => Number(b.kind === kind) - Number(a.kind === kind) || cmp(last(b), last(a)) || a.name.localeCompare(b.name))
  const choose = (p?: Party) => { onPick(p); onClose() }
  const contact = () => pickContact().then(c => { if (!c.name && !c.phone) return; const tail = c.phone.replace(/\D/g, '').slice(-10), had = tail.length === 10 && s.parties.find(p => p.phone.replace(/\D/g, '').slice(-10) === tail); if (had) choose(had); else setAdd({ name: c.name, phone: tail || c.phone }) }, e => toast((e as Error).message, true))
  return <Modal light look="picksheet" title="Select Party" onClose={onClose}>
    <label className="bigsearch"><Search aria-hidden /><input autoComplete="off" aria-label="Search by Party Name" placeholder="Search by Party Name" value={q} onChange={e => { setQ(e.target.value); setTab('all') }} /></label>
    {canContact() && <Tabs value={tab} onChange={setTab} options={[['all', 'All Parties'], ['phone', 'Contacts']]} />}
    {tab === 'phone' ? <Empty title="Add from your phone contacts" text="Your contact list opens. Only the name you tap is added."><button type="button" className="btn primary" onClick={() => void contact()}><Contact aria-hidden />Open contacts</button></Empty>
      : <ul className="people">{cash && 'cash sale'.includes(k) && <li><button type="button" onClick={() => choose()}><span><b>Cash Sale</b><small>No name needed. Paid in full now</small></span></button></li>}
        {list.slice(0, 150).map(p => { const v = bal.get(p.id) ?? 0; return <li key={p.id}><button type="button" onClick={() => choose(p)}><span><b className="two">{p.name}</b><small>{[p.phone, p.kind === 'customer' ? 'Customer' : 'Supplier'].filter(Boolean).join(' • ')}</small></span><em>{money(Math.abs(v))}{v < 0 ? <ArrowUp className="out" aria-label="to pay" /> : <ArrowDown className="in" aria-label="to collect" />}</em></button></li> })}</ul>}
    {tab === 'all' && !list.length && k && <Empty title="Nobody found" text="Try a shorter name, or press Create Party." />}
    <div className="float"><button type="button" className="btn primary" onClick={() => setAdd({ name: q.trim(), phone: '' })}><CirclePlus aria-hidden />Create Party</button></div>
    {add && <PartyForm kind={kind} name={add.name} phone={add.phone} onClose={() => setAdd(null)} onSaved={(_, p) => choose(p)} />}</Modal>
}
/** The box on a form that opens the list. */
export function PartyBox({ name, about, kind, cash, locked, onPick }: { name: string; about?: string; kind: 'customer' | 'supplier'; cash?: boolean; locked?: boolean; onPick: (p?: Party) => void }) {
  const [open, set] = useState(false)
  return <><button type="button" className="who-box" aria-haspopup="dialog" aria-label={name ? `Party: ${name}` : 'Search or create party'} disabled={locked} onClick={() => set(true)}><UserRound aria-hidden /><span className={name ? '' : 'none'}>{name || 'Search/Create Party'}{about && <small>{about}</small>}</span>{!locked && <ChevronDown aria-hidden />}</button>
    {open && <PickParty kind={kind} cash={cash} onPick={onPick} onClose={() => set(false)} />}</>
}
