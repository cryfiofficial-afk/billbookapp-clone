import { emptyState } from './types.ts'
import type { Business, Item, Mode, Party, State } from './types.ts'
import { addPayment, derive, saveDoc, saveExpense } from './ledger.ts'
import { calcBill } from './calc.ts'
import { addDays, gstinCheckDigit, today, uid } from './util.ts'

export const newBusiness = (): Business => ({
  name: '', phone: '', email: '', address: '', state: '33', gstin: '', reg: 'unregistered', upi: '', bank: '',
  terms: 'Goods once sold will not be taken back.\nPlease pay by the due date.', signatory: '', startNo: 1, dueDays: 15, openingCash: 0, openingBank: 0, theme: 'purple',
})

/** An invented home textile shop with six months of trade. The GSTINs only pass the checksum; they belong to nobody we know of. */
export function demoState(): State {
  const g = (s: string) => s + gstinCheckDigit(s)
  let s: State = { ...emptyState(), business: { ...newBusiness(), sample: true, name: 'Sample Textile Shop', phone: '9000000001', address: '12 Sample Road, Karur', gstin: g('33AAAAA0000A1Z'), reg: 'regular', upi: 'sample@upi', bank: 'Sample Bank, A/c 0000000000, IFSC SMPL0000000', signatory: 'Proprietor', openingCash: 1500000, openingBank: 12000000 } }
  const party = (name: string, kind: Party['kind'], state: string, gstin = '', opening = 0): Party => ({ id: uid(), name, kind, state, gstin, opening, phone: '', address: '' })
  s.parties = [
    party('Meera Furnishings', 'customer', '33', g('33BBBBB1111B1Z'), 450000), party('Kaveri Home Store', 'customer', '33', g('33CCCCC2222C1Z')),
    party('Malabar Linen House', 'customer', '32', g('32DDDDD3333D1Z')), party('Asha Raman', 'customer', '33'), party('Selvam Stores', 'customer', '33'),
    party('Sample Weaving Unit', 'supplier', '33', g('33EEEEE4444E1Z')), party('Sample Yarn Traders', 'supplier', '29', g('29FFFFF5555F1Z'), -800000),
    party('Sample Roadways', 'transporter', '33'),
  ]
  const item = (name: string, sku: string, hsn: string, unit: string, category: string, buy: number, sell: number, stock: number, low: number): Item =>
    ({ id: uid(), name, sku, hsn, unit, category, gst: 5, kind: 'product', purchasePrice: buy * 100, salePrice: sell * 100, inclusive: true, openingStock: stock, lowStock: low, archived: false })
  s.items = [
    item('Cotton bedsheet, double', 'BED-D', '6302', 'PCS', 'Bed linen', 420, 650, 80, 15), item('Pillow cover, pair', 'PIL-2', '6302', 'PRS', 'Bed linen', 85, 140, 120, 25),
    item('Cotton fabric, 60 inch', 'FAB60', '5208', 'MTR', 'Fabric', 95, 145, 400, 80), item('Table cloth, 6 seater', 'TBL-6', '6302', 'PCS', 'Table linen', 210, 340, 70, 12),
    item('Kitchen towel, set of 3', 'KIT-3', '6302', 'SET', 'Kitchen linen', 78, 130, 130, 30), item('Curtain, 7 feet', 'CUR-7', '6303', 'PCS', 'Curtains', 310, 495, 75, 12),
    item('Cushion cover', 'CUS16', '6304', 'PCS', 'Furnishing', 62, 110, 130, 25), item('Bath towel', 'BTH01', '6302', 'PCS', 'Bath linen', 135, 220, 100, 20),
    { ...item('Home delivery', 'DLV', '9965', 'OTH', 'Service', 0, 250, 0, 0), kind: 'service' },
  ]
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
  const modes: Mode[] = ['Cash', 'UPI', 'UPI', 'Bank']
  const make = (type: 'sale' | 'purchase' | 'quote', date: string, p: Party | null, n: number, scale: number, paid: number) => {
    const chosen = new Map(Array.from({ length: n }, () => { const i = s.items[rnd(type === 'purchase' ? 8 : 9)]; return [i.id, i] }))
    const d = {
      type, date, dueDate: addDays(date, 15), partyId: p?.id ?? '', partyName: p?.name ?? 'Cash customer', partyPhone: '', partyGstin: p?.gstin ?? '', partyAddress: '',
      stateCode: p?.state ?? '33', interstate: !!p && p.state !== '33', taxed: true, disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '',
      lines: [...chosen.values()].map(i => ({ itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, gst: i.gst, disc: 0, cost: i.purchasePrice, inclusive: type !== 'purchase', rate: type === 'purchase' ? i.purchasePrice : i.salePrice, qty: i.kind === 'service' ? 1 : (1 + rnd(scale)) * (i.unit === 'MTR' ? 5 : 1) })),
    }
    s = saveDoc(s, d, { amount: type === 'quote' ? 0 : calcBill(d).total * paid, mode: modes[rnd(4)] }).state
  }
  for (let back = 175; back >= 0; back -= 4) {
    const date = addDays(today(), -back)
    if (back % 5 === 0) make('purchase', date, s.parties[5 + rnd(2)], 4, 14, back > 40 ? 1 : 0)
    make('sale', date, s.parties[rnd(5)], 3, 5, back > 45 || rnd(2) ? 1 : 0)
    if (rnd(3)) make('sale', date, null, 2, 3, 1)
    if (back % 28 === 7) { s = saveExpense(s, { date, category: 'Rent', amount: 1200000, mode: 'Bank', note: '' }); s = saveExpense(s, { date, category: 'Electricity', amount: 180000 + rnd(400) * 100, mode: 'UPI', note: '' }) }
  }
  make('quote', addDays(today(), -2), s.parties[2], 4, 9, 0)
  const owing = s.parties.find(p => p.kind === 'customer' && derive(s).balance.get(p.id)! > 200000)
  if (owing) s = addPayment(s, { dir: 'in', date: today(), partyId: owing.id, amount: 150000, mode: 'UPI', note: 'Part payment', docId: '' })
  return s
}
