import { DOC } from './types.ts'
import type { Doc, State } from './types.ts'
import { calc } from './calc.ts'
import { derive } from './ledger.ts'
import { STATES, daysBetween, niceDate } from './util.ts'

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

export function profit(s: State, a: string, b: string) {
  let sales = 0, returns = 0, cogs = 0
  for (const d of pick(s, a, b, 'sale', 'saleReturn')) {
    const c = calc(d), sign = d.type === 'sale' ? 1 : -1
    if (sign > 0) sales += c.taxable; else returns += c.taxable
    for (const l of d.lines) cogs += sign * Math.round(l.cost * l.qty)
  }
  const exp = s.expenses.filter(e => within(e.date, a, b))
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

const register = (side: 'sale' | 'purchase') => (s: State, a: string, b: string): Table[] => {
  const types: Doc['type'][] = side === 'sale' ? ['sale', 'saleReturn'] : ['purchase', 'purchaseReturn']
  const due = derive(s).due
  return [sumCols({
    title: side === 'sale' ? 'Sales register' : 'Purchase register', note: 'Credit and debit notes are shown as negative amounts.',
    cols: [T('Date'), T('Number'), T(side === 'sale' ? 'Customer' : 'Supplier'), T('GSTIN'), M('Taxable'), M('GST'), M('Total'), M('Balance due')],
    rows: pick(s, a, b, ...types).map(d => { const c = calc(d), k = d.type === types[0] ? 1 : -1; return [niceDate(d.date), d.number, d.partyName, d.partyGstin, k * c.taxable, k * c.tax, k * c.total, due.get(d.id) ?? 0] }),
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
  const sales = pick(s, a, b, 'sale'), notes = pick(s, a, b, 'saleReturn')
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
      ;[l.qty, c.taxable, c.igst, c.cgst, c.sgst].forEach((v, j) => { x[j + 4] = (x[j + 4] as number) + k * v })
      hsn.set(key, x)
    })
  }
  const issued = (['sale', 'saleReturn'] as const).flatMap(t => [...new Set(s.docs.map(d => d.series ?? ''))].sort().flatMap(sr => {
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
  const net = (plus: Doc['type'], minus: Doc['type']) => {
    const o = { taxable: 0, igst: 0, cgst: 0, sgst: 0, nil: 0 }
    for (const d of pick(s, a, b, plus, minus)) for (const r of byRate(d)) {
      const k = d.type === plus ? 1 : -1
      if (!r.gst) { o.nil += k * r.taxable; continue }
      o.taxable += k * r.taxable; o.igst += k * r.igst; o.cgst += k * r.cgst; o.sgst += k * r.sgst
    }
    return o
  }
  const out = net('sale', 'saleReturn'), itc = net('purchase', 'purchaseReturn')
  return [
    { title: '3.1 Outward supplies', cols: [T('Nature of supply'), ...TAX], rows: [['Taxable sales, net of returns', out.taxable, out.igst, out.cgst, out.sgst], ['Nil-rated and exempt', out.nil, 0, 0, 0]] },
    { title: '4. Input tax credit', note: 'From the purchase bills you entered. Match it with GSTR-2B before you claim.', cols: [T('Details'), ...TAX], rows: [['Purchases, net of returns', itc.taxable, itc.igst, itc.cgst, itc.sgst]] },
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
export const stockValue = (s: State) => { const st = derive(s).stock; return s.items.reduce((a, i) => a + (i.kind === 'product' ? Math.round(Math.max(0, st.get(i.id) ?? 0) * i.purchasePrice) : 0), 0) }

function itemProfit(s: State, a: string, b: string): Table[] {
  const m = new Map<string, (string | number)[]>()
  for (const d of pick(s, a, b, 'sale', 'saleReturn')) calc(d).lines.forEach((c, i) => {
    const l = d.lines[i], k = d.type === 'sale' ? 1 : -1, x = m.get(l.itemId || l.name) ?? [l.name, 0, 0, 0, 0], cost = Math.round(l.cost * l.qty)
    ;[l.qty, c.taxable, cost, c.taxable - cost].forEach((v, j) => { x[j + 1] = (x[j + 1] as number) + k * v })
    m.set(l.itemId || l.name, x)
  })
  return [sumCols({ title: 'Profit by item', cols: [T('Item'), N('Quantity sold'), M('Sales'), M('Cost'), M('Profit')], rows: [...m.values()].sort((x, y) => (y[4] as number) - (x[4] as number)) })]
}

function outstanding(s: State, _a: string, b: string): Table[] {
  const d = derive(s)
  return (['sale', 'purchase'] as const).map(t => sumCols({
    title: t === 'sale' ? 'Unpaid sales invoices' : 'Unpaid purchase bills', note: 'As of now. Opening balances are listed under People.',
    cols: [T('Party'), T('Phone'), T('Number'), T('Date'), N('Days old'), M('Total'), M('Balance due')],
    rows: s.docs.filter(x => x.type === t && (d.due.get(x.id) ?? 0) > 0).sort((x, y) => x.date.localeCompare(y.date)).map(x => [x.partyName, x.partyPhone, x.number, niceDate(x.date), Math.max(0, daysBetween(x.date, b)), calc(x).total, d.due.get(x.id)!]),
  }))
}

function daybook(s: State, a: string, b: string): Table[] {
  const rows: [string, ...(string | number)[]][] = [
    ...pick(s, a, b, 'sale', 'saleReturn', 'purchase', 'purchaseReturn').map((d): [string, ...(string | number)[]] => [d.date, DOC[d.type].label, d.number, d.partyName, calc(d).total, 0, 0]),
    ...s.payments.filter(p => within(p.date, a, b)).map((p): [string, ...(string | number)[]] => [p.date, p.dir === 'in' ? 'Payment received' : 'Payment made', p.number, `${p.partyName} (${p.mode})`, 0, p.dir === 'in' ? p.amount : 0, p.dir === 'out' ? p.amount : 0]),
    ...s.expenses.filter(e => within(e.date, a, b)).map((e): [string, ...(string | number)[]] => [e.date, 'Expense', '', `${e.category} (${e.mode})`, 0, 0, e.amount]),
  ]
  rows.sort((x, y) => x[0].localeCompare(y[0]))
  return [sumCols({ title: 'Day book', cols: [T('Date'), T('Type'), T('Number'), T('Details'), M('Bill amount'), M('Money in'), M('Money out')], rows: rows.map(([d, ...r]) => [niceDate(d), ...r]) })]
}

export interface Report { id: string; name: string; about: string; run: (s: State, from: string, to: string) => Table[]; gst?: boolean; asOfNow?: boolean }
export const REPORTS: Report[] = [
  { id: 'pnl', name: 'Profit', about: 'How much you earned after all costs', run: pnl },
  { id: 'sales', name: 'All sales', about: 'Every bill you made, with GST', run: register('sale') },
  { id: 'purchases', name: 'All purchases', about: 'Every purchase you entered, with GST', run: register('purchase') },
  { id: 'gstr1', name: 'GSTR-1', about: 'Sales details for the monthly GST return', run: gstr1, gst: true },
  { id: 'gstr3b', name: 'GSTR-3B', about: 'GST you collected and GST you already paid', run: gstr3b, gst: true },
  { id: 'outstanding', name: 'Who has not paid', about: 'Unpaid bills and how late they are', run: outstanding, asOfNow: true },
  { id: 'stock', name: 'Stock in shop', about: 'How much you have and what it is worth', run: s => stock(s), asOfNow: true },
  { id: 'items', name: 'Best items', about: 'Which items earn you the most', run: itemProfit },
  { id: 'daybook', name: 'Day by day', about: 'Everything that happened, by date', run: daybook },
]

export function toCsv(tables: Table[]) {
  const cell = (v: string | number, c: Col) => {
    if (typeof v === 'number') return c.type === 'money' ? (v / 100).toFixed(2) : String(Number(v.toFixed(3)))
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v // stops a spreadsheet running a name as a formula
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return '\ufeff' + tables.map(t => [t.title, t.cols.map(c => cell(c.label, { label: '' })).join(','), ...[...t.rows, ...(t.total ? [t.total] : [])].map(r => r.map((v, i) => cell(v, t.cols[i])).join(','))].join('\r\n')).join('\r\n\r\n')
}
