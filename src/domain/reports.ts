import { DOC, isBack, optOf, stockQty } from './types.ts'
import type { Doc, Expense, State } from './types.ts'
import { calc } from './calc.ts'
import { derive, partyLedger, paySlip, placeKey, staffDue } from './ledger.ts'
import { STATES, addDays, cmp, daysBetween, isoDate, niceDate, round, today } from './util.ts'

export interface Col { label: string; type?: 'money' | 'num' }
export interface Table { title: string; note?: string; cols: Col[]; rows: (string | number)[][]; total?: (string | number)[] }
const M = (label: string): Col => ({ label, type: 'money' })
const N = (label: string): Col => ({ label, type: 'num' })
const T = (label: string): Col => ({ label })

const within = (d: string, a: string, b: string) => d >= a && d <= b
const pick = (s: State, a: string, b: string, ...types: Doc['type'][]) =>
  s.docs.filter(d => !d.cancelled && types.includes(d.type) && within(d.date, a, b)).sort((x, y) => x.date.localeCompare(y.date) || x.seq - y.seq)
const sumCols = (t: Table): Table => ({
  ...t, total: t.rows.length ? t.cols.map((c, i) => (c.type === 'money' ? t.rows.reduce((a, r) => a + (r[i] as number), 0) : i === 0 ? 'Total' : '')) : undefined,
})
const group = <T,>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = key(x); const g = m.get(k); if (g) g.push(x); else m.set(k, [x]) } return m }

/** The amount typed for an expense already has the GST in it. */
export function expenseTax(e: Expense) { const tax = e.gst ? round((e.amount * e.gst) / (100 + e.gst)) : 0, half = Math.floor(tax / 2); return { tax, taxable: e.amount - tax, igst: e.interstate ? tax : 0, cgst: e.interstate ? 0 : tax - half, sgst: e.interstate ? 0 : half } }

export function profit(s: State, a: string, b: string) {
  let sales = 0, returns = 0, cogs = 0
  for (const d of pick(s, a, b, 'sale', 'saleReturn', 'creditNote')) {
    const c = calc(d), sign = d.type === 'sale' ? 1 : -1
    if (sign > 0) sales += c.taxable; else returns += c.taxable
    if (DOC[d.type].stock) for (const l of d.lines) cogs += sign * Math.round(l.cost * stockQty(l))
  }
  // GST inside an expense can be claimed back, so it is not a cost. Staff pay and discounts are costs too.
  const claims = s.business?.reg === 'regular'
  const exp: { category: string; amount: number }[] = s.expenses.filter(e => within(e.date, a, b)).map(e => ({ category: e.category, amount: e.amount - (claims && e.gstin ? expenseTax(e).tax : 0) }))
  const add = (category: string, amount: number) => { if (amount) exp.push({ category, amount }) }
  add('Staff salaries', s.staffPays.filter(p => within(p.date, a, b) && ['salary', 'advance', 'bonus'].includes(p.kind)).reduce((x, p) => x + p.amount, 0))
  const given = (dir: 'in' | 'out') => s.payments.filter(p => p.dir === dir && within(p.date, a, b)).reduce((x, p) => x + (p.disc ?? 0), 0)
  add('Discount allowed', given('in')); add('Discount received', -given('out'))
  for (const d of pick(s, a, b, 'debitNote')) add('Debit notes from suppliers', -calc(d).taxable)
  const expenses = exp.reduce((x, e) => x + e.amount, 0)
  const gross = sales - returns - cogs
  return { sales, returns, cogs, gross, expenses, exp, net: gross - expenses }
}

function pnl(s: State, a: string, b: string): Table[] {
  const p = profit(s, a, b)
  return [{
    title: 'Profit and loss', note: 'Sales exclude GST. Cost of goods uses each item’s purchase price on the day it was sold.',
    cols: [T('Particulars'), M('Amount')],
    rows: [['Sales', p.sales], ['Less: sales returns', -p.returns], ['Less: cost of goods sold', -p.cogs], ['Gross profit', p.gross],
      ...[...group(p.exp, e => e.category)].map(([k, v]) => [`Less: ${k}`, -v.reduce((x, e) => x + e.amount, 0)])],
    total: ['Net profit', p.net],
  }]
}

const register = (side: 'sale' | 'purchase') => (s: State, a: string, b: string, f: Filter = {}): Table[] => {
  const types: Doc['type'][] = side === 'sale' ? ['sale', 'saleReturn', 'creditNote'] : ['purchase', 'purchaseReturn', 'debitNote']
  const due = derive(s).due
  return [sumCols({
    title: side === 'sale' ? 'Sales register' : 'Purchase register', note: 'Credit and debit notes are shown as negative amounts.',
    cols: [T('Date'), T('Number'), T(side === 'sale' ? 'Customer' : 'Supplier'), T('GSTIN'), M('Taxable'), M('GST'), M('Total'), M('Balance due')],
    rows: pick(s, a, b, ...types).filter(d => (!f.party || d.partyId === f.party) && (!f.staff || d.staffId === f.staff)).map(d => { const c = calc(d), k = d.type === types[0] ? 1 : -1; return [niceDate(d.date), d.number, d.partyName, d.partyGstin, k * c.taxable, k * c.tax, k * c.total, due.get(d.id) ?? 0] }),
  })]
}

