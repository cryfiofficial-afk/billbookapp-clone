// Files for other systems: e-way bill and e-invoice upload files, Tally, and lists pasted from Excel.
import type { Doc, Item, Party, State } from './types.ts'
import { DOC, UNITS, stockQty, unitWord } from './types.ts'
import { calc } from './calc.ts'
import { STATES, uid, validGstin } from './util.ts'

const rs = (p: number) => Number((p / 100).toFixed(2))
const slash = (iso: string) => iso.split('-').reverse().join('/')
const pinOf = (pin: string | undefined, address: string) => Number((/^[1-9]\d{5}$/.test(pin ?? '') ? pin : '') || address.match(/\b[1-9]\d{5}\b/)?.[0] || 0)
const place = (address: string, state: string) => address.replace(/\b\d{6}\b/, '').split(/[,\n]/).map(x => x.trim()).filter(x => /[a-z]/i.test(x) && x !== STATES[state]).at(-1) ?? ''
const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n)
const partyOf = (s: State, d: Doc) => s.parties.find(p => p.id === d.partyId)

/** What is missing before a file can be made. Empty means ready. */
export function govNeeds(s: State, d: Doc, kind: 'eway' | 'einvoice'): string[] {
  const b = s.business!, p = partyOf(s, d), need: string[] = [], add = (bad: boolean, m: string) => { if (bad) need.push(m) }
  add(!validGstin(b.gstin), 'Your GST number (Business & GST Settings)')
  add(!pinOf(b.pin, b.address), 'Your PIN code (Business & GST Settings)')
  add(!pinOf(p?.pin, d.partyAddress), 'The customer’s PIN code (Parties)')
  add(!d.partyAddress.trim(), 'The customer’s address (Parties)')
  const goods = d.lines.filter(l => s.items.find(i => i.id === l.itemId)?.kind !== 'service' && l.itemId)
  add(d.lines.some(l => l.itemId && l.hsn.length < 4), 'An HSN code of 4 or more digits on every item (Edit the bill, then open GST, discount)')
  if (kind === 'eway') {
    add(!!d.shipTo && d.shipTo !== d.partyAddress && !pinOf('', d.shipTo), 'The PIN code inside the delivery address (Parties)')
    add(!goods.length, 'At least one item that is goods')
    add(!(d.km && d.km > 0), 'The distance in km')
    add(!d.transport?.vehicle && !d.transport?.gstin, 'The vehicle number, or a transporter with an ID')
  } else {
    add(!validGstin(d.partyGstin), 'The customer’s GST number. E-invoices are only for customers with GST')
    add(!d.taxed, 'A GST bill')
    add(d.lines.some(l => !l.itemId && !l.hsn), 'An HSN or SAC code on every extra charge')
  }
  return need
}

