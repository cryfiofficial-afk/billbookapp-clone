import { useState } from 'react'
import { MessageCircle, Pencil, Plus } from 'lucide-react'
import { useStore } from '../store.ts'
import { Empty, Field, Modal, NumInput, Page, SearchBox, Seg, act, go } from '../ui.tsx'
import type { Party } from '../domain/types.ts'
import { deleteParty, derive, partyLedger, saveParty } from '../domain/ledger.ts'
import { STATES, money, niceDate, num, uid, validGstin } from '../domain/util.ts'
import { PaymentForm } from './Money.tsx'

export const waLink = (phone: string, text: string) => { const p = phone.replace(/\D/g, ''); return `https://wa.me/${p.length === 10 ? '91' + p : p}?text=${encodeURIComponent(text)}` }

export function PartyForm({ party, kind = 'customer', name = '', onClose, onSaved }: { party?: Party; kind?: Party['kind']; name?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const s = useStore()
  const [p, set] = useState<Party>(party ?? { id: uid(), name, kind, phone: '', gstin: '', address: '', state: s.business!.state, opening: 0 })
  const [owes, setOwes] = useState(p.opening ? p.opening > 0 : p.kind === 'customer')
  const up = (x: Partial<Party>) => set({ ...p, ...x })
  const bad = !!p.gstin && !validGstin(p.gstin)
  return <Modal title={party ? 'Edit party' : p.kind === 'customer' ? 'New customer' : 'New supplier'} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); if (bad) return; const v = { ...p, opening: Math.abs(p.opening) * (owes ? 1 : -1) }; if (act(x => saveParty(x, v), 'Party saved')) { onSaved?.(p.id); onClose() } }}>
      <div className="grid">
        <Field label="Type" wide><Seg label="Type" value={p.kind} options={[['customer', 'Customer'], ['supplier', 'Supplier']]} onChange={v => { up({ kind: v }); if (!p.opening) setOwes(v === 'customer') }} /></Field>
        <Field label="Name" wide><input required autoFocus value={p.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Phone"><input type="tel" value={p.phone} onChange={e => up({ phone: e.target.value })} /></Field>
        <Field label="GSTIN" error={bad && p.gstin.length >= 15 ? 'This GSTIN is not valid. Check each character.' : bad ? 'A GSTIN has 15 characters.' : undefined}><input maxLength={15} value={p.gstin} onChange={e => { const g = e.target.value.toUpperCase().trim(); up({ gstin: g, ...(validGstin(g) ? { state: g.slice(0, 2) } : {}) }) }} /></Field>
        <Field label="State" hint="Decides CGST and SGST, or IGST" wide><StateSelect value={p.state} onChange={v => up({ state: v })} /></Field>
        <Field label="Address" wide><textarea rows={2} value={p.address} onChange={e => up({ address: e.target.value })} /></Field>
        <Field label="Opening balance (₹)"><NumInput moneyValue value={Math.abs(p.opening)} onChange={v => up({ opening: Math.abs(v) })} /></Field>
        <Field label="Who owes whom"><select value={owes ? '1' : '0'} onChange={e => setOwes(e.target.value === '1')}><option value="1">They owe me</option><option value="0">I owe them</option></select></Field>
      </div>
      <div className="modal-foot">{party && <button type="button" className="btn danger" onClick={() => { if (act(x => deleteParty(x, p.id), 'Party deleted')) { onClose(); go('/parties') } }}>Delete</button>}<button className="btn primary">Save party</button></div>
    </form>
  </Modal>
}
export const StateSelect = ({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) =>
  <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>{Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>

export const Balance = ({ v }: { v: number }) => <span className="bal"><b className={v > 0 ? 'in' : v < 0 ? 'out' : ''}>{money(Math.abs(v))}</b><small>{v > 0 ? 'To collect' : v < 0 ? 'To pay' : 'Settled'}</small></span>

export function Parties() {
  const s = useStore(), bal = derive(s).balance
  const [q, setQ] = useState(''), [f, setF] = useState<'all' | 'customer' | 'supplier'>('all'), [add, setAdd] = useState(false)
  const list = s.parties.filter(p => (f === 'all' || p.kind === f) && `${p.name} ${p.phone} ${p.gstin}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  return <Page title="Parties" actions={<button className="btn primary" onClick={() => setAdd(true)}><Plus />New party</button>}>
    <div className="filters"><SearchBox value={q} onChange={setQ} label="Search name, phone or GSTIN" /><Seg label="Show" value={f} options={[['all', 'All'], ['customer', 'Customers'], ['supplier', 'Suppliers']]} onChange={setF} /></div>
    <section className="card">{list.length ? <ul className="rows">{list.map(p => <li key={p.id}><a href={`#/party/${p.id}`}><span>{p.name}<small>{[p.kind === 'customer' ? 'Customer' : 'Supplier', p.phone, p.gstin].filter(Boolean).join(', ')}</small></span><Balance v={bal.get(p.id) ?? 0} /></a></li>)}</ul>
      : s.parties.length ? <Empty title="No matches" text="Try a shorter name or another filter." /> : <Empty title="No parties yet" text="Add the customers you sell to and the suppliers you buy from." />}</section>
    {add && <PartyForm kind={f === 'supplier' ? 'supplier' : 'customer'} onClose={() => setAdd(false)} />}
  </Page>
}

export function PartyPage({ party: p }: { party: Party }) {
  const s = useStore(), bal = derive(s).balance.get(p.id) ?? 0, rows = partyLedger(s, p)
  const [edit, setEdit] = useState(false), [pay, setPay] = useState<'in' | 'out' | null>(null)
  const b = s.business!
  const msg = `Hello ${p.name}, this is a reminder from ${b.name}. Your balance due is ${money(bal)}.${b.upi ? ` You can pay by UPI to ${b.upi}.` : ''} Thank you.`
  return <Page title={p.name} back="#/parties" actions={<>
    <button className="btn" onClick={() => setEdit(true)}><Pencil />Edit</button>
    <button className="btn" onClick={() => setPay('in')}>Receive payment</button><button className="btn" onClick={() => setPay('out')}>Make payment</button>
    <a className="btn primary" href={`#/new/${p.kind === 'customer' ? 'sale' : 'purchase'}?party=${p.id}`}><Plus />{p.kind === 'customer' ? 'New invoice' : 'Add purchase'}</a></>}>
    <section className="card summary"><Balance v={bal} /><p>{[p.phone, p.gstin && `GSTIN ${p.gstin}`, p.address, STATES[p.state]].filter(Boolean).join(' · ')}</p>
      {bal > 0 && <a className="btn" target="_blank" rel="noreferrer" href={waLink(p.phone, msg)}><MessageCircle />Send WhatsApp reminder</a>}</section>
    <section className="card"><h2>Ledger</h2><div className="scroll"><table><thead><tr><th>Date</th><th>Details</th><th className="r">Debit</th><th className="r">Credit</th><th className="r">Balance</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{niceDate(r.date)}</td><td>{r.href ? <a className="link" href={r.href}>{r.label}</a> : r.label}</td><td className="r">{r.debit ? num(r.debit) : ''}</td><td className="r">{r.credit ? num(r.credit) : ''}</td><td className="r">{num(Math.abs(r.balance))} {r.balance > 0 ? 'Dr' : r.balance < 0 ? 'Cr' : ''}</td></tr>)}</tbody></table></div></section>
    {edit && <PartyForm party={p} onClose={() => setEdit(false)} />}{pay && <PaymentForm dir={pay} partyId={p.id} onClose={() => setPay(null)} />}
  </Page>
}