/** One entry per tax rate on a document, which is how GST returns want it. */
export function byRate(d: Doc) {
  const m = new Map<number, { gst: number; taxable: number; igst: number; cgst: number; sgst: number }>()
  for (const l of calc(d).lines) {
    const r = m.get(l.gst) ?? { gst: l.gst, taxable: 0, igst: 0, cgst: 0, sgst: 0 }
    r.taxable += l.taxable; r.igst += l.igst; r.cgst += l.cgst; r.sgst += l.sgst
    m.set(l.gst, r)
  }
  return [...m.values()]
}
const place = (c: string) => `${c}-${STATES[c] ?? ''}`
const TAX = [M('Taxable'), M('IGST'), M('CGST'), M('SGST')]
const LARGE = 1_00_000_00 // inter-state B2C bills above 1 lakh are reported one by one

function gstr1(s: State, a: string, b: string): Table[] {
  const sales = pick(s, a, b, 'sale'), notes = pick(s, a, b, 'saleReturn', 'creditNote')
  const origin = (d: Doc) => s.docs.find(x => x.id === d.linkedId)
  const large = (d: Doc) => !d.partyGstin && d.interstate && calc(d).total > LARGE
  const noteLarge = (d: Doc) => { const o = origin(d); return !d.partyGstin && !!o && large(o) }
  const rows = (ds: Doc[], f: (d: Doc) => (string | number)[]) => ds.flatMap(d => byRate(d).filter(r => r.gst > 0).map(r => [...f(d), `${r.gst}%`, r.taxable, r.igst, r.cgst, r.sgst]))
  const bill = (d: Doc) => [d.number, niceDate(d.date), calc(d).total]

  const small = new Map<string, (string | number)[]>()
  const hsn = new Map<string, (string | number)[]>()
  let nil = 0
  for (const d of [...sales, ...notes]) {
    const k = d.type === 'sale' ? 1 : -1
    for (const r of byRate(d)) {
      if (r.gst === 0) { nil += k * r.taxable; continue }
      if (d.partyGstin || large(d) || noteLarge(d)) continue
      const key = `${d.stateCode}|${r.gst}`, x = small.get(key) ?? [place(d.stateCode), `${r.gst}%`, 0, 0, 0, 0]
      ;[r.taxable, r.igst, r.cgst, r.sgst].forEach((v, i) => { x[i + 2] = (x[i + 2] as number) + k * v })
      small.set(key, x)
    }
    calc(d).lines.forEach((c, i) => {
      const l = d.lines[i], key = [d.partyGstin ? 'B2B' : 'B2C', l.hsn, l.unit, c.gst].join('|')
      const x = hsn.get(key) ?? [d.partyGstin ? 'B2B' : 'B2C', l.hsn || 'Missing', l.unit, `${c.gst}%`, 0, 0, 0, 0, 0]
      ;[DOC[d.type].stock ? l.qty : 0, c.taxable, c.igst, c.cgst, c.sgst].forEach((v, j) => { x[j + 4] = (x[j + 4] as number) + k * v })
      hsn.set(key, x)
    })
  }
  const issued = (['sale', 'saleReturn', 'creditNote'] as const).flatMap(t => [...new Set(s.docs.map(d => d.series ?? ''))].sort().flatMap(sr => {
    const all = s.docs.filter(d => d.type === t && (d.series ?? '') === sr && within(d.date, a, b)).sort((x, y) => x.seq - y.seq)
    return all.length ? [[DOC[t].label, all[0].number, all.at(-1)!.number, all.length, all.filter(d => d.cancelled).length]] : []
  }))
  return [
    sumCols({ title: 'B2B: sales to registered customers', cols: [T('GSTIN'), T('Customer'), T('Invoice'), T('Date'), N('Invoice value (₹)'), T('Place of supply'), T('Rate'), ...TAX], rows: rows(sales.filter(d => d.partyGstin), d => { const [n, dt, v] = bill(d); return [d.partyGstin, d.partyName, n, dt, (v as number) / 100, place(d.stateCode)] }) }),
    sumCols({ title: 'B2CL: inter-state sales above ₹1 lakh, unregistered', cols: [T('Place of supply'), T('Invoice'), T('Date'), N('Invoice value (₹)'), T('Rate'), ...TAX], rows: rows(sales.filter(large), d => { const [n, dt, v] = bill(d); return [place(d.stateCode), n, dt, (v as number) / 100] }) }),
    sumCols({ title: 'B2CS: other sales to unregistered customers', note: 'Net of credit notes.', cols: [T('Place of supply'), T('Rate'), ...TAX], rows: [...small.values()] }),
    sumCols({ title: 'Credit notes: registered customers and large inter-state', cols: [T('GSTIN'), T('Customer'), T('Note'), T('Date'), N('Note value (₹)'), T('Against'), T('Rate'), ...TAX], rows: rows(notes.filter(d => d.partyGstin || noteLarge(d)), d => { const [n, dt, v] = bill(d); return [d.partyGstin, d.partyName, n, dt, (v as number) / 100, origin(d)?.number ?? ''] }) }),
    { title: 'Nil-rated and exempt sales', cols: [T('Description'), M('Amount')], rows: nil ? [['Sales at 0% GST, net of returns', nil]] : [] },
    sumCols({ title: 'HSN summary', note: 'Net of credit notes.', cols: [T('Type'), T('HSN/SAC'), T('Unit'), T('Rate'), N('Quantity'), ...TAX], rows: [...hsn.values()] }),
    { title: 'Documents issued', cols: [T('Document'), T('From'), T('To'), N('Total'), N('Cancelled')], rows: issued },
  ]
}

