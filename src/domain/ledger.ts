import { DOC } from './types.ts'
import type { Transport, Adjustment, Doc, DocType, Expense, Item, Mode, Party, Payment, State, Transfer } from './types.ts'
import { calc, calcBill } from './calc.ts'
import { fyOf, qtyText, uid } from './util.ts'

/* ---------- Derived figures. Stock, balances and dues are never stored, so they cannot drift. ---------- */
export interface Derived {
  stock: Map<string, number>
  balance: Map<string, number> // + to collect, - to pay
  due: Map<string, number>
  cash: number; bank: number
}
const memo = new WeakMap<State, Derived>()
export function derive(s: State): Derived {
  const hit = memo.get(s)
  if (hit) return hit
  const stock = new Map(s.items.map(i => [i.id, i.openingStock]))
  const balance = new Map(s.parties.map(p => [p.id, p.opening]))
  const due = new Map<string, number>()
  const add = (m: Map<string, number>, k: string, v: number) => { if (k) m.set(k, (m.get(k) ?? 0) + v) }

  for (const a of s.adjustments) add(stock, a.itemId, a.qty)
  const live = s.docs.filter(d => !d.cancelled && DOC[d.type].pay)
  const paidOn = new Map<string, number>()
  const liveIds = new Set(live.map(d => d.id))
  // A payment can outlive its bill when another device cancelled it. It then counts as an advance.
  const onBill = (p: Payment) => liveIds.has(p.docId)
  for (const p of s.payments) { if (onBill(p)) add(paidOn, p.docId, p.amount); add(balance, p.partyId, p.dir === 'in' ? -p.amount : p.amount) }

  for (const d of live) {
    const t = calc(d).total, sign = d.type === 'sale' || d.type === 'purchaseReturn' ? 1 : -1
    for (const l of d.lines) add(stock, l.itemId, DOC[d.type].stock * l.qty)
    add(balance, d.partyId, sign * t)
    if (d.type === 'sale' || d.type === 'purchase') due.set(d.id, t - (paidOn.get(d.id) ?? 0))
  }

  // Credits per party and side. Linked credits hit their own bill first; the rest settles oldest bills first.
  const pool = new Map<string, { sale: number; purchase: number }>()
  const pot = (id: string) => { let p = pool.get(id); if (!p) pool.set(id, (p = { sale: 0, purchase: 0 })); return p }
  const spill = (id: string, side: 'sale' | 'purchase', docId: string, amt: number) => {
    const open = due.get(docId) ?? 0, use = Math.max(0, Math.min(open, amt))
    if (use) due.set(docId, open - use)
    if (id) pot(id)[side] += amt - use
  }
  for (const d of live) if (d.type === 'saleReturn' || d.type === 'purchaseReturn')
    spill(d.partyId, DOC[d.type].side, d.linkedId, calc(d).total - (paidOn.get(d.id) ?? 0))
  for (const p of s.payments) if (!onBill(p) && p.partyId) pot(p.partyId)[p.dir === 'in' ? 'sale' : 'purchase'] += p.amount
  for (const d of live) {
    const left = due.get(d.id)
    if (left !== undefined && left < 0) { due.set(d.id, 0); if (d.partyId) pot(d.partyId)[DOC[d.type].side] -= left }
  }
  const bills = new Map<string, Doc[]>()
  for (const d of live) if (d.partyId && (due.get(d.id) ?? 0) > 0) bills.set(d.partyId, [...(bills.get(d.partyId) ?? []), d])
  for (const party of s.parties) {
    const id = party.id, p = pool.get(id) ?? { sale: 0, purchase: 0 }
    if (!bills.has(id)) continue
    const mine = (bills.get(id) ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
    const need = (side: string) => mine.filter(d => d.type === side).reduce((a, d) => a + due.get(d.id)!, 0)
    // An opening balance is the oldest bill of all: it uses up credit first, or is itself a credit.
    const inn = p.sale - (party.kind === 'customer' ? party.opening : 0)
    const out = p.purchase + (party.kind === 'supplier' ? party.opening : 0)
    const spareOut = Math.max(0, out - need('purchase')), spareIn = Math.max(0, inn - need('sale'))
    let forSale = inn - spareOut, forPurchase = out - spareIn // money refunded to a customer is no longer their advance
    for (const d of mine) {
      const have = d.type === 'sale' ? forSale : forPurchase
      const use = Math.max(0, Math.min(have, due.get(d.id)!))
      due.set(d.id, due.get(d.id)! - use)
      if (d.type === 'sale') forSale -= use; else forPurchase -= use
    }
  }

  let cash = s.business?.openingCash ?? 0, bank = s.business?.openingBank ?? 0
  const move = (m: Mode, v: number) => { if (m === 'Cash') cash += v; else bank += v }
  for (const p of s.payments) move(p.mode, p.dir === 'in' ? p.amount : -p.amount)
  for (const e of s.expenses) move(e.mode, -e.amount)
  for (const t of s.transfers) { const v = t.kind === 'deposit' ? t.amount : -t.amount; cash -= v; bank += v }

  const out = { stock, balance, due, cash, bank }
  memo.set(s, out)
  return out
}

export type PayStatus = 'Paid' | 'Part paid' | 'Unpaid' | 'Overdue' | 'Cancelled' | 'Open' | 'Converted' | 'Issued'
export function statusOf(s: State, d: Doc, on: string): PayStatus {
  if (d.cancelled) return 'Cancelled'
  if (d.type === 'sale' || d.type === 'purchase') {
    const due = derive(s).due.get(d.id) ?? 0
    if (due <= 0) return 'Paid'
    if (d.dueDate && d.dueDate < on) return 'Overdue'
    return due < calc(d).total ? 'Part paid' : 'Unpaid'
  }
  if (DOC[d.type].pay) return 'Issued'
  return d.convertedTo ? 'Converted' : 'Open'
}

/* ---------- Actions. Each returns a new state, or throws an Error whose message is shown to the user. ---------- */
const put = <T extends { id: string }>(list: T[], x: T) => list.some(y => y.id === x.id) ? list.map(y => (y.id === x.id ? x : y)) : [...list, x]

// Each device numbers its own series ('' or a letter), so two devices can bill offline without a clash.
let series = ''
export const setSeries = (s: string) => { series = s }

export function nextNumber(s: State, type: DocType, date: string) {
  const fy = fyOf(date)
  const used = s.docs.filter(d => d.type === type && d.fy === fy && (d.series ?? '') === series).map(d => d.seq)
  const seq = used.length ? Math.max(...used) + 1 : type === 'sale' && !series ? s.business?.startNo || 1 : 1
  return { fy, seq, series, number: `${DOC[type].prefix}/${fy}/${series}${String(seq).padStart(3, '0')}` }
}
const receiptNo = (s: State, dir: 'in' | 'out') => {
  const p = (dir === 'in' ? 'RCT-' : 'PMT-') + series
  return p + (Math.max(0, ...s.payments.filter(x => x.dir === dir).map(x => x.number.startsWith(p) ? Number(x.number.slice(p.length)) || 0 : 0)) + 1)
}

/** Blank details are dropped, so a bill without transport stores nothing. */
const tidy = (t?: Transport): Transport | undefined => {
  if (!t) return undefined
  const c = { ...t, vehicle: t.vehicle.trim(), lr: t.lr.trim(), bundles: t.bundles.trim() }
  return c.name || c.vehicle || c.lr || c.bundles ? c : undefined
}
export function setTransport(s: State, id: string, t?: Transport): State {
  const d = s.docs.find(x => x.id === id)
  if (!d || d.cancelled) throw new Error('This was cancelled, so it cannot be changed.')
  return { ...s, docs: put(s.docs, { ...d, transport: tidy(t) }) }
}

export type Draft = Omit<Doc, 'id' | 'seq' | 'fy' | 'number' | 'series' | 'convertedTo' | 'cancelled'> & { id?: string }

export function saveDoc(s: State, draft: Draft, pay: { amount: number; mode: Mode }): { state: State; doc: Doc } {
  const old = draft.id ? s.docs.find(d => d.id === draft.id) : undefined
  if (old?.cancelled) throw new Error('This was cancelled, so it cannot be changed.')
  if (!draft.date) throw new Error('Choose a date.')
  if (!draft.lines.length) throw new Error('Add at least one item.')
  for (const l of draft.lines) {
    if (!l.name.trim()) throw new Error('Every line needs an item name.')
    if (!(l.qty > 0)) throw new Error(`Enter a quantity above zero for ${l.name}.`)
    if (l.rate < 0) throw new Error(`The price of ${l.name} cannot be negative.`)
    if (!(l.disc >= 0 && l.disc <= 100)) throw new Error(`The discount on ${l.name} must be between 0 and 100%.`)
  }
  if (!(draft.disc >= 0 && draft.disc <= 100)) throw new Error('The bill discount must be between 0 and 100%.')
  if (old && fyOf(draft.date) !== old.fy) throw new Error('This number belongs to another financial year. Cancel it and make a new one instead.')
  const kind = DOC[draft.type]
  if (!draft.partyId && draft.type !== 'sale' && draft.type !== 'saleReturn') throw new Error(`Choose a ${kind.side === 'sale' ? 'customer' : 'supplier'}.`)

  const total = calcBill(draft).total
  const paid = old ? s.payments.filter(p => p.docId === old.id).reduce((a, p) => a + p.amount, 0) : 0
  if (old && paid && old.partyId !== draft.partyId) throw new Error('Payments are recorded against this bill, so the name on it cannot be changed.')
  if (pay.amount < 0) throw new Error('The amount cannot be negative.')
  if (kind.pay && paid + pay.amount > total) throw new Error(paid ? 'Payments already recorded are more than the new total.' : 'The amount paid is more than the total.')
  if (kind.pay && !draft.partyId && paid + pay.amount !== total) throw new Error('A cash customer must pay in full. To let someone pay later, choose their name.')

  if (draft.linkedId && (draft.type === 'saleReturn' || draft.type === 'purchaseReturn')) {
    const src = s.docs.find(d => d.id === draft.linkedId)
    if (!src || src.cancelled) throw new Error('The original bill is cancelled.')
    const key = (l: { itemId: string; name: string }) => l.itemId || l.name
    const left = new Map<string, number>()
    for (const l of src.lines) left.set(key(l), (left.get(key(l)) ?? 0) + l.qty)
    for (const d of s.docs) if (d.type === draft.type && d.linkedId === src.id && !d.cancelled && d.id !== draft.id)
      for (const l of d.lines) left.set(key(l), (left.get(key(l)) ?? 0) - l.qty)
    for (const l of draft.lines) {
      const r = (left.get(key(l)) ?? 0) - l.qty
      if (r < -1e-9) throw new Error(`Only ${qtyText(Math.max(0, r + l.qty))} ${l.unit} of ${l.name} can still be returned on ${src.number}.`)
      left.set(key(l), r)
    }
  }

  const doc: Doc = old
    ? { ...old, ...draft, id: old.id, transport: tidy(draft.transport) }
    : { ...draft, transport: tidy(draft.transport), id: uid(), ...nextNumber(s, draft.type, draft.date), convertedTo: '', cancelled: false }
  let next: State = { ...s, docs: put(s.docs, doc) }
  if (!old && doc.linkedId) next.docs = next.docs.map(d => d.id === doc.linkedId && !DOC[d.type].pay ? { ...d, convertedTo: doc.id } : d)
  if (kind.pay && pay.amount > 0)
    next.payments = [...s.payments, { id: uid(), dir: kind.pay, number: receiptNo(s, kind.pay), date: doc.date, partyId: doc.partyId, partyName: doc.partyName, amount: pay.amount, mode: pay.mode, note: '', docId: doc.id }]
  if (doc.type === 'purchase') {
    const c = calc(doc), claimsTax = s.business?.reg === 'regular'
    const cost = new Map(doc.lines.map((l, i) => [l.itemId, Math.round((claimsTax ? c.lines[i].taxable : c.lines[i].total) / l.qty)]))
    next = { ...next, items: next.items.map(i => (cost.has(i.id) ? { ...i, purchasePrice: cost.get(i.id)! } : i)) }
  }
  return { state: next, doc }
}

/** GST needs an unbroken number series, so documents are cancelled and never deleted. */
export function cancelDoc(s: State, id: string): State {
  const d = s.docs.find(x => x.id === id)!
  if (s.docs.some(x => x.linkedId === id && !x.cancelled && (x.type === 'saleReturn' || x.type === 'purchaseReturn')))
    throw new Error('Goods were returned on this bill. Cancel that return first.')
  return {
    ...s,
    docs: s.docs.map(x => x.id === id ? { ...x, cancelled: true } : x.convertedTo === id ? { ...x, convertedTo: '' } : x),
    payments: d.partyId ? s.payments.map(p => (p.docId === id ? { ...p, docId: '', note: p.note || `Was for ${d.number}` } : p)) : s.payments.filter(p => p.docId !== id),
  }
}

export function addPayment(s: State, p: Omit<Payment, 'id' | 'number' | 'partyName'>): State {
  if (!(p.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!p.date) throw new Error('Choose a date.')
  const party = s.parties.find(x => x.id === p.partyId)
  if (!party) throw new Error('Choose a name.')
  if (p.docId && p.amount > (derive(s).due.get(p.docId) ?? 0)) throw new Error('That is more than what is left to pay on this bill.')
  return { ...s, payments: [...s.payments, { ...p, id: uid(), number: receiptNo(s, p.dir), partyName: party.name }] }
}
export function deletePayment(s: State, id: string): State {
  if (!s.payments.find(p => p.id === id)?.partyId) throw new Error('This payment is part of a cash bill. Cancel the bill instead.')
  return { ...s, payments: s.payments.filter(p => p.id !== id) }
}

export function saveParty(s: State, p: Party): State {
  if (!p.name.trim()) throw new Error('Enter a name.')
  return { ...s, parties: put(s.parties, { ...p, name: p.name.trim() }) }
}
export function deleteParty(s: State, id: string): State {
  if (s.docs.some(d => d.partyId === id) || s.payments.some(p => p.partyId === id)) throw new Error('This name has bills or payments, so it cannot be deleted.')
  return { ...s, parties: s.parties.filter(p => p.id !== id) }
}
export function saveItem(s: State, i: Item): State {
  if (!i.name.trim()) throw new Error('Enter an item name.')
  if (i.salePrice < 0 || i.purchasePrice < 0) throw new Error('Prices cannot be negative.')
  const clash = i.sku && s.items.find(x => x.id !== i.id && !x.archived && x.sku.toLowerCase() === i.sku.toLowerCase())
  if (clash) throw new Error(`${clash.name} already uses the code ${i.sku}.`)
  return { ...s, items: put(s.items, { ...i, name: i.name.trim() }) }
}
/** Items that appear on bills are hidden instead of deleted, so old records stay complete. */
export function removeItem(s: State, id: string): State {
  const used = s.docs.some(d => d.lines.some(l => l.itemId === id))
  return used
    ? { ...s, items: s.items.map(i => (i.id === id ? { ...i, archived: true } : i)) }
    : { ...s, items: s.items.filter(i => i.id !== id), adjustments: s.adjustments.filter(a => a.itemId !== id) }
}
export function adjustStock(s: State, a: Omit<Adjustment, 'id'>): State {
  if (!a.qty) throw new Error('Enter a quantity to add or remove.')
  return { ...s, adjustments: [...s.adjustments, { ...a, id: uid() }] }
}
export function saveExpense(s: State, e: Omit<Expense, 'id'> & { id?: string }): State {
  if (!(e.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!e.date) throw new Error('Choose a date.')
  return { ...s, expenses: put(s.expenses, { ...e, id: e.id ?? uid() }) }
}
export function addTransfer(s: State, t: Omit<Transfer, 'id'>): State {
  if (!(t.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!t.date) throw new Error('Choose a date.')
  return { ...s, transfers: [...s.transfers, { ...t, id: uid() }] }
}

export interface LedgerRow { date: string; label: string; href: string; debit: number; credit: number; balance: number }
export function partyLedger(s: State, p: Party): LedgerRow[] {
  const rows: Omit<LedgerRow, 'balance'>[] = []
  for (const d of s.docs) if (d.partyId === p.id && !d.cancelled && DOC[d.type].pay) {
    const t = calc(d).total, dr = d.type === 'sale' || d.type === 'purchaseReturn'
    rows.push({ date: d.date, label: `${DOC[d.type].simple} ${d.number}`, href: `#/doc/${d.id}`, debit: dr ? t : 0, credit: dr ? 0 : t })
  }
  for (const x of s.payments) if (x.partyId === p.id)
    rows.push({ date: x.date, label: `${x.dir === 'in' ? 'Money received' : 'Money paid'} ${x.number} (${x.mode})`, href: '', debit: x.dir === 'out' ? x.amount : 0, credit: x.dir === 'in' ? x.amount : 0 })
  rows.sort((a, b) => a.date.localeCompare(b.date))
  let bal = p.opening
  return [{ date: '', label: 'Old balance', href: '', debit: Math.max(0, bal), credit: Math.max(0, -bal), balance: bal }, ...rows.map(r => ({ ...r, balance: (bal += r.debit - r.credit) }))]
}
