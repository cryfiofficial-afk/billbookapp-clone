// All money is stored as whole paise. Never store rupees as decimals.
export type DocType = 'sale' | 'quote' | 'proforma' | 'saleReturn' | 'purchase' | 'purchaseReturn' | 'po' | 'challan' | 'creditNote' | 'debitNote'
export type Mode = 'Cash' | 'UPI' | 'Bank' | 'Card' | 'Cheque'
export const MODES: Mode[] = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque']

export interface Business {
  name: string; phone: string; email: string; address: string; state: string
  gstin: string; reg: 'regular' | 'composition' | 'unregistered'
  upi: string; bank: string; terms: string; signatory: string
  startNo: number; dueDays: number; openingCash: number; openingBank: number
  theme: 'petrol' | 'ink' | 'maroon' | 'blue' | 'green' | 'purple'
  tagline?: string // printed above the shop name
  pin?: string; pan?: string; logo?: string; sign?: string // pictures are small data URLs
  opt?: Partial<Options>
  sample?: boolean // made-up data, never uploaded
}
/** Things a shop can switch on. Read them with optOf, which fills in what is missing. */
export interface Options {
  design: 'shop' | 'lined' | 'classic' | 'modern' | 'boxed' | 'compact'
  prefix: Partial<Record<DocType, string>>
  docFields: string[]; itemFields: string[]; partyFields: string[] // names of extra boxes
  po: boolean; eway: boolean; balance: boolean; free: boolean; receiver: boolean; pictures: boolean; lastPrices: boolean
  hidePhone: boolean; hideEmail: boolean // on printed bills
  mrp: boolean; wholesale: boolean; batch: boolean; serial: boolean; godown: boolean
  loyalty: number // points for every 100 rupees, 0 = off
  hours: number; weekOff: number[] // working day, and weekly holidays (0 = Sunday)
  valueAt: 'buy' | 'sell'
}
export const NO_OPTIONS: Options = {
  design: 'shop', prefix: {}, docFields: [], itemFields: [], partyFields: [], po: false, eway: false, balance: false, free: false, receiver: false, pictures: false, lastPrices: true,
  hidePhone: false, hideEmail: false, mrp: false, wholesale: false, batch: false, serial: false, godown: false, loyalty: 0, hours: 8, weekOff: [0], valueAt: 'buy',
}
export const optOf = (b: Business | null): Options => ({ ...NO_OPTIONS, ...b?.opt })
export interface Party {
  id: string; name: string; kind: 'customer' | 'supplier' | 'transporter'; phone: string; gstin: string
  address: string; state: string
  opening: number // + they owe us, - we owe them
  email?: string; pan?: string; pin?: string; category?: string
  creditLimit?: number; creditDays?: number // limit in paise, 0 = none
  ship?: string[] // delivery addresses other than the main one
  contact?: string; dob?: string; notes?: { id: string; date: string; text: string }[]
  visits?: { id: string; date: string; time: string; title: string; done?: boolean }[]
  fields?: Record<string, string>; off?: boolean
}
export interface Item {
  id: string; name: string; kind: 'product' | 'service'; sku: string; hsn: string; unit: string
  category: string; gst: number; salePrice: number; inclusive: boolean; purchasePrice: number
  openingStock: number; lowStock: number; archived: boolean
  about?: string; mrp?: number; wholesale?: number; wholesaleMin?: number; disc?: number
  altUnit?: string; altRate?: number // 1 unit = altRate altUnits
  prices?: Record<string, number> // special price for one party
  fields?: Record<string, string>; picture?: string; online?: boolean
}
export interface Line {
  itemId: string; name: string; hsn: string; unit: string; qty: number
  rate: number; inclusive: boolean; disc: number; gst: number
  cost: number // unit cost when billed, so past profit does not move when prices change
  per?: number // stock units in one billed unit, when billed in the other unit
  free?: number; about?: string; mrp?: number
  batch?: string; mfg?: string; exp?: string; serials?: string
}
/** Who carried the goods. The name is copied, so old bills stay right if the transporter changes. */
export interface Transport { id: string; name: string; gstin: string; vehicle: string; lr: string; bundles: string }
export interface Doc {
  id: string; type: DocType; seq: number; series?: string; fy: string; number: string; date: string; dueDate: string
  partyId: string // '' = walk-in
  partyName: string; partyPhone: string; partyGstin: string; partyAddress: string
  stateCode: string; interstate: boolean; taxed: boolean
  lines: Line[]; disc: number; roundOff: boolean; notes: string; refNo: string
  linkedId: string // return -> original bill, invoice -> quotation
  convertedTo: string; cancelled: boolean
  transport?: Transport
  shipTo?: string; fields?: Record<string, string>; poNo?: string; ewayNo?: string; irn?: string
  godown?: string; staffId?: string; account?: string; tcs?: number // tcs in percent
  reason?: string; autoId?: string; km?: number
}
export interface Payment {
  id: string; dir: 'in' | 'out'; number: string; date: string; partyId: string; partyName: string
  amount: number; mode: Mode; note: string; docId: string // '' = on account
  acc?: string // bank account, '' = the first one
  disc?: number; tds?: number; pts?: number // settle the bill without money: discount, tax deducted, reward points used (their value is in disc)
}
export interface Expense { id: string; date: string; category: string; amount: number; mode: Mode; note: string; acc?: string
  number?: string; gst?: number; interstate?: boolean; seller?: string; gstin?: string; billNo?: string // gst: rate inside the amount
  lines?: { name: string; amount: number }[]
}
// deposit and withdraw are between cash and the first bank. move uses from and to ('cash' or an account). adjust corrects `to` by a signed amount.
export interface Transfer { id: string; date: string; kind: 'deposit' | 'withdraw' | 'move' | 'adjust'; amount: number; note: string; from?: string; to?: string }
export interface Adjustment { id: string; date: string; itemId: string; qty: number; reason: string; godown?: string; batch?: string; exp?: string }
export interface Account { id: string; name: string; opening: number; bank: string; number: string; ifsc: string; upi: string; off?: boolean }
export interface Godown { id: string; name: string; address: string }
export interface Move { id: string; date: string; itemId: string; from: string; to: string; qty: number }
export interface Staff { id: string; name: string; phone: string; type: 'month' | 'day'; salary: number; joined: string; opening: number; off?: boolean
  past?: { until: string; salary: number; type: 'month' | 'day' }[] // earlier pay, for the days before `until`
}
export type Mark = 'P' | 'A' | 'H' | 'L' | 'W'
export interface Attendance { id: string; staffId: string; date: string; mark: Mark; ot: number; in?: string; out?: string }
export type StaffPayKind = 'salary' | 'advance' | 'bonus' | 'loan' | 'repay' | 'cut'
export interface StaffPay { id: string; staffId: string; date: string; kind: StaffPayKind; amount: number; mode: Mode; acc?: string; note: string }
export type Every = 'day' | 'week' | 'month' | 'quarter' | 'year'
export interface Auto { id: string; partyId: string; partyName: string; lines: Line[]; every: Every; start: string; end: string; next: string; last: string; days: number; status: 'active' | 'paused' | 'stopped' }
export interface Log { id: string; at: string; who: string; what: string; href: string }