function gstr3b(s: State, a: string, b: string): Table[] {
  const net = (plus: Doc['type'], ...minus: Doc['type'][]) => {
    const o = { taxable: 0, igst: 0, cgst: 0, sgst: 0, nil: 0 }
    for (const d of pick(s, a, b, plus, ...minus)) for (const r of byRate(d)) {
      const k = d.type === plus ? 1 : -1
      if (!r.gst) { o.nil += k * r.taxable; continue }
      o.taxable += k * r.taxable; o.igst += k * r.igst; o.cgst += k * r.cgst; o.sgst += k * r.sgst
    }
    return o
  }
  const out = net('sale', 'saleReturn', 'creditNote'), itc = net('purchase', 'purchaseReturn', 'debitNote')
  for (const e of s.expenses) if (e.gst && e.gstin && within(e.date, a, b)) { const x = expenseTax(e); itc.taxable += x.taxable; itc.igst += x.igst; itc.cgst += x.cgst; itc.sgst += x.sgst }
  return [
    { title: '3.1 Outward supplies', cols: [T('Nature of supply'), ...TAX], rows: [['Taxable sales, net of returns', out.taxable, out.igst, out.cgst, out.sgst], ['Nil-rated and exempt', out.nil, 0, 0, 0]] },
    { title: '4. Input tax credit', note: 'From the purchase bills and GST expenses you entered. Match it with GSTR-2B before you claim.', cols: [T('Details'), ...TAX], rows: [['Purchases and expenses, net of returns', itc.taxable, itc.igst, itc.cgst, itc.sgst]] },
    { title: 'Tax less credit, by head', note: 'A negative figure is excess credit. IGST credit can be set off against CGST and SGST, so your final cash payment may be lower.', cols: [T(''), M('IGST'), M('CGST'), M('SGST')], rows: [['Difference', out.igst - itc.igst, out.cgst - itc.cgst, out.sgst - itc.sgst]] },
  ]
}

function stock(s: State): Table[] {
  const st = derive(s).stock
  return [sumCols({
    title: 'Stock summary', note: 'As of now, valued at the last purchase price.', cols: [T('Item'), T('Code'), N('In stock'), T('Unit'), M('Purchase price'), M('Sale price'), M('Stock value')],
    rows: s.items.filter(i => i.kind === 'product' && !i.archived).map(i => { const q = st.get(i.id) ?? 0; return [i.name, i.sku, q, i.unit, i.purchasePrice, i.salePrice, Math.round(Math.max(0, q) * i.purchasePrice)] }),
  })].map(t => ({ ...t, total: t.total?.map((v, i) => (i === 4 || i === 5 ? '' : v)) }))
}
export const stockValue = (s: State, at = optOf(s.business).valueAt) => { const st = derive(s).stock; return s.items.reduce((a, i) => a + (i.kind === 'product' && !i.archived ? Math.round(Math.max(0, st.get(i.id) ?? 0) * (at === 'sell' ? i.salePrice : i.purchasePrice)) : 0), 0) }

function itemProfit(s: State, a: string, b: string): Table[] {
  const m = new Map<string, (string | number)[]>()
  for (const d of pick(s, a, b, 'sale', 'saleReturn', 'creditNote')) calc(d).lines.forEach((c, i) => {
    const l = d.lines[i], k = d.type === 'sale' ? 1 : -1, x = m.get(l.itemId || l.name) ?? [l.name, 0, 0, 0, 0], moved = DOC[d.type].stock ? stockQty(l) : 0, cost = Math.round(l.cost * moved)
    ;[moved, c.taxable, cost, c.taxable - cost].forEach((v, j) => { x[j + 1] = (x[j + 1] as number) + k * v })
    m.set(l.itemId || l.name, x)
  })
  return [sumCols({ title: 'Profit by item', cols: [T('Item'), N('Quantity sold'), M('Sales'), M('Cost'), M('Profit')], rows: [...m.values()].sort((x, y) => (y[4] as number) - (x[4] as number)) })]
}

function outstanding(s: State, _a: string, b: string): Table[] {
  const d = derive(s)
  return (['sale', 'purchase'] as const).map(t => sumCols({
    title: t === 'sale' ? 'Unpaid sales invoices' : 'Unpaid purchase bills', note: 'As of now. Opening balances are in Party Wise Outstanding.',
    cols: [T('Party'), T('Phone'), T('Number'), T('Date'), N('Days old'), M('Total'), M('Balance due')],
    rows: s.docs.filter(x => x.type === t && (d.due.get(x.id) ?? 0) > 0).sort((x, y) => x.date.localeCompare(y.date)).map(x => [x.partyName, x.partyPhone, x.number, niceDate(x.date), Math.max(0, daysBetween(x.date, b)), calc(x).total, d.due.get(x.id)!]),
  }))
}

function daybook(s: State, a: string, b: string, f: Filter = {}): Table[] {
  const rows: [string, ...(string | number)[]][] = [
    ...pick(s, a, b, 'sale', 'saleReturn', 'creditNote', 'purchase', 'purchaseReturn', 'debitNote').filter(d => !f.staff || d.staffId === f.staff).map((d): [string, ...(string | number)[]] => [d.date, DOC[d.type].label, d.number, d.partyName, calc(d).total, 0, 0]),
    ...s.payments.filter(p => !f.staff && within(p.date, a, b)).map((p): [string, ...(string | number)[]] => [p.date, p.dir === 'in' ? 'Payment received' : 'Payment made', p.number, `${p.partyName} (${p.mode})`, 0, p.dir === 'in' ? p.amount : 0, p.dir === 'out' ? p.amount : 0]),
    ...s.staffPays.filter(p => !f.staff && p.kind !== 'cut' && within(p.date, a, b)).map((p): [string, ...(string | number)[]] => [p.date, `Staff ${p.kind}`, '', s.staff.find(x => x.id === p.staffId)?.name ?? '', 0, p.kind === 'repay' ? p.amount : 0, p.kind === 'repay' ? 0 : p.amount]),
    ...s.expenses.filter(e => !f.staff && within(e.date, a, b)).map((e): [string, ...(string | number)[]] => [e.date, 'Expense', '', `${e.category} (${e.mode})`, 0, 0, e.amount]),
  ]
  rows.sort((x, y) => x[0].localeCompare(y[0]))
  return [sumCols({ title: 'Day book', cols: [T('Date'), T('Type'), T('Number'), T('Details'), M('Bill amount'), M('Money in'), M('Money out')], rows: rows.map(([d, ...r]) => [niceDate(d), ...r]) })]
}

