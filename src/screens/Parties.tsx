import { useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, CalendarPlus, Check, Link2, MessageCircle, Pencil, Phone, Plus, Printer, StickyNote, Trash2 } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, DateField, Empty, Field, FileButton, Fold, Form, Grid, Group, Menu, Modal, NumInput, Page, SearchBox, Seg, Switch, Tabs, act, go, toast } from '../ui.tsx'
import { DOC, isBack, optOf, stockQty } from '../domain/types.ts'
import type { Business, Party } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { partiesFrom } from '../domain/files.ts'
import { shareLedger } from './Share.tsx'
import { deleteParty, derive, partyLedger, saveParty } from '../domain/ledger.ts'
import { STATES, addDays, money, niceDate, qtyText, today, uid, validGstin } from '../domain/util.ts'
import { PaymentForm } from './Money.tsx'

export const waLink = (phone: string, text: string) => { const p = phone.replace(/\D/g, ''); return `https://wa.me/${p.length === 10 ? '91' + p : p}?text=${encodeURIComponent(text)}` }
export const remind = (b: Business, name: string, due: number) => `Hello ${name}, this is a reminder from ${b.name}. Your balance is ${money(due)}.${b.upi ? ` You can pay by UPI to ${b.upi}.` : ''} Thank you.`

