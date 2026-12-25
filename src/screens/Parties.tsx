import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, MessageCircle, Pencil, Phone, Plus } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, Empty, Field, Fold, Form, Group, Modal, NumInput, Page, SearchBox, Seg, act, go } from '../ui.tsx'
import type { Business, Party } from '../domain/types.ts'
import { deleteParty, derive, partyLedger, saveParty } from '../domain/ledger.ts'
import { STATES, money, niceDate, uid, validGstin } from '../domain/util.ts'
import { PaymentForm } from './Money.tsx'

export const waLink = (phone: string, text: string) => { const p = phone.replace(/\D/g, ''); return `https://wa.me/${p.length === 10 ? '91' + p : p}?text=${encodeURIComponent(text)}` }
export const remind = (b: Business, name: string, due: number) => `Hello ${name}, this is a reminder from ${b.name}. Your balance is ${money(due)}.${b.upi ? ` You can pay by UPI to ${b.upi}.` : ''} Thank you.`

export function PartyForm({ party, kind = 'customer', name = '', onClose, onSaved }: { party?: Party; kind?: Party['kind']; name?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const s = useStore()
  const [p, set] = useState<Party>(party ?? { id: uid(), name, kind, phone: '', gstin: '', address: '', state: s.business!.state, opening: 0 })
  const [owes, setOwes] = useState(p.opening ? p.opening > 0 : p.kind === 'customer')
  const up = (x: Partial<Party>) => set({ ...p, ...x })
  const carrier = p.kind === 'transporter'
  // A transporter ID has 15 characters too, but not always the GSTIN pattern.
  const bad = !!p.gstin && (carrier ? p.gstin.length !== 15 : !validGstin(p.gstin))
  return <Modal title={party ? `Change ${party.name}` : carrier ? 'New transporter' : p.kind === 'customer' ? 'New customer' : 'New supplier'} onClose={onClose}>
    <Form onSave={() => { if (bad) return; const v = { ...p, opening: carrier ? 0 : Math.abs(p.opening) * (owes ? 1 : -1) }; if (act(x => saveParty(x, v), `${p.name.trim()} saved`)) { onSaved?.(p.id); onClose() } }}>
      <div className="grid">
        {!carrier && <Group label="This person" wide><Seg label="This person" value={p.kind} options={[['customer', 'Buys from us'], ['supplier', 'Sells to us']]} onChange={v => { up({ kind: v }); if (!p.opening) setOwes(v === 'customer') }} /></Group>}
        <Field label="Name" wide><input required autoFocus autoComplete="off" value={p.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Phone number" hint={carrier ? undefined : 'To send bills on WhatsApp'}><input inputMode="tel" autoComplete="off" value={p.phone} onChange={e => up({ phone: e.target.value })} /></Field>
        <Field label={carrier ? 'GST number or transporter ID' : 'GST number (GSTIN)'} hint="Leave empty if they have none" error={bad && p.gstin.length >= 15 ? 'This number is not correct. Check each letter.' : bad ? `Type all 15 letters and numbers (${p.gstin.length} so far)` : undefined}><input maxLength={15} autoComplete="off" autoCapitalize="characters" value={p.gstin} onChange={e => { const g = e.target.value.toUpperCase().trim(); up({ gstin: g, ...(validGstin(g) ? { state: g.slice(0, 2) } : {}) }) }} /></Field>
        <Field label="Address" wide><textarea rows={2} value={p.address} onChange={e => up({ address: e.target.value })} /></Field>
        {!carrier && <Group label="State" wide><StateSelect value={p.state} onChange={v => up({ state: v })} /></Group>}
      </div>
      {!carrier && <Fold title="Old balance" about="Money pending from before you used Galla" open={!!p.opening}><div className="grid">
        <Field label="Old balance"><NumInput moneyValue value={Math.abs(p.opening)} onChange={v => up({ opening: Math.abs(v) })} /></Field>
        <Group label="Who has to pay?"><Seg label="Who has to pay?" value={owes ? '1' : '0'} options={[['1', 'They pay us'], ['0', 'We pay them']]} onChange={v => setOwes(v === '1')} /></Group></div></Fold>}
      <div className="modal-foot">{party && <button type="button" className="btn danger" onClick={() => { if (act(x => deleteParty(x, p.id), 'Deleted')) { onClose(); go(carrier ? '/parties/transporter' : '/parties') } }}>Delete</button>}<button className="btn primary">Save</button></div>
    </Form>
  </Modal>
}
const STATE_LIST = Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => [c, n] as [string, string])
export const StateSelect = ({ value, onChange, disabled, label = 'State' }: { value: string; onChange: (v: string) => void; disabled?: boolean; label?: string }) => <Choice label={label} value={value} disabled={disabled} options={STATE_LIST} onChange={onChange} />

export const Balance = ({ v }: { v: number }) => <span className="bal"><b className={v > 0 ? 'in' : v < 0 ? 'out' : ''}>{money(Math.abs(v))}</b><small>{v > 0 ? 'They have to pay' : v < 0 ? 'We have to pay' : 'Nothing pending'}</small></span>

type Show = 'all' | 'customer' | 'supplier' | 'owe' | 'pay'
export function Parties({ show = '' }: { show?: string }) {
  const s = useStore(), bal = derive(s).balance
  const [q, setQ] = useState(''), [f, setF] = useState<Show>(show === 'owe' || show === 'pay' ? show : 'all'), [add, setAdd] = useState(false)
  const of = (p: Party) => bal.get(p.id) ?? 0, fits = (p: Party) => p.kind !== 'transporter' && (f === 'all' || (f === 'owe' ? of(p) > 0 : f === 'pay' ? of(p) < 0 : p.kind === f))
  const list = s.parties.filter(p => fits(p) && `${p.name} ${p.phone} ${p.gstin}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => f === 'owe' || f === 'pay' ? Math.abs(of(b)) - Math.abs(of(a)) : a.name.localeCompare(b.name))
  const OPTS: [Show, string][] = [['all', 'All'], ['owe', 'You will get'], ['pay', 'You have to pay'], ['customer', 'Customers'], ['supplier', 'Suppliers']]
  if (show === 'transporter') return <Transporters />
  const any = s.parties.some(p => p.kind !== 'transporter')
  return <Page title="People" sub="Your customers and suppliers" actions={<button className="btn primary" onClick={() => setAdd(true)}><Plus />Add person</button>}>
    {any && <><SearchBox value={q} onChange={setQ} label="Find by name or phone" /><div className="chips">{OPTS.map(([v, l]) => <button key={v} aria-pressed={f === v} onClick={() => setF(v)}>{l}</button>)}</div></>}
    <section className="card">{list.length ? <ul className="rows">{list.map(p => <li key={p.id}><a href={`#/party/${p.id}`}><span>{p.name}<small>{[p.kind === 'customer' ? 'Customer' : 'Supplier', p.phone].filter(Boolean).join(', ')}</small></span><Balance v={of(p)} /></a></li>)}</ul>
      : any ? <Empty title="Nobody found" text="Try a shorter name, or press All." /> : <Empty title="Nobody here yet" text="Add the customers you sell to and the suppliers you buy from." />}</section>
    {add && <PartyForm kind={f === 'supplier' || f === 'pay' ? 'supplier' : 'customer'} onClose={() => setAdd(false)} />}
  </Page>
}

function Transporters() {
  const s = useStore(), [q, setQ] = useState(''), [add, setAdd] = useState(false), all = s.parties.filter(p => p.kind === 'transporter')
  const list = all.filter(p => `${p.name} ${p.phone}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), sent = (id: string) => s.docs.filter(d => !d.cancelled && d.transport?.id === id).length
  return <Page title="Transporters" sub="Lorry services that carry your goods" actions={<button className="btn primary" onClick={() => setAdd(true)}><Plus />Add transporter</button>}>
    {all.length > 0 && <SearchBox value={q} onChange={setQ} label="Find by name or phone" />}
    <section className="card">{list.length ? <ul className="rows">{list.map(p => <li key={p.id}><a href={`#/party/${p.id}`}><span>{p.name}<small>{p.phone || 'No phone number'}</small></span><span className="bal"><b>{sent(p.id)}</b><small>{sent(p.id) === 1 ? 'bill' : 'bills'}</small></span></a></li>)}</ul>
      : all.length ? <Empty title="Nobody found" text="Try a shorter name." /> : <Empty title="No transporters yet" text="Add the lorry services you use. Then choose them on a bill." />}</section>
    {add && <PartyForm kind="transporter" onClose={() => setAdd(false)} />}
  </Page>
}
export function TransporterPage({ party: p }: { party: Party }) {
  const s = useStore(), [edit, setEdit] = useState(false), docs = s.docs.filter(d => !d.cancelled && d.transport?.id === p.id).sort((a, b) => b.date.localeCompare(a.date))
  return <Page title={p.name} sub={[p.phone, p.gstin && `ID ${p.gstin}`, p.address].filter(Boolean).join(', ')} back="#/parties/transporter" actions={<>{p.phone && <a className="btn" href={`tel:${p.phone}`}><Phone />Call</a>}<button className="btn" onClick={() => setEdit(true)}><Pencil />Change details</button></>}>
    <section className="card"><h2>Goods sent with them</h2>{docs.length ? <ul className="rows">{docs.map(d => <li key={d.id}><a href={`#/doc/${d.id}`}><span>{d.partyName}<small>{[niceDate(d.date), d.number].join(', ')}</small></span><span className="bal"><b>{d.transport!.lr ? `LR ${d.transport!.lr}` : 'No LR number'}</b>{d.transport!.bundles && <small>{d.transport!.bundles} bundles</small>}</span></a></li>)}</ul> : <Empty title="Nothing yet" text="Choose this transporter on a bill, and it will show here." />}</section>
    {edit && <PartyForm party={p} onClose={() => setEdit(false)} />}
  </Page>
}

export function PartyPage({ party: p }: { party: Party }) {
  const s = useStore(), bal = derive(s).balance.get(p.id) ?? 0, rows = partyLedger(s, p).filter(r => r.debit || r.credit).reverse()
  const [edit, setEdit] = useState(false), [pay, setPay] = useState<'in' | 'out' | null>(null)
  const b = s.business!, buys = p.kind === 'customer'
  const pays = [<button key="in" className="btn" onClick={() => setPay('in')}><ArrowDownToLine />Money received</button>, <button key="out" className="btn" onClick={() => setPay('out')}><ArrowUpFromLine />Money paid</button>]
  return <Page title={p.name} sub={[p.phone, p.gstin && `GST ${p.gstin}`, p.address, STATES[p.state]].filter(Boolean).join(', ')} back="#/parties" actions={<button className="btn" onClick={() => setEdit(true)}><Pencil />Change details</button>}>
    <section className="card summary"><Balance v={bal} />{bal > 0 && <a className="btn wa" target="_blank" rel="noreferrer" href={waLink(p.phone, remind(b, p.name, bal))}><MessageCircle />Remind on WhatsApp</a>}</section>
    <div className="doc-acts"><a className="btn primary" href={`#/new/${buys ? 'sale' : 'purchase'}?party=${p.id}`}><Plus />{buys ? 'Make a bill' : 'Goods bought'}</a>{buys ? pays : pays.reverse()}</div>
    <section className="card"><h2>All bills and payments</h2>{rows.length ? <ul className="rows">{rows.map((r, i) => { const t = <><span>{r.label}<small>{[niceDate(r.date), r.balance > 0 ? `after this, they had to pay ${money(r.balance)}` : r.balance < 0 ? `after this, we had to pay ${money(-r.balance)}` : 'after this, nothing pending'].filter(Boolean).join(', ')}</small></span><span className="bal"><b className={r.debit ? 'out' : 'in'}>{money(r.debit || r.credit)}</b><small>{r.debit ? 'We gave' : 'We got'}</small></span></>
      return <li key={i}>{r.href ? <a href={r.href}>{t}</a> : t}</li> })}</ul> : <Empty title="Nothing yet" text="Bills and payments with this person will show here." />}</section>
    {edit && <PartyForm party={p} onClose={() => setEdit(false)} />}{pay && <PaymentForm dir={pay} partyId={p.id} onClose={() => setPay(null)} />}
  </Page>
}
