import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyState } from '../src/domain/types.ts'
import type { Auto, Item, Line, Party, Staff, State } from '../src/domain/types.ts'
import * as L from '../src/domain/ledger.ts'
import { calc } from '../src/domain/calc.ts'
import { demoState, newBusiness } from '../src/domain/demo.ts'
import { REPORTS } from '../src/domain/reports.ts'
import { bankFrom, einvoiceJson, ewayJson, fromLink, govNeeds, itemsFrom, partiesFrom, readTable, tallyXml, toLink } from '../src/domain/files.ts'
import { applyRows, eq, newMeta, refile, syncOnce, uploadAll, wired } from '../src/domain/sync.ts'
import type { Api, Change, Row } from '../src/domain/sync.ts'
import { bankRows, gstinCheckDigit, inWords2 } from '../src/domain/util.ts'

const g = (s: string) => s + gstinCheckDigit(s)
const party: Party = { id: 'p', name: 'Kumar', kind: 'customer', phone: '9876543210', gstin: g('33BBBBB1111B1Z'), address: '5 Main Road, Karur 639001', state: '33', opening: 0 }
const item: Item = { id: 'i', name: 'Towel', kind: 'product', sku: 'T1', hsn: '6302', unit: 'PCS', category: '', gst: 5, salePrice: 10000, inclusive: false, purchasePrice: 6000, openingStock: 100, lowStock: 0, archived: false }
const base = (): State => ({ ...emptyState(), business: { ...newBusiness(), name: 'Shop', reg: 'regular', gstin: g('33AAAAA0000A1Z'), address: '1 Mill Road, Karur 639002' }, parties: [party, { ...party, id: 'q', name: 'Mill', kind: 'supplier' }], items: [item] })
const line = (x: Partial<Line> = {}): Line => ({ itemId: 'i', name: 'Towel', hsn: '6302', unit: 'PCS', qty: 1, rate: 10000, inclusive: false, disc: 0, gst: 5, cost: 6000, ...x })
const draft = (x: Partial<L.Draft> = {}): L.Draft => ({ type: 'sale', date: '2026-12-01', dueDate: '2026-12-15', partyId: 'p', partyName: 'Kumar', partyPhone: '9876543210', partyGstin: party.gstin, partyAddress: party.address, stateCode: '33', interstate: false, taxed: true, lines: [line()], disc: 0, roundOff: false, notes: '', refNo: '', linkedId: '', ...x })
const none = { amount: 0, mode: 'Cash' as const }
const sell = (s: State, x: Partial<L.Draft> = {}, pay: L.Pay | L.Pay[] = none) => L.saveDoc(s, draft(x), pay)

