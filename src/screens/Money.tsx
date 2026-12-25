import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useStore } from '../store.ts'
import { Empty, Field, Modal, NumInput, Page, Picker, Seg, act } from '../ui.tsx'
import { EXPENSE_CATEGORIES, MODES } from '../domain/types.ts'
import type { Mode } from '../domain/types.ts'
import { addPayment, addTransfer, deletePayment, derive, saveExpense } from '../domain/ledger.ts'
import { money, niceDate, today } from '../domain/util.ts'

export const ModeSelect = ({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) => <select value={value} onChange={e => onChange(e.target.value as Mode)}>{MODES.map(m => <option key={m}>{m}</option>)}</select>

export function PaymentForm({ dir, partyId = '', docId = '', onClose }: { dir: 'in' | 'out'; partyId?: string; docId?: string; onClose: () => void }) {
  const s = useStore(), d = derive(s), doc = s.docs.find(x => x.id === docId)
  const [party, setParty] = useState(partyId)
  const bal = (d.balance.get(party) ?? 0) * (dir === 'in' ? 1 : -1)
  const [amount, setAmount] = useState(doc ? d.due.get(docId) ?? 0 : Math.max(0, bal))
  const [mode, setMode] = useState<Mode>('Cash'), [date, setDate] = useState(today()), [note, setNote] = useState('')
  const p = s.parties.find(x => x.id === party)
  return <Modal title={dir === 'in' ? 'Receive payment' : 'Make payment'} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); if (act(x => addPayment(x, { dir, date, partyId: party, amount, mode, note, docId }), 'Payment saved')) onClose() }}>
      <div className="grid">
        <Field label="Party" wide>{p ? <div className="chosen"><span>{p.name}<small>{doc ? `${doc.number}, ${money(d.due.get(docId) ?? 0)} due` : bal > 0 ? `${money(bal)} ${dir === 'in' ? 'to collect' : 'to pay'}` : 'Nothing due, so this is an advance'}</small></span>{!partyId && <button type="button" className="btn small" onClick={() => setParty('')}>Change</button>}</div>
          : <Picker autoFocus placeholder="Search parties" options={s.parties.map(x => ({ id: x.id, name: x.name, meta: x.phone }))} onPick={id => { setParty(id); setAmount(Math.max(0, (d.balance.get(id) ?? 0) * (dir === 'in' ? 1 : -1))) }} />}</Field>
        <Field label="Amount (₹)"><NumInput moneyValue value={amount} onChange={setAmount} /></Field><Field label="Paid by"><ModeSelect value={mode} onChange={setMode} /></Field>
        <Field label="Date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field><Field label="Note"><input value={note} onChange={e => setNote(e.target.value)} placeholder="Reference number" /></Field>
      </div>{!doc && <p className="sub">This settles the oldest unpaid bills first.</p>}
      <div className="modal-foot"><button className="btn primary">Save payment</button></div>
    </form></Modal>
}
function ExpenseForm({ onClose }: { onClose: () => void }) {
  const [e, set] = useState({ date: today(), category: 'Rent', amount: 0, mode: 'Cash' as Mode, note: '' })
  return <Modal title="New expense" onClose={onClose}><form onSubmit={ev => { ev.preventDefault(); if (act(x => saveExpense(x, e), 'Expense saved')) onClose() }}>
    <div className="grid"><Field label="Amount (₹)"><NumInput autoFocus moneyValue value={e.amount} onChange={amount => set({ ...e, amount })} /></Field><Field label="Category"><select value={e.category} onChange={x => set({ ...e, category: x.target.value })}>{EXPENSE_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></Field>
      <Field label="Date"><input type="date" required value={e.date} onChange={x => set({ ...e, date: x.target.value })} /></Field><Field label="Paid by"><ModeSelect value={e.mode} onChange={mode => set({ ...e, mode })} /></Field><Field label="Note" wide><input value={e.note} onChange={x => set({ ...e, note: x.target.value })} /></Field></div>
    <div className="modal-foot"><button className="btn primary">Save expense</button></div></form></Modal>
}
function TransferForm({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'deposit' | 'withdraw'>('deposit'), [amount, setAmount] = useState(0), [date, setDate] = useState(today())
  return <Modal title="Move cash" onClose={onClose}><form onSubmit={e => { e.preventDefault(); if (act(x => addTransfer(x, { kind, amount, date, note: '' }), 'Transfer saved')) onClose() }}>
    <div className="grid"><Field label="Direction" wide><Seg label="Direction" value={kind} options={[['deposit', 'Cash to bank'], ['withdraw', 'Bank to cash']]} onChange={setKind} /></Field><Field label="Amount (₹)"><NumInput moneyValue value={amount} onChange={setAmount} /></Field><Field label="Date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field></div>
    <div className="modal-foot"><button className="btn primary">Save transfer</button></div></form></Modal>
}

export function Money() {
  const s = useStore(), d = derive(s)
  const [f, setF] = useState<'all' | 'in' | 'out' | 'exp'>('all'), [form, setForm] = useState<'in' | 'out' | 'exp' | 'move' | null>(null), [n, setN] = useState(60)
  const [del, setDel] = useState<{ what: string; go: () => void } | null>(null)
  const number = (id: string) => s.docs.find(x => x.id === id)?.number
  const rows = [
    ...s.payments.map(p => ({ id: p.id, k: p.dir as string, date: p.date, name: p.partyName, meta: [p.number, p.mode, number(p.docId), p.note], amt: p.dir === 'in' ? p.amount : -p.amount, del: p.partyId ? () => act(x => deletePayment(x, p.id), 'Payment deleted') : null })),
    ...s.expenses.map(e => ({ id: e.id, k: 'exp', date: e.date, name: e.category, meta: ['Expense', e.mode, e.note], amt: -e.amount, del: () => act(x => ({ ...x, expenses: x.expenses.filter(y => y.id !== e.id) }), 'Expense deleted') })),
    ...s.transfers.map(t => ({ id: t.id, k: 'move', date: t.date, name: t.kind === 'deposit' ? 'Cash to bank' : 'Bank to cash', meta: ['Transfer'], amt: t.amount, del: () => act(x => ({ ...x, transfers: x.transfers.filter(y => y.id !== t.id) }), 'Transfer deleted') })),
  ].filter(r => f === 'all' || r.k === f).reverse().sort((a, b) => b.date.localeCompare(a.date))
  return <Page title="Money" actions={<><button className="btn" onClick={() => setForm('move')}>Move cash</button><button className="btn" onClick={() => setForm('exp')}>Add expense</button><button className="btn" onClick={() => setForm('out')}>Make payment</button><button className="btn primary" onClick={() => setForm('in')}>Receive payment</button></>}>
    <section className="figures two"><div><span>Cash in hand</span><b>{money(d.cash)}</b></div><div><span>Bank, UPI, card and cheque</span><b>{money(d.bank)}</b></div></section>
    <div className="filters"><Seg label="Show" value={f} options={[['all', 'All'], ['in', 'Received'], ['out', 'Paid'], ['exp', 'Expenses']]} onChange={setF} /></div>
    <section className="card">{rows.length ? <ul className="rows">{rows.slice(0, n).map(r => <li key={r.id}><span>{r.name}<small>{[niceDate(r.date), ...r.meta].filter(Boolean).join(', ')}</small></span><b className={r.k === 'move' ? '' : r.amt > 0 ? 'in' : 'out'}>{r.k === 'move' ? '' : r.amt > 0 ? '+' : ''}{money(r.amt)}</b>
      {r.del ? <button className="icon-btn" aria-label={`Delete ${r.name}, ${money(Math.abs(r.amt))}`} onClick={() => setDel({ what: `${r.name}, ${money(Math.abs(r.amt))}, ${niceDate(r.date)}`, go: r.del! })}><Trash2 /></button> : <i className="icon-btn" />}</li>)}</ul> : <Empty title="No entries here" text="Payments and expenses you record appear in this list." />}
      {rows.length > n && <button className="btn" onClick={() => setN(n + 100)}>Show more</button>}</section>
    {(form === 'in' || form === 'out') && <PaymentForm dir={form} onClose={() => setForm(null)} />}{form === 'exp' && <ExpenseForm onClose={() => setForm(null)} />}{form === 'move' && <TransferForm onClose={() => setForm(null)} />}
    {del && <Modal title="Delete this entry?" onClose={() => setDel(null)}><p>{del.what}. Balances will change to match. This cannot be undone.</p><div className="modal-foot"><button className="btn" onClick={() => setDel(null)}>Keep it</button><button className="btn danger" onClick={() => { del.go(); setDel(null) }}>Delete entry</button></div></Modal>}
  </Page>
}