/* ---------- More reports ---------- */
const groupOf = (s: State) => { const m = new Map(s.items.map(i => [i.id, i.category || 'No category'])); return (id: string) => m.get(id) ?? 'Other charges' }
const signOf = (d: Doc) => (isBack(d.type) ? -1 : 1)
/** Adds rows that share a key. The first `keep` cells are labels, the rest are summed. */
function tally(rows: [string, ...(string | number)[]][], keep: number) {
  const m = new Map<string, (string | number)[]>()
  for (const [k, ...r] of rows) { const x = m.get(k); if (!x) m.set(k, r); else for (let i = keep; i < r.length; i++) x[i] = (x[i] as number) + (r[i] as number) }
  return [...m.values()]
}
const linesOf = (s: State, a: string, b: string, ...types: Doc['type'][]) => pick(s, a, b, ...types).flatMap(d => calc(d).lines.map((c, i) => ({ d, c, l: d.lines[i], k: signOf(d), qty: DOC[d.type].stock ? stockQty(d.lines[i]) : 0 })))
const SALES = ['sale', 'saleReturn', 'creditNote'] as const, BUYS = ['purchase', 'purchaseReturn', 'debitNote'] as const

const billProfit = (s: State, a: string, b: string, f: Filter = {}): Table[] => [sumCols({
  title: 'Bill wise profit', note: 'Without GST.', cols: [T('Date'), T('Invoice'), T('Customer'), M('Sales'), M('Cost'), M('Profit')],
  rows: pick(s, a, b, 'sale').filter(d => !f.party || d.partyId === f.party).map(d => { const v = calc(d).taxable, c = d.lines.reduce((x, l) => x + Math.round(l.cost * stockQty(l)), 0); return [niceDate(d.date), d.number, d.partyName, v, c, v - c] }),
})]
const cashBank = (s: State, a: string, b: string): Table[] => {
  const d = derive(s), acc = (m: string, id = '') => (m === 'Cash' ? 'Cash' : s.accounts.find(x => x.id === id)?.name ?? 'Main bank')
  const rows: [string, ...(string | number)[]][] = [
    ...s.payments.filter(p => p.amount && within(p.date, a, b)).map((p): [string, ...(string | number)[]] => [p.date, p.dir === 'in' ? 'Payment in' : 'Payment out', p.partyName, p.mode, acc(p.mode, p.acc), p.dir === 'in' ? p.amount : 0, p.dir === 'out' ? p.amount : 0]),
    ...s.expenses.filter(e => within(e.date, a, b)).map((e): [string, ...(string | number)[]] => [e.date, 'Expense', e.category, e.mode, acc(e.mode, e.acc), 0, e.amount]),
    ...s.staffPays.filter(p => p.kind !== 'cut' && within(p.date, a, b)).map((p): [string, ...(string | number)[]] => [p.date, 'Staff', s.staff.find(x => x.id === p.staffId)?.name ?? '', p.mode, acc(p.mode, p.acc), p.kind === 'repay' ? p.amount : 0, p.kind === 'repay' ? 0 : p.amount]),
  ]
  return [sumCols({ title: 'All payments', cols: [T('Date'), T('Type'), T('Name'), T('Mode'), T('Account'), M('Money in'), M('Money out')], rows: rows.sort((x, y) => x[0].localeCompare(y[0])).map(([x, ...r]) => [niceDate(x), ...r]) }),
    sumCols({ title: 'Balance now', cols: [T('Account'), M('Balance')], rows: [['Cash in hand', d.cash], ...[...d.accounts].map(([k, v]) => [k ? s.accounts.find(x => x.id === k)?.name ?? '' : 'Main bank', v])] })]
}
const expensesBy = (s: State, a: string, b: string): Table[] => [sumCols({ title: 'Expense by category', cols: [T('Category'), N('Entries'), M('Amount')], rows: tally(s.expenses.filter(e => within(e.date, a, b)).map(e => [e.category, e.category, 1, e.amount]), 1).sort((x, y) => (y[2] as number) - (x[2] as number)) })]
const expenseList = (s: State, a: string, b: string): Table[] => [sumCols({ title: 'Expense transactions', cols: [T('Date'), T('Number'), T('Category'), T('Paid to'), T('Mode'), T('Note'), M('GST in it'), M('Amount')], rows: s.expenses.filter(e => within(e.date, a, b)).sort((x, y) => x.date.localeCompare(y.date)).map(e => [niceDate(e.date), e.number ?? '', e.category, e.seller ?? '', e.mode, e.note, expenseTax(e).tax, e.amount]) })]
const itemByParty = (s: State, a: string, b: string, f: Filter = {}): Table[] => [sumCols({ title: 'Item report by party', note: 'Who bought and sold this item. Net of returns.', cols: [T('Party'), T('Item'), N('Sold'), M('Sales amount'), N('Bought'), M('Purchase amount')],
  rows: tally([...linesOf(s, a, b, ...SALES).map((x): [string, ...(string | number)[]] => [`${x.d.partyId}|${x.l.itemId || x.l.name}`, x.d.partyName, x.l.name, x.k * x.qty, x.k * x.c.total, 0, 0]), ...linesOf(s, a, b, ...BUYS).map((x): [string, ...(string | number)[]] => [`${x.d.partyId}|${x.l.itemId || x.l.name}`, x.d.partyName, x.l.name, 0, 0, x.k * x.qty, x.k * x.c.total])]
    .filter(r => !f.item || r[0].endsWith(`|${f.item}`)).filter(r => !f.party || r[0].startsWith(`${f.party}|`)), 2) })]