export function ewayJson(s: State, d: Doc) {
  const b = s.business!, p = partyOf(s, d), c = calc(d), t = d.transport
  const from = { a: clip(b.address, 120), pl: clip(place(b.address, b.state), 50), pin: pinOf(b.pin, b.address) }, away = !!d.shipTo && d.shipTo !== d.partyAddress
  // Goods sent elsewhere: the place, PIN code and state are those of the delivery address.
  const to = away ? { a: clip(d.shipTo!, 120), pl: clip(place(d.shipTo!, d.stateCode), 50), pin: pinOf('', d.shipTo!), go: Number(d.stateCode) } : { a: clip(d.partyAddress, 120), pl: clip(place(d.partyAddress, p?.state ?? d.stateCode), 50), pin: pinOf(p?.pin, d.partyAddress), go: Number(p?.state ?? d.stateCode) }
  const goods = d.lines.map((l, i) => ({ l, c: c.lines[i] })).filter(x => x.l.itemId && s.items.find(i => i.id === x.l.itemId)?.kind !== 'service')
  const sum = (f: (x: (typeof goods)[number]) => number) => goods.reduce((a, x) => a + f(x), 0)
  const taxable = sum(x => x.c.taxable), cg = sum(x => x.c.cgst), sg = sum(x => x.c.sgst), ig = sum(x => x.c.igst)
  const back = d.type === 'saleReturn', challan = d.type === 'challan'
  const us = { gstin: b.gstin, name: clip(b.name, 100), ...from, st: Number(b.state), go: Number(b.state) }, them = { gstin: d.partyGstin || 'URP', name: clip(d.partyName, 100), ...to, st: Number(p?.state ?? d.stateCode) }
  const [x, y] = back ? [them, us] : [us, them]
  return { version: '1.0.0621', billLists: [{
    userGstin: b.gstin, supplyType: back ? 'I' : 'O', subSupplyType: back ? 7 : challan ? 8 : 1, subSupplyDesc: challan ? 'Delivery challan' : '', docType: challan || back ? 'CHL' : d.taxed ? 'INV' : 'BIL', docNo: d.number, docDate: slash(d.date), transType: d.shipTo && d.shipTo !== d.partyAddress ? 2 : 1,
    fromGstin: x.gstin, fromTrdName: x.name, fromAddr1: x.a, fromAddr2: '', fromPlace: x.pl, fromPincode: x.pin, fromStateCode: x.st, actualFromStateCode: x.go,
    toGstin: y.gstin, toTrdName: y.name, toAddr1: y.a, toAddr2: '', toPlace: y.pl, toPincode: y.pin, toStateCode: y.st, actualToStateCode: y.go,
    totalValue: rs(taxable), cgstValue: rs(cg), sgstValue: rs(sg), igstValue: rs(ig), cessValue: 0, TotNonAdvolVal: 0, OthValue: rs(c.total - taxable - cg - sg - ig), totInvValue: rs(c.total),
    transMode: 1, transDistance: Math.min(4000, Math.round(d.km ?? 0)), transporterName: clip(t?.name ?? '', 100), transporterId: t?.gstin ?? '', transDocNo: clip(t?.lr ?? '', 15), transDocDate: t?.lr ? slash(d.date) : '', vehicleNo: (t?.vehicle ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase(), vehicleType: t?.vehicle ? 'R' : '',
    mainHsnCode: Number(goods[0]?.l.hsn || 0),
    itemList: goods.map(({ l, c: v }, i) => ({ itemNo: i + 1, productName: clip(l.name, 100), productDesc: clip(l.about || l.name, 100), hsnCode: l.hsn, quantity: l.qty, qtyUnit: l.unit, taxableAmount: rs(v.taxable), sgstRate: d.interstate ? 0 : v.gst / 2, cgstRate: d.interstate ? 0 : v.gst / 2, igstRate: d.interstate ? v.gst : 0, cessRate: 0, cessNonAdvol: 0 })),
  }] }
}

export function einvoiceJson(s: State, d: Doc) {
  const b = s.business!, p = partyOf(s, d), c = calc(d)
  const side = (gstin: string, name: string, address: string, pin: number, st: string, phone: string) => ({ Gstin: gstin, LglNm: clip(name, 100), Addr1: clip(address, 100), Loc: clip(place(address, st) || STATES[st], 50), Pin: pin, Stcd: st, ...(/^\d{10}$/.test(phone.replace(/\D/g, '').slice(-10)) ? { Ph: phone.replace(/\D/g, '').slice(-10) } : {}) })
  return [{
    Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N', IgstOnIntra: 'N' },
    DocDtls: { Typ: DOC[d.type].side === 'sale' && d.type !== 'sale' ? 'CRN' : 'INV', No: d.number, Dt: slash(d.date) },
    SellerDtls: side(b.gstin, b.name, b.address, pinOf(b.pin, b.address), b.state, b.phone),
    BuyerDtls: { ...side(d.partyGstin, d.partyName, d.partyAddress, pinOf(p?.pin, d.partyAddress), d.partyGstin.slice(0, 2), d.partyPhone), Pos: d.stateCode },
    ItemList: d.lines.map((l, i) => { const v = c.lines[i]
      return { SlNo: String(i + 1), PrdDesc: clip(l.name, 300), IsServc: !l.itemId || s.items.find(x => x.id === l.itemId)?.kind === 'service' ? 'Y' : 'N', HsnCd: l.hsn, Qty: l.qty, Unit: l.unit, UnitPrice: Number((v.taxable / 100 / l.qty).toFixed(3)), TotAmt: rs(v.taxable), Discount: 0, AssAmt: rs(v.taxable), GstRt: v.gst, IgstAmt: rs(v.igst), CgstAmt: rs(v.cgst), SgstAmt: rs(v.sgst), TotItemVal: rs(v.total) } }),
    ValDtls: { AssVal: rs(c.taxable), CgstVal: rs(c.cgst), SgstVal: rs(c.sgst), IgstVal: rs(c.igst), OthChrg: rs(c.tcs), RndOffAmt: rs(c.roundOff), TotInvVal: rs(c.total) },
  }]
}

/* ---------- Tally: parties, items, sales and purchases as an XML import file ---------- */
const x = (v: string | number) => String(v).replace(/[<>&"']/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[m]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
export function tallyXml(s: State, from: string, to: string) {
  const msg = (body: string) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${body}</TALLYMESSAGE>`
  const ledger = (name: string, parent: string, more = '') => msg(`<LEDGER NAME="${x(name)}" ACTION="Create"><NAME>${x(name)}</NAME><PARENT>${parent}</PARENT>${more}</LEDGER>`)
  const docs = s.docs.filter(d => !d.cancelled && d.date >= from && d.date <= to && (d.type === 'sale' || d.type === 'purchase')), units = [...new Set([...s.items.map(i => i.unit), ...docs.flatMap(d => d.lines.map(l => l.unit))])]
  const out = [
    ...units.map(u => msg(`<UNIT NAME="${u}" ACTION="Create"><NAME>${u}</NAME><ISSIMPLEUNIT>Yes</ISSIMPLEUNIT></UNIT>`)),
    ...[['Sales', 'Sales Accounts'], ['Purchase', 'Purchase Accounts'], ['CGST', 'Duties &amp; Taxes'], ['SGST', 'Duties &amp; Taxes'], ['IGST', 'Duties &amp; Taxes'], ['TCS', 'Duties &amp; Taxes'], ['Round Off', 'Indirect Expenses'], ['Cash customer', 'Sundry Debtors']].map(([n, p]) => ledger(n, p)),
    ...s.parties.filter(p => p.kind !== 'transporter').map(p => ledger(p.name, p.kind === 'customer' ? 'Sundry Debtors' : 'Sundry Creditors', `<OPENINGBALANCE>${(-p.opening / 100).toFixed(2)}</OPENINGBALANCE><PARTYGSTIN>${x(p.gstin)}</PARTYGSTIN><LEDSTATENAME>${x(STATES[p.state] ?? '')}</LEDSTATENAME><ADDRESS.LIST><ADDRESS>${x(p.address)}</ADDRESS></ADDRESS.LIST>`)),
    ...s.items.map(i => msg(`<STOCKITEM NAME="${x(i.name)}" ACTION="Create"><NAME>${x(i.name)}</NAME><BASEUNITS>${i.unit}</BASEUNITS><GSTAPPLICABLE>Applicable</GSTAPPLICABLE><OPENINGBALANCE>${i.openingStock} ${i.unit}</OPENINGBALANCE></STOCKITEM>`)),
    ...docs.map(d => {
      const c = calc(d), sale = d.type === 'sale', k = sale ? 1 : -1, yes = (b: boolean) => (b ? 'Yes' : 'No'), amt = (p: number) => ((k * p) / 100).toFixed(2), day = d.date.replace(/-/g, ''), type = sale ? 'Sales' : 'Purchase'
      const led = (name: string, p: number) => (p ? `<LEDGERENTRIES.LIST><LEDGERNAME>${name}</LEDGERNAME><ISDEEMEDPOSITIVE>${yes(!sale)}</ISDEEMEDPOSITIVE><AMOUNT>${amt(p)}</AMOUNT></LEDGERENTRIES.LIST>` : '')
      const goods = d.lines.map((l, i) => { const v = c.lines[i], known = s.items.some(q => q.id === l.itemId), q = `${stockQty(l)} ${s.items.find(z => z.id === l.itemId)?.unit ?? l.unit}`
        return known ? `<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>${x(s.items.find(z => z.id === l.itemId)!.name)}</STOCKITEMNAME><ISDEEMEDPOSITIVE>${yes(!sale)}</ISDEEMEDPOSITIVE><RATE>${(v.taxable / 100 / stockQty(l)).toFixed(2)}/${s.items.find(z => z.id === l.itemId)!.unit}</RATE><AMOUNT>${amt(v.taxable)}</AMOUNT><ACTUALQTY>${q}</ACTUALQTY><BILLEDQTY>${q}</BILLEDQTY><ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>${type}</LEDGERNAME><ISDEEMEDPOSITIVE>${yes(!sale)}</ISDEEMEDPOSITIVE><AMOUNT>${amt(v.taxable)}</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>` : led(type, v.taxable) }).join('')
      const who = d.partyId ? s.parties.find(p => p.id === d.partyId)?.name ?? d.partyName : 'Cash customer'
      return msg(`<VOUCHER VCHTYPE="${type}" ACTION="Create" OBJVIEW="Invoice Voucher View"><DATE>${day}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${x(d.number)}</VOUCHERNUMBER>${d.refNo ? `<REFERENCE>${x(d.refNo)}</REFERENCE>` : ''}<PARTYLEDGERNAME>${x(who)}</PARTYLEDGERNAME><PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW><ISINVOICE>Yes</ISINVOICE><LEDGERENTRIES.LIST><LEDGERNAME>${x(who)}</LEDGERNAME><ISDEEMEDPOSITIVE>${yes(sale)}</ISDEEMEDPOSITIVE><AMOUNT>${amt(-c.total)}</AMOUNT></LEDGERENTRIES.LIST>${goods}${led('CGST', c.cgst)}${led('SGST', c.sgst)}${led('IGST', c.igst)}${led('TCS', c.tcs)}${led('Round Off', c.roundOff)}</VOUCHER>`)
    }),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>${out.join('\n')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`
}

/* ---------- Lists from Excel ---------- */
/** Reads comma or tab separated text, with quotes. */
export function readTable(text: string): string[][] {
  text = text.replace(/^\ufeff/, '')
  const first = text.slice(0, text.search(/\r?\n|$/)), sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ','
  const rows: string[][] = [[]]
  let cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += ch }
    else if (ch === '"' && !cell) q = true
    else if (ch === sep) { rows.at(-1)!.push(cell.trim()); cell = '' }
    else if (ch === '\n') { rows.at(-1)!.push(cell.trim()); cell = ''; rows.push([]) }
    else if (ch !== '\r') cell += ch
  }
  rows.at(-1)!.push(cell.trim())
  return rows.filter(r => r.some(Boolean))
}
const heads = (row: string[], names: Record<string, RegExp>) => { const h = row.map(c => c.toLowerCase().replace(/[^a-z]/g, '')), used = new Set<number>()
  return Object.fromEntries(Object.entries(names).map(([k, re]) => { const i = h.findIndex((c, j) => !used.has(j) && re.test(c)); if (i >= 0) used.add(i); return [k, i] })) as Record<string, number> }
const number = (v = '') => Number(v.match(/-?\s*\d[\d,]*(\.\d+)?|-?\.\d+/)?.[0].replace(/[,\s]/g, '') ?? 0) || 0
/** The first number in the box, so "Rs. 500" and "500/-" are read right. Units may be codes or words. */
const SPELT: Record<string, string> = { PIECE: 'PCS', PIECES: 'PCS', PC: 'PCS', NOS: 'PCS', NO: 'PCS', NUMBER: 'PCS', KG: 'KGS', KILO: 'KGS', KILOGRAM: 'KGS', KILOGRAMS: 'KGS', GM: 'GMS', G: 'GMS', GRAMS: 'GMS', LITRES: 'LTR', LITER: 'LTR', LITERS: 'LTR', L: 'LTR', ML: 'MLT', METRES: 'MTR', METER: 'MTR', METERS: 'MTR', M: 'MTR', MTRS: 'MTR', YARDS: 'YDS', YD: 'YDS', PAIRS: 'PRS', PR: 'PRS', DOZENS: 'DOZ', DZ: 'DOZ', PACKET: 'PAC', PACKETS: 'PAC', PACKS: 'PAC', PKT: 'PAC', BOXES: 'BOX', ROLLS: 'ROL', BALES: 'BAL', BOTTLES: 'BTL', BAGS: 'BAG', SETS: 'SET', HOURS: 'HRS', HR: 'HRS', SQFT: 'SQF' }
const unitOf = (v: string) => { const w = v.toUpperCase().replace(/[^A-Z]/g, ''); return UNITS.includes(w) ? w : SPELT[w] ?? UNITS.find(u => unitWord(u).toUpperCase().replace(/[^A-Z]/g, '') === w) ?? 'PCS' }
const paise = (v = '') => Math.round(number(v) * 100)
export interface Loaded<T> { good: T[]; bad: string[] }

export function itemsFrom(text: string, s: State): Loaded<Item> {
  const [head = [], ...rows] = readTable(text)
  const c = heads(head, { name: /^(item|product)?name$|^items?$|^product$|description/, hsn: /hsn|sac/, code: /code|sku|barcode/, whole: /whole/, sale: /sal(e|es|ing)?.*(price|rate)|selling(price|rate)?|^rate$|^price$/, buy: /(purchase|buy|cost).*(price|rate)|^cost$/, mrp: /mrp/, gst: /gst|tax(rate|percent)?$/, stock: /stock|quantity|^qty/, unit: /unit|uom/, cat: /category|group/ })
  if (c.name < 0) throw new Error('No column called “Item name” was found in the first row.')
  const at = (r: string[], k: string) => (c[k] >= 0 ? r[c[k]] ?? '' : ''), have = new Set(s.items.filter(i => !i.archived).map(i => i.name.toLowerCase())), codes = new Set(s.items.filter(i => !i.archived && i.sku).map(i => i.sku.toLowerCase())), out: Loaded<Item> = { good: [], bad: [] }
  for (const r of rows) {
    const name = at(r, 'name'), code = at(r, 'code')
    if (!name) { out.bad.push('A row with no name'); continue }
    if (have.has(name.toLowerCase())) { out.bad.push(`${name}: already in your list`); continue }
    if (code && codes.has(code.toLowerCase())) { out.bad.push(`${name}: code ${code} is used by another item`); continue }
    have.add(name.toLowerCase()); if (code) codes.add(code.toLowerCase())
    out.good.push({ id: uid(), name, kind: 'product', sku: code, hsn: at(r, 'hsn').replace(/\D/g, ''), unit: unitOf(at(r, 'unit')), category: at(r, 'cat'), gst: number(at(r, 'gst')), salePrice: paise(at(r, 'sale')), inclusive: true, purchasePrice: paise(at(r, 'buy')), openingStock: number(at(r, 'stock')), lowStock: 0, archived: false, ...(paise(at(r, 'mrp')) ? { mrp: paise(at(r, 'mrp')) } : {}), ...(paise(at(r, 'whole')) ? { wholesale: paise(at(r, 'whole')) } : {}) })
  }
  return out
}
export function partiesFrom(text: string, s: State): Loaded<Party> {
  const [head = [], ...rows] = readTable(text)
  const c = heads(head, { name: /^(party|customer|supplier)?name$|^party$|^customer$/, phone: /phone|mobile|contact/, gstin: /gst/, kind: /type/, bal: /balance|opening/, address: /address/, email: /mail/, cat: /category|group/ })
  if (c.name < 0) throw new Error('No column called “Party name” was found in the first row.')
  const at = (r: string[], k: string) => (c[k] >= 0 ? r[c[k]] ?? '' : ''), have = new Set(s.parties.map(p => p.name.toLowerCase())), out: Loaded<Party> = { good: [], bad: [] }
  for (const r of rows) {
    const name = at(r, 'name'), gstin = at(r, 'gstin').toUpperCase().replace(/\s/g, '')
    if (!name) { out.bad.push('A row with no name'); continue }
    if (have.has(name.toLowerCase())) { out.bad.push(`${name}: already in your list`); continue }
    if (gstin && !validGstin(gstin)) { out.bad.push(`${name}: GST number ${gstin} is not correct`); continue }
    have.add(name.toLowerCase())
    // A plain number is what a customer has to pay us, or what we have to pay a supplier. Dr and Cr decide when they are written.
    const kind = /suppl|vendor/i.test(at(r, 'kind')) ? 'supplier' as const : 'customer' as const, b = at(r, 'bal'), v = paise(b), opening = /\bcr\b|\dcr/i.test(b) ? -Math.abs(v) : /\bdr\b|\ddr/i.test(b) ? Math.abs(v) : kind === 'supplier' ? -Math.abs(v) || 0 : v
    out.good.push({ id: uid(), name, kind, phone: at(r, 'phone'), gstin, address: at(r, 'address'), state: gstin.slice(0, 2) || s.business!.state, opening, ...(at(r, 'email') ? { email: at(r, 'email') } : {}), ...(at(r, 'cat') ? { category: at(r, 'cat') } : {}) })
  }
  return out
}

/* ---------- Bank statement ---------- */
export interface BankLine { date: string; text: string; amount: number }
const isoFrom = (v: string) => {
  const m = v.match(/^(\d{1,2})[-/. ]([A-Za-z]{3}|\d{1,2})[A-Za-z]*[-/. ](\d{2,4})/), y = v.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (y) return y[0]
  if (!m) return ''
  const mon = /\d/.test(m[2]) ? Number(m[2]) : 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3 + 1
  return mon >= 1 && mon <= 12 ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''
}
export function bankFrom(text: string): BankLine[] {
  const rows = readTable(text), at = rows.findIndex(r => r.some(c => /date/i.test(c)) && r.some(c => /amount|debit|credit|deposit|withdraw/i.test(c)))
  if (at < 0) throw new Error('No row with Date and Amount headings was found in this file.')
  const c = heads(rows[at], { date: /date/, text: /narration|description|particular|remark|detail/, credit: /credit|deposit|^cr/, debit: /debit|withdraw|^dr/, amount: /amount/ })
  // Some banks give one amount, with DR or CR in a column of its own.
  const isSide = (v = '') => /^(dr|cr|debit|credit|d|c)\.?$/i.test(v.trim()), body = rows.slice(at + 1), side = rows[at].findIndex((_, i) => { const v = body.map(r => r[i]).filter(Boolean); return v.length > 0 && v.filter(isSide).length >= v.length / 2 })
  if (side >= 0) {
    const amt = c.amount >= 0 ? c.amount : [c.credit, c.debit].find(i => i >= 0 && i !== side) ?? -1
    return body.map(r => ({ date: isoFrom(r[c.date] ?? ''), text: c.text >= 0 ? r[c.text] ?? '' : '', amount: isSide(r[side]) ? Math.abs(paise(r[amt])) * (/^c/i.test(r[side].trim()) ? 1 : -1) : 0 })).filter(l => l.date && l.amount)
  }
  return rows.slice(at + 1).map(r => ({ date: isoFrom(r[c.date] ?? ''), text: c.text >= 0 ? r[c.text] ?? '' : '', amount: c.credit >= 0 || c.debit >= 0 ? Math.abs(paise(r[c.credit])) - Math.abs(paise(r[c.debit])) : paise(r[c.amount]) })).filter(l => l.date && l.amount)
}

/* ---------- Links that carry their own data ---------- */
// Everything after # stays in the browser, so a shared bill or catalogue never passes through a server.
export type Shared =
  | { t: 'bill'; b: Pick<import('./types.ts').Business, 'name' | 'phone' | 'email' | 'address' | 'state' | 'gstin' | 'reg' | 'upi' | 'bank' | 'terms' | 'signatory' | 'tagline' | 'theme' | 'opt'>; d: Doc; due: number }
  | { t: 'shop'; n: string; p: string; i: [name: string, price: number, unit: string, id: string][] }
  | { t: 'order'; i: [id: string, qty: number][]; w: string; m: string }
  | { t: 'ledger'; n: string; w: string; on: string; bal: number; u: string; r: [date: string, label: string, debit: number, credit: number, balance: number][] }
const pipe = async (data: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(by)).arrayBuffer())
export async function toLink(v: Shared) {
  const z = await pipe(new TextEncoder().encode(JSON.stringify(v)), new CompressionStream('deflate-raw'))
  return btoa(Array.from(z, c => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function fromLink(t: string): Promise<Shared> {
  const raw = Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(await pipe(raw, new DecompressionStream('deflate-raw')))) as Shared
}
