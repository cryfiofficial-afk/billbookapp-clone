// A shop calculator: works left to right, like the one on the counter.
export interface Calc { acc: number | null; op: string; cur: string; fresh: boolean; gt: number; note: string }
export const calcStart: Calc = { acc: null, op: '', cur: '', fresh: false, gt: 0, note: '' }

const tidy = (n: number) => Math.round(n * 1e6) / 1e6
const apply = (a: number, op: string, b: number) => tidy(op === '+' ? a + b : op === '-' ? a - b : op === '×' ? a * b : op === '÷' ? a / b : op === 'MU' ? a / (1 - b / 100) : b)
/** The number on the screen, as the sum stands now. */
export const calcValue = (s: Calc) => { const v = Number(s.cur) || 0; return s.acc !== null && s.op ? (s.fresh ? s.acc : apply(s.acc, s.op, v)) : v }

export function press(s: Calc, k: string): Calc {
  const done = (n: number, x: Partial<Calc> = {}): Calc => Number.isFinite(n) ? { ...s, acc: null, op: '', cur: String(tidy(n)), fresh: true, note: '', ...x } : { ...calcStart, gt: s.gt, note: 'This cannot be worked out' }
  if (/^(\d|00|\.)$/.test(k)) {
    const cur = s.fresh ? '' : s.cur
    if ((k === '.' && cur.includes('.')) || cur.replace(/\D/g, '').length + k.length > 12) return s
    const next = (cur + k).replace(/^0+(?=\d)/, '')
    return { ...s, cur: next === '.' ? '0.' : next, fresh: false, note: '' }
  }
  if (k === 'AC') return { ...calcStart, gt: s.cur || s.acc !== null ? s.gt : 0 }
  if (k === '⌫') return s.fresh ? { ...s, ...(s.op ? { op: '', cur: String(s.acc ?? ''), acc: null, fresh: false } : { cur: '', fresh: false }), note: '' } : { ...s, cur: s.cur.slice(0, -1), note: '' }
  if (k === 'GT') return done(s.gt, { note: 'Grand total' })
  if (k === '=') { if (!s.op) return s; const n = calcValue(s); return done(n, Number.isFinite(n) ? { gt: tidy(s.gt + n) } : {}) }
  if (k === '%') {
    const v = Number(s.cur) || 0
    if (s.acc === null || !s.op || s.fresh) return done(v / 100)
    return done(s.op === '×' ? s.acc * v / 100 : s.op === '÷' ? s.acc / v * 100 : apply(s.acc, s.op, s.acc * v / 100))
  }
  // +18% adds GST. -18% takes out the GST that is already inside the price.
  const gst = k.match(/^([+-])([\d.]+)%$/)
  if (gst) { const v = calcValue(s), r = Number(gst[2]), n = gst[1] === '+' ? v * (1 + r / 100) : v / (1 + r / 100); return done(Math.round(n * 100) / 100, { note: `GST ${r}%: ${Math.abs(Math.round((n - v) * 100) / 100)}` }) }
  if (!s.cur && s.acc === null) return s
  const n = calcValue(s)
  return Number.isFinite(n) ? { ...s, acc: n, op: k, cur: '', fresh: true, note: '' } : done(n)
}
