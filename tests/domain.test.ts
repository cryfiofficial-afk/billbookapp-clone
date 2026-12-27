import { test } from 'node:test'
import { calcStart, calcValue, press } from '../src/domain/keys.ts'
import assert from 'node:assert/strict'
import { emptyState } from '../src/domain/types.ts'
import type { Item, Line, Party, State } from '../src/domain/types.ts'
import { calc, calcBill, calcLine } from '../src/domain/calc.ts'
import { addPayment, addTransfer, cancelDoc, deleteParty, derive, nextNumber, partyLedger, removeItem, saveDoc, saveItem, setTransport } from '../src/domain/ledger.ts'
import type { Draft } from '../src/domain/ledger.ts'
import { REPORTS, profit, toCsv } from '../src/domain/reports.ts'
import { demoState, newBusiness } from '../src/domain/demo.ts'
import { fyOf, inWords, money, today, validGstin } from '../src/domain/util.ts'

const line = (o: Partial<Line> = {}): Line => ({ itemId: 'i', name: 'Soap', hsn: '3401', unit: 'PCS', qty: 1, rate: 10000, inclusive: false, disc: 0, gst: 18, cost: 6000, ...o })
const cust: Party = { id: 'c', name: 'Cust', kind: 'customer', phone: '', gstin: '', address: '', state: '27', opening: 0 }
const supp: Party = { ...cust, id: 's', name: 'Supp', kind: 'supplier' }
const item: Item = { id: 'i', name: 'Soap', kind: 'product', sku: 'S1', hsn: '3401', unit: 'PCS', category: '', gst: 18, salePrice: 10000, inclusive: false, purchasePrice: 6000, openingStock: 10, lowStock: 2, archived: false }
const base = (c: Partial<Party> = {}): State => ({ ...emptyState(), business: { ...newBusiness(), reg: 'regular' }, parties: [{ ...cust, ...c }, supp], items: [item] })
const draft = (o: Partial<Draft> = {}): Draft => ({ type: 'sale', date: '2026-06-01', dueDate: '2026-06-15', partyId: 'c', partyName: 'Cust', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: '27', interstate: false, taxed: true, lines: [line()], disc: 0, roundOff: false, notes: '', refNo: '', linkedId: '', ...o })
const none = { amount: 0, mode: 'Cash' as const }
const bill = (s: State, o: Partial<Draft> = {}, amount = 0) => saveDoc(s, draft(o), { amount, mode: 'Cash' })

test('tax: exclusive, inclusive, inter-state, discounts', () => {
  assert.deepEqual(calcLine(line(), 0, true, false), { taxable: 10000, cgst: 900, sgst: 900, igst: 0, tax: 1800, total: 11800, gst: 18 })
  assert.equal(calcLine(line(), 0, true, true).igst, 1800)
  for (const rate of [9999, 10001, 33333, 12345, 1]) for (const gst of [5, 18, 40]) {
    const c = calcLine(line({ rate, gst, inclusive: true }), 0, true, false)
    assert.equal(c.total, rate); assert.equal(c.cgst, c.sgst)
  }
  assert.equal(calcLine(line({ disc: 10 }), 10, true, false).taxable, 8100)
  assert.equal(calcLine(line({ inclusive: true }), 0, false, false).total, 10000)
  const r = calcBill({ lines: [line({ rate: 9999, gst: 0 })], disc: 0, taxed: true, interstate: false, roundOff: true })
  assert.equal(r.total, 10000); assert.equal(r.roundOff, 1)
})

test('transport details: kept, added later, blank ones dropped, money untouched', () => {
  const t = { id: 't', name: 'Lorry', gstin: '', vehicle: ' TN47 ', lr: '', bundles: '' }
  const a = bill(base(), { transport: t }); assert.equal(a.doc.transport?.vehicle, 'TN47')
  const later = setTransport(a.state, a.doc.id, { ...t, lr: '991', bundles: '4' }); assert.equal(later.docs[0].transport?.lr, '991')
  assert.deepEqual(derive(later).balance, derive(a.state).balance)
  assert.equal(setTransport(later, a.doc.id, { id: '', name: '', gstin: '', vehicle: ' ', lr: '', bundles: '' }).docs[0].transport, undefined)
  assert.throws(() => setTransport(cancelDoc(later, a.doc.id), a.doc.id, t), /cancelled/)
})