test('money goes to the bank account it was paid into, and transfers move it', () => {
  let s = L.saveAccount(base(), { id: 'hd', name: 'HDFC', opening: 5000, bank: '', number: '', ifsc: '', upi: '' })
  s = sell(s, {}, [{ amount: 4000, mode: 'Cash' }, { amount: 6500, mode: 'UPI', acc: 'hd' }]).state
  let d = L.derive(s)
  assert.equal(d.cash, 4000); assert.equal(d.accounts.get('hd'), 11500); assert.equal(d.accounts.get(''), 0); assert.equal(d.bank, 11500)
  s = L.addTransfer(s, { date: '2026-12-02', kind: 'move', from: 'hd', to: 'cash', amount: 1500, note: '' }); s = L.addTransfer(s, { date: '2026-12-02', kind: 'adjust', to: '', amount: -200, note: '' })
  d = L.derive(s); assert.equal(d.cash, 5500); assert.equal(d.accounts.get('hd'), 10000); assert.equal(d.accounts.get(''), -200)
  assert.throws(() => L.addTransfer(s, { date: '2026-12-02', kind: 'move', from: 'hd', to: 'hd', amount: 5, note: '' }), /different/)
})
test('stock by godown, free quantity, second unit and batch', () => {
  let s = L.saveGodown(base(), { id: 'g', name: 'Back', address: '' })
  s = L.moveStock(s, { date: '2026-12-01', itemId: 'i', from: '', to: 'g', qty: 40 })
  s = sell(s, { godown: 'g', lines: [line({ qty: 10, free: 2 })] }).state
  let d = L.derive(s); assert.equal(d.at.get('i|g'), 28); assert.equal(d.at.get('i|'), 60); assert.equal(d.stock.get('i'), 88)
  assert.throws(() => L.moveStock(s, { date: '2026-12-01', itemId: 'i', from: 'g', to: '', qty: 29 }), /so many/); assert.throws(() => L.deleteGodown(s, 'g'), /still has stock/)
  s = sell(s, { lines: [line({ qty: 24, per: 1 / 12, unit: 'DOZ' })] }).state; assert.equal(L.derive(s).stock.get('i'), 86)
  s = L.saveDoc(s, draft({ type: 'purchase', partyId: 'q', partyName: 'Mill', lines: [line({ qty: 20, batch: 'B1', exp: '2027-01-01' })] }), none).state
  s = sell(s, { lines: [line({ qty: 5, batch: 'B1' })] }).state
  d = L.derive(s); assert.equal(d.batches.get('i|B1')!.qty, 15); assert.equal(d.batches.get('i|B1')!.exp, '2027-01-01')
})
test('credit and debit notes change money but not stock', () => {
  let r = sell(base(), { lines: [line({ qty: 10 })] }), s = r.state; const bal = L.derive(s).balance.get('p')!
  s = L.saveDoc(s, draft({ type: 'creditNote', linkedId: r.doc.id, lines: [line({ itemId: '', name: 'Price difference', rate: 5000 })] }), none).state
  assert.equal(L.derive(s).balance.get('p'), bal - 5250); assert.equal(L.derive(s).stock.get('i'), 90); assert.throws(() => L.cancelDoc(s, r.doc.id), /note/)
  s = L.saveDoc(s, draft({ type: 'debitNote', partyId: 'q', partyName: 'Mill', lines: [line({ itemId: '', name: 'Less', rate: 1000 })] }), none).state; assert.equal(L.derive(s).balance.get('q'), 1050)
})
test('one receipt clears chosen bills, with discount and TDS, and keeps the rest as advance', () => {
  let s = base(); const a = sell(s), b = sell(a.state); s = b.state
  s = L.payBills(s, { dir: 'in', date: '2026-12-03', partyId: 'p', amount: 20000, disc: 500, tds: 1000, mode: 'Bank', note: '' }, [b.doc.id, a.doc.id])
  const d = L.derive(s); assert.equal(d.due.get(a.doc.id), 0); assert.equal(d.due.get(b.doc.id), 0); assert.equal(d.balance.get('p'), -500); assert.equal(d.bank, 20000); assert.equal(new Set(s.payments.map(p => p.number)).size, 1)
})
test('reward points are earned on paid bills and spent once', () => {
  let s = base(); s = { ...s, business: { ...s.business!, opt: { loyalty: 2 } } }
  s = sell(s, { lines: [line({ qty: 10 })] }, { amount: 105000, mode: 'Cash' }).state; const had = L.derive(s).points.get('p')!; assert.equal(had, 21)
  s = sell(s, {}, [{ amount: 10500 - 2000, mode: 'Cash' }, { amount: 0, mode: 'Cash', disc: 2000, pts: 20 }]).state
  const now = L.derive(s).points.get('p')!; assert.ok(now >= 1 && now < 5, String(now)); assert.equal(L.derive(s).cash, 113500)
})
test('party price beats wholesale, wholesale needs the quantity', () => {
  const i = { ...item, wholesale: 9000, wholesaleMin: 10, prices: { p: 8000 } }
  assert.equal(L.priceFor(i, 'p', 1), 8000); assert.equal(L.priceFor(i, '', 9), 10000); assert.equal(L.priceFor(i, '', 10), 9000)
})
test('salary by month and by day, with half days, leave, extra hours and loans', () => {
  const m: Staff = { id: 'm', name: 'Ravi', phone: '', type: 'month', salary: 3100000, joined: '2026-12-01', opening: 0 }, w: Staff = { ...m, id: 'w', name: 'Selvi', type: 'day', salary: 80000 }
  let s = L.saveStaff(L.saveStaff(base(), m), w)
  for (const id of ['m', 'w']) for (const [d, k, ot] of [['01', 'P', 4], ['02', 'H', 0], ['03', 'A', 0], ['04', 'L', 0]] as const) s = L.mark(s, { staffId: id, date: `2026-12-${d}`, mark: k, ot })
  const a = L.paySlip(s, m, '2026-12', '2026-12-06') // the 6th is a Sunday, the 5th is not marked
  assert.deepEqual([a.P, a.H, a.A, a.L, a.W, a.blank, a.days], [1, 1, 1, 1, 1, 1, 3.5]); assert.equal(a.earned, 350000 + 50000)
  const b = L.paySlip(s, w, '2026-12', '2026-12-06'); assert.equal(b.days, 2.5); assert.equal(b.earned, 200000 + 40000)
  s = L.payStaff(s, { staffId: 'w', date: '2026-12-05', kind: 'advance', amount: 100000, mode: 'Cash', note: '' }); s = L.payStaff(s, { staffId: 'w', date: '2026-12-05', kind: 'loan', amount: 50000, mode: 'Cash', note: '' })
  assert.deepEqual(L.staffDue(s, w, '2026-12-06'), { due: 140000, loan: 50000 }); assert.equal(L.derive(s).cash, -150000)
})
test('automated bills: month ends, catching up, and no doubles', () => {
  assert.deepEqual([1, 2, 3].map(n => L.nthDate('2027-01-31', 'month', n)), ['2027-02-28', '2027-03-31', '2027-04-30'])
  const a: Auto = { id: 'a', partyId: 'p', partyName: 'Kumar', lines: [line()], every: 'month', start: '2026-10-31', end: '2026-12-31', next: '2026-10-31', last: '', days: 10, status: 'active' }
  const s = L.saveAuto(base(), a), r = L.runAutos(s, '2027-03-01'); assert.deepEqual(r.made.map(d => d.date), ['2026-10-31', '2026-11-30', '2026-12-31'])
  assert.equal(L.runAutos(r.state, '2027-03-01').made.length, 0)
  assert.equal(L.runAutos({ ...r.state, autos: s.autos }, '2027-03-01').made.length, 0, 'another device had the older rule')
  assert.equal(L.runAutos({ ...s, autos: [{ ...a, status: 'paused' }] }, '2027-03-01').made.length, 0)
})
test('TCS is added to the total', () => { const r = sell(base(), { tcs: 1 }); assert.equal(calc(r.doc).tcs, 105); assert.equal(calc(r.doc).total, 10605) })

