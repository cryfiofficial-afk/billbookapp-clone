import { DOC, isBack, optOf, settles, stockQty } from './types.ts'
import type { Line, Account, Adjustment, Attendance, Auto, Every, Godown, Move, Staff, StaffPay, Transport, Doc, DocType, Expense, Item, Mode, Party, Payment, State, Transfer } from './types.ts'
import { calc, calcBill } from './calc.ts'
import { cmp, addDays, fyOf, isoDate, qtyText, uid } from './util.ts'

/* ---------- Derived figures. Stock, balances and dues are never stored, so they cannot drift. ---------- */
export interface Derived {
  stock: Map<string, number>
  balance: Map<string, number> // + to collect, - to pay
  due: Map<string, number>
  cash: number; bank: number // bank is every account together
  accounts: Map<string, number> // '' is the first bank
  at: Map<string, number> // stock by `item|godown`
  batches: Map<string, { qty: number; exp: string; mfg: string }> // by `item|batch`
  points: Map<string, number>
}
export const placeKey = (item: string, where = '') => `${item}|${where}`
const memo = new WeakMap<State, Derived>()
/** Adds to what a party owes us: a sale, or goods and value going back to a supplier. */
export const plus = (d: Doc) => d.type === 'sale' || d.type === 'purchaseReturn' || d.type === 'debitNote'
export function derive(s: State): Derived {
  const hit = memo.get(s)
  if (hit) return hit
  const stock = new Map(s.items.map(i => [i.id, i.openingStock]))
  const balance = new Map(s.parties.map(p => [p.id, p.opening]))
  const due = new Map<string, number>()
  const add = (m: Map<string, number>, k: string, v: number) => { if (k) m.set(k, (m.get(k) ?? 0) + v) }

  const at = new Map(s.items.map(i => [placeKey(i.id), i.openingStock])), batches: Derived['batches'] = new Map()
  const known = new Set(s.godowns.map(g => g.id)), where = (g?: string) => (g && known.has(g) ? g : '')
  const goods = (item: string, qty: number, g?: string, batch?: string, exp = '', mfg = '') => {
    if (!item) return
    add(stock, item, qty); add(at, placeKey(item, where(g)), qty)
    if (batch) { const k = placeKey(item, batch), b = batches.get(k) ?? { qty: 0, exp: '', mfg: '' }; batches.set(k, { qty: b.qty + qty, exp: exp || b.exp, mfg: mfg || b.mfg }) }
  }
  for (const a of s.adjustments) goods(a.itemId, a.qty, a.godown, a.batch, a.exp)
  for (const m of s.moves) { add(at, placeKey(m.itemId, where(m.from)), -m.qty); add(at, placeKey(m.itemId, where(m.to)), m.qty) }
  const live = s.docs.filter(d => !d.cancelled && DOC[d.type].pay)
  const paidOn = new Map<string, number>()
  const liveIds = new Set(live.map(d => d.id))
  // A payment can outlive its bill when another device cancelled it. It then counts as an advance.
  const onBill = (p: Payment) => liveIds.has(p.docId)
  for (const p of s.payments) { if (onBill(p)) add(paidOn, p.docId, settles(p)); add(balance, p.partyId, p.dir === 'in' ? -settles(p) : settles(p)) }

  for (const d of live) {
    const t = calc(d).total, sign = plus(d) ? 1 : -1
    if (DOC[d.type].stock) for (const l of d.lines) goods(l.itemId, DOC[d.type].stock * stockQty(l), d.godown, l.batch, l.exp, l.mfg)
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
  for (const d of live) if (isBack(d.type))
    spill(d.partyId, DOC[d.type].side, d.linkedId, calc(d).total - (paidOn.get(d.id) ?? 0))
  for (const p of s.payments) if (!onBill(p) && p.partyId) pot(p.partyId)[p.dir === 'in' ? 'sale' : 'purchase'] += settles(p)
  for (const d of live) {
    const left = due.get(d.id)
    if (left !== undefined && left < 0) { due.set(d.id, 0); if (d.partyId) pot(d.partyId)[DOC[d.type].side] -= left }
  }
  const bills = new Map<string, Doc[]>()
  for (const d of live) if (d.partyId && (due.get(d.id) ?? 0) > 0) { const l = bills.get(d.partyId); if (l) l.push(d); else bills.set(d.partyId, [d]) }
  for (const party of s.parties) {
    const id = party.id, p = pool.get(id) ?? { sale: 0, purchase: 0 }
    if (!bills.has(id)) continue
    const mine = (bills.get(id) ?? []).sort((a, b) => cmp(a.date, b.date) || a.seq - b.seq)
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

  let cash = s.business?.openingCash ?? 0
  const accounts = new Map<string, number>([['', s.business?.openingBank ?? 0], ...s.accounts.map((a): [string, number] => [a.id, a.opening])])
  const put = (a: string, v: number) => { if (a === 'cash') cash += v; else { const k = accounts.has(a) ? a : ''; accounts.set(k, accounts.get(k)! + v) } }
  const move = (m: Mode, v: number, acc = '') => put(m === 'Cash' ? 'cash' : acc, v)
  for (const p of s.payments) move(p.mode, p.dir === 'in' ? p.amount : -p.amount, p.acc)
  for (const e of s.expenses) move(e.mode, -e.amount, e.acc)
  for (const p of s.staffPays) if (p.kind !== 'cut') move(p.mode, p.kind === 'repay' ? p.amount : -p.amount, p.acc)
  for (const t of s.transfers) {
    if (t.kind === 'adjust') { put(t.to ?? 'cash', t.amount); continue }
    const [from, to] = t.kind === 'deposit' ? ['cash', ''] : t.kind === 'withdraw' ? ['', 'cash'] : [t.from ?? '', t.to ?? '']
    put(from, -t.amount); put(to, t.amount)
  }
  const bank = [...accounts.values()].reduce((a, v) => a + v, 0)

  // Points are earned once a bill is fully settled, and one point is worth one rupee.
  const points = new Map<string, number>(), rate = optOf(s.business).loyalty
  if (rate) for (const d of live) if (d.type === 'sale' && d.partyId && (due.get(d.id) ?? 0) <= 0) add(points, d.partyId, Math.floor((calc(d).total / 10000) * rate))
  for (const p of s.payments) if (p.pts) add(points, p.partyId, -p.pts)

  const out = { stock, balance, due, cash, bank, accounts, at, batches, points }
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

const numberHead = (s: State, type: DocType, fy: string) => `${optOf(s.business).prefix[type] || DOC[type].prefix}/${fy}/`
export function nextNumber(s: State, type: DocType, date: string) {
  const fy = fyOf(date)
  const same = s.docs.filter(d => d.type === type && d.fy === fy), used = same.filter(d => (d.series ?? '') === series).map(d => d.seq), taken = new Set(same.map(d => d.number)), head = numberHead(s, type, fy)
  let seq = used.length ? Math.max(...used) + 1 : type === 'sale' && !series ? s.business?.startNo || 1 : 1
  const made = () => `${head}${series}${String(seq).padStart(3, '0')}`
  while (taken.has(made())) seq++ // a number typed by hand is never given twice
  return { fy, seq, series, number: made() }
}
/** A bill number typed by hand. When it follows the usual pattern, the next bill counts on from it. */
function ownNumber(s: State, type: DocType, date: string, typed: string, old?: Doc) {
  const number = typed.trim().toUpperCase(), fy = fyOf(date)
  // GST allows 16 on invoices and notes. A quotation, challan or order is not under that rule.
  const most = ['sale', 'saleReturn', 'creditNote', 'debitNote', 'purchaseReturn'].includes(type) ? 16 : 24
  if (!/^[A-Z0-9][A-Z0-9/-]*$/.test(number) || number.length > most) throw new Error(`This number can have up to ${most} letters, numbers, / and -. No spaces.`)
  if (s.docs.some(d => d.type === type && d.fy === fy && d.number === number && d.id !== old?.id)) throw new Error(`${number} is already used on another ${DOC[type].simple.toLowerCase()}. Type a different number.`)
  const sr = old ? old.series ?? '' : series, head = numberHead(s, type, fy) + sr, rest = number.startsWith(head) ? number.slice(head.length) : ''
  return { fy, series: sr, number, seq: /^\d{1,9}$/.test(rest) ? Number(rest) : old ? old.seq : Math.max(0, nextNumber(s, type, date).seq - 1) }
}
export const receiptNo = (s: State, dir: 'in' | 'out') => {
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

export interface Pay { amount: number; mode: Mode; acc?: string; disc?: number; pts?: number }
export function saveDoc(s: State, draft: Draft, given: Pay | Pay[], typed = ''): { state: State; doc: Doc } {
  const pays = (Array.isArray(given) ? given : [given]).filter(p => settles(p) !== 0), pay = { amount: pays.reduce((a, p) => a + settles(p), 0) }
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
  const own = typed.trim() && typed.trim().toUpperCase() !== old?.number ? ownNumber(s, draft.type, draft.date, typed, old) : undefined
  if (old && !own && fyOf(draft.date) !== old.fy) throw new Error('This date is in another financial year. Change the bill number too, or choose another date.')
  const kind = DOC[draft.type]
  if (!draft.partyId && draft.type !== 'sale' && draft.type !== 'saleReturn') throw new Error(`Choose a ${kind.side === 'sale' ? 'customer' : 'supplier'}.`)

  const total = calcBill(draft).total
  const paid = old ? s.payments.filter(p => p.docId === old.id).reduce((a, p) => a + settles(p), 0) : 0
  const moved = !!old && old.partyId !== draft.partyId, onIt = old ? s.payments.filter(p => p.docId === old.id) : []
  if (moved && onIt.some(p => p.pts || s.payments.some(q => q.docId !== old!.id && q.dir === p.dir && q.number === p.number))) throw new Error('One receipt or reward points on this bill also belong to the old name. Remove that payment first, then change the name.')
  const backs = old ? s.docs.filter(d => d.linkedId === old.id && !d.cancelled && isBack(d.type)) : []
  if (moved && backs.length) throw new Error(`${backs[0].number} was made on this bill, so the name cannot be changed. Cancel that first.`)
  if (pays.some(p => p.amount < 0 || (p.disc ?? 0) < 0)) throw new Error('The amount cannot be negative.')
  if (kind.pay && pay.amount > 0 && paid + pay.amount > total) throw new Error('The amount paid is more than the total.')
  if (kind.pay && !draft.partyId && paid + pay.amount < total) throw new Error('A cash customer must pay in full. To let someone pay later, choose their name.')

  if (draft.linkedId && (draft.type === 'saleReturn' || draft.type === 'purchaseReturn')) {
    const src = s.docs.find(d => d.id === draft.linkedId)
    if (!src || src.cancelled) throw new Error('The original bill is cancelled.')
    const key = (l: { itemId: string; name: string }) => l.itemId || l.name
    const left = new Map<string, number>()
    for (const l of src.lines) left.set(key(l), (left.get(key(l)) ?? 0) + stockQty(l))
    for (const d of s.docs) if (d.type === draft.type && d.linkedId === src.id && !d.cancelled && d.id !== draft.id)
      for (const l of d.lines) left.set(key(l), (left.get(key(l)) ?? 0) - stockQty(l))
    for (const l of draft.lines) {
      const r = (left.get(key(l)) ?? 0) - stockQty(l)
      if (r < -1e-9) throw new Error(`Only ${qtyText(Math.max(0, r + stockQty(l)) / (l.per || 1))} ${l.unit} of ${l.name} can still be returned on ${src.number}.`)
      left.set(key(l), r)
    }
  }

  for (const l of backs.filter(d => DOC[d.type].stock).flatMap(d => d.lines)) {
    const same = (x: Line) => (x.itemId || x.name) === (l.itemId || l.name), sum = (xs: Line[]) => xs.filter(same).reduce((a, x) => a + stockQty(x), 0)
    if (sum(draft.lines) < backs.filter(d => DOC[d.type].stock).reduce((a, d) => a + sum(d.lines), 0) - 1e-9) throw new Error(`Some ${l.name} from this bill was already returned, so it cannot be less than that.`)
  }

  const doc: Doc = old
    ? { ...old, ...draft, number: old.number, seq: old.seq, fy: old.fy, ...own, id: old.id, transport: tidy(draft.transport) }
    : { ...draft, transport: tidy(draft.transport), id: draft.id ?? uid(), ...(own ?? nextNumber(s, draft.type, draft.date)), convertedTo: '', cancelled: false }
  let next: State = { ...s, docs: put(s.docs, doc) }
  if (!old && doc.linkedId) next.docs = next.docs.map(d => d.id === doc.linkedId && !DOC[d.type].pay ? { ...d, convertedTo: doc.id } : d)
  // Money taken for this bill follows it to the right name. On a cash bill it also follows the date.
  if (old && onIt.length && (moved || (!doc.partyId && old.date !== doc.date)))
    next.payments = s.payments.map(p => (p.docId === doc.id ? { ...p, partyId: doc.partyId, partyName: doc.partyName, date: doc.partyId ? p.date : doc.date } : p))
  // A bill made smaller than what was paid: a named party keeps the rest as an advance, a cash buyer got it back.
  if (kind.pay && !doc.partyId && paid > total) {
    let over = paid - total
    next.payments = next.payments.slice().reverse().map(p => { if (p.docId !== doc.id || over <= 0) return p; const cut = Math.min(over, p.amount); over -= cut; return { ...p, amount: p.amount - cut } }).reverse().filter(p => p.docId !== doc.id || settles(p) > 0)
  }
  if (kind.pay && pays.length) { const dir = kind.pay, number = receiptNo(s, dir); next.payments = [...next.payments, ...pays.map(p => ({ ...p, id: uid(), dir, number, date: doc.date, partyId: doc.partyId, partyName: doc.partyName, note: '', docId: doc.id }))] }
  if (doc.type === 'purchase') {
    const c = calc(doc), claimsTax = s.business?.reg === 'regular'
    const cost = new Map(doc.lines.map((l, i) => [l.itemId, Math.round((claimsTax ? c.lines[i].taxable : c.lines[i].total) / stockQty(l))]))
    // Correcting an old purchase must not replace the price of a newer one.
    for (const d of s.docs) if (d.type === 'purchase' && !d.cancelled && d.id !== doc.id && (d.date > doc.date || (old && d.date === doc.date && d.seq > doc.seq))) for (const l of d.lines) cost.delete(l.itemId)
    next = { ...next, items: next.items.map(i => (cost.has(i.id) ? { ...i, purchasePrice: cost.get(i.id)! } : i)) }
  }
  return { state: next, doc }
}

/** GST needs an unbroken number series, so documents are cancelled and never deleted. */
export function cancelDoc(s: State, id: string, reason = ''): State {
  const d = s.docs.find(x => x.id === id)!
  if (s.docs.some(x => x.linkedId === id && !x.cancelled && isBack(x.type)))
    throw new Error('A return or note was made on this bill. Cancel that first.')
  return {
    ...s,
    docs: s.docs.map(x => x.id === id ? { ...x, cancelled: true, ...(reason ? { reason } : {}) } : x.convertedTo === id ? { ...x, convertedTo: '' } : x),
    payments: d.partyId ? s.payments.flatMap(p => { // a discount or reward points belong to this bill only, so they are not an advance
      if (p.docId !== id) return [p]
      const { disc: _, pts: __, ...rest } = p
      return settles(rest) > 0 ? [{ ...rest, docId: '', note: p.note || `Was for ${d.number}` }] : []
    }) : s.payments.filter(p => p.docId !== id),
  }
}

export function addPayment(s: State, p: Omit<Payment, 'id' | 'number' | 'partyName'>, number = receiptNo(s, p.dir)): State {
  if (p.amount < 0 || (p.disc ?? 0) < 0 || (p.tds ?? 0) < 0) throw new Error('Amounts cannot be negative.')
  if (!(settles(p) > 0)) throw new Error('Enter an amount above zero.')
  if (!p.date) throw new Error('Choose a date.')
  const party = s.parties.find(x => x.id === p.partyId)
  if (!party) throw new Error('Choose a name.')
  if (p.docId && settles(p) > (derive(s).due.get(p.docId) ?? 0)) throw new Error('That is more than what is left to pay on this bill.')
  return { ...s, payments: [...s.payments, { ...p, id: uid(), number, partyName: party.name }] }
}
export function deletePayment(s: State, id: string): State {
  if (!s.payments.find(p => p.id === id)?.partyId) throw new Error('This payment is part of a cash bill. Cancel the bill instead.')
  return { ...s, payments: s.payments.filter(p => p.id !== id) }
}

/** Corrects a saved payment. One number may cover several bills, so only a payment on one line can change its amount. */
export function editPayment(s: State, ids: string[], x: { date: string; note: string; mode?: Mode; acc?: string; amount?: number; disc?: number; tds?: number }): State {
  const list = s.payments.filter(p => ids.includes(p.id)), rest = { ...s, payments: s.payments.filter(p => !ids.includes(p.id)) }
  if (!list.length) throw new Error('This payment is no longer there.')
  if (!x.date) throw new Error('Choose a date.')
  const next = list.map((p): Payment => ({ ...p, note: x.note, date: p.partyId ? x.date : p.date, ...(x.mode ? { mode: x.mode, acc: x.mode === 'Cash' ? undefined : x.acc || undefined } : {}),
    ...(list.length === 1 && p.partyId && x.amount !== undefined ? { amount: x.amount, disc: x.disc || undefined, tds: x.tds || undefined } : {}) }))
  for (const p of next) {
    if (p.amount < 0 || (p.disc ?? 0) < 0 || (p.tds ?? 0) < 0) throw new Error('Amounts cannot be negative.')
    if (!(settles(p) > 0)) throw new Error('Enter an amount above zero.')
    const was = list.find(y => y.id === p.id)!
    if (p.docId && settles(p) > settles(was) && settles(p) > (derive(rest).due.get(p.docId) ?? 0)) throw new Error('That is more than what is left to pay on this bill.')
  }
  return { ...s, payments: s.payments.map(p => next.find(y => y.id === p.id) ?? p) }
}

export function saveParty(s: State, p: Party): State {
  if (!p.name.trim()) throw new Error('Enter a name.')
  return { ...s, parties: put(s.parties, { ...p, name: p.name.trim() }) }
}
export function deleteParty(s: State, id: string): State {
  if (s.docs.some(d => d.partyId === id) || s.payments.some(p => p.partyId === id)) throw new Error('This name has bills or payments, so it cannot be deleted.')
  if (s.autos.some(a => a.partyId === id && a.status !== 'stopped')) throw new Error('This name has an automated bill. Stop that first.')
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
  const used = s.docs.some(d => d.lines.some(l => l.itemId === id)) || s.autos.some(a => a.lines.some(l => l.itemId === id))
  return used
    ? { ...s, items: s.items.map(i => (i.id === id ? { ...i, archived: true } : i)) }
    : { ...s, items: s.items.filter(i => i.id !== id), adjustments: s.adjustments.filter(a => a.itemId !== id), moves: s.moves.filter(m => m.itemId !== id) }
}
export function adjustStock(s: State, a: Omit<Adjustment, 'id'> & { id?: string }): State {
  if (!a.qty) throw new Error('Enter a quantity to add or remove.')
  return { ...s, adjustments: put(s.adjustments, { ...a, id: a.id ?? uid() }) }
}
export function saveExpense(s: State, e: Omit<Expense, 'id'> & { id?: string }): State {
  if (!(e.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!e.date) throw new Error('Choose a date.')
  return { ...s, expenses: put(s.expenses, { ...e, id: e.id ?? uid() }) }
}
export function addTransfer(s: State, t: Omit<Transfer, 'id'> & { id?: string }): State {
  if (t.kind === 'adjust' ? !t.amount : !(t.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!t.date) throw new Error('Choose a date.')
  if (t.kind === 'move' && t.from === t.to) throw new Error('Choose two different accounts.')
  return { ...s, transfers: put(s.transfers, { ...t, id: t.id ?? uid() }) }
}

export interface LedgerRow { date: string; label: string; href: string; debit: number; credit: number; balance: number }
export function partyLedger(s: State, p: Party): LedgerRow[] {
  const rows: Omit<LedgerRow, 'balance'>[] = []
  for (const d of s.docs) if (d.partyId === p.id && !d.cancelled && DOC[d.type].pay) {
    const t = calc(d).total, dr = plus(d)
    rows.push({ date: d.date, label: `${DOC[d.type].simple} ${d.number}`, href: `#/doc/${d.id}`, debit: dr ? t : 0, credit: dr ? 0 : t })
  }
  for (const x of s.payments) if (x.partyId === p.id)
    rows.push({ date: x.date, label: `${x.dir === 'in' ? 'Payment in' : 'Payment out'} ${x.number} (${x.mode}${x.disc ? ', with discount' : ''}${x.tds ? ', with TDS' : ''})`, href: '', debit: x.dir === 'out' ? settles(x) : 0, credit: x.dir === 'in' ? settles(x) : 0 })
  rows.sort((a, b) => cmp(a.date, b.date))
  let bal = p.opening
  return [{ date: '', label: 'Opening balance', href: '', debit: Math.max(0, bal), credit: Math.max(0, -bal), balance: bal }, ...rows.map(r => ({ ...r, balance: (bal += r.debit - r.credit) }))]
}

/** Several bills paid at once: one receipt number, shared out in the order given. Anything left is an advance. */
export function payBills(s: State, p: Omit<Payment, 'id' | 'number' | 'partyName' | 'docId'>, ids: string[]): State {
  const number = receiptNo(s, p.dir), due = derive(s).due
  let cash = p.amount, disc = p.disc ?? 0, tds = p.tds ?? 0, next = s
  if (!(cash + disc + tds > 0)) throw new Error('Enter an amount above zero.')
  for (const docId of ids) {
    let open = due.get(docId) ?? 0
    const take = (have: number) => { const v = Math.min(have, open); open -= v; return v }
    const t = take(tds), d = take(disc), a = take(cash)
    tds -= t; disc -= d; cash -= a
    if (t + d + a > 0) next = addPayment(next, { ...p, amount: a, disc: d, tds: t, docId }, number)
  }
  if (disc + tds > 0 && ids.length) throw new Error('The discount and TDS are more than the bills you chose.')
  return cash + disc + tds > 0 ? addPayment(next, { ...p, amount: cash, disc, tds, docId: '' }, number) : next
}

/* ---------- Accounts, godowns, staff, automated bills ---------- */
const named = <T extends { id: string; name: string }>(list: T[], x: T, what: string) => {
  const name = x.name.trim()
  if (!name) throw new Error(`Enter the ${what} name.`)
  if (list.some(y => y.id !== x.id && y.name.toLowerCase() === name.toLowerCase())) throw new Error(`${name} is already there.`)
  return put(list, { ...x, name })
}
export const saveAccount = (s: State, a: Account): State => ({ ...s, accounts: named(s.accounts, a, 'account') })
export const saveGodown = (s: State, g: Godown): State => ({ ...s, godowns: named(s.godowns, g, 'godown') })
export function deleteGodown(s: State, id: string): State {
  const at = derive(s).at
  if (s.items.some(i => Math.abs(at.get(placeKey(i.id, id)) ?? 0) > 1e-9)) throw new Error('This godown still has stock. Move the stock first.')
  return { ...s, godowns: s.godowns.filter(g => g.id !== id) }
}
export function moveStock(s: State, m: Omit<Move, 'id'>): State {
  if (!m.itemId) throw new Error('Choose an item.')
  if (m.from === m.to) throw new Error('Choose two different godowns.')
  if (!(m.qty > 0)) throw new Error('Enter how many to move.')
  if (m.qty > (derive(s).at.get(placeKey(m.itemId, m.from)) ?? 0) + 1e-9) throw new Error('That godown does not have so many.')
  return { ...s, moves: [...s.moves, { ...m, id: uid() }] }
}
export function saveStaff(s: State, x: Staff): State {
  if (!x.name.trim()) throw new Error('Enter the staff name.')
  if (!(x.salary > 0)) throw new Error('Enter the salary.')
  return { ...s, staff: put(s.staff, { ...x, name: x.name.trim() }) }
}
/** One record per person per day, so two devices marking the same day meet instead of doubling. */
export const mark = (s: State, a: Omit<Attendance, 'id'>): State => ({ ...s, attendance: put(s.attendance, { ...a, ot: a.mark === 'P' ? a.ot : 0, id: `${a.staffId}-${a.date}` }) })
export function payStaff(s: State, p: Omit<StaffPay, 'id'> & { id?: string }): State {
  if (!(p.amount > 0)) throw new Error('Enter an amount above zero.')
  if (!p.date) throw new Error('Choose a date.')
  return { ...s, staffPays: put(s.staffPays, { ...p, id: p.id ?? uid() }) }
}
const monthDays = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate() }
export interface Slip { P: number; A: number; H: number; L: number; W: number; blank: number; ot: number; days: number; earned: number; otPay: number }
/** Monthly staff: salary / days in the month, for present, paid leave and weekly off, half for a half day. Daily staff are not paid for weekly off. */
export function paySlip(s: State, p: Staff, ym: string, upto: string): Slip {
  const o = optOf(s.business), n = monthDays(ym), r: Slip = { P: 0, A: 0, H: 0, L: 0, W: 0, blank: 0, ot: 0, days: 0, earned: 0, otPay: 0 }
  const marks = attendanceOf(s)
  // Someone who left earns nothing after the last day marked, not even weekly offs.
  if (p.off) { const last = s.attendance.reduce((x, a) => (a.staffId === p.id && a.date > x ? a.date : x), ''); if (last < upto) upto = last }
  // Days are kept apart by the pay of that time, so a raise does not change older months.
  const past = [...(p.past ?? [])].sort((a, b) => cmp(a.until, b.until)), pay = new Map<Pick<Staff, 'salary' | 'type'>, { days: number; ot: number }>()
  for (let d = 1; d <= n; d++) {
    const date = `${ym}-${String(d).padStart(2, '0')}`
    if (date > upto || date < p.joined) continue
    const a = marks.get(`${p.id}-${date}`), m = a?.mark ?? (o.weekOff.includes(new Date(`${date}T12:00`).getDay()) ? 'W' : null)
    if (!m) { r.blank++; continue }
    r[m]++; r.ot += a?.ot ?? 0
    const at = past.find(x => date < x.until) ?? p, sum = pay.get(at) ?? { days: 0, ot: 0 }
    sum.days += m === 'P' || m === 'L' || (m === 'W' && at.type === 'month') ? 1 : m === 'H' ? 0.5 : 0; sum.ot += a?.ot ?? 0
    pay.set(at, sum)
  }
  let worked = 0, extra = 0
  for (const [at, x] of pay) { const day = at.type === 'month' ? at.salary / n : at.salary; r.days += x.days; worked += day * x.days; extra += (day / (o.hours || 8)) * x.ot }
  r.otPay = Math.round(extra)
  r.earned = Math.round(worked) + r.otPay
  return r
}
const marksMemo = new WeakMap<object, Map<string, Attendance>>()
const attendanceOf = (s: State) => { let m = marksMemo.get(s.attendance); if (!m) marksMemo.set(s.attendance, (m = new Map(s.attendance.map(a => [a.id, a])))); return m }
/** What is still to be paid to one person, and what they still owe on loans. */
export function staffDue(s: State, p: Staff, upto: string) {
  let due = p.opening, loan = 0
  for (let ym = p.joined.slice(0, 7); ym <= upto.slice(0, 7);) { due += paySlip(s, p, ym, upto).earned; const [y, m] = ym.split('-').map(Number); ym = isoDate(new Date(y, m, 1)).slice(0, 7) }
  for (const x of s.staffPays) if (x.staffId === p.id) {
    if (x.kind === 'salary' || x.kind === 'advance' || x.kind === 'cut') due -= x.amount
    else if (x.kind === 'loan') loan += x.amount
    else if (x.kind === 'repay') loan -= x.amount
  }
  return { due, loan }
}

/** Counted from the first date, so a bill on the 31st does not drift to the 28th for good. */
export function nthDate(start: string, every: Every, n: number) {
  if (every === 'day' || every === 'week') return addDays(start, n * (every === 'day' ? 1 : 7))
  const [y, m, d] = start.split('-').map(Number), k = m - 1 + n * (every === 'month' ? 1 : every === 'quarter' ? 3 : 12)
  return isoDate(new Date(y, k, Math.min(d, new Date(y, k + 1, 0).getDate())))
}
const after = (a: Auto) => { let n = 1; while (nthDate(a.start, a.every, n) <= a.next) n++; return nthDate(a.start, a.every, n) }
export function saveAuto(s: State, a: Auto): State {
  if (!a.partyId) throw new Error('Choose a customer.')
  if (!a.lines.length) throw new Error('Add at least one item.')
  for (const l of a.lines) if (!(l.qty > 0)) throw new Error(`Enter a quantity above zero for ${l.name}.`)
  if (a.end && a.end < a.start) throw new Error('The last date is before the first date.')
  return { ...s, autos: put(s.autos, a) }
}
/** Makes every bill that has come due. The id is fixed by rule and date, so two devices cannot bill the same day twice. */
export function runAutos(s: State, on: string): { state: State; made: Doc[]; failed: string[] } {
  const made: Doc[] = [], failed: string[] = []
  for (const rule of s.autos) try { // one bad rule must not stop the others
    let a = s.autos.find(x => x.id === rule.id)!
    while (a.status === 'active' && a.next <= on && (!a.end || a.next <= a.end)) {
      const p = s.parties.find(x => x.id === a.partyId), id = `${a.id}-${a.next}`, b = s.business!
      if (!p) break
      if (!s.docs.some(d => d.id === id)) {
        const r = saveDoc(s, { id, type: 'sale', date: a.next, dueDate: addDays(a.next, a.days), partyId: p.id, partyName: p.name, partyPhone: p.phone, partyGstin: p.gstin, partyAddress: p.address, stateCode: p.state, interstate: p.state !== b.state, taxed: b.reg === 'regular', lines: a.lines, disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '', autoId: a.id }, { amount: 0, mode: 'Cash' })
        s = r.state; made.push(r.doc)
      }
      a = { ...a, last: a.next, next: after(a) }
      s = { ...s, autos: put(s.autos, a) }
    }
  } catch (e) { failed.push(`${rule.partyName}: ${(e as Error).message}`) }
  return { state: s, made, failed }
}

/** The price for this party and quantity: special price first, then wholesale, then the usual one. */
export function priceFor(i: Item, partyId: string, qty: number) {
  const own = partyId ? i.prices?.[partyId] : undefined
  return own ?? (i.wholesale && i.wholesaleMin && qty >= i.wholesaleMin ? i.wholesale : i.salePrice)
}
export function lastPrices(s: State, partyId: string, itemId: string, side: 'sale' | 'purchase') {
  return !partyId || !itemId ? [] : s.docs.filter(d => d.type === side && d.partyId === partyId && !d.cancelled).sort((a, b) => cmp(b.date, a.date) || b.seq - a.seq)
    .flatMap(d => d.lines.filter(l => l.itemId === itemId).map(l => ({ date: d.date, number: d.number, rate: l.rate, inclusive: l.inclusive, unit: l.unit, qty: l.qty }))).slice(0, 5)
}
