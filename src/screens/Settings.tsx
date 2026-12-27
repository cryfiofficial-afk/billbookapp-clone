import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlignLeft, ArchiveRestore, Bell, Building2, Calculator as CalculatorIcon, CalendarCheck, CalendarClock, CalendarDays, ChartColumn, Check, ChevronRight, CircleHelp, ClipboardList, CloudCheck, CloudOff, FileCheck2, FileCog, FileMinus2, FileOutput, FilePlus2, FileText, Gem, Landmark, ListPlus, LockKeyhole, Mail, MessageCircle, MessagesSquare, Package, Palette, Phone, Power, QrCode, ReceiptIndianRupee, ReceiptText, Search, ShoppingCart, Signature, Sparkles, Store, Trash2, Truck, Undo2, UserCog, UserLock, Users, Wallet, Warehouse, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { commit, download, getState, parseBackup, setStaffMode, staffMode, useStore } from '../store.ts'
import { hasCloud } from '../config.ts'
import { getMeta } from '../store.ts'
import { CloudCard, SignIn } from './Cloud.tsx'
import { Field, Fold, Form, Group, LateNum, Modal, NumInput, Page, PictureField, Secret, Seg, Switch, act, applySize, go, goBack, leaving, textSize, toast, useGuard } from '../ui.tsx'
import { DOC, emptyState, optOf, titled } from '../domain/types.ts'
import type { Business, Doc, DocType, Options, State } from '../domain/types.ts'
import { demoState, newBusiness } from '../domain/demo.ts'
import { niceDate, today, validGstin } from '../domain/util.ts'
import { PartyFields, StateSelect } from './Parties.tsx'
import { Letter, RupeeDown, RupeeUp } from './Cards.tsx'
import { Fit, Sheet } from './DocView.tsx'
import { blank } from './Docs.tsx'
import { calc } from '../domain/calc.ts'
import { isOwner, useCloud } from '../cloud.ts'
import { isApp, lockOn, openLink, phoneIsSafe, setLock, unlock } from '../native.ts'

function BusinessForm({ start, label, short, onSave }: { start: Business; label: string; short?: boolean; onSave: (b: Business) => void }) {
  const [b, set] = useState(start), up = (x: Partial<Business>) => set({ ...b, ...x })
  const [saved, setSaved] = useState(start)
  useGuard(!short && b !== saved, () => leaving(() => goBack('#/settings', true)))
  const need = b.reg !== 'unregistered', bad = need && !validGstin(b.gstin)
  const address = <Field label="Shop address" wide><textarea rows={2} value={b.address} onChange={e => up({ address: e.target.value })} /></Field>
  return <Form onSave={() => { if (bad) return toast('Please check the GST number, or choose “No GST”.', true); setSaved(b); onSave({ ...b, name: b.name.trim(), gstin: need ? b.gstin : '' }) }}>
    <div className="grid">
      <Field label="Shop name" wide><input required autoComplete="off" value={b.name} onChange={e => up({ name: e.target.value })} /></Field>
      {!short && <Field label="Line above the shop name" hint="Printed at the top of the bill, like HOTEL LINEN MANUFACTURERS" wide><input autoComplete="off" maxLength={80} value={b.tagline ?? ''} onChange={e => up({ tagline: e.target.value })} /></Field>}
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
        <Field label="Bank details" hint="One in each line, like Name: V Tex Impex, then IFSC Code:, Account No: and Bank:" wide><textarea rows={4} value={b.bank} onChange={e => up({ bank: e.target.value })} /></Field></div></Fold>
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
  const linked = !!getMeta(), [setup, setSetup] = useState(!hasCloud), { phase } = useCloud()
  return <div className="welcome"><div className="intro"><img src="/icon.svg" alt="" /><h1>Galla</h1><p>Bills, stock and money for your shop. {hasCloud ? 'The same records on your phone and computer, even when the internet drops.' : 'It works without internet, and your records stay on this device.'}</p></div>
    {!linked && !setup ? <div className="card"><h2>Sign in</h2><SignIn /><div className="or"><p>No connection, or want to look around first?</p><button className="btn" onClick={() => setSetup(true)}>Start without signing in</button></div></div>
    : linked && phase !== 'ok' ? <div className="card"><h2>Getting your records</h2><p>Your shop details and bills are on the way. {phase === 'offline' ? 'There is no internet now. They come as soon as it is back.' : 'This can take a minute.'}</p><CloudCard bare /></div>
    : <div className="card"><h2>About your shop</h2>{linked && <CloudCard bare />}<BusinessForm short start={{ ...newBusiness(), name: 'V Tex Impex', address: 'Karur, Tamil Nadu', reg: 'regular' }} label="Start" onSave={b => { act(s => ({ ...s, business: b })); go('/') }} />
      {!linked && <div className="or"><p>Just looking around?</p><button className="btn" onClick={() => { commit(demoState(), true); go('/') }}>Open a sample shop</button><Restore onLoaded={s => { commit(s, true); toast('Saved copy opened') }} /></div>}</div>}</div>
}
const SIZES = [['normal', 'Normal'], ['big', 'Big'], ['huge', 'Very big']] as const