test('sale and purchase move stock, balance and cash', () => {
  let s = bill(base(), { lines: [line({ qty: 3 })] }, 10000).state
  let d = derive(s)
  assert.equal(d.stock.get('i'), 7); assert.equal(d.balance.get('c'), 25400); assert.equal(d.cash, 10000)
  s = bill(s, { type: 'purchase', partyId: 's', partyName: 'Supp', lines: [line({ qty: 5, rate: 7000 })] }).state
  d = derive(s)
  assert.equal(d.stock.get('i'), 12); assert.equal(d.balance.get('s'), -41300); assert.equal(s.items[0].purchasePrice, 7000)
  assert.equal(derive(bill(s, { type: 'quote' }).state).stock.get('i'), 12)
})

test('on-account money settles opening balance, then oldest bills', () => {
  let s = base({ opening: 100000 })
  const a = bill(s, { roundOff: true }); const b = bill(a.state, { date: '2026-06-05' }); s = b.state
  s = addPayment(s, { dir: 'in', date: '2026-06-10', partyId: 'c', amount: 115000, mode: 'UPI', note: '', docId: '' })
  assert.equal(derive(s).due.get(a.doc.id), 0); assert.equal(derive(s).due.get(b.doc.id), 8600)
  assert.equal(derive(s).balance.get('c'), 8600); assert.equal(derive(s).bank, 115000)
})

test('an advance or a negative opening balance pays a new bill; a refunded advance does not', () => {
  const o = bill(base({ opening: -5000 })); assert.equal(derive(o.state).due.get(o.doc.id), 6800)
  let s = addPayment(base(), { dir: 'in', date: '2026-05-01', partyId: 'c', amount: 11800, mode: 'Cash', note: '', docId: '' })
  const a = bill(s); assert.equal(derive(a.state).due.get(a.doc.id), 0)
  s = addPayment(s, { dir: 'out', date: '2026-05-02', partyId: 'c', amount: 11800, mode: 'Cash', note: '', docId: '' })
  const b = bill(s); assert.equal(derive(b.state).due.get(b.doc.id), 11800)
})

test('credit notes: stock, due, limits', () => {
  const a = bill(base(), { lines: [line({ qty: 2 })] })
  const back = { type: 'saleReturn' as const, linkedId: a.doc.id }
  const r = bill(a.state, back)
  assert.equal(derive(r.state).stock.get('i'), 9); assert.equal(derive(r.state).due.get(a.doc.id), 11800)
  assert.throws(() => bill(r.state, { ...back, lines: [line({ qty: 2 })] }), /Only 1 PCS/)
  assert.throws(() => cancelDoc(r.state, a.doc.id), /return or note was made/)
  const refunded = bill(a.state, back, 11800)
  assert.equal(derive(refunded.state).due.get(a.doc.id), 23600)
  assert.equal(derive(refunded.state).balance.get('c'), 23600)
})

test('walk-in and overpayment rules', () => {
  const w = { partyId: '', partyName: 'Walk-in' }
  assert.throws(() => bill(base(), w, 5000), /pay in full/)
  const s = bill(base(), w, 11800); assert.equal(derive(s.state).cash, 11800)
  assert.equal(derive(cancelDoc(s.state, s.doc.id)).cash, 0)
  assert.throws(() => bill(base(), {}, 11801), /more than the total/)
  assert.throws(() => bill(base(), { type: 'purchase', partyId: '' }), /supplier/)
})

test('a cash bill made smaller gives the difference back', () => {
  const w = { partyId: '', partyName: 'Cash customer' }, a = bill(base(), w, 11800), b = saveDoc(a.state, { ...draft({ ...w, lines: [line({ rate: 100 })] }), id: a.doc.id }, none), t = calc(b.doc).total
  assert.ok(t < 11800); assert.equal(derive(b.state).cash, t); assert.equal(derive(b.state).due.get(b.doc.id), 0)
})

test('a cash bill can get a name and a new date later, and the money follows', () => {
  const w = { partyId: '', partyName: 'Cash customer' }, a = bill(base(), w, 11800)
  const d = saveDoc(a.state, { ...draft({ ...w, date: '2026-06-01' }), id: a.doc.id }, none); assert.equal(d.state.payments[0].date, '2026-06-01')
  const n = saveDoc(a.state, { ...draft({ partyId: 'c' }), id: a.doc.id }, none), x = derive(n.state)
  assert.equal(n.state.payments[0].partyId, 'c'); assert.equal(x.due.get(a.doc.id), 0); assert.equal(x.cash, 11800)
})