const itemMoves = (s: State, a: string, b: string, f: Filter = {}): Table[] => { const cat = groupOf(s)
  return [sumCols({ title: 'Item sales and purchase summary', note: 'Net of returns, with GST.', cols: [T('Item'), T('Category'), N('Sold'), M('Sales'), N('Bought'), M('Purchases')],
    rows: tally([...linesOf(s, a, b, ...SALES), ...linesOf(s, a, b, ...BUYS)].filter(x => !f.category || cat(x.l.itemId) === f.category).map(x => { const sale = DOC[x.d.type].side === 'sale', q = x.k * x.qty, v = x.k * x.c.total; return [x.l.itemId || x.l.name, x.l.name, cat(x.l.itemId), sale ? q : 0, sale ? v : 0, sale ? 0 : q, sale ? 0 : v] }), 2) })] }
const lowStock = (s: State): Table[] => { const st = derive(s).stock
  return [{ title: 'Low stock', note: 'As of now.', cols: [T('Item'), T('Category'), N('In stock'), N('Warn at'), T('Unit')], rows: s.items.filter(i => i.kind === 'product' && !i.archived && (st.get(i.id) ?? 0) <= i.lowStock).map(i => [i.name, i.category, st.get(i.id) ?? 0, i.lowStock, i.unit]) }] }
const rateList = (s: State, _a: string, _b: string, f: Filter = {}): Table[] => [{ title: 'Rate list', cols: [T('Item'), T('Code'), T('Unit'), M('MRP'), M('Selling price'), M('Wholesale price'), T('GST'), T('GST in price?')], rows: s.items.filter(i => !i.archived && (!f.category || (i.category || 'No category') === f.category)).map(i => [i.name, i.sku, i.unit, i.mrp ?? 0, (f.party && i.prices?.[f.party]) || i.salePrice, i.wholesale ?? 0, `${i.gst}%`, i.inclusive ? 'Yes' : 'No']) }]
const stockDetail = (s: State, a: string, b: string, f: Filter = {}): Table[] => {
  const items = s.items.filter(i => i.kind === 'product' && (f.item ? i.id === f.item : !i.archived))
  const mv = new Map<string, { date: string; what: string; qty: number }[]>(), add = (id: string, date: string, what: string, qty: number) => { if (id && qty) (mv.get(id) ?? mv.set(id, []).get(id)!).push({ date, what, qty }) }
  for (const x of s.adjustments) add(x.itemId, x.date, x.reason || 'Stock corrected', x.qty)
  for (const d of s.docs) if (!d.cancelled && DOC[d.type].stock) for (const l of d.lines) add(l.itemId, d.date, `${DOC[d.type].simple} ${d.number}, ${d.partyName}`, DOC[d.type].stock * stockQty(l))
  const sum = (id: string, ok: (m: { date: string; qty: number }) => boolean) => (mv.get(id) ?? []).filter(ok).reduce((x, m) => x + m.qty, 0)
  const main: Table = { title: 'Stock detail', cols: [T('Item'), N('At start'), N('Came in'), N('Went out'), N('At end'), T('Unit')], rows: items.map(i => { const o = i.openingStock + sum(i.id, m => m.date < a), n = sum(i.id, m => within(m.date, a, b) && m.qty > 0), x = -sum(i.id, m => within(m.date, a, b) && m.qty < 0); return [i.name, o, n, x, o + n - x, i.unit] }) }
  if (!f.item || !items[0]) return [main]
  return [main, { title: 'Every movement', cols: [T('Date'), T('Details'), N('In'), N('Out')], rows: (mv.get(f.item) ?? []).filter(m => within(m.date, a, b)).sort((x, y) => x.date.localeCompare(y.date)).map(m => [niceDate(m.date), m.what, Math.max(0, m.qty), Math.max(0, -m.qty)]) }]
}
const godownStock = (s: State): Table[] => { const at = derive(s).at, gs = [{ id: '', name: 'Main location' }, ...s.godowns]
  return [{ title: 'Stock by godown', note: 'As of now.', cols: [T('Item'), ...gs.map(g => N(g.name)), T('Unit')], rows: s.items.filter(i => i.kind === 'product' && !i.archived).map(i => [i.name, ...gs.map(g => at.get(placeKey(i.id, g.id)) ?? 0), i.unit]) }] }
const batchStock = (s: State): Table[] => { const names = new Map(s.items.map(i => [i.id, i.name])), now = today()
  return [{ title: 'Item batches', note: 'As of now, soonest to expire first.', cols: [T('Item'), T('Batch'), T('Made on'), T('Expires on'), T('State'), N('In stock')], rows: [...derive(s).batches].map(([k, v]) => ({ item: k.slice(0, k.indexOf('|')), b: k.slice(k.indexOf('|') + 1), ...v })).sort((x, y) => (x.exp || '9').localeCompare(y.exp || '9')).map(x => [names.get(x.item) ?? '', x.b, niceDate(x.mfg), niceDate(x.exp), !x.exp ? '' : x.exp < now ? 'Expired' : x.exp <= addDays(now, 30) ? 'Expires soon' : 'Good', x.qty]) }] }
