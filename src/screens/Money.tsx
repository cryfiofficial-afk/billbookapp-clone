import { useState } from 'react'
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, ReceiptIndianRupee, Trash2 } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, DateField, Empty, Field, Form, Group, Modal, NumInput, Page, Picker, Seg, act, toast } from '../ui.tsx'
import { EXPENSE_CATEGORIES, MODES } from '../domain/types.ts'
import type { Mode } from '../domain/types.ts'
import { addPayment, addTransfer, deletePayment, derive, saveExpense } from '../domain/ledger.ts'
import { money, niceDate, today } from '../domain/util.ts'

export const ModeSelect = ({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) => <Seg label="Paid by" value={value} options={MODES.map(m => [m, m])} onChange={onChange} />

export function PaymentForm({ dir, partyId = '', docId = '', onClose }: { dir: 'in' | 'out'; partyId?: string; docId?: string; onClose: () => void }) {
  const s = useStore(), d = derive(s), doc = s.docs.find(x => x.id === docId)
  const [party, setParty] = useState(partyId)
  const bal = (d.balance.get(party) ?? 0) * (dir === 'in' ? 1 : -1)
  const [amount, setAmount] = useState(doc ? d.due.get(docId) ?? 0 : Math.max(0, bal))
  const [mode, setMode] = useState<Mode>('Cash'), [date, setDate] = useState(today()), [note, setNote] = useState('')
  const p = s.parties.find(x => x.id === party)
  return <Modal title={dir === 'in' ? 'Money received' : 'Money paid'} onClose={onClose}>
    <Form onSave={() => { if (!party) return toast('Choose a name first.', true); if (act(x => addPayment(x, { dir, date, partyId: party, amount, mode, note, docId }), `${money(amount)} saved`)) onClose() }}>
      <div className="grid">
        <Group label={dir === 'in' ? 'Who paid you?' : 'Whom did you pay?'} wide>{p ? <div className="chosen"><span>{p.name}<small>{doc ? `${doc.number}, ${money(d.due.get(docId) ?? 0)} left to pay` : bal > 0 ? `${money(bal)} ${dir === 'in' ? 'they have to pay' : 'we have to pay'}` : 'Nothing pending, so this is kept as an advance'}</small></span>{!partyId && <button type="button" className="btn small" onClick={() => setParty('')}>Change</button>}</div>
          : <Picker autoFocus placeholder="Find by name" options={s.parties.filter(x => x.kind !== 'transporter').map(x => ({ id: x.id, name: x.name, meta: x.phone }))} onPick={id => { setParty(id); setAmount(Math.max(0, (d.balance.get(id) ?? 0) * (dir === 'in' ? 1 : -1))) }} />}</Group>
        <Field label="How much?" wide><NumInput moneyValue value={amount} onChange={setAmount} /></Field><Group label="Paid by" wide><ModeSelect value={mode} onChange={setMode} /></Group>
        <Group label="Date"><DateField label="Date" value={date} onChange={setDate} /></Group><Field label="Note"><input autoComplete="off" value={note} onChange={e => setNote(e.target.value)} placeholder="If you want" /></Field>
      </div>{!doc && <p className="sub">The oldest unpaid bills are cleared first.</p>}
      <div className="modal-foot"><button className="btn primary">Save</button></div>
    </Form></Modal>
}
function ExpenseForm({ onClose }: { onClose: () => void }) {
  const [e, set] = useState({ date: today(), category: 'Rent', amount: 0, mode: 'Cash' as Mode, note: '' })
  return <Modal title="Shop expense" onClose={onClose}><Form onSave={() => { if (act(x => saveExpense(x, e), 'Expense saved')) onClose() }}>
    <div className="grid"><Field label="How much?"><NumInput autoFocus moneyValue value={e.amount} onChange={amount => set({ ...e, amount })} /></Field><Group label="For what?"><Choice label="For what?" value={e.category} options={EXPENSE_CATEGORIES.map(c => [c, c])} onChange={category => set({ ...e, category })} /></Group>
      <Group label="Paid by" wide><ModeSelect value={e.mode} onChange={mode => set({ ...e, mode })} /></Group><Group label="Date"><DateField label="Date" value={e.date} onChange={date => set({ ...e, date })} /></Group><Field label="Note"><input autoComplete="off" value={e.note} onChange={x => set({ ...e, note: x.target.value })} /></Field></div>
    <div className="modal-foot"><button className="btn primary">Save expense</button></div></Form></Modal>
}
function TransferForm({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'deposit' | 'withdraw'>('deposit'), [amount, setAmount] = useState(0), [date, setDate] = useState(today())
  return <Modal title="Cash to bank, or bank to cash" onClose={onClose}><Form onSave={() => { if (act(x => addTransfer(x, { kind, amount, date, note: '' }), 'Saved')) onClose() }}>
    <div className="grid"><Group label="What did you do?" wide><Seg label="What did you do?" value={kind} options={[['deposit', 'Put cash in bank'], ['withdraw', 'Took cash from bank']]} onChange={setKind} /></Group><Field label="How much?"><NumInput moneyValue value={amount} onChange={setAmount} /></Field><Group label="Date"><DateField label="Date" value={date} onChange={setDate} /></Group></div>
    <div className="modal-foot"><button className="btn primary">Save</button></div></Form></Modal>
}

type FormName = 'in' | 'out' | 'exp' | 'move'
export function Money({ open = '' }: { open?: string }) {
  const s = useStore(), d = derive(s)
  const [f, setF] = useState<'all' | 'in' | 'out' | 'exp'>('all'), [form, setForm] = useState<FormName | null>((['in', 'out', 'exp', 'move'] as const).find(x => x === open) ?? null), [n, setN] = useState(60)
  const [del, setDel] = useState<{ what: string; go: () => void } | null>(null)
  const number = (id: string) => s.docs.find(x => x.id === id)?.number
  const rows = [
    ...s.payments.map(p => ({ id: p.id, k: p.dir as string, date: p.date, name: p.partyName, meta: [p.mode, number(p.docId), p.note], amt: p.dir === 'in' ? p.amount : -p.amount, del: p.partyId ? () => act(x => deletePayment(x, p.id), 'Payment deleted') : null })),
    ...s.expenses.map(e => ({ id: e.id, k: 'exp', date: e.date, name: e.category, meta: ['Shop expense', e.mode, e.note], amt: -e.amount, del: () => act(x => ({ ...x, expenses: x.expenses.filter(y => y.id !== e.id) }), 'Expense deleted') })),
    ...s.transfers.map(t => ({ id: t.id, k: 'move', date: t.date, name: t.kind === 'deposit' ? 'Put cash in bank' : 'Took cash from bank', meta: [], amt: t.amount, del: () => act(x => ({ ...x, transfers: x.transfers.filter(y => y.id !== t.id) }), 'Transfer deleted') })),
  ].filter(r => f === 'all' || r.k === f).reverse().sort((a, b) => b.date.localeCompare(a.date))
  return <Page title="Money" sub="Cash and bank, in and out">
    <section className="figures two"><div><span>Cash in hand</span><b>{money(d.cash)}</b></div><div><span>Money in bank</span><b>{money(d.bank)}</b></div></section>
    <div className="doc-acts"><button className="btn primary" onClick={() => setForm('in')}><ArrowDownToLine />Money received</button><button className="btn" onClick={() => setForm('out')}><ArrowUpFromLine />Money paid</button><button className="btn" onClick={() => setForm('exp')}><ReceiptIndianRupee />Shop expense</button><button className="btn" onClick={() => setForm('move')}><ArrowLeftRight />Cash and bank</button></div>
    <div className="chips">{([['all', 'All'], ['in', 'Received'], ['out', 'Paid'], ['exp', 'Expenses']] as const).map(([v, l]) => <button key={v} aria-pressed={f === v} onClick={() => setF(v)}>{l}</button>)}</div>
    <section className="card">{rows.length ? <ul className="rows">{rows.slice(0, n).map(r => <li key={r.id}><span>{r.name}<small>{[niceDate(r.date), ...r.meta].filter(Boolean).join(', ')}</small></span><b className={r.k === 'move' ? '' : r.amt > 0 ? 'in' : 'out'}>{r.k === 'move' ? '' : r.amt > 0 ? '+' : ''}{money(r.amt)}</b>
      {r.del ? <button className="icon-btn" aria-label={`Delete ${r.name}, ${money(Math.abs(r.amt))}`} onClick={() => setDel({ what: `${r.name}, ${money(Math.abs(r.amt))}, ${niceDate(r.date)}`, go: r.del! })}><Trash2 /></button> : <i className="icon-btn" />}</li>)}</ul> : <Empty title="Nothing here yet" text="Money you receive or pay will show here." />}
      {rows.length > n && <button className="btn" onClick={() => setN(n + 100)}>Show more</button>}</section>
    {(form === 'in' || form === 'out') && <PaymentForm dir={form} onClose={() => setForm(null)} />}{form === 'exp' && <ExpenseForm onClose={() => setForm(null)} />}{form === 'move' && <TransferForm onClose={() => setForm(null)} />}
    {del && <Modal title="Delete this?" onClose={() => setDel(null)}><p>{del.what}. Balances will change to match. This cannot be undone.</p><div className="modal-foot"><button className="btn" onClick={() => setDel(null)}>No, keep it</button><button className="btn danger" onClick={() => { del.go(); setDel(null) }}>Yes, delete</button></div></Modal>}
  </Page>
}
