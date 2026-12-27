export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')

// toFixed first, so 1.4999999999 produced by float maths rounds the way a person expects.
export const round = (n: number) => Math.round(Number(n.toFixed(4)))

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const num = (paise: number) => inr.format(paise / 100)
export const money = (paise: number) => (paise < 0 ? '−' : '') + '₹\u00a0' + (paise % 100 === 0 ? inr0 : inr).format(Math.abs(paise) / 100)
export const toPaise = (s: string) => { const n = Number(s.replace(/,/g, '')); return Number.isFinite(n) ? round(n * 100) : 0 }
/** Short money for small boxes: ₹ 1.19 L */
export const moneyShort = (paise: number) => { const r = Math.abs(paise) / 100, [d, u] = r >= 1e7 ? [1e7, 'Cr'] : [1e5, 'L']; return r < 1e5 ? money(paise) : `${paise < 0 ? '−' : ''}₹\u00a0${Number((r / d).toFixed(2))} ${u}` }
/** Stock on phone cards, always with a decimal: 50.0 */
export const stockText = (n: number) => (Number.isInteger(Number(n.toFixed(3))) ? n.toFixed(1) : qtyText(n))
export const qtyText = (n: number) => String(Number(n.toFixed(3)))

/** Order of two dates (or any plain codes). Much faster than localeCompare on long lists. */
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const today = () => isoDate(new Date())
export const addDays = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return isoDate(new Date(y, m - 1, d + n)) }
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const niceDate = (iso: string) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}` }
export const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1]

/** Indian financial year (Apr to Mar) as "26-27". */
export const fyOf = (iso: string) => {
  const [y, m] = iso.split('-').map(Number)
  const s = m >= 4 ? y : y - 1
  return `${String(s % 100).padStart(2, '0')}-${String((s + 1) % 100).padStart(2, '0')}`
}
export const fyStart = (iso: string) => { const [y, m] = iso.split('-').map(Number); return `${m >= 4 ? y : y - 1}-04-01` }

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const words = (n: number): string => {
  if (n < 20) return ONES[n]
  if (n < 100) return (TENS[Math.floor(n / 10)] + ' ' + ONES[n % 10]).trim()
  for (const [v, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']] as const)
    if (n >= v) return (words(Math.floor(n / v)) + ' ' + name + ' ' + words(n % v)).trim()
  return ''
}
export const inWords = (paise: number) => {
  const r = Math.floor(paise / 100), p = paise % 100
  return `Rupees ${r ? words(r) : 'Zero'}${p ? ` and ${words(p)} Paise` : ''} Only`
}

/** The same words the way they print on our own bill: "Four Thousand Rupees". */
export const inWords2 = (paise: number) => inWords(paise).replace(/^Rupees (.*?)( and .* Paise)? Only$/, (_, n, p = '') => `${n} ${n === 'One' ? 'Rupee' : 'Rupees'}${p}`)
/** Bank details as rows to print. Understands "Name: value" lines, or one line with an account number and IFSC. */
export function bankRows(text: string, shop: string): [string, string][] {
  const lines = text.split('\n').map(x => x.trim()).filter(Boolean), pairs = lines.map(x => x.match(/^([A-Za-z][A-Za-z /.]{1,20}?)\s*:\s*(.+)$/))
  if (lines.length > 1 && pairs.every(Boolean)) return pairs.map(m => [`${m![1]}:`, m![2]])
  const ifsc = text.match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/i)?.[0], no = text.match(/\b\d{9,18}\b/)?.[0]
  if (!ifsc || !no) return []
  const bank = text.replace(ifsc, '').replace(no, '').replace(/\b(IFSC|A\/C|Account)\b( ?(Code|No|Number)\b)?\.?\s*:?/gi, '').split(/[\n,]+/).map(x => x.replace(/^\s*Bank\s*:/i, '').trim()).filter(Boolean).join(', ')
  return [['Name:', shop], ['IFSC Code:', ifsc.toUpperCase()], ['Account No:', no], ...(bank ? [['Bank:', bank] as [string, string]] : [])]
}

export const STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
}

const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const gstinCheckDigit = (first14: string) => {
  let sum = 0
  for (let i = 0; i < 14; i++) { const p = B36.indexOf(first14[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36) }
  return B36[(36 - (sum % 36)) % 36]
}
export const validGstin = (g: string) =>
  /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(g) && g.slice(0, 2) in STATES && gstinCheckDigit(g.slice(0, 14)) === g[14]