const serialList = (s: State, a: string, b: string): Table[] => [{ title: 'Serial and IMEI numbers', cols: [T('Serial number'), T('Item'), T('Date'), T('Paper'), T('Party'), T('In or out')], rows: pick(s, a, b, 'sale', 'saleReturn', 'purchase', 'purchaseReturn').flatMap(d => d.lines.flatMap(l => (l.serials ?? '').split(/[\s,]+/).filter(Boolean).map(n => [n, l.name, niceDate(d.date), d.number, d.partyName, DOC[d.type].stock > 0 ? 'In' : 'Out']))) }]
const ageing = (s: State): Table[] => { const d = derive(s), now = today()
  return [sumCols({ title: 'Receivable ageing', note: 'Unpaid sales invoices, by how many days have passed since the bill date.', cols: [T('Customer'), M('0 to 30 days'), M('31 to 60'), M('61 to 90'), M('Over 90'), M('Total')],
    rows: tally(s.docs.filter(x => x.type === 'sale' && (d.due.get(x.id) ?? 0) > 0).map(x => { const v = d.due.get(x.id)!, n = daysBetween(x.date, now); return [x.partyId, x.partyName, n <= 30 ? v : 0, n > 30 && n <= 60 ? v : 0, n > 60 && n <= 90 ? v : 0, n > 90 ? v : 0, v] }), 1).sort((x, y) => (y[5] as number) - (x[5] as number)) })] }
const partyBalances = (s: State): Table[] => { const bal = derive(s).balance
  return [sumCols({ title: 'Party wise outstanding', note: 'As of now.', cols: [T('Party'), T('Type'), T('Phone'), M('You will get'), M('You have to pay')], rows: s.parties.filter(p => bal.get(p.id)).map(p => { const v = bal.get(p.id)!; return [p.name, p.kind === 'customer' ? 'Customer' : 'Supplier', p.phone, Math.max(0, v), Math.max(0, -v)] }) })] }
const statement = (s: State, a: string, b: string, f: Filter = {}): Table[] => {
  const p = s.parties.find(x => x.id === f.party)
  if (!p) return [{ title: 'Party statement', note: 'Choose a party above.', cols: [T('Date')], rows: [] }]
  const all = partyLedger(s, p), before = all.filter(r => r.date < a).at(-1)?.balance ?? p.opening, rows = all.filter(r => r.date && within(r.date, a, b)), end = rows.at(-1)?.balance ?? before
  return [{ title: `Statement of ${p.name}`, note: end > 0 ? `${p.name} has to pay ${(end / 100).toFixed(2)}` : end < 0 ? `We have to pay ${(-end / 100).toFixed(2)}` : 'Nothing pending', cols: [T('Date'), T('Details'), M('Debit'), M('Credit'), M('Balance')], rows: [[niceDate(a), 'Balance at start', '', '', before], ...rows.map(r => [niceDate(r.date), r.label, r.debit || '', r.credit || '', r.balance])], total: ['Total', '', rows.reduce((x, r) => x + r.debit, 0), rows.reduce((x, r) => x + r.credit, 0), end] }]
}
const byCategory = (s: State, a: string, b: string): Table[] => { const cat = groupOf(s)
  return [sumCols({ title: 'Sales by category', note: 'Net of returns.', cols: [T('Category'), N('Quantity'), M('Taxable'), M('GST'), M('Total')], rows: tally(linesOf(s, a, b, ...SALES).map(x => { const c = cat(x.l.itemId); return [c, c, x.k * x.qty, x.k * x.c.taxable, x.k * x.c.tax, x.k * x.c.total] }), 1) })] }