/** Every on/off choice about bills, items and parties. Each one saves at once. */
export function Names({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (v: string[]) => void }) {
  const [n, setN] = useState(''), add = () => { const v = n.trim(); if (v && !value.includes(v)) onChange([...value, v]); setN('') }
  return <Group label={label} hint={hint} wide>{value.length > 0 && <ul className="rows">{value.map(v => <li key={v}><span>{v}</span><button type="button" className="icon-btn" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}><Trash2 /></button></li>)}</ul>}<div className="add-line"><input aria-label={`New box for ${label}`} autoComplete="off" value={n} onChange={e => setN(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} /><button type="button" className="btn" onClick={add}>Add</button></div></Group>
}
const COLOURS: [Business['theme'], string][] = [['ink', 'Black'], ['petrol', 'Blue-green'], ['maroon', 'Maroon'], ['blue', 'Blue'], ['green', 'Green'], ['purple', 'Purple']]
const useBiz = () => { const b = useStore().business!; const save = (x: Partial<Business>, say = '') => act(st => ({ ...st, business: { ...st.business!, ...x } }), say || undefined); return { b, o: optOf(b), save, opt: (x: Partial<Options>, say = '') => save({ opt: { ...b.opt, ...x } }, say) } }
type Flag = { [K in keyof Options]: Options[K] extends boolean ? K : never }[keyof Options]
/** On and off choices, each saved at once. */
function Flags({ list }: { list: [Flag, string, string, boolean?][] }) {
  const { o, opt } = useBiz()
  return <div className="switch-list">{list.map(([k, l, about, flip]) => <Switch key={k} on={flip ? !o[k] : o[k]} onChange={v => opt({ [k]: flip ? !v : v })}><span>{l}<small>{about}</small></span></Switch>)}</div>
}
export function BillBoxes() {
  const { o, opt } = useBiz()
  return <><Flags list={[['po', 'PO number', 'The customer’s order number'], ['eway', 'E-way bill number', 'Type it while making the bill'], ['free', 'Free quantity', 'Like buy 10, get 1 free'], ['mrp', 'Print MRP', 'If the item has one'], ['pictures', 'Show Item Image on Invoice', 'Small picture near the name'], ['receiver', 'Receiver’s signature', 'A place for the customer to sign'], ['balance', 'Show party balance on Invoice', 'Prints their total balance'], ['lastPrices', 'Show last 5 prices', 'What this party paid before']]} />
    <Names label="Your own boxes on bills" hint="Like Broker or Order by" value={o.docFields} onChange={docFields => opt({ docFields })} /></>
}
/** One or two boxes of the shop details, with a Save button. */
function Quick({ boxes }: { boxes: [keyof Business & ('phone' | 'email' | 'terms' | 'upi' | 'bank' | 'signatory'), string, string?, boolean?][] }) {
  const { b, save } = useBiz(), [v, set] = useState<Partial<Business>>({})
  return <Form onSave={() => { if (save(v, 'Saved')) goBack('#/settings/bills') }}><div className="stackup">{boxes.map(([k, l, hint, long]) => <Field key={k} label={l} hint={hint}>{long ? <textarea rows={5} value={(v[k] ?? b[k]) as string} onChange={e => set({ ...v, [k]: e.target.value })} /> : <input autoComplete="off" type={k === 'email' ? 'email' : 'text'} inputMode={k === 'phone' ? 'tel' : undefined} value={(v[k] ?? b[k]) as string} onChange={e => set({ ...v, [k]: k === 'upi' ? e.target.value.trim() : e.target.value })} />}</Field>)}</div><div className="modal-foot"><button className="btn primary big">Save</button></div></Form>
}
function Prefix() {
  const { o, opt } = useBiz(), [pre, setPre] = useState(o.prefix)
  return <><p className="sub">These letters come first in the number, like INV/26-27/001. You can also use a / inside, like VT/SL. Used from the next bill. Old bills keep their number. GST allows 16 letters in the whole number.</p><Form onSave={() => { if (Object.values(pre).some(v => v && !/^[A-Z][A-Z0-9/-]{0,4}$/.test(v))) return toast('Use 1 to 5 letters, numbers, / or -, starting with a letter.', true); const used = (Object.keys(DOC) as DocType[]).map(k => pre[k] || DOC[k].prefix); if (new Set(used).size < used.length) return toast('Two papers have the same letters. Make each one different.', true); opt({ prefix: pre }, 'Saved') }}><div className="grid three">{(Object.keys(DOC) as DocType[]).map(k => <Field key={k} label={titled(k)}><input autoComplete="off" maxLength={5} placeholder={DOC[k].prefix} value={pre[k] ?? ''} onChange={e => setPre({ ...pre, [k]: e.target.value.toUpperCase().trim() || undefined })} /></Field>)}</div><div className="modal-foot"><button className="btn primary big">Save</button></div></Form></>
}
/** The bill as it prints now. Uses the newest real bill, or an invented one. */
function Preview() {
  const s = useStore(), b = s.business!, d = s.docs.findLast(x => x.type === 'sale' && x.partyId && !x.cancelled) ?? s.docs.findLast(x => x.type === 'sale' && !x.cancelled)
  const made: Doc = { ...blank('sale', b), id: 'x', number: 'INV/26-27/001', series: '', seq: 1, convertedTo: '', cancelled: false, partyId: 'x', partyName: 'Sample Customer', partyAddress: 'Main Road, Karur', lines: [{ itemId: 'x', name: 'Cotton bedsheet', hsn: '6302', unit: 'PCS', qty: 2, rate: 65000, inclusive: false, disc: 0, gst: 5, cost: 0 }] } as Doc
  const show = d ?? made
  return <div className="peek"><Fit width={794}><Sheet d={show} b={b} due={calc(show).total} /></Fit></div>
}
const BILL: [string, string, string, LucideIcon][] = [['gov', 'Generate e-Way Bills & e-Invoices', 'Make the file, then upload it free on the government site', FileCheck2], ['theme', 'Theme & Color', '', Palette], ['prefix', 'Invoice Number Prefix', '', AlignLeft], ['phone', 'Phone Number on Invoice', '', Phone], ['email', 'Email on Invoice', '', Mail], ['terms', 'Terms and Conditions', '', ReceiptText], ['sign', 'Signature', '', Signature], ['bank', 'Bank Account & Payment QR', 'Choose the bank account and Payment QR, displayed on all new invoices.', Landmark], ['boxes', 'Invoice Details & Fields', 'PO number, item image, party balance and your own boxes', ListPlus], ['stock', 'Item Settings', 'Batch, serial number, godown and stock value', Package], ['points', 'Reward Points', '', Gem], ['days', 'Working Hours & Weekly Off', 'For staff salary', CalendarDays]]
function BillPart({ part }: { part: string }) {
  const { b, o, save, opt } = useBiz()
  if (part === 'theme') return <><section className="card stackup"><Group label="Theme"><Seg label="Design" value={o.design} options={[['shop', 'Our Bill'], ['lined', 'Stylish'], ['classic', 'GST Boxes'], ['modern', 'Modern'], ['boxed', 'With lines'], ['compact', 'Compact']]} onChange={design => opt({ design })} /></Group><Group label="Color"><div className="dots" role="group" aria-label="Colour">{COLOURS.map(([v, l]) => <button type="button" key={v} className={`dot-c ${v}`} aria-label={l} aria-pressed={b.theme === v} onClick={() => save({ theme: v })}>{b.theme === v && <Check />}</button>)}</div></Group></section><Preview /></>
  return <section className="card">{part === 'gov' ? <><h2>e-Way bill and e-Invoice</h2><p className="sub">Open a sales invoice, press the three dots, then E-way bill and e-invoice. Galla makes the file. Upload it on the government site, which is free. Direct filing from the app needs a paid service, so it is not here.</p><a className="btn primary" href="#/docs/sale">Open Sales Invoices</a></>
    : part === 'prefix' ? <Prefix /> : part === 'phone' ? <><Flags list={[['hidePhone', 'Show phone number on Invoice', 'Printed below the shop name', true]]} /><Quick boxes={[['phone', 'Phone Number']]} /></> : part === 'email' ? <><Flags list={[['hideEmail', 'Show email on Invoice', 'Printed below the shop name', true]]} /><Quick boxes={[['email', 'Email']]} /></>
    : part === 'terms' ? <Quick boxes={[['terms', 'Terms and Conditions', 'One in each line', true]]} /> : part === 'sign' ? <><PictureField label="Signature" value={b.sign} onChange={v => save({ sign: v || undefined }, 'Saved')} /><Quick boxes={[['signatory', 'Name under the signature']]} /></>
    : part === 'bank' ? <><Quick boxes={[['upi', 'UPI ID', 'Prints a QR code on unpaid bills, like name@bank'], ['bank', 'Bank details', 'One in each line, like Name:, IFSC Code:, Account No: and Bank:', true]]} /><p className="sub">More than one bank? Add them in <a className="link" href="#/cash">Cash & Bank</a>, and choose one on each bill.</p></>
    : part === 'boxes' ? <BillBoxes /> : part === 'stock' ? <><Flags list={[['batch', 'Batch and expiry', 'Keep stock by batch number'], ['serial', 'Serial or IMEI numbers', 'For machines and phones'], ['godown', 'Godowns', 'Stock in more than one place']]} /><Group label="Work out stock value with" wide><Seg label="Work out stock value with" value={o.valueAt} options={[['buy', 'Purchase price'], ['sell', 'Selling price']]} onChange={valueAt => opt({ valueAt })} /></Group><Names label="Your own boxes on items" hint="Like Colour, Size or Design number" value={o.itemFields} onChange={itemFields => opt({ itemFields })} /></>
    : part === 'points' ? <><p className="sub">Customers get points when a bill is fully paid. 1 point is worth ₹1 on a later bill.</p><Field label="Points for every ₹100" hint="0 means off"><NumInput value={o.loyalty} onChange={v => opt({ loyalty: Math.max(0, v) })} /></Field></>
    : <><Field label="Hours in a working day" hint="For extra hours pay"><LateNum max={24} value={o.hours} onSave={hours => opt({ hours }, 'Saved')} /></Field><Group label="Weekly off" wide><div className="chips">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => <button type="button" key={d} aria-pressed={o.weekOff.includes(i)} onClick={() => opt({ weekOff: o.weekOff.includes(i) ? o.weekOff.filter(x => x !== i) : [...o.weekOff, i] })}>{d}</button>)}</div></Group></>}</section>
}
/** Rows with an icon and an arrow, edge to edge on a phone. */
export const Rows = ({ list }: { list: [string, string, string, LucideIcon, (() => void)?][] }) => <section className="flat-list"><ul className="choices">{list.map(([h, l, about, I, run]) => { const x = <><I aria-hidden /><span>{l}{about && <small>{about}</small>}</span><ChevronRight aria-hidden /></>; return <li key={l}>{run ? <button type="button" onClick={run}>{x}</button> : <a href={`#/${h}`}>{x}</a>}</li> })}</ul></section>
/** Light protection for a shared counter device. It hides screens; it does not encrypt anything. */
function StaffCard() {
  const [name, setName] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState('')
  return <section className="card"><h2>Staff mode for this device</h2><p className="sub">Staff can make bills and see stock on this device. Reports, cash, expenses, payroll and settings stay hidden until you type the PIN. This hides screens only. For full safety, do not give staff your sign-in.</p><Form onSave={() => { if (!/^\d{4,}$/.test(pin)) return toast('Use a PIN of 4 or more numbers.', true); if (pin !== again) return toast('The two PINs are not the same. Type them again.', true); setStaffMode({ name: name.trim(), pin }); go('/') }}><div className="grid"><Field label="Staff name" hint="Shown in the audit trail"><input required autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="PIN to come back"><Secret required inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></Field><Field label="Type the PIN again"><Secret required inputMode="numeric" autoComplete="off" value={again} onChange={e => setAgain(e.target.value)} /></Field></div>{!getMeta() && !isApp && <p className="note">Write the PIN down. You are not signed in, so a forgotten PIN cannot be reset on this device.</p>}<div className="modal-foot"><button className="btn">Turn on staff mode</button></div></Form></section>
}
export function Unlock() {
  const [pin, setPin] = useState(''), m = staffMode(), [lost, setLost] = useState(false), [pw, setPw] = useState(''), linked = !!getMeta()
  const free = () => { setStaffMode(null); toast('Staff mode is off') }
  const byPhone = async () => { const r = await phoneIsSafe(); if (r.ok && r.secure) free(); else toast(r.secure ? 'The phone lock was not confirmed.' : 'This phone has no screen lock, so it cannot be used here.', true) }
  const byPassword = async () => { try { if (await isOwner(pw)) free(); else toast('That password is not right.', true) } catch (e) { toast((e as Error).message, true) } }
  return <Page title="For the owner" sub={`This device is in staff mode for ${m?.name}`}><section className="card"><Form onSave={() => { if (pin === m?.pin) { setStaffMode(null); toast('Staff mode is off') } else { setPin(''); toast('That PIN is not right.', true) } }}><div className="grid"><Field label="PIN"><Secret required autoFocus inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></Field></div><div className="modal-foot">{(linked || isApp) && <button type="button" className="btn" onClick={() => (linked ? setLost(true) : void byPhone())}>Forgot PIN</button>}<button className="btn primary">Open everything</button></div></Form></section>{lost && <Modal title="Forgot the PIN?" onClose={() => setLost(false)}><p>Type the password of {getMeta()?.email}. This needs internet.</p><Form onSave={() => void byPassword()}><Field label="Password"><Secret required autoFocus autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field><div className="modal-foot"><button className="btn primary">Turn off staff mode</button></div></Form></Modal>}</Page>
}
const PAGES: [string, string, string, LucideIcon][] = [['business', 'Business & GST Settings', 'Name, GST number, logo and address', Building2], ['bills', 'Invoice Settings', 'Theme, color, prefix, terms, bank and QR', FileCog], ['party', 'Party Settings', 'Extra fields, balance and greetings', Users], ['account', 'Account Settings', 'Name, app lock, letter size and backup', UserCog], ['users', 'Manage User', 'Let staff make bills on this device', UserLock], ['backup', 'Data Backup', 'Sign in, save a copy, restore', CloudCheck]]
const MORE_PAGES: Record<string, string> = { help: 'Help' }
const HELP: [string, string][] = [['Make a bill', 'Press + Bill / Invoice. Choose the party, press Add Items, press ADD on each item, then Generate Bill. The bill starts as Unpaid.'], ['Record money you received', 'Open the bill and press Record Manually. Or press Received Payment on the Dashboard and choose the party.'], ['Sell without a name', 'In Select Party, choose Cash Sale. That bill is saved as fully paid.'], ['Send a bill on WhatsApp', 'Open the bill and press Share. To ask for the money, press Share Payment Link.'], ['Print a bill', 'Open the bill and press Print. Choose the paper size just above Done.'], ['Fix or cancel a bill', 'Open the bill. The pencil changes it. The red bin cancels it. The number stays on record, because GST needs it.'], ['Add stock', 'Make a Purchase, or open the item and press Add Stock.'], ['Change the bill design', 'More, Invoice Settings, Theme & Color.'], ['Use it on another phone or computer', 'Sign in with the same email there. Bills appear by themselves.']]
function Account() {
  const { b, save } = useBiz(), [name, setName] = useState(b.signatory), [phone, setPhone] = useState(b.phone), [size, setSize] = useState(textSize), [lock, setOn] = useState(lockOn), m = getMeta(), c = useCloud()
  const flip = async (v: boolean) => { const r = await phoneIsSafe(); if (v && !r.secure) return toast('First set a PIN, pattern or fingerprint in your phone settings. App Lock uses that.', true); if (!r.ok) return toast('The phone lock was not confirmed.', true); setLock(v); setOn(v); toast(v ? 'App Lock is on' : 'App Lock is off') }
  return <><section className="card"><Form onSave={() => save({ signatory: name.trim(), phone: phone.trim() }, 'Saved')}><div className="stackup"><Field label="Name"><input autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Mobile Number"><input inputMode="tel" autoComplete="off" value={phone} onChange={e => setPhone(e.target.value)} /></Field></div>{(name !== b.signatory || phone !== b.phone) && <div className="modal-foot"><button className="btn primary big">Save</button></div>}</Form></section>
    {isApp && <section className="card lock-row"><LockKeyhole aria-hidden /><Switch on={lock} onChange={v => void flip(v)}><span>App Lock<small>Secure your account by using existing phone password or fingerprint</small></span></Switch></section>}
    <Rows list={[['settings/backup', m ? 'Data Backup: ON' : 'Data Backup: OFF', m ? `Your bills are saved online, even if your phone is lost.${c.last ? ` Last backup at ${new Date(c.last).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}` : 'Your bills are only on this device. Sign in to keep them safe.', m ? CloudCheck : CloudOff], ['settings/backup', m ? 'Log Out' : 'Sign In', '', Power]]} />
    <section className="card"><h2>Letter size</h2><p className="sub">Only for this device.</p><Seg label="Letter size" value={size} options={SIZES.map(([v, l]) => [v, l])} onChange={v => { applySize(v); setSize(v) }} /></section></>
}
function PartySettings() {
  return <><Rows list={[['settings/party/fields', 'Add Fields to Party', 'Add extra fields to every party. Eg: Area, Agent or Licence No.', AlignLeft]]} />
    <section className="card"><Flags list={[['balance', 'Show party balance on Invoice', 'Prints what they owe in total below the bill'], ['lastPrices', 'Show last 5 prices', 'What this party paid before, while making a bill']]} /></section>
    <Rows list={[['marketing', 'Send Greetings', 'Send wishes and offers to parties on WhatsApp', MessagesSquare]]} /><Rows list={[['parties/transporter', 'Transporters', 'Lorry services that carry your goods', Truck]]} /></>
}
export function Settings({ page = '', part = '' }: { page?: string; part?: string }) {
  if (page === 'device') page = 'account'
  const s = useStore(), linked = !!getMeta(), [load, setLoad] = useState<State | null>(null), [wipe, setWipe] = useState(false), [typed, setTyped] = useState('')
  const backup = () => download(`galla-backup-${today()}.json`, JSON.stringify({ app: 'galla', version: 2, savedOn: today(), data: getState() }), 'application/json'), cur = PAGES.find(p => p[0] === page)
  const sub = page === 'bills' ? BILL.find(x => x[0] === part) : undefined
  if (sub) return <Page look="part" title={sub[1]} back="#/settings/bills"><BillPart part={part} /></Page>
  if (page === 'party' && part) return <Page look="part" title="Add Fields to Party" back="#/settings/party"><section className="card"><PartyFields /></section></Page>
  if (MORE_PAGES[page]) return <Page title="Help" back="#/more"><div className="folds">{HELP.map(([q, a]) => <Fold key={q} title={q}><p>{a}</p></Fold>)}</div></Page>
  if (!cur) return <Page title="Settings"><CloudCard /><Rows list={PAGES.map(([h, l, about, I]) => [`settings/${h}`, l, about, I])} /></Page>
  return <Page look={page} title={cur[1]} back="#/settings">
    {page === 'business' && <section className="card"><BusinessForm start={s.business!} label="Save details" onSave={b => act(x => ({ ...x, business: { ...b, opt: x.business!.opt, theme: x.business!.theme, terms: x.business!.terms } }), 'Details saved. New bills will use them.')} /></section>}
    {page === 'bills' && <><a className="own-theme" href="#/settings/bills/theme">Create your own Invoice Theme<ChevronRight aria-hidden /></a><Preview /><Rows list={BILL.map(([h, l, about, I]) => [`settings/bills/${h}`, l, about, I])} /></>}
    {page === 'party' && <PartySettings />}{page === 'account' && <Account />}{page === 'users' && <StaffCard />}
    {page === 'backup' && <><CloudCard /><section className="card"><h2>Keep a copy</h2><p className="sub">{linked ? 'Your bills are also saved online. Still save a copy every week. It helps if something is deleted by mistake.' : 'Your bills are only on this device. If it breaks, they are gone. Save a copy often and keep it somewhere else.'}</p><div className="actions left"><button className="btn primary" onClick={backup}>Save a copy now</button><Restore onLoaded={setLoad} /></div></section>
      {!linked && <section className="card"><h2>Start over</h2><p className="sub">Erases every bill, person, item and payment on this device.</p><button className="btn danger" onClick={() => setWipe(true)}>Erase everything</button></section>}</>}
    {load && <Modal title="Replace your records?" onClose={() => setLoad(null)}><p>The backup is for {load.business!.name}, with {load.docs.length} bills and other papers{load.docs.length > 0 && `, the latest dated ${niceDate(load.docs.map(d => d.date).sort().at(-1)!)}`}. It replaces everything now on this device{linked && ', in the online database and on your other devices'}.</p><div className="modal-foot"><button className="btn" onClick={() => setLoad(null)}>Keep current records</button><button className="btn danger" onClick={() => { commit(load, true); setLoad(null); toast('Saved copy opened'); go('/') }}>Replace records</button></div></Modal>}
    {wipe && <Modal title="Erase everything?" onClose={() => setWipe(false)}><p>This cannot be undone. Save a copy first if you may need these bills.</p><Field label="Type ERASE to confirm"><input value={typed} onChange={e => setTyped(e.target.value)} /></Field><div className="modal-foot"><button className="btn" onClick={backup}>Download backup</button><button className="btn danger" disabled={typed !== 'ERASE'} onClick={() => { commit(emptyState(), true); go('/') }}>Erase everything</button></div></Modal>}
  </Page>
}
export function More() {
  const b = useStore().business!, staff = !!staffMode(), say = toast
  const others: [string, string, string, LucideIcon, (() => void)?][] = [['calculator', 'Calculator', '', CalculatorIcon], ['', 'HSN Code Finder', 'Opens the GST website', Search, () => openLink(say, 'https://services.gst.gov.in/services/searchhsnsac')], ['godowns', 'Godowns', '', Warehouse], ['parties/transporter', 'Transporters', '', Truck]]
  return <Page root look="more" title="More"><section className="shop-top"><div><h2>{b.name}</h2>{!staff && <a href="#/settings/business">Business & GST Settings<ChevronRight aria-hidden /></a>}</div><Letter name={b.name} picture={b.logo} /></section>
    <Rows list={[['help', 'Help', '', CircleHelp], ['docs/all', 'All Transactions', '', ReceiptIndianRupee], ...(staff ? [] : [['reports', 'Reports', '', ChartColumn] as [string, string, string, LucideIcon]])]} />
    {!staff && <><h2 className="label">Settings</h2><Rows list={[['settings/bills', 'Invoice Settings', '', FileCog], ['settings/account', 'Account Settings', '', UserCog], ['reminders', 'Reminders', '', Bell], ['settings/users', 'Manage User', '', UserLock], ['settings/party', 'Party Settings', '', Users], ['settings/backup', 'Data Backup', '', CloudCheck], ['docs/all/cancelled', 'Recover Deleted Invoices', '', ArchiveRestore]]} /></>}
    <h2 className="label">Others</h2><Rows list={others} />{staff && <Rows list={[['settings', 'Turn off staff mode', 'Needs the PIN', UserLock]]} />}</Page>
}
type Spot = [link: string, name: string, icon: LucideIcon | typeof RupeeDown]
/** Everything beyond billing, grouped as round buttons. */
export function Grow() {
  const staff = !!staffMode(), hide = /^(reports|cash|expenses|staff|settings|autos)/
  const groups: [string, Spot[]][] = [
    ['Marketing & Sales', [['marketing', 'WhatsApp Marketing', MessageCircle], ['settings/bills/points', 'Reward Points', Gem], ['reminders', 'Notes and Reminders', CalendarCheck], ['store', 'Online Store', Store]]],
    ['Accounting', [['cash', 'Cash & Bank', Landmark], ['expenses', 'Expenses', Wallet], ['reports', 'Reports', ChartColumn], ['autos', 'Automated Bills', CalendarClock], ['calculator', 'Calculator', CalculatorIcon], ['godowns', 'Godowns', Warehouse], ['parties/transporter', 'Transporters', Truck]]],
    ['Sales', [['docs/sale', 'Sales Invoices', ReceiptIndianRupee], ['payments/in', 'Payment In', RupeeDown], ['docs/quote', 'Quotations', FileText], ['docs/proforma', 'Proforma Invoices', FileOutput], ['docs/challan', 'Delivery Challans', Truck], ['docs/saleReturn', 'Sales Returns', Undo2], ['docs/creditNote', 'Credit Notes', FileMinus2], ['pos', 'Counter', Zap]]],
    ['Purchases', [['docs/purchase', 'Purchase Invoices', ShoppingCart], ['payments/out', 'Payment Out', RupeeUp], ['docs/po', 'Purchase Orders', ClipboardList], ['docs/purchaseReturn', 'Purchase Returns', Undo2], ['docs/debitNote', 'Debit Notes', FilePlus2]]]]
  const best: Spot[] = ([['upi', 'Online Payments', QrCode], ['settings/bills/gov', 'e-Invoice', FileCheck2], ['staff', 'Staff Attendance & Payroll', CalendarCheck]] as Spot[]).filter(x => !staff || !hide.test(x[0]))
  return <Page root look="you" title="For You"><section className="you-top"><h2>For You <Sparkles aria-hidden /></h2><p>Features designed specially for your business</p></section>
    <section className="card best"><h3>Recommended for you</h3><nav aria-label="Recommended">{best.map(([h, l, I]) => <a key={h} href={`#/${h}`}><i><I aria-hidden /></i>{l}</a>)}</nav></section>
    {groups.map(([g, list]) => <section className="card spots" key={g}><h3>{g}</h3><nav aria-label={g}>{list.filter(x => !staff || !hide.test(x[0])).map(([h, l, I]) => <a key={h} href={`#/${h}`}><i><I aria-hidden /></i>{l}</a>)}</nav></section>)}</Page>
}
/** Shown when the app opens with App Lock on. */
/** The lock over an open screen, so nothing half typed is lost. */
export function LockCover({ onOpen }: { onOpen: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return createPortal(<dialog ref={ref} className="lock-screen" aria-label="Galla is locked" onCancel={e => e.preventDefault()}><Lock onOpen={onOpen} /></dialog>, document.body)
}
export function Lock({ onOpen }: { onOpen: () => void }) {
  const ask = () => void unlock().then(ok => { if (ok) onOpen() })
  useEffect(ask, [])
  return <div className="locked"><img src="/icon.svg" alt="" /><h1>Galla is locked</h1><button type="button" className="btn primary big" onClick={ask}>Unlock</button></div>
}
