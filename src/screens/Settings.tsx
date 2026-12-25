import { useRef, useState } from 'react'
import { commit, download, getState, parseBackup, useStore } from '../store.ts'
import { hasCloud } from '../config.ts'
import { getMeta } from '../store.ts'
import { CloudCard, SignIn } from './Cloud.tsx'
import { Field, Modal, NumInput, Page, act, go, toast } from '../ui.tsx'
import { emptyState } from '../domain/types.ts'
import type { Business, State } from '../domain/types.ts'
import { demoState, newBusiness } from '../domain/demo.ts'
import { niceDate, today, validGstin } from '../domain/util.ts'
import { StateSelect } from './Parties.tsx'

function BusinessForm({ start, label, short, onSave }: { start: Business; label: string; short?: boolean; onSave: (b: Business) => void }) {
  const [b, set] = useState(start), up = (x: Partial<Business>) => set({ ...b, ...x })
  const need = b.reg !== 'unregistered', bad = need && !validGstin(b.gstin)
  return <form onSubmit={e => { e.preventDefault(); if (bad) return toast('Enter a valid GSTIN, or choose “Not registered for GST”.', true); onSave({ ...b, name: b.name.trim(), gstin: need ? b.gstin : '' }) }}>
    <div className="grid">
      <Field label="Business name" wide><input required value={b.name} onChange={e => up({ name: e.target.value })} /></Field>
      <Field label="GST registration"><select value={b.reg} onChange={e => up({ reg: e.target.value as Business['reg'] })}><option value="unregistered">Not registered for GST</option><option value="regular">Regular</option><option value="composition">Composition scheme</option></select></Field>
      {need && <Field label="GSTIN" error={b.gstin.length === 15 && bad ? 'This GSTIN is not valid. Check each character.' : undefined}><input maxLength={15} value={b.gstin} onChange={e => { const g = e.target.value.toUpperCase().trim(); up({ gstin: g, ...(validGstin(g) ? { state: g.slice(0, 2) } : {}) }) }} /></Field>}
      <Field label="State"><StateSelect value={b.state} disabled={need && validGstin(b.gstin)} onChange={v => up({ state: v })} /></Field>
      {short && <Field label="Address" wide><textarea rows={2} value={b.address} onChange={e => up({ address: e.target.value })} /></Field>}
      <Field label="Phone"><input type="tel" value={b.phone} onChange={e => up({ phone: e.target.value })} /></Field>
      {!short && <>
        <Field label="Email"><input type="email" value={b.email} onChange={e => up({ email: e.target.value })} /></Field>
        <Field label="Address" wide><textarea rows={2} value={b.address} onChange={e => up({ address: e.target.value })} /></Field>
        <Field label="UPI ID" hint="Prints a QR code on unpaid invoices"><input value={b.upi} onChange={e => up({ upi: e.target.value.trim() })} placeholder="name@bank" /></Field>
        <Field label="Signatory name"><input value={b.signatory} onChange={e => up({ signatory: e.target.value })} /></Field>
        <Field label="Bank details" wide><textarea rows={2} value={b.bank} onChange={e => up({ bank: e.target.value })} /></Field>
        <Field label="Invoice terms" wide><textarea rows={3} value={b.terms} onChange={e => up({ terms: e.target.value })} /></Field>
        <Field label="First invoice number" hint="Used when a financial year has no invoices"><NumInput value={b.startNo} onChange={v => up({ startNo: Math.max(0, Math.floor(v)) })} /></Field>
        <Field label="Days to pay"><NumInput value={b.dueDays} onChange={v => up({ dueDays: Math.max(0, Math.floor(v)) })} /></Field>
        <Field label="Opening cash (₹)"><NumInput moneyValue value={b.openingCash} onChange={v => up({ openingCash: v })} /></Field>
        <Field label="Opening bank balance (₹)"><NumInput moneyValue value={b.openingBank} onChange={v => up({ openingBank: v })} /></Field>
        <Field label="Invoice colour"><select value={b.theme} onChange={e => up({ theme: e.target.value as Business['theme'] })}><option value="petrol">Petrol</option><option value="maroon">Maroon</option><option value="ink">Black</option></select></Field></>}
    </div><div className="modal-foot"><button className="btn primary">{label}</button></div></form>
}
function Restore({ onLoaded }: { onLoaded: (s: State) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><button type="button" className="btn" onClick={() => ref.current?.click()}>Restore a backup</button><input ref={ref} type="file" accept=".json,application/json" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { onLoaded(parseBackup(await f.text())) } catch (x) { toast((x as Error).message, true) } }} /></>
}
export function Welcome() {
  useStore()
  const linked = !!getMeta(), [setup, setSetup] = useState(!hasCloud)
  return <div className="welcome"><div className="intro"><img src="/icon.svg" alt="" /><h1>Galla</h1><p>Bills, stock and balances for your shop. {hasCloud ? 'The same records on your phone and computer, even when the internet drops.' : 'It works without internet, and your records stay on this device.'}</p></div>
    {!linked && !setup ? <div className="card"><h2>Sign in</h2><SignIn /><div className="or"><p>No connection, or want to look around first?</p><button className="btn" onClick={() => setSetup(true)}>Continue without signing in</button></div></div>
    : <div className="card"><h2>Set up your business</h2>{linked && <CloudCard bare />}<BusinessForm short start={{ ...newBusiness(), name: 'V Tex Impex', address: 'Karur, Tamil Nadu', reg: 'regular' }} label="Start billing" onSave={b => { act(s => ({ ...s, business: b })); go('/') }} />
      {!linked && <div className="or"><p>Just looking around?</p><button className="btn" onClick={() => { commit(demoState(), true); go('/') }}>Open a sample shop</button><Restore onLoaded={s => { commit(s, true); toast('Backup restored') }} /></div>}</div>}</div>
}
export function Settings() {
  const s = useStore(), linked = !!getMeta(), [load, setLoad] = useState<State | null>(null), [wipe, setWipe] = useState(false), [typed, setTyped] = useState('')
  const backup = () => download(`galla-backup-${today()}.json`, JSON.stringify({ app: 'galla', version: 1, savedOn: today(), data: getState() }), 'application/json')
  return <Page title="Settings">
    <CloudCard />
    <section className="card"><h2>Backup</h2><p className="sub">{linked ? 'Your records are also in your online database. Still download a backup every week: it protects you if something is changed or deleted by mistake.' : 'Your records are only on this device. If it is lost or the browser data is cleared, they are gone. Download a backup often and keep it somewhere else.'}</p><div className="actions left"><button className="btn primary" onClick={backup}>Download backup</button><Restore onLoaded={setLoad} /></div></section>
    <section className="card"><h2>Business details</h2><BusinessForm start={s.business!} label="Save details" onSave={b => act(x => ({ ...x, business: b }), 'Details saved. New bills will use them.')} /></section>
    {!linked && <section className="card"><h2>Start over</h2><p className="sub">Erases every bill, party, item and payment on this device.</p><button className="btn danger" onClick={() => setWipe(true)}>Erase everything</button></section>}
    {load && <Modal title="Replace your records?" onClose={() => setLoad(null)}><p>The backup is for {load.business!.name}, with {load.docs.length} documents{load.docs.length > 0 && `, the latest dated ${niceDate(load.docs.map(d => d.date).sort().at(-1)!)}`}. It replaces everything now on this device{linked && ', in the online database and on your other devices'}.</p><div className="modal-foot"><button className="btn" onClick={() => setLoad(null)}>Keep current records</button><button className="btn danger" onClick={() => { commit(load, true); setLoad(null); toast('Backup restored'); go('/') }}>Replace records</button></div></Modal>}
    {wipe && <Modal title="Erase everything?" onClose={() => setWipe(false)}><p>This cannot be undone. Download a backup first if you may need these records.</p><Field label="Type ERASE to confirm"><input value={typed} onChange={e => setTyped(e.target.value)} /></Field><div className="modal-foot"><button className="btn" onClick={backup}>Download backup</button><button className="btn danger" disabled={typed !== 'ERASE'} onClick={() => { commit(emptyState(), true); go('/') }}>Erase everything</button></div></Modal>}
  </Page>
}