const audit = (s: State, a: string, b: string): Table[] => [{ title: 'Audit trail', note: 'Every change, and the device it was made on. Starts from the day this was added.', cols: [T('Date'), T('Time'), T('Device'), T('What changed')], rows: s.logs.map(l => { const t = new Date(l.at); return { l, day: isoDate(t), time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` } }).filter(x => within(x.day, a, b)).sort((x, y) => cmp(y.l.at, x.l.at)).map(x => [niceDate(x.day), x.time, x.l.who, x.l.what]) }]

/** Everything the shop owns against what it owes. Profit is what makes the two sides meet, so it is worked out from them. */
export function balance(s: State) {
  const d = derive(s), bal = [...d.balance.values()], now = today()
  const staff = s.staff.map(p => staffDue(s, p, now)), pos = (xs: number[]) => xs.reduce((a, v) => a + Math.max(0, v), 0)
  const gst = s.business?.reg !== 'regular' ? 0 : gstr3b(s, '0000', '9999')[2].rows[0].slice(1).reduce<number>((a, v) => a + (v as number), 0)
  const assets: [string, number][] = [['Cash in hand', d.cash], ['Money in bank', d.bank], ['Stock, at buying price', stockValue(s, 'buy')], ['To get from parties', pos(bal)], ['Staff loans and advances', pos(staff.map(x => x.loan)) + pos(staff.map(x => -x.due))]]
  const owed: [string, number][] = [['To pay to parties', pos(bal.map(v => -v))], ['Salary to pay', pos(staff.map(x => x.due))]]
  if (gst > 0) owed.push(['GST collected, less GST paid', gst]); else if (gst < 0) assets.push(['GST credit', -gst])
  const sum = (x: [string, number][]) => x.reduce((a, [, v]) => a + v, 0)
  return { assets, owed, total: sum(assets), worth: sum(assets) - sum(owed) }
}
const balanceSheet = (s: State): Table[] => { const b = balance(s), t = (title: string, rows: [string, number][], total: number): Table => ({ title, cols: [T('Particulars'), M('Amount')], rows, total: ['Total', total] })
  return [{ ...t('What the shop has', b.assets, b.total), note: 'As of now. GST already paid to the government is not known here, so enter it as an expense named GST paid and tell your accountant.' }, t('What the shop owes', [...b.owed, ['Owner’s money (capital and profit)', b.worth]], b.total)] }

const hsnOf = (types: readonly Doc['type'][], title: string, byBill: boolean) => (s: State, a: string, b: string): Table[] => [sumCols(byBill
  ? { title, note: 'Returns and notes are shown as negative.', cols: [T('Date'), T('Number'), T('Party'), T('GSTIN'), T('HSN'), T('Rate'), ...TAX, M('Total')], rows: tally(linesOf(s, a, b, ...types).map(x => [`${x.d.id}|${x.l.hsn}|${x.c.gst}`, niceDate(x.d.date), x.d.number, x.d.partyName, x.d.partyGstin, x.l.hsn || 'Missing', `${x.c.gst}%`, x.k * x.c.taxable, x.k * x.c.igst, x.k * x.c.cgst, x.k * x.c.sgst, x.k * x.c.total]), 6) }
  : { title, note: 'Net of returns.', cols: [T('HSN'), T('Unit'), T('Rate'), N('Quantity'), ...TAX, M('Total')], rows: tally(linesOf(s, a, b, ...types).map(x => [`${x.l.hsn}|${x.l.unit}|${x.c.gst}`, x.l.hsn || 'Missing', x.l.unit, `${x.c.gst}%`, DOC[x.d.type].stock ? x.k * x.l.qty : 0, x.k * x.c.taxable, x.k * x.c.igst, x.k * x.c.cgst, x.k * x.c.sgst, x.k * x.c.total]), 3) })]
const gstr2 = (s: State, a: string, b: string): Table[] => [
  sumCols({ title: 'Purchases from registered suppliers', cols: [T('GSTIN'), T('Supplier'), T('Supplier’s bill'), T('Date'), T('Rate'), ...TAX], rows: pick(s, a, b, ...BUYS).filter(d => d.partyGstin).flatMap(d => byRate(d).map(r => [d.partyGstin, d.partyName, d.refNo || d.number, niceDate(d.date), `${r.gst}%`, ...[r.taxable, r.igst, r.cgst, r.sgst].map(v => signOf(d) * v)])) }),
  sumCols({ title: 'Purchases from unregistered suppliers', cols: [T('Supplier'), T('Bill'), T('Date'), M('Amount')], rows: pick(s, a, b, ...BUYS).filter(d => !d.partyGstin).map(d => [d.partyName, d.refNo || d.number, niceDate(d.date), signOf(d) * calc(d).total]) }),
  sumCols({ title: 'Expenses with GST', cols: [T('GSTIN'), T('Paid to'), T('Bill'), T('Date'), T('Rate'), ...TAX], rows: s.expenses.filter(e => e.gst && within(e.date, a, b)).map(e => { const x = expenseTax(e); return [e.gstin ?? '', e.seller ?? '', e.billNo ?? '', niceDate(e.date), `${e.gst}%`, x.taxable, x.igst, x.cgst, x.sgst] }) }),
]
const tds = (s: State, a: string, b: string): Table[] => (['in', 'out'] as const).map(dir => sumCols({ title: dir === 'in' ? 'TDS that customers cut' : 'TDS that you cut', cols: [T('Date'), T('Receipt'), T('Party'), T('PAN'), M('Money paid'), M('TDS')], rows: s.payments.filter(p => p.dir === dir && p.tds && within(p.date, a, b)).map(p => [niceDate(p.date), p.number, p.partyName, s.parties.find(x => x.id === p.partyId)?.pan ?? '', p.amount, p.tds!]) }))
const tcs = (s: State, a: string, b: string): Table[] => [sumCols({ title: 'TCS collected', cols: [T('Date'), T('Invoice'), T('Customer'), T('PAN'), M('Invoice total'), M('TCS')], rows: pick(s, a, b, 'sale').filter(d => d.tcs).map(d => [niceDate(d.date), d.number, d.partyName, s.parties.find(x => x.id === d.partyId)?.pan ?? '', calc(d).total, calc(d).tcs]) })]
const payroll = (s: State, a: string, b: string): Table[] => { const now = today(), months: string[] = []
  for (let m = a.slice(0, 7); m <= b.slice(0, 7) && m <= now.slice(0, 7);) { months.push(m); m = addDays(`${m}-28`, 5).slice(0, 7) }
  return [sumCols({ title: 'Attendance and salary', note: 'Whole months.', cols: [T('Staff'), T('Month'), N('Present'), N('Half day'), N('Absent'), N('Paid leave'), N('Weekly off'), N('Not marked'), N('Extra hours'), M('Salary earned')], rows: s.staff.flatMap(p => months.filter(m => m >= p.joined.slice(0, 7)).map(m => { const x = paySlip(s, p, m, now); return [p.name, m, x.P, x.H, x.A, x.L, x.W, x.blank, x.ot, x.earned] })) }),
    sumCols({ title: 'Money given to staff', cols: [T('Date'), T('Staff'), T('Type'), T('Mode'), M('Amount')], rows: s.staffPays.filter(p => within(p.date, a, b)).map(p => [niceDate(p.date), s.staff.find(x => x.id === p.staffId)?.name ?? '', p.kind, p.mode, p.amount]) })] }

export interface Filter { party?: string; item?: string; category?: string; staff?: string }
export interface Report { id: string; group: 'Transaction' | 'Item' | 'Party' | 'GST'; name: string; about: string; run: (s: State, from: string, to: string, f?: Filter) => Table[]; by?: (keyof Filter)[]; gst?: boolean; asOfNow?: boolean }
export const REPORTS: Report[] = [
  { id: 'pnl', group: 'Transaction', name: 'Profit and Loss', about: 'How much you earned after all costs', run: pnl },
  { id: 'balance', group: 'Transaction', name: 'Balance Sheet', about: 'What the shop has and what it owes', run: s => balanceSheet(s), asOfNow: true },
  { id: 'sales', group: 'Transaction', name: 'Sales Summary', about: 'Every sales invoice and return', run: register('sale'), by: ['party', 'staff'] },
  { id: 'purchases', group: 'Transaction', name: 'Purchase Summary', about: 'Every purchase and return', run: register('purchase'), by: ['party'] },
  { id: 'billprofit', group: 'Transaction', name: 'Bill Wise Profit', about: 'What you earned on each bill', run: billProfit, by: ['party'] },
  { id: 'daybook', group: 'Transaction', name: 'Daybook', about: 'Everything that happened, by date', run: daybook, by: ['staff'] },
  { id: 'cashbank', group: 'Transaction', name: 'Cash and Bank Report', about: 'All payments, in and out', run: cashBank },
  { id: 'expcat', group: 'Transaction', name: 'Expense Category Report', about: 'Where the money goes', run: expensesBy },
  { id: 'explist', group: 'Transaction', name: 'Expense Transaction Report', about: 'Every expense, one by one', run: expenseList },
  { id: 'payroll', group: 'Transaction', name: 'Staff Attendance and Payroll', about: 'Days worked, salary and payments', run: payroll },
  { id: 'audit', group: 'Transaction', name: 'Audit Trail', about: 'Who changed what, and when', run: audit },
  { id: 'stock', group: 'Item', name: 'Stock Summary', about: 'How much you have and what it is worth', run: s => stock(s), asOfNow: true },
  { id: 'lowstock', group: 'Item', name: 'Low Stock Summary', about: 'Items you should buy again', run: s => lowStock(s), asOfNow: true },
  { id: 'stockdetail', group: 'Item', name: 'Stock Detail Report', about: 'What came in and went out', run: stockDetail, by: ['item'] },
  { id: 'godowns', group: 'Item', name: 'Stock Summary, Godown Wise', about: 'Stock in each godown', run: s => godownStock(s), asOfNow: true },
  { id: 'itemsales', group: 'Item', name: 'Item Sales and Purchase Summary', about: 'How much of each item was sold and bought', run: itemMoves, by: ['category'] },
  { id: 'items', group: 'Item', name: 'Item Wise Profit', about: 'Which items earn you the most', run: itemProfit },
  { id: 'itemparty', group: 'Item', name: 'Item Report By Party', about: 'Who buys and sells an item', run: itemByParty, by: ['item'] },
  { id: 'rates', group: 'Item', name: 'Rate List', about: 'All prices on one page', run: rateList, by: ['party', 'category'], asOfNow: true },
  { id: 'batches', group: 'Item', name: 'Item Batch Report', about: 'Batches and expiry dates', run: s => batchStock(s), asOfNow: true },
  { id: 'serials', group: 'Item', name: 'IMEI / Serial No Report', about: 'Find any serial number', run: serialList },
  { id: 'statement', group: 'Party', name: 'Party Statement (Ledger)', about: 'All dealings with one party', run: statement, by: ['party'] },
  { id: 'parties', group: 'Party', name: 'Party Wise Outstanding', about: 'Who owes you, and whom you owe', run: s => partyBalances(s), asOfNow: true },
  { id: 'ageing', group: 'Party', name: 'Receivable Ageing Report', about: 'How old the unpaid money is', run: s => ageing(s), asOfNow: true },
  { id: 'outstanding', group: 'Party', name: 'Unpaid Bills', about: 'Each unpaid bill and how late it is', run: outstanding, asOfNow: true },
  { id: 'partyitem', group: 'Party', name: 'Party Report By Item', about: 'What one party buys and sells', run: itemByParty, by: ['party'] },
  { id: 'category', group: 'Party', name: 'Sales Summary, Category Wise', about: 'Sales of each item category', run: byCategory },
  { id: 'gstr1', group: 'GST', name: 'GSTR-1 (Sales)', about: 'Sales details for the monthly GST return', run: gstr1, gst: true },
  { id: 'gstr2', group: 'GST', name: 'GSTR-2 (Purchase)', about: 'Purchases, to match with GSTR-2B', run: gstr2, gst: true },
  { id: 'gstr3b', group: 'GST', name: 'GSTR-3B', about: 'GST you collected and GST you already paid', run: gstr3b, gst: true },
  { id: 'gstsales', group: 'GST', name: 'GST Sales (With HSN)', about: 'Each bill, split by HSN', run: hsnOf(SALES, 'GST sales with HSN', true), gst: true },
  { id: 'gstbuys', group: 'GST', name: 'GST Purchase (With HSN)', about: 'Each purchase, split by HSN', run: hsnOf(BUYS, 'GST purchase with HSN', true), gst: true },
  { id: 'hsn', group: 'GST', name: 'HSN Wise Sales Summary', about: 'Total sales for each HSN', run: hsnOf(SALES, 'HSN wise sales summary', false), gst: true },
  { id: 'tds', group: 'GST', name: 'TDS', about: 'Tax cut from payments', run: tds },
  { id: 'tcs', group: 'GST', name: 'TCS', about: 'Tax collected on invoices', run: tcs },
]

export function toCsv(tables: Table[]) {
  const cell = (v: string | number, c: Col) => {
    if (typeof v === 'number') return c.type === 'money' ? (v / 100).toFixed(2) : String(Number(v.toFixed(3)))
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v // stops a spreadsheet running a name as a formula
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return '\ufeff' + tables.map(t => [t.title, t.cols.map(c => cell(c.label, { label: '' })).join(','), ...[...t.rows, ...(t.total ? [t.total] : [])].map(r => r.map((v, i) => cell(v, t.cols[i])).join(','))].join('\r\n')).join('\r\n\r\n')
}
