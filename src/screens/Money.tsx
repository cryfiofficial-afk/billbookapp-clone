import { useState } from 'react'
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Landmark, MessageCircle, Pencil, Plus, Printer, SlidersHorizontal, Square, SquareCheckBig, Trash2 } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, DateField, Empty, Field, FileButton, Fold, Form, Grid, Group, Menu, Modal, NumInput, Page, Picker, SearchBox, Seg, Switch, act, go, toast } from '../ui.tsx'
import { EXPENSE_CATEGORIES, GST_RATES, MODES, settles } from '../domain/types.ts'
import type { Account, Expense, Mode, Payment } from '../domain/types.ts'
import { addPayment, addTransfer, deletePayment, derive, payBills, saveAccount, saveExpense } from '../domain/ledger.ts'
import { expenseTax } from '../domain/reports.ts'
import { bankFrom } from '../domain/files.ts'
import type { BankLine } from '../domain/files.ts'
import { daysBetween, fyOf, inWords, money, niceDate, today, uid, validGstin } from '../domain/util.ts'
import { RangePick, allTime } from './Reports.tsx'
import { waLink } from './Parties.tsx'

export interface Way { mode: Mode; acc: string }
export const useBanks = (): [string, string][] => { const s = useStore(); return [['', 'Main bank'], ...s.accounts.filter(a => !a.off).map((a): [string, string] => [a.id, a.name])] }
/** How it was paid, and into which bank when there is more than one. */
export function PayWith({ value, onChange }: { value: Way; onChange: (w: Way) => void }) {
  const banks = useBanks()
  return <><Group label="Payment mode" wide><Seg label="Payment mode" value={value.mode} options={MODES.map(m => [m, m])} onChange={mode => onChange({ ...value, mode })} /></Group>
    {value.mode !== 'Cash' && banks.length > 1 && <Group label="Bank account"><Choice label="Bank account" value={value.acc} options={banks} onChange={acc => onChange({ ...value, acc })} /></Group>}</>
}

export function PaymentForm({ dir, partyId = '', docId = '', amount: start, date: day, mode: how, onClose, onDone }: { dir: 'in' | 'out'; partyId?: string; docId?: string; amount?: number; date?: string; mode?: Mode; onClose: () => void; onDone?: () => void }) {
  const s = useStore(), d = derive(s), doc = s.docs.find(x => x.id === docId)
  const [party, setParty] = useState(partyId)
  const bal = (d.balance.get(party) ?? 0) * (dir === 'in' ? 1 : -1)
  const [amount, setAmount] = useState(start ?? (doc ? d.due.get(docId) ?? 0 : Math.max(0, bal))), [disc, setDisc] = useState(0), [tds, setTds] = useState(0), [picked, setPicked] = useState<string[]>([])
  const [way, setWay] = useState<Way>({ mode: how ?? 'Cash', acc: '' }), [date, setDate] = useState(day ?? today()), [note, setNote] = useState('')
  const p = s.parties.find(x => x.id === party), open = doc ? [] : s.docs.filter(x => x.partyId === party && party && x.type === (dir === 'in' ? 'sale' : 'purchase') && (d.due.get(x.id) ?? 0) > 0).sort((a, b) => a.date.localeCompare(b.date))
  const tick = (id: string) => { const next = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]; setPicked(next); if (start === undefined) setAmount(next.length ? next.reduce((a, x) => a + (d.due.get(x) ?? 0), 0) - disc - tds : Math.max(0, bal)) }
  const save = () => {
    if (!party) return toast('Choose a party first.', true)
    const x = { dir, date, partyId: party, amount, mode: way.mode, note, ...(way.acc && way.mode !== 'Cash' ? { acc: way.acc } : {}), ...(disc ? { disc } : {}), ...(tds ? { tds } : {}) }
    if (act(st => (docId || !picked.length ? addPayment(st, { ...x, docId }) : payBills(st, x, picked)), `${money(amount)} saved`)) { onDone?.(); onClose() }
  }
  return <Modal title={dir === 'in' ? 'Payment in' : 'Payment out'} onClose={onClose}>
    <Form onSave={save}>
      <div className="grid">
        <Group label={dir === 'in' ? 'Who paid you?' : 'Whom did you pay?'} wide>{p ? <div className="chosen"><span>{p.name}<small>{doc ? `${doc.number}, ${money(d.due.get(docId) ?? 0)} left to pay` : bal > 0 ? `${money(bal)} ${dir === 'in' ? 'they have to pay' : 'we have to pay'}` : 'Nothing pending, so this is kept as an advance'}</small></span>{!partyId && <button type="button" className="btn small" onClick={() => { setParty(''); setPicked([]) }}>Change</button>}</div>
          : <Picker autoFocus placeholder="Find party" options={s.parties.filter(x => x.kind !== 'transporter').map(x => ({ id: x.id, name: x.name, meta: x.phone }))} onPick={id => { setParty(id); if (start === undefined) setAmount(Math.max(0, (d.balance.get(id) ?? 0) * (dir === 'in' ? 1 : -1))) }} />}</Group>
        <Field label="Amount" wide><NumInput moneyValue value={amount} onChange={setAmount} /></Field><PayWith value={way} onChange={setWay} />
        <Group label="Date"><DateField label="Date" value={date} onChange={setDate} /></Group><Field label="Note"><input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} placeholder="If you want" /></Field>
      </div>
      {open.length > 0 && <Fold title="Choose which bills this is for" about={picked.length ? `${picked.length} chosen` : 'If you choose none, the oldest unpaid bills are cleared first'}><ul className="choices">{open.map(x => <li key={x.id}><button type="button" aria-pressed={false} onClick={() => tick(x.id)}>{picked.includes(x.id) ? <SquareCheckBig aria-label="Chosen" /> : <Square aria-label="Not chosen" />}<span>{x.number}<small>{niceDate(x.date)}</small></span><b>{money(d.due.get(x.id)!)}</b></button></li>)}</ul></Fold>}
      <Fold title="Discount or TDS" about="Clears the bill without money"><div className="grid"><Field label={dir === 'in' ? 'Discount you gave' : 'Discount you got'}><NumInput moneyValue value={disc} onChange={v => setDisc(Math.abs(v))} /></Field><Field label={dir === 'in' ? 'TDS they cut' : 'TDS you cut'}><NumInput moneyValue value={tds} onChange={v => setTds(Math.abs(v))} /></Field></div>{disc + tds > 0 && <p className="note">{money(amount + disc + tds)} is cleared from the balance.</p>}</Fold>
      <div className="modal-foot"><button className="btn primary">Save</button></div>
    </Form></Modal>
}