export interface State {
  business: Business | null
  parties: Party[]; items: Item[]; docs: Doc[]; payments: Payment[]
  expenses: Expense[]; transfers: Transfer[]; adjustments: Adjustment[]
  accounts: Account[]; godowns: Godown[]; moves: Move[]; staff: Staff[]; attendance: Attendance[]; staffPays: StaffPay[]; autos: Auto[]; logs: Log[]
}
export const emptyState = (): State => ({
  business: null, parties: [], items: [], docs: [], payments: [], expenses: [], transfers: [], adjustments: [],
  accounts: [], godowns: [], moves: [], staff: [], attendance: [], staffPays: [], autos: [], logs: [],
})

/** Name with capitals, as in headings: Proforma Invoice */
export const titled = (t: DocType) => DOC[t].simple.replace(/(^| )\w/g, x => x.toUpperCase())
export const DOC: Record<DocType, { label: string; plural: string; simple: string; simples: string; prefix: string; pay: 'in' | 'out' | null; stock: -1 | 0 | 1; side: 'sale' | 'purchase' }> = {
  sale: { label: 'Sales invoice', plural: 'Sales invoices', simple: 'Sales invoice', simples: 'Sales Invoices', prefix: 'INV', pay: 'in', stock: -1, side: 'sale' },
  quote: { label: 'Quotation', plural: 'Quotations', simple: 'Quotation', simples: 'Quotations', prefix: 'QTN', pay: null, stock: 0, side: 'sale' },
  proforma: { label: 'Proforma invoice', plural: 'Proforma invoices', simple: 'Proforma invoice', simples: 'Proforma Invoices', prefix: 'PRO', pay: null, stock: 0, side: 'sale' },
  saleReturn: { label: 'Credit note', plural: 'Sales returns', simple: 'Sales return', simples: 'Sales Returns', prefix: 'CRN', pay: 'out', stock: 1, side: 'sale' },
  purchase: { label: 'Purchase bill', plural: 'Purchase bills', simple: 'Purchase invoice', simples: 'Purchase Invoices', prefix: 'PUR', pay: 'out', stock: 1, side: 'purchase' },
  purchaseReturn: { label: 'Debit note', plural: 'Purchase returns', simple: 'Purchase return', simples: 'Purchase Returns', prefix: 'DBN', pay: 'in', stock: -1, side: 'purchase' },
  po: { label: 'Purchase order', plural: 'Purchase orders', simple: 'Purchase order', simples: 'Purchase Orders', prefix: 'PO', pay: null, stock: 0, side: 'purchase' },
  challan: { label: 'Delivery challan', plural: 'Delivery challans', simple: 'Delivery challan', simples: 'Delivery Challans', prefix: 'DC', pay: null, stock: 0, side: 'sale' },
  creditNote: { label: 'Credit note', plural: 'Credit notes', simple: 'Credit note', simples: 'Credit Notes', prefix: 'CN', pay: 'out', stock: 0, side: 'sale' },
  debitNote: { label: 'Debit note', plural: 'Debit notes', simple: 'Debit note', simples: 'Debit Notes', prefix: 'DN', pay: 'in', stock: 0, side: 'purchase' },
}
// `label` is the legal name printed on paper and used in reports; `simple` is what the screens say.
/** Papers that reduce an earlier bill. Returns also move stock; notes only change money. */
export const isBack = (t: DocType) => t === 'saleReturn' || t === 'creditNote' || t === 'purchaseReturn' || t === 'debitNote'
export const stockQty = (l: Line) => (l.qty + (l.free ?? 0)) * (l.per || 1)
/** What a payment takes off the bill: money, plus discount and tax deducted. */
export const settles = (p: Pick<Payment, 'amount' | 'disc' | 'tds'>) => p.amount + (p.disc ?? 0) + (p.tds ?? 0)
export const UNITS = ['PCS', 'BOX', 'PAC', 'KGS', 'GMS', 'LTR', 'MLT', 'MTR', 'YDS', 'ROL', 'BAL', 'PRS', 'SQF', 'DOZ', 'SET', 'BAG', 'BTL', 'HRS', 'OTH']
export const GST_RATES = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40]
export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Electricity', 'Transport', 'Phone & internet', 'Packaging', 'Repairs', 'Marketing', 'Bank charges', 'Tea & snacks', 'Other']
const UNIT_WORDS: Record<string, string> = { PCS: 'pcs', BOX: 'box', PAC: 'pack', KGS: 'kg', GMS: 'gram', LTR: 'litre', MLT: 'ml', MTR: 'metre', YDS: 'yard', ROL: 'roll', BAL: 'bale', PRS: 'pair', SQF: 'sq ft', DOZ: 'dozen', SET: 'set', BAG: 'bag', BTL: 'bottle', HRS: 'hour', OTH: 'other' }
export const unitWord = (u: string) => UNIT_WORDS[u] ?? u.toLowerCase()