test('government files add up and say what is missing', () => {
  const r = sell(base(), { lines: [line({ qty: 3 }), line({ itemId: '', name: 'Freight', hsn: '9965', rate: 5000, gst: 18 })], disc: 10, roundOff: true, km: 120, transport: { id: '', name: '', gstin: '', vehicle: 'TN 47 AB 1234', lr: '', bundles: '' } }), s = r.state
  assert.deepEqual(govNeeds(s, r.doc, 'eway'), []); assert.deepEqual(govNeeds(s, r.doc, 'einvoice'), [])
  const e = ewayJson(s, r.doc).billLists[0]; assert.equal(e.vehicleNo, 'TN47AB1234'); assert.equal(e.fromPincode, 639002); assert.equal(e.toPincode, 639001); assert.equal(e.itemList.length, 1); assert.equal(e.fromPlace, 'Karur')
  assert.ok(Math.abs(e.totalValue + e.cgstValue + e.sgstValue + e.igstValue + e.OthValue - e.totInvValue) < 0.005); assert.equal(e.totInvValue * 100, calc(r.doc).total)
  const v = einvoiceJson(s, r.doc)[0]; assert.ok(Math.abs(v.ItemList.reduce((a, i) => a + i.TotItemVal, 0) + v.ValDtls.RndOffAmt - v.ValDtls.TotInvVal) < 0.005)
  assert.ok(govNeeds(s, { ...r.doc, km: 0, transport: undefined }, 'eway').length === 2); assert.ok(govNeeds(s, { ...r.doc, partyGstin: '' }, 'einvoice')[0].includes('GST number'))
})
test('Tally vouchers balance to zero and names are escaped', () => {
  let s = base(); s = { ...s, parties: [{ ...party, name: 'A & B <Co>' }, s.parties[1]] }; s = sell(s, { partyName: 'A & B <Co>', lines: [line({ qty: 3, rate: 3333 })], roundOff: true }).state
  s = L.saveDoc(s, draft({ type: 'purchase', partyId: 'q', partyName: 'Mill', roundOff: true, lines: [line({ rate: 777 })] }), none).state
  const x = tallyXml(s, '2026-04-01', '2027-03-31'), vs = x.match(/<VOUCHER .*?<\/VOUCHER>/gs)!; assert.equal(vs.length, 2); assert.ok(x.includes('A &amp; B &lt;Co&gt;'))
  for (const v of vs) { const top = v.replace(/<ACCOUNTINGALLOCATIONS\.LIST>.*?<\/ACCOUNTINGALLOCATIONS\.LIST>/gs, ''); assert.ok(Math.abs([...top.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((a, m) => a + Number(m[1]), 0)) < 0.005) }
})
test('lists from Excel and bank statements', () => {
  const s = base(), r = itemsFrom('Item Name,HSN,Sales Price,GST %,Opening stock,Unit\n"Bed, large",6302,"1,250.50",5%,10,pcs\nTowel,,,,,\n,1,,,,', s)
  assert.equal(r.good.length, 1); assert.equal(r.good[0].name, 'Bed, large'); assert.equal(r.good[0].salePrice, 125050); assert.equal(r.good[0].openingStock, 10); assert.equal(r.bad.length, 2)
  const p = partiesFrom('Party name\tPhone\tGSTIN\tType\tBalance\nRaja\t9876500000\t\tSupplier\t-500\nBad\t\t33XXXX\t\t', s); assert.equal(p.good[0].kind, 'supplier'); assert.equal(p.good[0].opening, -50000); assert.equal(p.bad.length, 1)
  assert.throws(() => itemsFrom('a,b\n1,2', s), /Item name/); assert.deepEqual(readTable('a;b\r\n"x""y";2'), [['a', 'b'], ['x"y', '2']])
  assert.deepEqual(bankFrom('My Bank\nDate,Narration,Withdrawal Amt.,Deposit Amt.,Balance\n03/12/26,UPI KUMAR,,"1,050.00",5000\n04-Dec-2026,RENT,2000,,3000\n'), [{ date: '2026-12-03', text: 'UPI KUMAR', amount: 105000 }, { date: '2026-12-04', text: 'RENT', amount: -200000 }])
})
test('lists from Excel: words for units, Rs., HSN and wholesale columns, Dr and Cr', () => {
  const r = itemsFrom('HSN code,Item name,Wholesale price,Selling price,Unit\n6302,Rice,Rs. 400,Rs. 500,kg\n6302,Oil,,500/-,Litre\n6302,Cloth,,"₹1,200.50",Metre', base()).good
  assert.deepEqual(r.map(x => [x.sku, x.hsn, x.salePrice, x.unit]), [['', '6302', 50000, 'KGS'], ['', '6302', 50000, 'LTR'], ['', '6302', 120050, 'MTR']]); assert.equal(r[0].wholesale, 40000)
  const p = partiesFrom('Name,Type,Opening balance\nA,Supplier,5000\nB,Customer,5000\nC,Customer,5000 Cr\nD,Supplier,5000 Dr', base()).good; assert.deepEqual(p.map(x => x.opening), [-500000, 500000, -500000, 500000])
  for (const h of ['Date,Narration,Amount,Dr / Cr', 'Date,Narration,Amount,Type']) assert.deepEqual(bankFrom(`${h}\n03/12/26,X,500,DR\n04/12/26,Y,700,CR`).map(x => x.amount), [-50000, 70000])
})
test('a raise leaves older months alone, and one bad automated bill does not stop the rest', () => {
  let s = L.saveStaff(base(), { id: 'm', name: 'Ravi', phone: '', type: 'month', salary: 1000000, joined: '2026-10-01', opening: 0 })
  for (const d of ['2026-10-05', '2026-11-05']) s = L.mark(s, { staffId: 'm', date: d, mark: 'P', ot: 0 })
  const p = s.staff[0], oct = L.paySlip(s, p, '2026-10', '2026-11-30').earned, nov = L.paySlip(s, p, '2026-11', '2026-11-30').earned, up = { ...p, salary: 2000000, past: [{ until: '2026-11-01', salary: 1000000, type: 'month' as const }] }
  assert.equal(L.paySlip(s, up, '2026-10', '2026-11-30').earned, oct); assert.ok(Math.abs(L.paySlip(s, up, '2026-11', '2026-11-30').earned - 2 * nov) <= 1)
  const rule = (id: string, qty: number) => ({ id, partyId: 'p', partyName: id, lines: [{ itemId: 'i', name: 'x', hsn: '', unit: 'PCS', qty, rate: 100, inclusive: false, disc: 0, gst: 0, cost: 0 }], every: 'month' as const, start: '2026-12-01', end: '', next: '2026-12-01', last: '', days: 0, status: 'active' as const })
  const r = L.runAutos({ ...base(), autos: [rule('bad', 0), rule('good', 1)] }, '2026-12-02'); assert.equal(r.made.length, 1); assert.equal(r.failed.length, 1); assert.throws(() => L.saveAuto(base(), rule('bad', 0)), /above zero/)
})
test('a payment can be corrected, but not to more than the bill', () => {
  const d = L.saveDoc(base(), { type: 'sale', date: '2026-12-01', dueDate: '', partyId: 'p', partyName: 'C', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: '33', interstate: false, taxed: false, lines: [{ itemId: 'i', name: 'x', hsn: '', unit: 'PCS', qty: 1, rate: 10000, inclusive: false, disc: 0, gst: 0, cost: 0 }], disc: 0, roundOff: false, notes: '', refNo: '', linkedId: '' }, { amount: 5000, mode: 'Cash' }), id = d.state.payments.at(-1)!.id
  const e = L.editPayment(d.state, [id], { date: '2026-12-02', note: 'n', mode: 'UPI', amount: 7000 }); assert.equal(L.derive(e).due.get(d.doc.id), 3000); assert.equal(e.payments.at(-1)!.mode, 'UPI')
  assert.throws(() => L.editPayment(d.state, [id], { date: '2026-12-02', note: '', amount: 10001 }), /more than/)
})
test('links carry their data and come back the same', async () => { const v = { t: 'order' as const, w: 'குமார்', m: '', i: [['i', 2]] as [string, number][] }, l = await toLink(v); assert.match(l, /^[\w-]+$/); assert.deepEqual(await fromLink(l), v); await assert.rejects(fromLink('broken')) })
test('every report runs on a full shop and on an empty one', () => { for (const s of [demoState(), base()]) for (const r of REPORTS) for (const t of r.run(s, '2026-01-01', '2027-03-31', {})) for (const row of t.rows) assert.equal(row.length, t.cols.length, r.id) })

/** A server that, like the real one, refuses kinds it does not know. */
function server() {
  const rows = new Map<string, Row>(); let rev = 0
  const known = ['business', 'parties', 'items', 'docs', 'payments', 'expenses', 'transfers', 'adjustments']
  const raw: Api = { pull: async n => structuredClone([...rows.values()].filter(r => r.rev > n).sort((a, b) => a.rev - b.rev).slice(0, 500)), push: async (cs: Change[]) => cs.map(c => { assert.ok(known.includes(c.kind), c.kind); const k = `${c.kind}:${c.id}`, old = rows.get(k); if (old && old.rev !== c.base) return { ...structuredClone(old), ok: false as const }; rows.set(k, { kind: c.kind, id: c.id, data: structuredClone(c.data ?? {}) as Row['data'], deleted: c.deleted, rev: ++rev }); return { kind: c.kind, id: c.id, ok: true as const, rev } }) }
  return raw
}
test('new lists reach a second device through the old database', async () => {
  let s = L.saveGodown(base(), { id: 'g', name: 'Back', address: '' }); s = L.mark(L.saveStaff(s, { id: 'm', name: 'Ravi', phone: '', type: 'day', salary: 1, joined: '2026-12-01', opening: 0 }), { staffId: 'm', date: '2026-12-01', mark: 'P', ot: 1 }); s = L.adjustStock(s, { date: '2026-12-01', itemId: 'i', qty: 1, reason: '' })
  const raw = server(), box = (state: State, meta: ReturnType<typeof newMeta>) => { const b = { state, meta }; return { b, get: () => b, set: (x: State, m: typeof meta) => { b.state = x; b.meta = m } } }
  const one = box(s, uploadAll(newMeta('o', '', ''), s)), two = box(emptyState(), newMeta('o', '', 'B')); await syncOnce(one, wired(raw)); await syncOnce(two, wired(raw)); assert.ok(eq(one.b.state, two.b.state))
  // A device on the old version stored them all as stock adjustments. After the update they are put right.
  const old = applyRows(emptyState(), newMeta('o', '', 'C'), await raw.pull(0)), r = refile(old.state, old.meta); assert.ok(eq(r.state, s)); const three = box(r.state, r.meta!); await syncOnce(three, wired(raw)); assert.ok(eq(three.b.state, s))
})
test('bank details print as rows, words end with Rupees, and a quotation number may be longer', () => {
  assert.deepEqual(bankRows('Name: Shop\nIFSC Code: SMPL0000001\nAccount No: 1234567890\nBank: Sample, Karur', 'X').map(x => x[1]), ['Shop', 'SMPL0000001', '1234567890', 'Sample, Karur'])
  assert.deepEqual(bankRows('Sample Bank, A/c 1234567890, IFSC SMPL0000001', 'X'), [['Name:', 'X'], ['IFSC Code:', 'SMPL0000001'], ['Account No:', '1234567890'], ['Bank:', 'Sample Bank']]); assert.deepEqual(bankRows('Ask us', 'X'), [])
  assert.equal(inWords2(453300), 'Four Thousand Five Hundred Thirty Three Rupees'); assert.match(inWords2(150), /^One Rupee and Fifty Paise$/)
  const no = 'VTI/QO/26-27/DEC8'; assert.equal(L.saveDoc(base(), draft({ type: 'quote' }), none, no).doc.number, no); assert.throws(() => L.saveDoc(base(), draft(), none, no), /16/)
})
