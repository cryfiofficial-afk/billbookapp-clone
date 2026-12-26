import { useRef, useState } from 'react'
import { ChevronRight, Trash2 } from 'lucide-react'
import { commit, download, getState, parseBackup, setStaffMode, staffMode, useStore } from '../store.ts'
import { hasCloud } from '../config.ts'
import { getMeta } from '../store.ts'
import { CloudCard, SignIn } from './Cloud.tsx'
import { Field, Fold, Form, Group, Modal, NumInput, Page, PictureField, Secret, Seg, Switch, act, applySize, go, textSize, toast } from '../ui.tsx'
import { DOC, emptyState, optOf } from '../domain/types.ts'
import type { Business, DocType, Options, State } from '../domain/types.ts'
import { demoState, newBusiness } from '../domain/demo.ts'
import { niceDate, today, validGstin } from '../domain/util.ts'
import { StateSelect } from './Parties.tsx'
import { MENU } from '../menu.ts'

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
      {!short && <><Field label="Email"><input type="email" autoComplete="off" value={b.email} onChange={e => up({ email: e.target.value })} /></Field><Field label="PIN code" hint="Needed for e-way bills"><input inputMode="numeric" maxLength={6} autoComplete="off" value={b.pin ?? ''} onChange={e => up({ pin: e.target.value.replace(/\D/g, '') })} /></Field><Field label="PAN number"><input maxLength={10} autoComplete="off" value={b.pan ?? ''} onChange={e => up({ pan: e.target.value.toUpperCase().trim() })} /></Field></>}
    </div>
    {!short && <><div className="grid gap"><PictureField label="Shop logo" value={b.logo} onChange={v => up({ logo: v || undefined })} /><PictureField label="Signature" value={b.sign} onChange={v => up({ sign: v || undefined })} /><Field label="Name under the signature"><input autoComplete="off" value={b.signatory} onChange={e => up({ signatory: e.target.value })} /></Field><Field label="Days customers get to pay"><NumInput value={b.dueDays} onChange={v => up({ dueDays: Math.max(0, Math.floor(v)) })} /></Field></div>
      <Fold title="UPI and bank" about="Printed on bills so customers can pay you"><div className="grid">
        <Field label="UPI ID" hint="Prints a QR code on unpaid bills"><input autoComplete="off" value={b.upi} onChange={e => up({ upi: e.target.value.trim() })} placeholder="name@bank" /></Field>
        <Field label="Bank details" wide><textarea rows={2} value={b.bank} onChange={e => up({ bank: e.target.value })} /></Field></div></Fold>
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

/** Every on/off choice about bills, items and parties. Each one saves at once. */
function Names({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (v: string[]) => void }) {
  const [n, setN] = useState(''), add = () => { const v = n.trim(); if (v && !value.includes(v)) onChange([...value, v]); setN('') }
  return <Group label={label} hint={hint} wide>{value.length > 0 && <ul className="rows">{value.map(v => <li key={v}><span>{v}</span><button type="button" className="icon-btn" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}><Trash2 /></button></li>)}</ul>}<div className="add-line"><input aria-label={`New box for ${label}`} autoComplete="off" value={n} onChange={e => setN(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} /><button type="button" className="btn" onClick={add}>Add</button></div></Group>
}
const COLOURS: [Business['theme'], string][] = [['ink', 'Black'], ['petrol', 'Blue-green'], ['maroon', 'Maroon'], ['blue', 'Blue'], ['green', 'Green'], ['purple', 'Purple']]
function BillSettings() {
  const s = useStore(), b = s.business!, o = optOf(b), save = (x: Partial<Business>) => act(st => ({ ...st, business: { ...st.business!, ...x } })), opt = (x: Partial<Options>) => save({ opt: { ...b.opt, ...x } }), [terms, setTerms] = useState(b.terms), [pre, setPre] = useState(o.prefix)
  const sw = (k: keyof Options, l: string, about: string) => <Switch key={k} on={!!o[k]} onChange={v => opt({ [k]: v })}><span>{l}<small>{about}</small></span></Switch>
  return <><section className="card"><h2>How the bill looks</h2><div className="grid gap"><Group label="Design" wide><Seg label="Design" value={o.layout} options={[['modern', 'Modern'], ['boxed', 'With lines'], ['compact', 'Compact']]} onChange={layout => opt({ layout })} /></Group><Group label="Colour" wide><Seg label="Colour" value={b.theme} options={COLOURS} onChange={theme => save({ theme })} /></Group><Field label="Conditions to print" wide><textarea rows={3} value={terms} onChange={e => setTerms(e.target.value)} onBlur={() => { if (terms !== b.terms) save({ terms }) }} /></Field></div></section>
    <section className="card"><h2>Extra boxes on bills</h2><div className="switches">{sw('po', 'PO number', 'The customer’s order number')}{sw('eway', 'E-way bill number', 'Type it while making the bill')}{sw('free', 'Free quantity', 'Like buy 10, get 1 free')}{sw('mrp', 'Print MRP', 'If the item has one')}{sw('pictures', 'Print item pictures', 'Small picture near the name')}{sw('receiver', 'Receiver’s signature', 'A place for the customer to sign')}{sw('balance', 'Party balance', 'Prints their total balance')}{sw('lastPrices', 'Show last 5 prices', 'What this party paid before')}</div><Names label="Your own boxes on bills" hint="Like Broker or Order by" value={o.docFields} onChange={docFields => opt({ docFields })} /></section>
    <section className="card"><h2>Items and stock</h2><div className="switches">{sw('batch', 'Batch and expiry', 'Keep stock by batch number')}{sw('serial', 'Serial or IMEI numbers', 'For machines and phones')}{sw('godown', 'Godowns', 'Stock in more than one place')}</div><Group label="Work out stock value with" wide><Seg label="Work out stock value with" value={o.valueAt} options={[['buy', 'Purchase price'], ['sell', 'Selling price']]} onChange={valueAt => opt({ valueAt })} /></Group><Names label="Your own boxes on items" hint="Like Colour, Size or Design number" value={o.itemFields} onChange={itemFields => opt({ itemFields })} /><Names label="Your own boxes on parties" hint="Like Area or Agent" value={o.partyFields} onChange={partyFields => opt({ partyFields })} /></section>
    <section className="card"><h2>Reward points</h2><p className="sub">Customers get points when a bill is fully paid. 1 point is worth ₹1 on a later bill.</p><div className="grid"><Field label="Points for every ₹100" hint="0 means off"><NumInput value={o.loyalty} onChange={v => opt({ loyalty: Math.max(0, v) })} /></Field></div></section>
    <section className="card"><h2>Staff days</h2><div className="grid"><Field label="Hours in a working day" hint="For extra hours pay"><NumInput value={o.hours} onChange={v => opt({ hours: Math.max(1, v) })} /></Field><Group label="Weekly off" wide><div className="chips">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => <button type="button" key={d} aria-pressed={o.weekOff.includes(i)} onClick={() => opt({ weekOff: o.weekOff.includes(i) ? o.weekOff.filter(x => x !== i) : [...o.weekOff, i] })}>{d}</button>)}</div></Group></div></section>
    <section className="card"><h2>First letters of bill numbers</h2><p className="sub">Used from the next bill. Old bills keep their number. Keep it short, GST allows 16 letters in the whole number.</p><Form onSave={() => { if (Object.values(pre).some(v => v && !/^[A-Z][A-Z0-9-]{0,4}$/.test(v))) return toast('Use 1 to 5 letters, starting with a letter.', true); const used = (Object.keys(DOC) as DocType[]).map(k => pre[k] || DOC[k].prefix); if (new Set(used).size < used.length) return toast('Two papers have the same letters. Make each one different.', true); opt({ prefix: pre }); toast('Saved') }}><div className="grid three">{(Object.keys(DOC) as DocType[]).map(k => <Field key={k} label={DOC[k].simple}><input autoComplete="off" maxLength={5} placeholder={DOC[k].prefix} value={pre[k] ?? ''} onChange={e => setPre({ ...pre, [k]: e.target.value.toUpperCase().trim() || undefined })} /></Field>)}</div><div className="modal-foot"><button className="btn primary">Save</button></div></Form></section></>
}
/** Light protection for a shared counter device. It hides screens; it does not encrypt anything. */
function StaffCard() {
  const [name, setName] = useState(''), [pin, setPin] = useState('')
  return <section className="card"><h2>Staff mode for this device</h2><p className="sub">Staff can make bills and see stock on this device. Reports, cash, expenses, payroll and settings stay hidden until you type the PIN. This hides screens only. For full safety, do not give staff your sign-in.</p><Form onSave={() => { if (!/^\d{4,}$/.test(pin)) return toast('Use a PIN of 4 or more numbers.', true); setStaffMode({ name: name.trim(), pin }); go('/') }}><div className="grid"><Field label="Staff name" hint="Shown in the audit trail"><input required autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="PIN to come back"><Secret required inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></Field></div><div className="modal-foot"><button className="btn">Turn on staff mode</button></div></Form></section>
}
export function Unlock() {
  const [pin, setPin] = useState(''), m = staffMode()
  return <Page title="For the owner" sub={`This device is in staff mode for ${m?.name}`}><section className="card"><Form onSave={() => { if (pin === m?.pin) { setStaffMode(null); toast('Staff mode is off') } else { setPin(''); toast('That PIN is not right.', true) } }}><div className="grid"><Field label="PIN"><Secret required autoFocus inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></Field></div><div className="modal-foot"><button className="btn primary">Open everything</button></div></Form></section></Page>
}
const PAGES = [['business', 'Shop details', 'Name, GST number, logo, signature, bank'], ['bills', 'Bill and item settings', 'Design, colours, extra boxes, batch, godown, points'], ['device', 'This device', 'Letter size and staff mode'], ['backup', 'Online saving and backup', 'Sign in, save a copy, restore']] as const
export function Settings({ page = '' }: { page?: string }) {
  const [size, setSize] = useState(textSize)
  const s = useStore(), linked = !!getMeta(), [load, setLoad] = useState<State | null>(null), [wipe, setWipe] = useState(false), [typed, setTyped] = useState('')
  const backup = () => download(`galla-backup-${today()}.json`, JSON.stringify({ app: 'galla', version: 2, savedOn: today(), data: getState() }), 'application/json'), cur = PAGES.find(p => p[0] === page)
  if (!cur) return <Page title="Settings"><CloudCard /><section className="card"><ul className="rows">{PAGES.map(([h, l, about]) => <li key={h}><a href={`#/settings/${h}`}><span>{l}<small>{about}</small></span><ChevronRight aria-hidden /></a></li>)}</ul></section></Page>
  return <Page title={cur[1]} back="#/settings">
    {page === 'business' && <section className="card"><BusinessForm start={s.business!} label="Save details" onSave={b => act(x => ({ ...x, business: { ...b, opt: x.business!.opt, theme: x.business!.theme, terms: x.business!.terms } }), 'Details saved. New bills will use them.')} /></section>}
    {page === 'bills' && <BillSettings />}
    {page === 'device' && <><section className="card"><h2>Letter size</h2><p className="sub">Choose what is easy to read. This is only for this device.</p><Seg label="Letter size" value={size} options={SIZES.map(([v, l]) => [v, l])} onChange={v => { applySize(v); setSize(v) }} /></section><StaffCard /></>}
    {page === 'backup' && <><CloudCard /><section className="card"><h2>Keep a copy</h2><p className="sub">{linked ? 'Your bills are also saved online. Still save a copy every week. It helps if something is deleted by mistake.' : 'Your bills are only on this device. If it breaks, they are gone. Save a copy often and keep it somewhere else.'}</p><div className="actions left"><button className="btn primary" onClick={backup}>Save a copy now</button><Restore onLoaded={setLoad} /></div></section>
      {!linked && <section className="card"><h2>Start over</h2><p className="sub">Erases every bill, person, item and payment on this device.</p><button className="btn danger" onClick={() => setWipe(true)}>Erase everything</button></section>}</>}
    {load && <Modal title="Replace your records?" onClose={() => setLoad(null)}><p>The backup is for {load.business!.name}, with {load.docs.length} bills and other papers{load.docs.length > 0 && `, the latest dated ${niceDate(load.docs.map(d => d.date).sort().at(-1)!)}`}. It replaces everything now on this device{linked && ', in the online database and on your other devices'}.</p><div className="modal-foot"><button className="btn" onClick={() => setLoad(null)}>Keep current records</button><button className="btn danger" onClick={() => { commit(load, true); setLoad(null); toast('Saved copy opened'); go('/') }}>Replace records</button></div></Modal>}
    {wipe && <Modal title="Erase everything?" onClose={() => setWipe(false)}><p>This cannot be undone. Save a copy first if you may need these bills.</p><Field label="Type ERASE to confirm"><input value={typed} onChange={e => setTyped(e.target.value)} /></Field><div className="modal-foot"><button className="btn" onClick={backup}>Download backup</button><button className="btn danger" disabled={typed !== 'ERASE'} onClick={() => { commit(emptyState(), true); go('/') }}>Erase everything</button></div></Modal>}
  </Page>
}
export function More() {
  const staff = !!staffMode()
  return <Page title="Menu">{MENU.map(([group, items]) => { const list = items.filter(x => !staff || x[4]); return list.length > 0 && <section key={group} className="reports">{group && <h2>{group}</h2>}<nav className="tasks" aria-label={group || 'Main'}>{list.map(([h, l, I]) => <a key={h} href={`#/${h}`}><I aria-hidden />{l}</a>)}</nav></section> })}</Page>
}