test('a discount on a cancelled bill is not an advance, and an old purchase does not change the newest cost', () => {
  const a = bill(base(), {}, 0), p = addPayment(a.state, { dir: 'in', date: '2026-06-02', partyId: 'c', amount: 1000, disc: 500, mode: 'Cash', note: '', docId: a.doc.id })
  const before = derive(base()).balance.get('c')!; assert.equal(derive(cancelDoc(p, a.doc.id)).balance.get('c'), before - 1000)
  const buy = (s: State, date: string, rate: number, id?: string) => saveDoc(s, { ...draft({ type: 'purchase', partyId: 's', date, lines: [line({ rate })] }), ...(id ? { id } : {}) }, none)
  const o = buy(base(), '2026-05-01', 5000), n = buy(o.state, '2026-06-01', 7000), cost = n.state.items.find(i => i.id === 'i')!.purchasePrice
  assert.equal(buy(n.state, '2026-05-01', 6000, o.doc.id).state.items.find(i => i.id === 'i')!.purchasePrice, cost)
})

test('own bill numbers: changed, checked, and counted on from', () => {
  const a = bill(base(), {}, 0), up = (n: string, x: object = {}) => saveDoc(a.state, { ...draft(x), id: a.doc.id }, none, n)
  const b = up('inv/26-27/046'); assert.equal(b.doc.number, 'INV/26-27/046'); assert.equal(b.doc.id, a.doc.id)
  assert.equal(nextNumber(b.state, 'sale', '2026-06-02').number, 'INV/26-27/047')
  const c = up('VT-9'); assert.equal(c.doc.number, 'VT-9'); assert.equal(nextNumber(c.state, 'sale', '2026-06-02').number, 'INV/26-27/002')
  assert.throws(() => saveDoc(b.state, draft(), none, 'INV/26-27/046'), /already used/)
  assert.throws(() => up('has space'), /No spaces/); assert.throws(() => up('A2345678901234567'), /16/)
  const d = saveDoc(a.state, draft(), none, 'INV/26-27/002'); assert.equal(nextNumber(d.state, 'sale', '2026-06-02').number, 'INV/26-27/003')
  const e = saveDoc(a.state, draft(), none, 'SPECIAL-1'); assert.equal(nextNumber(e.state, 'sale', '2026-06-02').number, 'INV/26-27/002')
  assert.equal(up('INV/25-26/009', { date: '2025-06-01' }).doc.fy, '25-26')
})

test('cancel keeps the number and the money', () => {
  const a = bill(base(), {}, 11800), s = cancelDoc(a.state, a.doc.id)
  assert.equal(derive(s).stock.get('i'), 10); assert.equal(derive(s).balance.get('c'), -11800)
  assert.equal(nextNumber(s, 'sale', '2026-06-02').number, 'INV/26-27/002')
  assert.equal(nextNumber(s, 'sale', '2027-04-01').number, 'INV/27-28/001')
  assert.throws(() => saveDoc(s, { ...draft(), id: a.doc.id }, none), /cancelled/)
})

test('editing: number stays, payments guard totals and party', () => {
  const a = bill(base(), {}, 11800)
  const e = saveDoc(a.state, { ...draft({ lines: [line({ qty: 2 })] }), id: a.doc.id }, none)
  assert.equal(e.doc.number, a.doc.number); assert.equal(derive(e.state).due.get(a.doc.id), 11800); assert.equal(derive(e.state).stock.get('i'), 8)
  const less = saveDoc(a.state, { ...draft({ lines: [line({ rate: 100 })] }), id: a.doc.id }, none), was = derive(a.state).balance.get('c')!, d = derive(less.state)
  assert.equal(d.due.get(a.doc.id), 0); assert.equal(d.balance.get('c'), was - (calc(a.doc).total - calc(less.doc).total)); assert.equal(d.cash, 11800) // the extra stays as an advance
  const m = saveDoc(a.state, { ...draft({ partyId: 's', partyName: 'S' }), id: a.doc.id }, none); assert.equal(m.state.payments.at(-1)!.partyId, 's'); assert.equal(derive(m.state).due.get(a.doc.id), 0); assert.equal(derive(m.state).cash, 11800)
  assert.throws(() => saveDoc(a.state, { ...draft({ date: '2025-06-01' }), id: a.doc.id }, none), /financial year/)
})

