import type { Doc, Line } from './types.ts'
import { round } from './util.ts'

export interface LineCalc { taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number; gst: number }
export interface Calc { lines: LineCalc[]; gross: number; discount: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number; roundOff: number; tcs: number; total: number }
export type Calcable = Pick<Doc, 'lines' | 'disc' | 'taxed' | 'interstate' | 'roundOff' | 'tcs'>

/** The bill-level discount is applied to every line before tax, so tax is charged on what is really paid. */
export function calcLine(l: Line, billDisc: number, taxed: boolean, interstate: boolean): LineCalc {
  const net = round(l.qty * l.rate * (1 - l.disc / 100) * (1 - billDisc / 100))
  const gst = taxed ? l.gst : 0
  let taxable = net, half = 0, igst = 0
  if (l.inclusive) {
    const tax = net - (net * 100) / (100 + gst)
    if (interstate) igst = round(tax); else half = round(tax / 2)
    taxable = net - igst - 2 * half // CGST = SGST always, and the printed price stays exact
  } else if (interstate) igst = round((net * gst) / 100)
  else half = round((net * gst) / 200)
  const tax = igst + 2 * half
  return { taxable, cgst: half, sgst: half, igst, tax, total: taxable + tax, gst }
}

export function calcBill(d: Calcable): Calc {
  const lines = d.lines.map(l => calcLine(l, d.disc, d.taxed, d.interstate))
  const sum = (k: keyof LineCalc) => lines.reduce((a, l) => a + l[k], 0)
  const goods = sum('total'), tcs = round((goods * (d.tcs ?? 0)) / 100), exact = goods + tcs
  const total = d.roundOff ? Math.round(exact / 100) * 100 : exact
  const full = d.lines.reduce((a, l) => a + calcLine({ ...l, disc: 0 }, 0, d.taxed, d.interstate).taxable, 0)
  return { lines, gross: full, discount: full - sum('taxable'), taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), tax: sum('tax'), roundOff: total - exact, tcs, total }
}

const cache = new WeakMap<object, Calc>()
export function calc(d: Doc): Calc {
  let c = cache.get(d)
  if (!c) cache.set(d, (c = calcBill(d)))
  return c
}