/** Receipt or voucher for one payment number. */
export function Receipt({ list, onClose }: { list: Payment[]; onClose: () => void }) {
  const s = useStore(), b = s.business!, p = list[0], total = list.reduce((a, x) => a + x.amount, 0), disc = list.reduce((a, x) => a + (x.disc ?? 0), 0), tds = list.reduce((a, x) => a + (x.tds ?? 0), 0), party = s.parties.find(x => x.id === p.partyId), docs = list.map(x => s.docs.find(d => d.id === x.docId)?.number).filter(Boolean), inn = p.dir === 'in', [ask, setAsk] = useState(false)
  const text = `${b.name}\n${inn ? 'We received' : 'We paid'} ${money(total)} ${inn ? 'from' : 'to'} ${p.partyName} on ${niceDate(p.date)} by ${p.mode}.\nReceipt ${p.number}${docs.length ? `\nFor ${docs.join(', ')}` : ''}\nThank you.`
  return <Modal title={p.number} onClose={onClose}><style>{'@page{size:A5 landscape;margin:10mm;@top-left{content:" "}@bottom-left{content:" "}}'}</style>
    <article className="sheet receipt"><h2>{b.name}</h2><p>{b.address}</p><p>{b.phone}</p><h3>{inn ? 'Payment receipt' : 'Payment voucher'}</h3><dl className="facts">{([['Number', p.number], ['Date', niceDate(p.date)], [inn ? 'Received from' : 'Paid to', p.partyName], ['Amount', `${money(total)}. ${inWords(total)}`], ['Mode', p.mode], ['For', docs.join(', ') || 'On account'], ['Discount', disc ? money(disc) : ''], ['TDS', tds ? money(tds) : ''], ['Note', p.note]] as [string, string][]).filter(x => x[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="sign"><span>For {b.name}</span><i /><small>{b.signatory || 'Authorised signatory'}</small></div></article>
    <div className="modal-foot noprint">{p.partyId && <button className="btn danger" onClick={() => setAsk(true)}>Delete</button>}<a className="btn wa" target="_blank" rel="noreferrer" href={waLink(party?.phone ?? '', text)}><MessageCircle />WhatsApp</a><button className="btn primary" onClick={() => print()}><Printer />Print</button></div>
    {ask && <Modal title={`Delete ${p.number}?`} onClose={() => setAsk(false)}><p>{money(total)} goes back to unpaid for {p.partyName}. You cannot undo this.</p><div className="modal-foot"><button className="btn" onClick={() => setAsk(false)}>No, keep it</button><button className="btn danger" onClick={() => { if (act(st => list.reduce((a, x) => deletePayment(a, x.id), st), 'Payment deleted')) onClose() }}>Yes, delete it</button></div></Modal>}</Modal>
}
export function Payments({ dir, open }: { dir: 'in' | 'out'; open?: boolean }) {
  const s = useStore(), [add, setAdd] = useState(!!open), [q, setQ] = useState(''), [range, setRange] = useState(allTime), [see, setSee] = useState('')
  const groups = new Map<string, Payment[]>()
  for (const p of s.payments) if (p.dir === dir && p.date >= range.from && p.date <= range.to && `${p.partyName} ${p.number} ${p.note}`.toLowerCase().includes(q.toLowerCase())) groups.set(p.number, [...(groups.get(p.number) ?? []), p])
  const list = [...groups.values()].reverse().sort((a, b) => b[0].date.localeCompare(a[0].date)), total = list.flat().reduce((a, p) => a + p.amount, 0), name = dir === 'in' ? 'Payment in' : 'Payment out', cur = groups.get(see)
  return <Page title={name} sub={dir === 'in' ? 'Money that came to you' : 'Money you paid to suppliers'} actions={<button className="btn primary" onClick={() => setAdd(true)}><Plus />Create {name.toLowerCase()}</button>}>
    <div className="filters"><SearchBox value={q} onChange={setQ} label="Find by party or number" /><RangePick value={range} onChange={setRange} all /></div>
    <section className="card">{list.length ? <><p className="sub">{list.length} payments, {money(total)}</p><Grid heads={[{ h: 'Party' }, { h: 'Date', wide: true }, { h: 'Number', wide: true }, { h: 'Mode', wide: true }, { h: 'Amount', r: true }]} rows={list.map(g => ({ id: g[0].number, run: () => setSee(g[0].number), cells: [<>{g[0].partyName}<small className="thin">{niceDate(g[0].date)}, {g[0].mode}</small></>, niceDate(g[0].date), g[0].number, g[0].mode, <>{money(g.reduce((a, p) => a + p.amount, 0))}{g.some(p => settles(p) !== p.amount) && <small>and {money(g.reduce((a, p) => a + settles(p) - p.amount, 0))} off</small>}</>] }))} /></> : <Empty title="Nothing here yet" text="Payments will show here." />}</section>
    {add && <PaymentForm dir={dir} onClose={() => { setAdd(false); if (open) go(`/payments/${dir}`) }} />}{cur && <Receipt list={cur} onClose={() => setSee('')} />}
  </Page>
}

/* ---------- Expenses ---------- */
function ExpenseForm({ start, onClose }: { start?: Expense; onClose: () => void }) {
  const s = useStore(), b = s.business!, next = 1 + Math.max(0, ...s.expenses.map(x => Number(x.number?.split('-').at(-1)) || 0))
  const [e, set] = useState<Omit<Expense, 'id'> & { id?: string }>(start ?? { date: today(), category: 'Rent', amount: 0, mode: 'Cash', note: '', number: `EXP-${fyOf(today())}-${next}` }), up = (x: Partial<Expense>) => set({ ...e, ...x }), [own, setOwn] = useState('')
  const cats = [...new Set([...EXPENSE_CATEGORIES, 'GST paid', ...s.expenses.map(x => x.category), e.category])], lines = e.lines ?? [], bad = !!e.gstin && !validGstin(e.gstin)
  return <Modal title={start ? 'Edit expense' : 'Create expense'} onClose={onClose}><Form onSave={() => { if (bad) return toast('The GST number is not correct.', true); if (act(x => saveExpense(x, { ...e, category: own.trim() || e.category, lines: lines.length ? lines : undefined }), 'Expense saved')) onClose() }}>
    <div className="grid"><Group label="Category"><Choice label="Category" value={e.category} options={cats.map(c => [c, c])} onChange={category => up({ category })} /></Group><Field label="Or a new category"><input autoComplete="off" value={own} onChange={x => setOwn(x.target.value)} /></Field>
      <Field label="Amount" hint={lines.length ? 'Added up from the items below' : undefined}><NumInput autoFocus moneyValue disabled={lines.length > 0} value={e.amount} onChange={amount => up({ amount })} /></Field><Group label="Date"><DateField label="Date" value={e.date} onChange={date => up({ date })} /></Group>
      <PayWith value={{ mode: e.mode, acc: e.acc ?? '' }} onChange={w => up(w)} /><Field label="Note" wide><input autoComplete="off" value={e.note} onChange={x => up({ note: x.target.value })} /></Field></div>
    <Fold title="Items in this expense" about="If you want to list them" open={lines.length > 0}>{lines.map((l, i) => <div className="bulk two" key={i}><Field label="Item"><input autoComplete="off" value={l.name} onChange={x => up({ lines: lines.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)) })} /></Field><Field label="Amount"><NumInput moneyValue value={l.amount} onChange={v => { const ls = lines.map((y, j) => (j === i ? { ...y, amount: v } : y)); up({ lines: ls, amount: ls.reduce((a, y) => a + y.amount, 0) }) }} /></Field><button type="button" className="icon-btn" aria-label="Remove this item" onClick={() => { const ls = lines.filter((_, j) => j !== i); up({ lines: ls, amount: ls.length ? ls.reduce((a, y) => a + y.amount, 0) : e.amount }) }}><Trash2 /></button></div>)}<button type="button" className="btn small" onClick={() => up({ lines: [...lines, { name: '', amount: 0 }] })}><Plus />Add item</button></Fold>
    <Fold title="GST bill" about="If the shop gave you a GST bill" open={!!e.gst}><div className="grid"><Group label="GST rate inside the amount"><Choice label="GST rate" value={String(e.gst ?? 0)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST'])} onChange={v => up({ gst: Number(v) || undefined })} /></Group><Field label="Bill number"><input autoComplete="off" value={e.billNo ?? ''} onChange={x => up({ billNo: x.target.value })} /></Field><Field label="Paid to"><input autoComplete="off" value={e.seller ?? ''} onChange={x => up({ seller: x.target.value })} /></Field><Field label="Their GST number" hint="Needed to claim the GST back" error={bad && e.gstin!.length === 15 ? 'This number is not correct.' : undefined}><input maxLength={15} autoComplete="off" value={e.gstin ?? ''} onChange={x => { const g = x.target.value.toUpperCase().trim(); up({ gstin: g, interstate: validGstin(g) ? g.slice(0, 2) !== b.state : false }) }} /></Field></div>{!!e.gst && <p className="note">GST in this amount: {money(expenseTax(e as Expense).tax)}</p>}</Fold>
    <div className="modal-foot">{start && <button type="button" className="btn danger" onClick={() => { if (act(x => ({ ...x, expenses: x.expenses.filter(y => y.id !== start.id) }), 'Expense deleted')) onClose() }}>Delete</button>}<button className="btn primary">Save expense</button></div></Form></Modal>
}
export function Expenses({ open }: { open?: boolean }) {
  const s = useStore(), [form, setForm] = useState<Expense | 'new' | null>(open ? 'new' : null), [cat, setCat] = useState(''), [q, setQ] = useState(''), [range, setRange] = useState(allTime)
  const list = s.expenses.filter(e => (!cat || e.category === cat) && e.date >= range.from && e.date <= range.to && `${e.category} ${e.note} ${e.seller ?? ''} ${e.number ?? ''}`.toLowerCase().includes(q.toLowerCase())).reverse().sort((a, b) => b.date.localeCompare(a.date)), cats = [...new Set(s.expenses.map(e => e.category))]
  return <Page title="Expenses" sub="Rent, electricity and other costs" actions={<button className="btn primary" onClick={() => setForm('new')}><Plus />Create expense</button>}>
    <div className="filters"><SearchBox value={q} onChange={setQ} label="Find an expense" /><RangePick value={range} onChange={setRange} all />{cats.length > 1 && <div className="narrow"><Choice label="Category" value={cat} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} /></div>}</div>
    <section className="card">{list.length ? <><p className="sub">{list.length} expenses, {money(list.reduce((a, e) => a + e.amount, 0))}</p><Grid heads={[{ h: 'Category' }, { h: 'Date', wide: true }, { h: 'Number', wide: true }, { h: 'Note', wide: true }, { h: 'Mode', wide: true }, { h: 'Amount', r: true }]} rows={list.map(e => ({ id: e.id, run: () => setForm(e), cells: [<>{e.category}<small className="thin">{niceDate(e.date)}</small></>, niceDate(e.date), e.number ?? '', [e.seller, e.note].filter(Boolean).join(', '), e.mode, money(e.amount)] }))} /></> : <Empty title="Nothing here yet" text="Shop expenses will show here." />}</section>
    {form && <ExpenseForm start={form === 'new' ? undefined : form} onClose={() => { setForm(null); if (open) go('/expenses') }} />}</Page>
}

/* ---------- Cash and bank ---------- */
function MoveForm({ adjust, onClose }: { adjust?: boolean; onClose: () => void }) {
  const banks = useBanks(), all: [string, string][] = [['cash', 'Cash in hand'], ...banks], s = useStore(), d = derive(s)
  const [from, setFrom] = useState('cash'), [to, setTo] = useState(adjust ? 'cash' : ''), [amount, setAmount] = useState(0), [date, setDate] = useState(today()), [note, setNote] = useState(''), [dir, setDir] = useState<'add' | 'cut'>('add'), has = (a: string) => (a === 'cash' ? d.cash : d.accounts.get(a) ?? 0)
  return <Modal title={adjust ? 'Add or reduce money' : 'Transfer money'} onClose={onClose}><Form onSave={() => { if (act(x => addTransfer(x, adjust ? { kind: 'adjust', to, amount: dir === 'add' ? amount : -amount, date, note } : { kind: 'move', from, to, amount, date, note }), 'Saved')) onClose() }}>
    <div className="grid">{adjust ? <><Group label="Account"><Choice label="Account" value={to} options={all} onChange={setTo} /></Group><Group label="What do you want to do?"><Seg label="What do you want to do?" value={dir} options={[['add', 'Add money'], ['cut', 'Reduce money']]} onChange={setDir} /></Group></> : <><Group label="From" hint={`${money(has(from))} there now`}><Choice label="From" value={from} options={all} onChange={setFrom} /></Group><Group label="To" hint={`${money(has(to))} there now`}><Choice label="To" value={to} options={all} onChange={setTo} /></Group></>}
      <Field label="Amount"><NumInput moneyValue value={amount} onChange={v => setAmount(Math.abs(v))} /></Field><Group label="Date"><DateField label="Date" value={date} onChange={setDate} /></Group><Field label="Note" wide><input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} placeholder={adjust ? 'Like owner’s money, or loan' : 'If you want'} /></Field></div>
    <div className="modal-foot"><button className="btn primary">Save</button></div></Form></Modal>
}
function AccountForm({ start, onClose }: { start: Account; onClose: () => void }) {
  const [a, set] = useState(start), up = (x: Partial<Account>) => set({ ...a, ...x })
  return <Modal title={start.name || 'Add bank account'} onClose={onClose}><Form onSave={() => { if (act(x => saveAccount(x, a), 'Account saved')) onClose() }}><div className="grid"><Field label="Account name" hint="Like HDFC Current"><input required autoFocus autoComplete="off" value={a.name} onChange={e => up({ name: e.target.value })} /></Field><Field label="Opening balance"><NumInput moneyValue value={a.opening} onChange={opening => up({ opening })} /></Field><Field label="Bank name"><input autoComplete="off" value={a.bank} onChange={e => up({ bank: e.target.value })} /></Field><Field label="Account number"><input inputMode="numeric" autoComplete="off" value={a.number} onChange={e => up({ number: e.target.value })} /></Field><Field label="IFSC code"><input autoComplete="off" value={a.ifsc} onChange={e => up({ ifsc: e.target.value.toUpperCase().trim() })} /></Field><Field label="UPI ID"><input autoComplete="off" value={a.upi} onChange={e => up({ upi: e.target.value.trim() })} /></Field><div className="wide"><Switch on={!a.off} onChange={v => up({ off: !v })}>Active</Switch></div></div><div className="modal-foot"><button className="btn primary">Save</button></div></Form></Modal>
}
/** Matches the bank's own list with ours, one line at a time. */
function Reconcile({ onClose }: { onClose: () => void }) {
  const s = useStore(), d = derive(s), [acc, setAcc] = useState(''), banks = useBanks(), [lines, setLines] = useState<BankLine[] | null>(null), [done, setDone] = useState<number[]>([]), [pay, setPay] = useState<{ i: number; party: string; doc: string } | null>(null)
  const ours = [...s.payments.filter(p => p.mode !== 'Cash' && (p.acc ?? '') === acc).map(p => ({ id: p.id, date: p.date, v: p.dir === 'in' ? p.amount : -p.amount, n: p.partyName })), ...s.expenses.filter(e => e.mode !== 'Cash' && (e.acc ?? '') === acc).map(e => ({ id: e.id, date: e.date, v: -e.amount, n: e.category }))], used = new Set<string>()
  const rows = (lines ?? []).map((l, i) => {
    const hit = ours.filter(o => !used.has(o.id) && o.v === l.amount && Math.abs(daysBetween(o.date, l.date)) <= 5).sort((a, b) => Math.abs(daysBetween(a.date, l.date)) - Math.abs(daysBetween(b.date, l.date)))[0]
    if (hit) used.add(hit.id)
    const text = l.text.toLowerCase(), bill = hit ? undefined : s.docs.find(x => x.type === (l.amount > 0 ? 'sale' : 'purchase') && d.due.get(x.id) === Math.abs(l.amount)), party = hit ? undefined : s.parties.find(p => p.kind !== 'transporter' && p.name.length > 3 && text.includes(p.name.toLowerCase().split(' ')[0]) && p.name.split(' ')[0].length > 3)
    return { l, i, hit, bill, party }
  }), left = rows.filter(r => !r.hit && !done.includes(r.i)), cur = pay && lines ? lines[pay.i] : null
  return <Modal title="Match bank statement" onClose={onClose}>{!lines ? <><p>Download the statement from your bank as CSV, then choose it here. If the bank gives Excel, open it and save it as CSV.</p>{banks.length > 1 && <Group label="Bank account"><Choice label="Bank account" value={acc} options={banks} onChange={setAcc} /></Group>}<div className="actions left"><FileButton primary label="Choose statement" accept=".csv,.txt,text/csv" onText={t => { const l = bankFrom(t); if (!l.length) throw new Error('No payments were found in this file.'); setLines(l) }} /></div></>
    : <><p><b>{rows.length - left.length}</b> of {rows.length} are already in Galla. {left.length ? 'These are not:' : 'Everything matches.'}</p><ul className="rows">{left.map(({ l, i, bill, party }) => <li key={i}><span>{l.text || 'No details'}<small>{niceDate(l.date)}{bill ? `. Same amount as ${bill.number}, ${bill.partyName}` : party ? `. May be ${party.name}` : ''}</small></span><b className={l.amount > 0 ? 'in' : 'out'}>{money(l.amount)}</b><button className="btn small" onClick={() => setPay({ i, party: bill?.partyId ?? party?.id ?? '', doc: bill?.id ?? '' })}>Add</button><button className="btn small" onClick={() => setDone([...done, i])}>Skip</button></li>)}</ul></>}
    {pay && cur && <PaymentForm dir={cur.amount > 0 ? 'in' : 'out'} partyId={pay.party} docId={pay.doc} amount={Math.abs(cur.amount)} date={cur.date} mode="Bank" onDone={() => setDone([...done, pay.i])} onClose={() => setPay(null)} />}</Modal>
}
export function CashBank() {
  const s = useStore(), d = derive(s), [acc, setAcc] = useState('all'), [open, setOpen] = useState<'' | 'move' | 'adjust' | 'match'>(''), [form, setForm] = useState<Account | null>(null), [range, setRange] = useState(allTime)
  const name = (a: string) => (a === 'cash' ? 'Cash in hand' : a ? s.accounts.find(x => x.id === a)?.name ?? 'Main bank' : 'Main bank'), at = (m: Mode, a?: string) => (m === 'Cash' ? 'cash' : s.accounts.some(x => x.id === a) ? a! : '')
  const rows = [
    ...s.payments.filter(p => p.amount).map(p => ({ id: p.id, date: p.date, what: p.partyName, about: p.dir === 'in' ? 'Payment in' : 'Payment out', acc: at(p.mode, p.acc), v: p.dir === 'in' ? p.amount : -p.amount, del: null as (() => void) | null })),
    ...s.expenses.map(e => ({ id: e.id, date: e.date, what: e.category, about: 'Expense', acc: at(e.mode, e.acc), v: -e.amount, del: null })),
    ...s.staffPays.filter(p => p.kind !== 'cut').map(p => ({ id: p.id, date: p.date, what: s.staff.find(x => x.id === p.staffId)?.name ?? 'Staff', about: `Staff ${p.kind}`, acc: at(p.mode, p.acc), v: p.kind === 'repay' ? p.amount : -p.amount, del: null })),
    ...s.transfers.flatMap(t => { const del = () => act(x => ({ ...x, transfers: x.transfers.filter(y => y.id !== t.id) }), 'Entry deleted'); const [f, to] = t.kind === 'deposit' ? ['cash', ''] : t.kind === 'withdraw' ? ['', 'cash'] : [t.from ?? '', t.to ?? '']
      return t.kind === 'adjust' ? [{ id: t.id, date: t.date, what: t.note || (t.amount > 0 ? 'Money added' : 'Money reduced'), about: 'Adjusted', acc: t.to ?? 'cash', v: t.amount, del }] : [{ id: t.id + 'f', date: t.date, what: `To ${name(to)}`, about: t.note || 'Transfer', acc: f, v: -t.amount, del }, { id: t.id + 't', date: t.date, what: `From ${name(f)}`, about: t.note || 'Transfer', acc: to, v: t.amount, del }] }),
  ].filter(r => (acc === 'all' || r.acc === acc) && r.date >= range.from && r.date <= range.to).reverse().sort((a, b) => b.date.localeCompare(a.date))
  const cards: [string, string, number][] = [['cash', 'Cash in hand', d.cash], ['', 'Main bank', d.accounts.get('') ?? 0], ...s.accounts.filter(a => !a.off).map((a): [string, string, number] => [a.id, a.name, d.accounts.get(a.id) ?? 0])], cur = s.accounts.find(a => a.id === acc)
  return <Page title="Cash & Bank" sub={`${money(d.cash + d.bank)} in total`} actions={<><Menu label="More" items={[{ l: 'Add or reduce money', about: 'Owner’s money, loans and corrections', I: SlidersHorizontal, run: () => setOpen('adjust') }, { l: 'Match bank statement', about: 'Find payments you forgot to enter', I: Landmark, run: () => setOpen('match') }, { l: 'Add bank account', about: 'If you use more than one bank', I: Plus, run: () => setForm({ id: uid(), name: '', opening: 0, bank: '', number: '', ifsc: '', upi: '' }) }]} /><button className="btn primary" onClick={() => setOpen('move')}><ArrowLeftRight />Transfer money</button></>}>
    <section className="figures">{cards.map(([id, l, v]) => <button type="button" key={id || 'main'} aria-pressed={acc === id} onClick={() => setAcc(acc === id ? 'all' : id)}><span>{l}</span><b>{money(v)}</b></button>)}</section>
    <div className="doc-acts"><a className="btn" href="#/payments/in/new"><ArrowDownToLine />Payment in</a><a className="btn" href="#/payments/out/new"><ArrowUpFromLine />Payment out</a><a className="btn" href="#/expenses/new"><Plus />Expense</a>{cur && <button className="btn" onClick={() => setForm(cur)}><Pencil />Edit {cur.name}</button>}</div>
    <div className="filters"><RangePick value={range} onChange={setRange} all /></div>
    <section className="card"><h2>{acc === 'all' ? 'All transactions' : name(acc)}</h2>{rows.length ? <Grid heads={[{ h: 'Details' }, { h: 'Date', wide: true }, { h: 'Type', wide: true }, { h: 'Account', wide: true }, { h: 'Amount', r: true }, { h: '', r: true }]} rows={rows.map(r => ({ id: r.id, cells: [<>{r.what}<small className="thin">{niceDate(r.date)}, {name(r.acc)}</small></>, niceDate(r.date), r.about, name(r.acc), <b key="v" className={r.v > 0 ? 'in' : 'out'}>{r.v > 0 ? '+' : ''}{money(r.v)}</b>, r.del && <button className="icon-btn" aria-label={`Delete ${r.what}`} onClick={r.del}><Trash2 /></button>] }))} /> : <Empty title="Nothing here yet" text="Money you receive or pay will show here." />}</section>
    {open === 'move' && <MoveForm onClose={() => setOpen('')} />}{open === 'adjust' && <MoveForm adjust onClose={() => setOpen('')} />}{open === 'match' && <Reconcile onClose={() => setOpen('')} />}{form && <AccountForm start={form} onClose={() => setForm(null)} />}
  </Page>
}
