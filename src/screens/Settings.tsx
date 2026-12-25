import { useRef, useState } from 'react'
import { BarChart3, Package, Settings as Cog, ShoppingCart, Truck, Wallet } from 'lucide-react'
import { commit, download, getState, parseBackup, useStore } from '../store.ts'
import { hasCloud } from '../config.ts'
import { getMeta } from '../store.ts'
import { CloudCard, SignIn } from './Cloud.tsx'
import { Field, Fold, Form, Group, Modal, NumInput, Page, Seg, act, applySize, go, textSize, toast } from '../ui.tsx'
import { emptyState } from '../domain/types.ts'
import type { Business, State } from '../domain/types.ts'
import { demoState, newBusiness } from '../domain/demo.ts'
import { niceDate, today, validGstin } from '../domain/util.ts'
import { StateSelect } from './Parties.tsx'

function BusinessForm({ start, label, short, onSave }: { start: Business; label: string; short?: boolean; onSave: (b: Business) => void }) {
  const [b, set] = useState(start), up = (x: Partial<Business>) => set({ ...b, ...x })
  const need = b.reg !== 'unregistered', bad = need && !validGstin(b.gstin)
  const address = <Field label="Shop address" wide><textarea rows={2} value={b.address} onChange={e => up({ address: e.target.value })} /></Field>
  return <Form onSave={() => { if (bad) return toast('Please check the GST number, or choose “No GST”.', true); onSave({ ...b, name: b.name.trim(), gstin: need ? b.gstin : '' }) }}>
    <div className="grid">
      <Field label="Shop name" wide><input required autoComplete="off" value={b.name} onChange={e => up({ name: e.target.value })} /></Field>
      <Group label="GST type" wide><Seg label="GST type" value={b.reg} options={[['regular', 'Regular GST'], ['composition', 'Composition'], ['unregistered', 'No GST']]} onChange={v => up({ reg: v })} /></Group>
      {need && <Field label="GST number (GSTIN)" hint="15 letters and numbers, from your GST certificate" error={b.gstin.length === 15 && bad ? 'This number is not correct. Check each letter.' : undefined}><input maxLength={15} autoComplete="off" autoCapitalize="characters" value={b.gstin} onChange={e => { const g = e.target.value.toUpperCase().trim(); up({ gstin: g, ...(validGstin(g) ? { state: g.slice(0, 2) } : {}) }) }} /></Field>}
      <Field label="Phone number"><input inputMode="tel" autoComplete="off" value={b.phone} onChange={e => up({ phone: e.target.value })} /></Field>
      {address}
      <Group label="State"><StateSelect value={b.state} disabled={need && validGstin(b.gstin)} onChange={v => up({ state: v })} /></Group>
      {!short && <Field label="Email"><input type="email" autoComplete="off" value={b.email} onChange={e => up({ email: e.target.value })} /></Field>}
    </div>
    {!short && <><Fold title="UPI and bank" about="Printed on bills so customers can pay you"><div className="grid">
        <Field label="UPI ID" hint="Prints a QR code on unpaid bills"><input autoComplete="off" value={b.upi} onChange={e => up({ upi: e.target.value.trim() })} placeholder="name@bank" /></Field>
        <Field label="Bank details" wide><textarea rows={2} value={b.bank} onChange={e => up({ bank: e.target.value })} /></Field></div></Fold>
      <Fold title="How the bill looks" about="Colour, signature and conditions"><div className="grid">
        <Group label="Colour" wide><Seg label="Colour" value={b.theme} options={[['ink', 'Black'], ['petrol', 'Blue-green'], ['maroon', 'Maroon']]} onChange={v => up({ theme: v })} /></Group>
        <Field label="Name under the signature"><input autoComplete="off" value={b.signatory} onChange={e => up({ signatory: e.target.value })} /></Field>
        <Field label="Days customers get to pay"><NumInput value={b.dueDays} onChange={v => up({ dueDays: Math.max(0, Math.floor(v)) })} /></Field>
        <Field label="Conditions to print" wide><textarea rows={3} value={b.terms} onChange={e => up({ terms: e.target.value })} /></Field></div></Fold>
      <Fold title="Starting numbers" about="What you had on the day you started Galla"><div className="grid">
        <Field label="Cash in hand then"><NumInput moneyValue value={b.openingCash} onChange={v => up({ openingCash: v })} /></Field>
        <Field label="Money in bank then"><NumInput moneyValue value={b.openingBank} onChange={v => up({ openingBank: v })} /></Field>
        <Field label="First bill number" hint="Used only when a new financial year starts"><NumInput value={b.startNo} onChange={v => up({ startNo: Math.max(0, Math.floor(v)) })} /></Field></div></Fold></>}
    <div className="modal-foot"><button className="btn primary big">{label}</button></div></Form>
}
function Restore({ onLoaded }: { onLoaded: (s: State) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><button type="button" className="btn" onClick={() => ref.current?.click()}>Open a saved copy</button><input ref={ref} type="file" accept=".json,application/json" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { onLoaded(parseBackup(await f.text())) } catch (x) { toast((x as Error).message, true) } }} /></>
}
export function Welcome() {
  useStore()
  const linked = !!getMeta(), [setup, setSetup] = useState(!hasCloud)
  return <div className="welcome"><div className="intro"><img src="/icon.svg" alt="" /><h1>Galla</h1><p>Bills, stock and money for your shop. {hasCloud ? 'The same records on your phone and computer, even when the internet drops.' : 'It works without internet, and your records stay on this device.'}</p></div>
    {!linked && !setup ? <div className="card"><h2>Sign in</h2><SignIn /><div className="or"><p>No connection, or want to look around first?</p><button className="btn" onClick={() => setSetup(true)}>Start without signing in</button></div></div>
    : <div className="card"><h2>About your shop</h2>{linked && <CloudCard bare />}<BusinessForm short start={{ ...newBusiness(), name: 'V Tex Impex', address: 'Karur, Tamil Nadu', reg: 'regular' }} label="Start" onSave={b => { act(s => ({ ...s, business: b })); go('/') }} />
      {!linked && <div className="or"><p>Just looking around?</p><button className="btn" onClick={() => { commit(demoState(), true); go('/') }}>Open a sample shop</button><Restore onLoaded={s => { commit(s, true); toast('Saved copy opened') }} /></div>}</div>}</div>
}
const SIZES = [['normal', 'Normal'], ['big', 'Big'], ['huge', 'Very big']] as const
export function Settings() {
  const [size, setSize] = useState(textSize)
  const s = useStore(), linked = !!getMeta(), [load, setLoad] = useState<State | null>(null), [wipe, setWipe] = useState(false), [typed, setTyped] = useState('')
  const backup = () => download(`galla-backup-${today()}.json`, JSON.stringify({ app: 'galla', version: 1, savedOn: today(), data: getState() }), 'application/json')
  return <Page title="Settings">
    <section className="card"><h2>Letter size</h2><p className="sub">Choose what is easy to read. This is only for this device.</p><Seg label="Letter size" value={size} options={SIZES.map(([v, l]) => [v, l])} onChange={v => { applySize(v); setSize(v) }} /></section>
    <CloudCard />
    <section className="card"><h2>Keep a copy</h2><p className="sub">{linked ? 'Your bills are also saved online. Still save a copy every week. It helps if something is deleted by mistake.' : 'Your bills are only on this device. If it breaks, they are gone. Save a copy often and keep it somewhere else.'}</p><div className="actions left"><button className="btn primary" onClick={backup}>Save a copy now</button><Restore onLoaded={setLoad} /></div></section>
    <section className="card"><h2>Shop details</h2><BusinessForm start={s.business!} label="Save details" onSave={b => act(x => ({ ...x, business: b }), 'Details saved. New bills will use them.')} /></section>
    {!linked && <section className="card"><h2>Start over</h2><p className="sub">Erases every bill, person, item and payment on this device.</p><button className="btn danger" onClick={() => setWipe(true)}>Erase everything</button></section>}
    {load && <Modal title="Replace your records?" onClose={() => setLoad(null)}><p>The backup is for {load.business!.name}, with {load.docs.length} bills and other papers{load.docs.length > 0 && `, the latest dated ${niceDate(load.docs.map(d => d.date).sort().at(-1)!)}`}. It replaces everything now on this device{linked && ', in the online database and on your other devices'}.</p><div className="modal-foot"><button className="btn" onClick={() => setLoad(null)}>Keep current records</button><button className="btn danger" onClick={() => { commit(load, true); setLoad(null); toast('Saved copy opened'); go('/') }}>Replace records</button></div></Modal>}
    {wipe && <Modal title="Erase everything?" onClose={() => setWipe(false)}><p>This cannot be undone. Save a copy first if you may need these bills.</p><Field label="Type ERASE to confirm"><input value={typed} onChange={e => setTyped(e.target.value)} /></Field><div className="modal-foot"><button className="btn" onClick={backup}>Download backup</button><button className="btn danger" disabled={typed !== 'ERASE'} onClick={() => { commit(emptyState(), true); go('/') }}>Erase everything</button></div></Modal>}
  </Page>
}
export function More() {
  return <Page title="More"><nav className="tasks" aria-label="More">{([['docs/purchase', 'Purchases', 'Goods you bought', ShoppingCart], ['items', 'Items and stock', 'Prices and quantity', Package], ['parties/transporter', 'Transporters', 'Lorry services', Truck], ['money', 'Money', 'Cash and bank', Wallet], ['reports', 'Reports', 'Profit, GST and more', BarChart3], ['settings', 'Settings', 'Shop details, letter size', Cog]] as const).map(([h, l, about, I]) => <a key={h} href={`#/${h}`}><I aria-hidden /><span><b>{l}</b><small>{about}</small></span></a>)}</nav></Page>
}
