// All money is stored as whole paise. Never store rupees as decimals.
export type DocType = 'sale' | 'quote' | 'proforma' | 'saleReturn' | 'purchase' | 'purchaseReturn' | 'po'
export type Mode = 'Cash' | 'UPI' | 'Bank' | 'Card' | 'Cheque'
export const MODES: Mode[] = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque']

export interface Business {
  name: string; phone: string; email: string; address: string; state: string
  gstin: string; reg: 'regular' | 'composition' | 'unregistered'
  upi: string; bank: string; terms: string; signatory: string
  startNo: number; dueDays: number; openingCash: number; openingBank: number
  theme: 'petrol' | 'ink' | 'maroon'
  sample?: boolean // made-up data, never uploaded
}
export interface Party {
  id: string; name: string; kind: 'customer' | 'supplier'; phone: string; gstin: string
  address: string; state: string
  opening: number // + they owe us, - we owe them
}
export interface Item {
  id: string; name: string; kind: 'product' | 'service'; sku: string; hsn: string; unit: string
  category: string; gst: number; salePrice: number; inclusive: boolean; purchasePrice: number
  openingStock: number; lowStock: number; archived: boolean
}
export interface Line {
  itemId: string; name: string; hsn: string; unit: string; qty: number
  rate: number; inclusive: boolean; disc: number; gst: number
  cost: number // unit cost when billed, so past profit does not move when prices change
}
export interface Doc {
  id: string; type: DocType; seq: number; series?: string; fy: string; number: string; date: string; dueDate: string
  partyId: string // '' = walk-in
  partyName: string; partyPhone: string; partyGstin: string; partyAddress: string
  stateCode: string; interstate: boolean; taxed: boolean
  lines: Line[]; disc: number; roundOff: boolean; notes: string; refNo: string
  linkedId: string // return -> original bill, invoice -> quotation
  convertedTo: string; cancelled: boolean
}
export interface Payment {
  id: string; dir: 'in' | 'out'; number: string; date: string; partyId: string; partyName: string
  amount: number; mode: Mode; note: string; docId: string // '' = on account
}
export interface Expense { id: string; date: string; category: string; amount: number; mode: Mode; note: string }
export interface Transfer { id: string; date: string; kind: 'deposit' | 'withdraw'; amount: number; note: string }
export interface Adjustment { id: string; date: string; itemId: string; qty: number; reason: string }

export interface State {
  business: Business | null
  parties: Party[]; items: Item[]; docs: Doc[]; payments: Payment[]
  expenses: Expense[]; transfers: Transfer[]; adjustments: Adjustment[]
}
export const emptyState = (): State => ({
  business: null, parties: [], items: [], docs: [], payments: [], expenses: [], transfers: [], adjustments: [],
})

export const DOC: Record<DocType, { label: string; plural: string; prefix: string; pay: 'in' | 'out' | null; stock: -1 | 0 | 1; side: 'sale' | 'purchase' }> = {
  sale: { label: 'Sales invoice', plural: 'Sales invoices', prefix: 'INV', pay: 'in', stock: -1, side: 'sale' },
  quote: { label: 'Quotation', plural: 'Quotations', prefix: 'QTN', pay: null, stock: 0, side: 'sale' },
  proforma: { label: 'Proforma invoice', plural: 'Proforma invoices', prefix: 'PRO', pay: null, stock: 0, side: 'sale' },
  saleReturn: { label: 'Credit note', plural: 'Credit notes', prefix: 'CRN', pay: 'out', stock: 1, side: 'sale' },
  purchase: { label: 'Purchase bill', plural: 'Purchase bills', prefix: 'PUR', pay: 'out', stock: 1, side: 'purchase' },
  purchaseReturn: { label: 'Debit note', plural: 'Debit notes', prefix: 'DBN', pay: 'in', stock: -1, side: 'purchase' },
  po: { label: 'Purchase order', plural: 'Purchase orders', prefix: 'PO', pay: null, stock: 0, side: 'purchase' },
}
export const UNITS = ['PCS', 'BOX', 'PAC', 'KGS', 'GMS', 'LTR', 'MLT', 'MTR', 'YDS', 'ROL', 'BAL', 'PRS', 'SQF', 'DOZ', 'SET', 'BAG', 'BTL', 'HRS', 'OTH']
export const GST_RATES = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40]
export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Electricity', 'Transport', 'Phone & internet', 'Packaging', 'Repairs', 'Marketing', 'Bank charges', 'Tea & snacks', 'Other']