test('quotation converts once, and reopens if the invoice is cancelled', () => {
  const q = bill(base(), { type: 'quote' }), i = bill(q.state, { linkedId: q.doc.id })
  assert.equal(i.state.docs[0].convertedTo, i.doc.id)
  assert.equal(cancelDoc(i.state, i.doc.id).docs[0].convertedTo, '')
})

test('records in use are protected', () => {
  const s = bill(base()).state
  assert.throws(() => deleteParty(s, 'c'), /bills or payments/)
  assert.equal(removeItem(s, 'i').items[0].archived, true)
  assert.throws(() => saveItem(s, { ...item, id: 'x', sku: 's1' }), /already uses/)
  const t = derive(addTransfer({ ...s, business: { ...s.business!, openingCash: 500 } }, { date: '2026-06-01', kind: 'deposit', amount: 300, note: '' }))
  assert.equal(t.cash, 200); assert.equal(t.bank, 300)
})

test('profit uses the cost on the day of sale', () => {
  let s = bill(base(), { lines: [line({ qty: 2 })] }).state
  s = { ...s, items: [{ ...item, purchasePrice: 9900 }], expenses: [{ id: 'e', date: '2026-06-01', category: 'Rent', amount: 1000, mode: 'Cash', note: '' }] }
  const p = profit(s, '2026-04-01', '2027-03-31')
  assert.equal(p.gross, 8000); assert.equal(p.net, 7000)
})

test('sample business reconciles across every report', () => {
  const s = demoState(), d = derive(s), all = ['2000-01-01', '2099-12-31'] as const
  for (const p of s.parties) assert.equal(partyLedger(s, p).at(-1)!.balance, d.balance.get(p.id), p.name)
  const net = s.docs.reduce((a, x) => a + (x.type === 'sale' ? calc(x).tax : x.type === 'saleReturn' ? -calc(x).tax : 0), 0)
  const tax = (id: string, i: number) => { const r = REPORTS.find(x => x.id === id)!.run(s, ...all)[i]; return r.cols.reduce((a, c, k) => a + (/GST$/.test(c.label) && c.type === 'money' ? r.rows.reduce((b, y) => b + (y[k] as number), 0) : 0), 0) }
  assert.equal(tax('gstr1', 0) + tax('gstr1', 1) + tax('gstr1', 2) - tax('gstr1', 3), net)
  assert.equal(tax('gstr1', 5), net); assert.equal(tax('gstr3b', 0), net)
  for (const r of REPORTS) for (const t of r.run(s, ...all)) for (const row of t.rows) assert.equal(row.length, t.cols.length, t.title)
  assert.ok([...d.stock].every(([id, q]) => q >= 0 || s.items.find(i => i.id === id)!.kind === 'service'), 'sample stock is never negative')
  assert.ok([...d.due.values()].every(v => v >= 0))
  assert.ok(s.docs.length > 60 && s.docs.every(x => x.date <= today()))
})

test('formats and safety', () => {
  assert.equal(inWords(12345678), 'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paise Only')
  assert.equal(money(1234567800), '₹\u00a01,23,45,678'); assert.equal(fyOf('2027-03-31'), '26-27')
  assert.ok(validGstin('27AAPFU0939F1ZV')); assert.ok(!validGstin('27AAPFU0939F1ZW'))
  assert.match(toCsv([{ title: 't', cols: [{ label: 'n' }], rows: [['=1+1']] }]), /'=1\+1/)
})

test('calculator works left to right, with GST, mark up and grand total', () => {
  const run = (keys: string) => keys.split(' ').reduce(press, calcStart), v = (k: string) => calcValue(run(k))
  assert.equal(v('2 + 3 × 4 ='), 20); assert.equal(v('1 0 0 +18%'), 118); assert.equal(v('1 1 8 -18%'), 100)
  assert.equal(v('2 0 0 + 1 0 %'), 220); assert.equal(v('2 0 0 × 1 0 %'), 20); assert.equal(v('1 0 0 MU 2 0 ='), 125)
  assert.equal(v('5 × 2 = 3 × 3 = GT'), 19); assert.equal(v('. 1 + . 2 ='), 0.3); assert.equal(run('5 ÷ 0 =').cur, '')
  assert.equal(v('1 2 3 ⌫'), 12); assert.equal(v('9 + 1 = 5'), 5); assert.equal(run('5 = AC AC').gt, 0)
})