export function PartyForm({ party, kind = 'customer', name = '', onClose, onSaved }: { party?: Party; kind?: Party['kind']; name?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const s = useStore(), o = optOf(s.business), cats = [...new Set(s.parties.map(x => x.category))].filter((c): c is string => !!c)
  const [p, set] = useState<Party>(party ?? { id: uid(), name, kind, phone: '', gstin: '', address: '', state: s.business!.state, opening: 0 })
  const [owes, setOwes] = useState(p.opening ? p.opening > 0 : p.kind === 'customer')
  const up = (x: Partial<Party>) => set({ ...p, ...x })
  const carrier = p.kind === 'transporter'
  // A transporter ID has 15 characters too, but not always the GSTIN pattern.
  const bad = !!p.gstin && (carrier ? p.gstin.length !== 15 : !validGstin(p.gstin))
  return <Modal title={party ? `Change ${party.name}` : carrier ? 'New transporter' : p.kind === 'customer' ? 'New customer' : 'New supplier'} onClose={onClose}>
    <Form onSave={() => { if (bad) return; const v = { ...p, ship: p.ship?.map(x => x.trim()).filter(Boolean), opening: carrier ? 0 : Math.abs(p.opening) * (owes ? 1 : -1) }; if (act(x => saveParty(x, v), `${p.name.trim()} saved`)) { onSaved?.(p.id); onClose() } }}>
      <div className="grid">
        {!carrier && <Group label="This person" wide><Seg label="This person" value={p.kind} options={[['customer', 'Buys from us'], ['supplier', 'Sells to us']]} onChange={v => { up({ kind: v }); if (!p.opening) setOwes(v === 'customer') }} /></Group>}
        <Field label="Name" wide><input required autoFocus autoComplete="off" value={p.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Phone number" hint={carrier ? undefined : 'To send bills on WhatsApp'}><input inputMode="tel" autoComplete="off" value={p.phone} onChange={e => up({ phone: e.target.value })} /></Field>
        <Field label={carrier ? 'GST number or transporter ID' : 'GST number (GSTIN)'} hint="Leave empty if they have none" error={bad && p.gstin.length >= 15 ? 'This number is not correct. Check each letter.' : bad ? `Type all 15 letters and numbers (${p.gstin.length} so far)` : undefined}><input maxLength={15} autoComplete="off" autoCapitalize="characters" value={p.gstin} onChange={e => { const g = e.target.value.toUpperCase().trim(); up({ gstin: g, ...(validGstin(g) ? { state: g.slice(0, 2) } : {}) }) }} /></Field>
        <Field label="Address" wide><textarea rows={2} value={p.address} onChange={e => up({ address: e.target.value })} /></Field>
        {!carrier && <Group label="State" wide><StateSelect value={p.state} onChange={v => up({ state: v })} /></Group>}
      </div>
      {!carrier && <><Fold title="Credit limit, category and more" about="Credit period, PAN, email, delivery addresses" open={!!(p.creditLimit || p.creditDays || p.category || p.pan || p.email || p.ship?.length)}><div className="grid">
        <Field label="Credit limit" hint="Warns you when they owe more than this. 0 means no limit"><NumInput moneyValue value={p.creditLimit ?? 0} onChange={v => up({ creditLimit: Math.abs(v) })} /></Field>
        <Field label="Credit period (days)" hint={`Empty means ${s.business!.dueDays} days, from Settings`}><NumInput value={p.creditDays ?? 0} onChange={v => up({ creditDays: Math.max(0, Math.floor(v)) })} /></Field>
        <div><Field label="Party category" hint="Like Wholesale or Export"><input autoComplete="off" value={p.category ?? ''} onChange={e => up({ category: e.target.value })} /></Field>{cats.length > 0 && <div className="chips">{cats.slice(0, 6).map(c => <button type="button" key={c} aria-pressed={c === p.category} onClick={() => up({ category: c })}>{c}</button>)}</div>}</div>
        <Field label="PAN number"><input autoComplete="off" maxLength={10} autoCapitalize="characters" value={p.pan ?? ''} onChange={e => up({ pan: e.target.value.toUpperCase().trim() })} /></Field>
        <Field label="Email"><input type="email" autoComplete="off" value={p.email ?? ''} onChange={e => up({ email: e.target.value })} /></Field>
        <Field label="PIN code" hint="Needed for e-way bills"><input inputMode="numeric" maxLength={6} autoComplete="off" value={p.pin ?? ''} onChange={e => up({ pin: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Contact person"><input autoComplete="off" value={p.contact ?? ''} onChange={e => up({ contact: e.target.value })} /></Field>
        <Group label="Birthday" hint="You are reminded on the Dashboard"><DateField label="Birthday" none="Not set" value={p.dob ?? ''} onChange={v => up({ dob: v })} /></Group>
        {(p.ship ?? []).map((a, i) => <div className="wide ship" key={i}><Field label={`Delivery address ${i + 1}`}><textarea rows={2} value={a} onChange={e => up({ ship: p.ship!.map((x, j) => (j === i ? e.target.value : x)) })} /></Field><button type="button" className="icon-btn" aria-label={`Remove delivery address ${i + 1}`} onClick={() => up({ ship: p.ship!.filter((_, j) => j !== i) })}><Trash2 /></button></div>)}
        <div className="wide"><button type="button" className="btn small" onClick={() => up({ ship: [...(p.ship ?? []), ''] })}><Plus />Add delivery address</button></div>
        {o.partyFields.map(f => <Field key={f} label={f}><input autoComplete="off" value={p.fields?.[f] ?? ''} onChange={e => up({ fields: { ...p.fields, [f]: e.target.value } })} /></Field>)}
        {party && <div className="wide"><Switch on={!p.off} onChange={v => up({ off: !v })}>Active. Switch off to hide this party from new bills</Switch></div>}
      </div></Fold>
      <Fold title="Opening balance" about="Money pending from before you used Galla" open={!!p.opening}><div className="grid">
        <Field label="Opening balance"><NumInput moneyValue value={Math.abs(p.opening)} onChange={v => up({ opening: Math.abs(v) })} /></Field>
        <Group label="Who has to pay?"><Seg label="Who has to pay?" value={owes ? '1' : '0'} options={[['1', 'They pay us'], ['0', 'We pay them']]} onChange={v => setOwes(v === '1')} /></Group></div></Fold></>}
      <div className="modal-foot">{party && <button type="button" className="btn danger" onClick={() => { if (act(x => deleteParty(x, p.id), 'Deleted')) { onClose(); go(carrier ? '/parties/transporter' : '/parties') } }}>Delete</button>}<button className="btn primary">Save</button></div>
    </Form>
  </Modal>
}
const STATE_LIST = Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => [c, n] as [string, string])
export const StateSelect = ({ value, onChange, disabled, label = 'State' }: { value: string; onChange: (v: string) => void; disabled?: boolean; label?: string }) => <Choice label={label} value={value} disabled={disabled} options={STATE_LIST} onChange={onChange} />

export const Balance = ({ v }: { v: number }) => <span className="bal"><b className={v > 0 ? 'in' : v < 0 ? 'out' : ''}>{money(Math.abs(v))}</b><small>{v > 0 ? 'They have to pay' : v < 0 ? 'We have to pay' : 'Nothing pending'}</small></span>

type Show = 'all' | 'customer' | 'supplier' | 'owe' | 'pay' | 'off'
export function ImportModal<T>({ title, about, sample, read, onSave, onClose }: { title: string; about: string; sample: string; read: (t: string) => { good: T[]; bad: string[] }; onSave: (x: T[]) => boolean; onClose: () => void }) {
  const [text, setText] = useState(''), [r, setR] = useState<{ good: T[]; bad: string[] } | null>(null)
  const go = (t: string) => { try { setR(read(t)) } catch (e) { toast((e as Error).message, true) } }
  return <Modal title={title} onClose={onClose}>{r ? <><p><b>{r.good.length}</b> ready to add.{r.bad.length > 0 && ` ${r.bad.length} left out:`}</p>{r.bad.length > 0 && <ul className="rows">{r.bad.slice(0, 30).map((b, i) => <li key={i}><span>{b}</span></li>)}</ul>}
      <div className="modal-foot"><button type="button" className="btn" onClick={() => setR(null)}>Back</button><button type="button" className="btn primary" disabled={!r.good.length} onClick={() => { if (onSave(r.good)) onClose() }}>Add {r.good.length}</button></div></>
    : <><p>{about}</p><p className="note"><b>First row:</b> {sample}</p><div className="actions left"><FileButton primary label="Choose CSV file" accept=".csv,.txt,text/csv,text/plain" onText={go} /></div>
      <p className="or-line">In Excel, use File, Save As, CSV. Or copy the cells in Excel and paste them here:</p><textarea rows={5} aria-label="Paste from Excel" value={text} onChange={e => setText(e.target.value)} /><div className="modal-foot"><button type="button" className="btn primary" disabled={!text.trim()} onClick={() => go(text)}>Check the list</button></div></>}</Modal>
}
export function Parties({ show = '' }: { show?: string }) {
  const s = useStore(), bal = derive(s).balance
  const [q, setQ] = useState(''), [f, setF] = useState<Show>(show === 'owe' || show === 'pay' ? show : 'all'), [cat, setCat] = useState(''), [add, setAdd] = useState(false), [load, setLoad] = useState(false)
  if (show === 'transporter') return <Transporters />
  const people = s.parties.filter(p => p.kind !== 'transporter'), live = people.filter(p => !p.off), cats = [...new Set(live.map(p => p.category))].filter((c): c is string => !!c)
  const of = (p: Party) => bal.get(p.id) ?? 0, fits = (p: Party) => f === 'off' ? p.off : !p.off && (f === 'all' || (f === 'owe' ? of(p) > 0 : f === 'pay' ? of(p) < 0 : p.kind === f))
  const list = people.filter(p => fits(p) && (!cat || p.category === cat) && `${p.name} ${p.phone} ${p.gstin}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => f === 'owe' || f === 'pay' ? Math.abs(of(b)) - Math.abs(of(a)) : a.name.localeCompare(b.name))
  const OPTS: [Show, string][] = [['all', 'All'], ['customer', 'Customers'], ['supplier', 'Suppliers'], ...(people.some(p => p.off) ? [['off', 'Inactive'] as [Show, string]] : [])]
  const sum = (k: 1 | -1) => people.reduce((a, p) => a + Math.max(0, k * of(p)), 0)
  return <Page title="Parties" sub="Your customers and suppliers" actions={<><Menu label="More" items={[{ l: 'Add many from Excel', about: 'Upload a CSV file or paste from Excel', I: Plus, run: () => setLoad(true) }, { l: 'Party wise outstanding', about: 'Report you can print or save', I: Printer, href: '#/reports/parties' }]} /><button className="btn primary" onClick={() => setAdd(true)}><Plus />Create party</button></>}>
    {people.length > 0 && <><section className="figures"><button type="button" aria-pressed={f === 'all'} onClick={() => setF('all')}><span>All parties</span><b>{live.length}</b></button><button type="button" aria-pressed={f === 'owe'} onClick={() => setF('owe')}><span>To collect</span><b className="in">{money(sum(1))}</b></button><button type="button" aria-pressed={f === 'pay'} onClick={() => setF('pay')}><span>To pay</span><b className="out">{money(sum(-1))}</b></button></section>
      <div className="filters"><SearchBox value={q} onChange={setQ} label="Find by name, phone or GST number" /><div className="chips">{OPTS.map(([v, l]) => <button key={v} aria-pressed={f === v} onClick={() => setF(v)}>{l}</button>)}</div>{cats.length > 0 && <div className="narrow"><Choice label="Category" value={cat} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} /></div>}</div></>}
    <section className="card">{list.length ? <Grid heads={[{ h: 'Party name' }, { h: 'Category', wide: true }, { h: 'Phone', wide: true }, { h: 'Type', wide: true }, { h: 'Balance', r: true }]} rows={list.map(p => ({ id: p.id, href: `#/party/${p.id}`, cells: [p.name, p.category || '', p.phone, p.kind === 'customer' ? 'Customer' : 'Supplier', <Balance key="b" v={of(p)} />] }))} />
      : people.length ? <Empty title="Nobody found" text="Try a shorter name, or press All." /> : <Empty title="Nobody here yet" text="Add the customers you sell to and the suppliers you buy from." />}</section>
    {add && <PartyForm kind={f === 'supplier' || f === 'pay' ? 'supplier' : 'customer'} onClose={() => setAdd(false)} />}
    {load && <ImportModal title="Add many parties" about="Only the name is needed. Columns can be in any order." sample="Party name, Phone, GSTIN, Address, Type (customer or supplier), Opening balance, Category" read={x => partiesFrom(x, s)} onSave={xs => act(x => ({ ...x, parties: [...x.parties, ...xs] }), `${xs.length} parties added`)} onClose={() => setLoad(false)} />}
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

type Tab = 'all' | 'ledger' | 'items' | 'details'
export function PartyPage({ party: p }: { party: Party }) {
  const s = useStore(), d = derive(s), bal = d.balance.get(p.id) ?? 0, o = optOf(s.business)
  const [edit, setEdit] = useState(false), [pay, setPay] = useState<'in' | 'out' | null>(null), [tab, setTab] = useState<Tab>('all'), [note, setNote] = useState(''), [visit, setVisit] = useState<{ date: string; time: string; title: string } | null>(null)
  const b = s.business!, buys = p.kind === 'customer', points = d.points.get(p.id) ?? 0
  const papers = s.docs.filter(x => x.partyId === p.id).sort((x, y) => y.date.localeCompare(x.date) || y.seq - x.seq), rows = partyLedger(s, p)
  const items = new Map<string, { name: string; sold: number; sale: number; bought: number; buy: number }>()
  for (const x of papers) if (!x.cancelled && DOC[x.type].pay) calc(x).lines.forEach((c, i) => { const l = x.lines[i], m = items.get(l.itemId || l.name) ?? { name: l.name, sold: 0, sale: 0, bought: 0, buy: 0 }, k = isBack(x.type) ? -1 : 1, q = DOC[x.type].stock ? k * stockQty(l) : 0; if (DOC[x.type].side === 'sale') { m.sold += q; m.sale += k * c.total } else { m.bought += q; m.buy += k * c.total } items.set(l.itemId || l.name, m) })
  const save = (x: Partial<Party>, done: string) => act(st => saveParty(st, { ...st.parties.find(y => y.id === p.id)!, ...x }), done)
  const pays = [<button key="in" className="btn" onClick={() => setPay('in')}><ArrowDownToLine />Payment in</button>, <button key="out" className="btn" onClick={() => setPay('out')}><ArrowUpFromLine />Payment out</button>]
  const info: [string, string | undefined][] = [['Phone', p.phone], ['Email', p.email], ['GST number', p.gstin], ['PAN', p.pan], ['Billing address', [p.address, STATES[p.state], p.pin].filter(Boolean).join(', ')], ...(p.ship ?? []).map((x, i): [string, string] => [`Delivery address ${i + 1}`, x]), ['Category', p.category], ['Credit period', p.creditDays ? `${p.creditDays} days` : ''], ['Credit limit', p.creditLimit ? money(p.creditLimit) : ''], ['Contact person', p.contact], ['Birthday', niceDate(p.dob ?? '')], ...o.partyFields.map((f): [string, string | undefined] => [f, p.fields?.[f]])]
  return <Page title={p.name} sub={[buys ? 'Customer' : 'Supplier', p.category, p.off && 'Inactive'].filter(Boolean).join(', ')} back="#/parties" actions={<><Menu label="Share" items={[
      { l: 'Send statement on WhatsApp', about: 'A link that opens their ledger, without any login', I: Link2, run: () => void shareLedger(s, p) }, { l: 'Print or save statement', about: 'Choose the dates, then print or save as PDF', I: Printer, href: `#/reports/statement?party=${p.id}` }]} /><button className="btn" onClick={() => setEdit(true)}><Pencil />Edit</button></>}>
    <section className="card summary"><Balance v={bal} />{o.loyalty > 0 && buys && <span className="bal"><b>{points}</b><small>Reward points</small></span>}{!!p.creditLimit && bal > p.creditLimit && <span className="badge bad">Over the credit limit</span>}{bal > 0 && <a className="btn wa" target="_blank" rel="noreferrer" href={waLink(p.phone, remind(b, p.name, bal))}><MessageCircle />Remind on WhatsApp</a>}</section>
    <div className="doc-acts"><a className="btn primary" href={`#/new/${buys ? 'sale' : 'purchase'}?party=${p.id}`}><Plus />{buys ? 'Sales invoice' : 'Purchase invoice'}</a>{buys ? pays : pays.reverse()}</div>
    <Tabs value={tab} onChange={setTab} options={[['all', 'Transactions'], ['ledger', 'Ledger'], ['items', 'Item wise'], ['details', 'Profile']]} />
    {tab === 'all' && <section className="card">{papers.length ? <Grid heads={[{ h: 'Paper' }, { h: 'Date', wide: true }, { h: 'Number', wide: true }, { h: 'Amount', r: true }]} rows={papers.map(x => ({ id: x.id, href: `#/doc/${x.id}`, off: x.cancelled, cells: [<>{DOC[x.type].simple}<small className="thin">{niceDate(x.date)}, {x.number}</small></>, niceDate(x.date), x.number, money(calc(x).total)] }))} /> : <Empty title="Nothing yet" text="Bills with this party will show here." />}</section>}
    {tab === 'ledger' && <section className="card"><Grid first={200} heads={[{ h: 'Details' }, { h: 'Date', wide: true }, { h: 'Debit', r: true }, { h: 'Credit', r: true }, { h: 'Balance', r: true, wide: true }]} rows={rows.filter(r => r.debit || r.credit).reverse().map((r, i) => ({ id: String(i), href: r.href || undefined, cells: [<>{r.label}<small className="thin">{niceDate(r.date)}</small></>, niceDate(r.date), r.debit ? money(r.debit) : '', r.credit ? money(r.credit) : '', `${money(Math.abs(r.balance))} ${r.balance > 0 ? 'to get' : r.balance < 0 ? 'to pay' : ''}`] }))} /></section>}
    {tab === 'items' && <section className="card">{items.size ? <Grid heads={[{ h: 'Item' }, { h: 'Sold', r: true }, { h: 'Sales', r: true }, { h: 'Bought', r: true, wide: true }, { h: 'Purchases', r: true, wide: true }]} rows={[...items].map(([id, m]) => ({ id, cells: [m.name, qtyText(m.sold), money(m.sale), qtyText(m.bought), money(m.buy)] }))} /> : <Empty title="Nothing yet" text="Items on their bills will show here." />}</section>}
    {tab === 'details' && <><section className="card"><dl className="facts">{info.filter(x => x[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
      <section className="card"><h2>Notes</h2><Form onSave={() => { if (note.trim() && save({ notes: [{ id: uid(), date: today(), text: note.trim() }, ...(p.notes ?? [])] }, 'Note saved')) setNote('') }}><div className="add-line"><Field label="New note"><input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} /></Field><button className="btn"><StickyNote />Save note</button></div></Form>
        <ul className="rows">{(p.notes ?? []).map(n => <li key={n.id}><span>{n.text}<small>{niceDate(n.date)}</small></span><button type="button" className="icon-btn" aria-label={`Delete note ${n.text}`} onClick={() => save({ notes: p.notes!.filter(x => x.id !== n.id) }, 'Note deleted')}><Trash2 /></button></li>)}</ul></section>
      <section className="card"><h2>Appointments</h2><p className="sub">Shown on the Dashboard on the day.</p><ul className="rows">{(p.visits ?? []).map(v => <li key={v.id} className={v.done ? 'off' : ''}><span>{v.title}<small>{niceDate(v.date)}{v.time && `, ${v.time}`}</small></span><button type="button" className="icon-btn" aria-label={v.done ? `Mark ${v.title} not done` : `Mark ${v.title} done`} onClick={() => save({ visits: p.visits!.map(x => (x.id === v.id ? { ...x, done: !x.done } : x)) }, 'Saved')}><Check /></button><button type="button" className="icon-btn" aria-label={`Delete ${v.title}`} onClick={() => save({ visits: p.visits!.filter(x => x.id !== v.id) }, 'Deleted')}><Trash2 /></button></li>)}</ul><button type="button" className="btn" onClick={() => setVisit({ date: addDays(today(), 1), time: '', title: '' })}><CalendarPlus />Add appointment</button></section></>}
    {visit && <Modal title="Appointment" onClose={() => setVisit(null)}><Form onSave={() => { if (save({ visits: [...(p.visits ?? []), { id: uid(), ...visit, title: visit.title.trim() }].sort((x, y) => x.date.localeCompare(y.date)) }, 'Appointment saved')) setVisit(null) }}><div className="grid"><Field label="What for?" wide><input required autoFocus autoComplete="off" value={visit.title} onChange={e => setVisit({ ...visit, title: e.target.value })} /></Field><Group label="Date"><DateField label="Date" value={visit.date} onChange={v => setVisit({ ...visit, date: v })} /></Group><Field label="Time"><input autoComplete="off" placeholder="11 AM" value={visit.time} onChange={e => setVisit({ ...visit, time: e.target.value })} /></Field></div><div className="modal-foot"><button className="btn primary">Save</button></div></Form></Modal>}
    {edit && <PartyForm party={p} onClose={() => setEdit(false)} />}{pay && <PaymentForm dir={pay} partyId={p.id} onClose={() => setPay(null)} />}
  </Page>
}
