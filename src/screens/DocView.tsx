import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { ArrowDownToLine, ArrowUpFromLine, Ban, Copy, History, FileCheck2, FilePlus2, FileMinus2, Download, EllipsisVertical, MessageCircle, Pencil, PencilLine, Printer, QrCode, Forward, Trash2, Truck, Undo2 } from 'lucide-react'
import { download, useStore } from '../store.ts'
import { Badge, Choice, Field, Form, Menu, Modal, NumInput, Page, Tabs, act, statusWord, toast, usePhone } from '../ui.tsx'
import type { Action } from '../ui.tsx'
import { DOC, optOf, settles, titled } from '../domain/types.ts'
import type { Account, Business, Doc } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { cancelDoc, derive, statusOf } from '../domain/ledger.ts'
import { byRate } from '../domain/reports.ts'
import { einvoiceJson, ewayJson, govNeeds } from '../domain/files.ts'
import { STATES, bankRows, inWords, inWords2, money, niceDate, num, qtyText, today } from '../domain/util.ts'
import { PaymentForm } from './Money.tsx'
import { shareBill } from './Share.tsx'
import { RupeeDown, askPay } from './Cards.tsx'
import { isApp, printPage, savePdf, sharePdf } from '../native.ts'
import { TransportForm, transportText } from './Transport.tsx'

export const docTitle = (d: Doc, b: Business) => d.type !== 'sale' ? DOC[d.type].label : d.taxed ? 'Tax invoice' : b.reg === 'composition' ? 'Bill of supply' : 'Invoice'

function useQr(b: Business, d: Doc, due: number) {
  const [src, set] = useState('')
  const on = d.type === 'sale' && !d.cancelled && !!b.upi && due > 0
  useEffect(() => {
    let live = true
    if (!on) set('')
    else QRCode.toDataURL(`upi://pay?pa=${encodeURIComponent(b.upi)}&pn=${encodeURIComponent(b.name)}&am=${(due / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(d.number)}`, { margin: 0, width: 220 }).then(x => { if (live) set(x) }, () => {})
    return () => { live = false }
  }, [on, b.upi, b.name, due, d.number])
  return src
}

/** Bank and UPI printed on a bill: the account chosen for it, or the shop's own. */
const usePay = (b: Business, d: Doc) => payTo(b, d, useStore().accounts)
export function payTo(b: Business, d: Doc, accounts: Account[]) {
  const a = accounts.find(x => x.id === d.account)
  return { upi: a?.upi || b.upi, bank: a ? [a.bank || a.name, a.number && `A/c ${a.number}`, a.ifsc && `IFSC ${a.ifsc}`].filter(Boolean).join(', ') : b.bank }
}
export function Sheet({ d, b: shop, due, copy = '', small }: { d: Doc; b: Business; due: number; copy?: string; small?: boolean }) {
  const o = optOf(shop), b = { ...shop, phone: o.hidePhone ? '' : shop.phone, email: o.hideEmail ? '' : shop.email }
  const c = calc(d), pay = usePay(b, d), qr = useQr({ ...b, upi: pay.upi }, d, due), s = useStore(), src = s.docs.find(x => x.id === d.linkedId), buy = DOC[d.type].side === 'purchase'
  const paidShown = d.type === 'sale' || d.type === 'purchase', any = (f: (l: Doc['lines'][number]) => unknown) => d.lines.some(f), mrp = o.mrp && any(l => l.mrp), free = any(l => l.free), fields = Object.entries(d.fields ?? {}).filter(x => x[1]), bal = o.balance && d.partyId ? derive(s).balance.get(d.partyId) : undefined
  if (o.design === 'shop') return <ShopBill {...{ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }} />
  if (o.design === 'lined') return <Lined {...{ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }} />
  if (o.design === 'classic') return <Classic {...{ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }} />
  return <article className={`sheet a4 ${b.theme} ${o.design}${small ? ' a5' : ''}`}>
    {d.cancelled && <div className="void">CANCELLED</div>}{copy && <p className="copy">{copy}</p>}
    <header><div className="from">{b.logo && <img className="logo" src={b.logo} alt="" />}<div><h2>{b.name}</h2><p>{b.address}</p><p>{[b.phone, b.email].filter(Boolean).join(' · ')}</p>{b.gstin && <p><b>GSTIN {b.gstin}</b></p>}{b.pan && <p>PAN {b.pan}</p>}</div></div>
      <div className="r"><h3>{docTitle(d, b)}</h3><p><b>{d.number}</b></p><p>Date {niceDate(d.date)}</p>{d.dueDate && d.partyId && <p>{d.type === 'quote' ? 'Valid till' : 'Due'} {niceDate(d.dueDate)}</p>}{d.refNo && <p>Supplier bill {d.refNo}</p>}{d.poNo && <p>PO No. {d.poNo}</p>}{d.ewayNo && <p>E-way bill {d.ewayNo}</p>}{fields.map(([k, v]) => <p key={k}>{k} {v}</p>)}{src && <p>Against {src.number}, {niceDate(src.date)}</p>}</div></header>
    {d.irn && <p className="irn">IRN {d.irn}</p>}
    <section className="to"><div><small>{buy ? 'Supplier' : 'Bill to'}</small><b>{d.partyName}</b><p>{d.partyAddress}</p><p>{d.partyPhone}</p>{d.partyGstin && <p>GSTIN {d.partyGstin}</p>}</div>{d.shipTo && <div><small>Ship to</small><b>{d.partyName}</b><p>{d.shipTo}</p></div>}{d.taxed && <div><small>{buy ? 'Supplier state' : 'Place of supply'}</small><b>{STATES[d.stateCode]} ({d.stateCode})</b></div>}</section>
    {d.transport && <section className="carry">{d.transport.name && <div><small>Transporter</small><b>{d.transport.name}</b>{d.transport.gstin && <p>ID {d.transport.gstin}</p>}</div>}{d.transport.lr && <div><small>LR No.</small><b>{d.transport.lr}</b></div>}{d.transport.vehicle && <div><small>Vehicle No.</small><b>{d.transport.vehicle}</b></div>}{d.transport.bundles && <div><small>Bundles</small><b>{d.transport.bundles}</b></div>}</section>}
    <table><thead><tr><th>#</th><th>Item</th>{d.taxed && <th>HSN</th>}{mrp && <th className="r">MRP</th>}<th className="r">Qty</th>{free && <th className="r">Free</th>}<th className="r">Rate</th>{d.taxed && <><th className="r">Taxable</th><th className="r">GST</th></>}<th className="r">Amount</th></tr></thead>
      <tbody>{d.lines.map((l, i) => { const x = c.lines[i], pic = o.pictures && s.items.find(y => y.id === l.itemId)?.picture; return <tr key={i}><td>{i + 1}</td><td>{pic && <img className="pic" src={pic} alt="" />}{l.name}{l.about && <small className="pre">{l.about}</small>}{l.batch && <small>Batch {l.batch}{l.mfg && `, made ${niceDate(l.mfg)}`}{l.exp && `, expires ${niceDate(l.exp)}`}</small>}{l.serials && <small>Serial {l.serials.split(/[\n,]+/).map(z => z.trim()).filter(Boolean).join(', ')}</small>}{l.disc > 0 && <small>Discount {qtyText(l.disc)}%</small>}</td>{d.taxed && <td>{l.hsn}</td>}{mrp && <td className="r">{l.mrp ? num(l.mrp) : ''}</td>}<td className="r">{qtyText(l.qty)} {l.unit}</td>{free && <td className="r">{l.free ? qtyText(l.free) : ''}</td>}<td className="r">{num(d.taxed && l.inclusive ? Math.round(l.rate * 100 / (100 + l.gst)) : l.rate)}</td>{d.taxed && <><td className="r">{num(x.taxable)}</td><td className="r">{num(x.tax)}<small>{l.gst}%</small></td></>}<td className="r">{num(x.total)}</td></tr> })}</tbody></table>
    <section className="foot"><div>
      <p><small>Amount in words</small>{inWords(c.total)}</p>
      {d.taxed && <table className="tax"><thead><tr><th>GST rate</th><th className="r">Taxable</th>{d.interstate ? <th className="r">IGST</th> : <><th className="r">CGST</th><th className="r">SGST</th></>}</tr></thead><tbody>{byRate(d).map(r => <tr key={r.gst}><td>{r.gst}%</td><td className="r">{num(r.taxable)}</td>{d.interstate ? <td className="r">{num(r.igst)}</td> : <><td className="r">{num(r.cgst)}</td><td className="r">{num(r.sgst)}</td></>}</tr>)}</tbody></table>}
      {b.reg === 'composition' && d.type === 'sale' && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}
    </div><div className="tot">
      {c.discount > 0 && <p><span>Discount given</span><b>{num(c.discount)}</b></p>}
      {c.tax > 0 && <><p><span>Taxable amount</span><b>{num(c.taxable)}</b></p><p><span>GST</span><b>{num(c.tax)}</b></p></>}
      {c.tcs > 0 && <p><span>TCS {d.tcs}%</span><b>{num(c.tcs)}</b></p>}
      {c.roundOff !== 0 && <p><span>Round off</span><b>{num(c.roundOff)}</b></p>}
      <p className="grand"><span>Total</span><b>{money(c.total)}</b></p>
      {paidShown && !d.cancelled && <><p><span>Settled</span><b>{num(c.total - due)}</b></p><p><span>Balance due</span><b>{num(due)}</b></p></>}
      {bal !== undefined && bal !== 0 && <p><span>{bal > 0 ? 'Total party balance' : 'Advance with us'}</span><b>{num(Math.abs(bal))}</b></p>}
    </div></section>
    <section className="end"><div>{d.notes && <p className="pre"><small>Notes</small>{d.notes}</p>}{!buy && pay.bank && <p className="pre"><small>Bank details</small>{pay.bank}</p>}{!buy && b.terms && <p className="pre"><small>Terms</small>{b.terms}</p>}</div>
      {qr && <div className="qr"><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /><small>Scan to pay by UPI</small></div>}
      {o.receiver && !buy && <div className="sign"><i /><small>Receiver’s signature</small></div>}
      <div className="sign"><span>For {b.name}</span>{b.sign ? <img src={b.sign} alt="Signature" /> : <i />}<small>{b.signatory || 'Authorised signatory'}</small></div></section>
  </article>
}
interface Print { d: Doc; b: Business; due: number; copy: string; small?: boolean; qr: string; pay: { upi: string; bank: string }; bal?: number; mrp: unknown; free: unknown; fields: [string, string][]; src?: Doc }
const slash = (iso: string) => iso.split('-').reverse().join('/')
const plain = (paise: number) => (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 }), rs = (paise: number) => `${paise < 0 ? '- ' : ''}₹ ${plain(Math.abs(paise))}`
/** The shop's own paper: coloured bands for the table, name and address in bold, everything in its place as on their old bills. */
function ShopBill({ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }: Print) {
  const c = calc(d), o = optOf(b), s = useStore(), buy = DOC[d.type].side === 'purchase', billed = d.type === 'sale' || d.type === 'purchase', name = d.type === 'sale' ? 'Invoice' : DOC[d.type].simple, off = d.lines.some(l => l.disc > 0), goods = d.lines.filter(l => l.itemId)
  const facts: [string, string][] = [[`${name} No.`, d.number], [`${name} Date`, slash(d.date)], [d.type === 'quote' ? 'Expiry Date' : 'Due Date', d.dueDate && (d.partyId || d.type === 'quote') ? slash(d.dueDate) : ''], ['Supplier Bill', d.refNo], ['PO No.', d.poNo ?? ''], ['E-way Bill', d.ewayNo ?? ''], ['Transporter', d.transport?.name ?? ''], ['Transporter ID', d.transport?.gstin ?? ''], ['LR No.', d.transport?.lr ?? ''], ['Vehicle No.', d.transport?.vehicle ?? ''], ['Bundles', String(d.transport?.bundles ?? '')], ['Against', src ? `${src.number}, ${slash(src.date)}` : ''], ...fields]
  // Some names already have the phone or GST number typed in them. Those are not printed twice.
  const to = (address: string) => <b className="whole">{[d.partyName, address].filter(Boolean).join(', ')}{d.partyPhone && !d.partyName.includes(d.partyPhone) && ` Cell: ${d.partyPhone}`}{d.partyGstin && !d.partyName.includes(d.partyGstin) && ` GSTIN:${d.partyGstin}`}</b>
  const line = (l: string, v: string, cls = '') => <p className={cls}><span>{l}</span><b>{v}</b></p>, tax = d.taxed ? byRate(d).filter(r => r.gst > 0) : [], bank = buy ? [] : bankRows(pay.bank, b.name)
  return <article className={`sheet a4 ourbill ${b.theme}${small ? ' a5' : ''}`}>{d.cancelled && <div className="void">CANCELLED</div>}
    <p className="over">{b.tagline}</p>
    <header><div className="from">{b.logo && <img className="logo" src={b.logo} alt="" />}<div><h2>{b.name}</h2><p>{b.address}</p>{b.gstin && <p><b>GSTIN :</b> {b.gstin}</p>}{b.phone && <p><b>Mobile :</b> {b.phone}</p>}{b.email && <p><b>Email :</b> {b.email}</p>}{b.pan && <p><b>PAN Number :</b> {b.pan}</p>}</div></div>
      <div className="about"><h3>{docTitle(d, b)}{copy && <small>{copy}</small>}</h3><dl>{facts.filter(f => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><i>:</i><dd>{v}</dd></div>)}</dl></div></header>
    <section className="tos"><div><h4>{buy ? 'Bill From' : 'Bill To'}</h4>{to(d.partyAddress)}{d.taxed && <p>{buy ? 'Supplier State' : 'Place of Supply'} : {STATES[d.stateCode]}</p>}</div><div>{(d.partyId || d.shipTo) && <><h4>Ship To</h4>{to(d.shipTo || d.partyAddress)}</>}</div></section>
    <table><thead><tr><th>S.No.</th><th>Items</th>{d.taxed && <th className="m">HSN</th>}<th className="m">Qty.</th>{!!free && <th className="r">Free</th>}{!!mrp && <th className="r">MRP</th>}<th className="r">Rate</th>{off && <th className="r">Disc.</th>}{d.taxed && <th className="r">Tax</th>}<th className="r">Amount</th></tr></thead>
      <tbody>{d.lines.map((l, i) => { const x = c.lines[i], pic = o.pictures && s.items.find(y => y.id === l.itemId)?.picture; return <tr key={i}><td>{i + 1}</td><td>{pic && <img className="pic" src={pic} alt="" />}<span className="caps">{l.name}</span>{l.about && <small className="pre">{l.about}</small>}{l.batch && <small>Batch {l.batch}{l.mfg && `, made ${niceDate(l.mfg)}`}{l.exp && `, expires ${niceDate(l.exp)}`}</small>}{l.serials && <small>Serial {l.serials.split(/[\n,]+/).map(z => z.trim()).filter(Boolean).join(', ')}</small>}</td>{d.taxed && <td className="m">{l.hsn || '-'}</td>}<td className="m">{qtyText(l.qty)} {l.itemId ? l.unit : ''}</td>{!!free && <td className="r">{l.free ? qtyText(l.free) : ''}</td>}{!!mrp && <td className="r">{l.mrp ? plain(l.mrp) : ''}</td>}<td className="r">{plain(d.taxed && l.inclusive ? Math.round(l.rate * 100 / (100 + l.gst)) : l.rate)}</td>{off && <td className="r">{l.disc ? `${qtyText(l.disc)}%` : ''}</td>}{d.taxed && <td className="r">{plain(x.tax)}<small>({l.gst}%)</small></td>}<td className="r">{plain(x.total)}</td></tr> })}</tbody>
      <tfoot><tr><td /><td>Subtotal</td>{d.taxed && <td />}<td className="m">{qtyText(goods.reduce((a, l) => a + l.qty, 0))}</td>{!!free && <td />}{!!mrp && <td />}<td />{off && <td />}{d.taxed && <td className="r">{rs(c.tax)}</td>}<td className="r">{rs(c.lines.reduce((a, x) => a + x.total, 0))}</td></tr></tfoot></table>
    <section className="ends"><div>{!buy && b.terms && <div><h5>Terms and Conditions</h5><p className="pre">{b.terms}</p></div>}{d.notes && <div><h5>Notes</h5><p className="pre">{d.notes}</p></div>}
        {!buy && pay.bank && <div><h5>Bank Details</h5>{bank.length ? <dl>{bank.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p className="pre">{pay.bank}</p>}</div>}
        {qr && <div className="payqr"><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /><div><h5>Payment QR Code</h5><p>UPI ID: {pay.upi}</p></div></div>}{b.reg === 'composition' && d.type === 'sale' && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}{d.irn && <p className="irn">IRN {d.irn}</p>}</div>
      <div className="adds">{c.discount > 0 && line('Discount given', rs(c.discount))}{d.taxed && line('Taxable Amount', rs(c.taxable))}{tax.map(r => d.interstate ? <div key={r.gst}>{line(`IGST @${r.gst}%`, rs(r.igst))}</div> : <div key={r.gst}>{line(`CGST @${r.gst / 2}%`, rs(r.cgst))}{line(`SGST @${r.gst / 2}%`, rs(r.sgst))}</div>)}{c.tcs > 0 && line(`TCS @${d.tcs}%`, rs(c.tcs))}{c.roundOff !== 0 && line('Round Off', rs(c.roundOff))}
        {line('Total Amount', rs(c.total), 'all')}{billed && !d.cancelled && <>{line(buy ? 'Paid Amount' : 'Received Amount', rs(c.total - due))}{due > 0 && due < c.total && line('Balance', rs(due), 'strong')}</>}{bal !== undefined && bal !== 0 && line(bal > 0 ? 'Total Party Balance' : 'Advance With Us', rs(Math.abs(bal)))}
        <p className="words"><b>Total Amount (in words)</b>{inWords2(c.total)}</p>
        <div className="by">{b.sign ? <img src={b.sign} alt="Signature" /> : <i>{b.signatory}</i>}<b>Authorised Signature for<br />{b.name}</b></div>{o.receiver && !buy && <div className="by"><i /><b>Receiver’s Signature</b></div>}</div></section>
  </article>
}
/** Coloured rules, a grey line for number and dates, and the sums on the right. */
function Lined({ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }: Print) {
  const c = calc(d), o = optOf(b), s = useStore(), buy = DOC[d.type].side === 'purchase', billed = d.type === 'sale' || d.type === 'purchase', code = d.taxed && d.lines.some(l => l.hsn), off = d.lines.some(l => l.disc > 0), goods = d.lines.filter(l => l.itemId)
  const units = new Set(goods.map(l => l.unit)).size <= 1 ? qtyText(goods.reduce((a, l) => a + l.qty, 0)) : ''
  const facts: [string, string][] = [['Supplier Bill', d.refNo], ['PO No.', d.poNo ?? ''], ['E-way Bill', d.ewayNo ?? ''], ['Transporter', d.transport?.name ?? ''], ['Transporter ID', d.transport?.gstin ?? ''], ['LR No.', d.transport?.lr ?? ''], ['Vehicle No.', d.transport?.vehicle ?? ''], ['Bundles', String(d.transport?.bundles ?? '')], ['Against', src ? `${src.number}, ${slash(src.date)}` : ''], ...fields]
  const line = (l: string, v: string, cls = '') => <p className={cls}><span>{l}</span><b>{v}</b></p>, tax = d.taxed ? byRate(d).filter(r => r.gst > 0) : []
  return <article className={`sheet a4 lined ${b.theme}${small ? ' a5' : ''}`}>{d.cancelled && <div className="void">CANCELLED</div>}
    <p className="kind"><b>{docTitle(d, b)}</b>{(copy || d.type === 'sale') && <i>{copy || 'Original for recipient'}</i>}</p>
    <div className="from">{b.logo && <img className="logo" src={b.logo} alt="" />}<div><h2>{b.name}</h2><p>{b.address}</p><p className="ids">{b.phone && <span><b>Mobile:</b> {b.phone}</span>}{b.gstin && <span><b>GSTIN:</b> {b.gstin}</span>}{b.pan && <span><b>PAN Number:</b> {b.pan}</span>}{b.email && <span><b>Email:</b> {b.email}</span>}</p></div></div>
    <p className="band"><span><b>{billed ? 'Invoice No.' : 'Number'}:</b> {d.number}</span><span><b>{billed ? 'Invoice Date' : 'Date'}:</b> {slash(d.date)}</span>{d.dueDate && d.partyId && <span><b>{d.type === 'quote' ? 'Expiry Date' : 'Due Date'}:</b> {slash(d.dueDate)}</span>}</p>
    <section className="sides"><div><small>{buy ? 'Bill From' : 'Bill To'}</small><b>{d.partyName}</b><p>{d.partyAddress}</p>{d.partyPhone && <p>Mobile: {d.partyPhone}</p>}{d.partyGstin && <p>GSTIN: {d.partyGstin}</p>}{d.taxed && <p>{buy ? 'Supplier State' : 'Place of Supply'}: {STATES[d.stateCode]}</p>}</div>{(d.shipTo || d.partyAddress) && <div><small>Ship To</small><b>{d.partyName}</b><p>{d.shipTo || d.partyAddress}</p></div>}{facts.some(f => f[1]) && <div className="facts2">{facts.filter(f => f[1]).map(([k, v]) => <p key={k}><b>{k}:</b> {v}</p>)}</div>}</section>
    <table><thead><tr><th>Items</th>{code && <th>HSN</th>}<th className="r">Qty.</th>{!!free && <th className="r">Free</th>}{!!mrp && <th className="r">MRP</th>}<th className="r">Rate</th>{off && <th className="r">Disc.</th>}{d.taxed && <th className="r">Tax</th>}<th className="r">Amount</th></tr></thead>
      <tbody>{d.lines.map((l, i) => { const x = c.lines[i], pic = o.pictures && s.items.find(y => y.id === l.itemId)?.picture; return <tr key={i}><td>{pic && <img className="pic" src={pic} alt="" />}<span className="caps">{l.name}</span>{l.about && <small className="pre">{l.about}</small>}{l.batch && <small>Batch {l.batch}{l.mfg && `, made ${niceDate(l.mfg)}`}{l.exp && `, expires ${niceDate(l.exp)}`}</small>}{l.serials && <small>Serial {l.serials.split(/[\n,]+/).map(z => z.trim()).filter(Boolean).join(', ')}</small>}</td>{code && <td>{l.hsn}</td>}<td className="r">{qtyText(l.qty)} {l.itemId ? l.unit : ''}</td>{!!free && <td className="r">{l.free ? qtyText(l.free) : ''}</td>}{!!mrp && <td className="r">{l.mrp ? num(l.mrp) : ''}</td>}<td className="r">{num(d.taxed && l.inclusive ? Math.round(l.rate * 100 / (100 + l.gst)) : l.rate)}</td>{off && <td className="r">{l.disc ? `${qtyText(l.disc)}%` : ''}</td>}{d.taxed && <td className="r">{num(x.tax)}<small>({l.gst}%)</small></td>}<td className="r">{num(x.total)}</td></tr> })}</tbody>
      <tfoot><tr><td>Subtotal</td>{code && <td />}<td className="r">{units}</td>{!!free && <td />}{!!mrp && <td />}<td />{off && <td />}{d.taxed && <td className="r">{money(c.tax)}</td>}<td className="r">{money(c.lines.reduce((a, x) => a + x.total, 0))}</td></tr></tfoot></table>
    <section className="ends"><div>
        {!buy && pay.bank && <div><small>Bank Details</small><p className="pre">{pay.bank}</p></div>}{qr && <div className="payqr"><div><small>Payment QR Code</small><p>UPI ID: {pay.upi}</p></div><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /></div>}
        {d.notes && <div><small>Notes</small><p className="pre">{d.notes}</p></div>}{!buy && b.terms && <div><small>Terms and Conditions</small><p className="pre">{b.terms}</p></div>}
        {b.reg === 'composition' && d.type === 'sale' && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}{d.irn && <p className="irn">IRN {d.irn}</p>}</div>
      <div className="adds">{c.discount > 0 && line('Discount given', num(c.discount))}{d.taxed && line('Taxable Amount', money(c.taxable))}{tax.map(r => d.interstate ? <div key={r.gst}>{line(`IGST @${r.gst}%`, money(r.igst))}</div> : <div key={r.gst}>{line(`CGST @${r.gst / 2}%`, money(r.cgst))}{line(`SGST @${r.gst / 2}%`, money(r.sgst))}</div>)}{c.tcs > 0 && line(`TCS @${d.tcs}%`, money(c.tcs))}{c.roundOff !== 0 && line('Round Off', money(c.roundOff))}
        {line('Total Amount', money(c.total), 'all')}{billed && !d.cancelled && <>{line(buy ? 'Paid Amount' : 'Received Amount', money(c.total - due))}{due > 0 && due < c.total && line('Balance', money(due), 'strong')}</>}{bal !== undefined && bal !== 0 && line(bal > 0 ? 'Total Party Balance' : 'Advance With Us', money(Math.abs(bal)))}
        <p className="words"><b>Total Amount (in words)</b>{inWords(c.total)}</p></div></section>
    <section className="signs">{o.receiver && !buy ? <div><i /><small>Receiver’s signature</small></div> : <span />}<div>{b.sign ? <img src={b.sign} alt="Signature" /> : <i />}<small>{b.signatory || 'Authorised Signatory'} for</small><b>{b.name}</b></div></section>
  </article>
}
/** The usual printed GST invoice of Indian shops: every part in its own box. */
function Classic({ d, b, due, copy, small, qr, pay, bal, mrp, free, fields, src }: Print) {
  const c = calc(d), o = optOf(b), s = useStore(), buy = DOC[d.type].side === 'purchase', money2 = d.type === 'sale' || d.type === 'purchase'
  const n = 5 + (d.taxed ? 2 : 0) + (mrp ? 1 : 0) + (free ? 1 : 0), hsn = new Map<string, { hsn: string; gst: number; taxable: number; igst: number; cgst: number; sgst: number }>()
  d.lines.forEach((l, i) => { const x = c.lines[i], key = `${l.hsn}|${l.gst}`, m = hsn.get(key) ?? { hsn: l.hsn, gst: l.gst, taxable: 0, igst: 0, cgst: 0, sgst: 0 }; m.taxable += x.taxable; m.igst += x.igst; m.cgst += x.cgst; m.sgst += x.sgst; hsn.set(key, m) })
  const facts: [string, string][] = [[d.type === 'sale' ? 'Invoice No.' : 'Number', d.number], [d.type === 'sale' ? 'Invoice Date' : 'Date', niceDate(d.date)], [d.type === 'quote' ? 'Expiry Date' : 'Due Date', d.dueDate && d.partyId ? niceDate(d.dueDate) : ''], ['Supplier Bill', d.refNo], ['PO No.', d.poNo ?? ''], ['E-way Bill', d.ewayNo ?? ''], ['Transporter', d.transport?.name ?? ''], ['Transporter ID', d.transport?.gstin ?? ''], ['LR No.', d.transport?.lr ?? ''], ['Vehicle No.', d.transport?.vehicle ?? ''], ['Bundles', String(d.transport?.bundles ?? '')], ['Against', src ? `${src.number}, ${niceDate(src.date)}` : ''], ...fields]
  const sum = (l: string, v: number, cls = '') => <tr className={cls}><td /><td className="r">{l}</td>{Array.from({ length: n - 3 }, (_, i) => <td key={i} />)}<td className="r">{cls.includes('all') ? money(v) : num(v)}</td></tr>
  return <article className={`sheet a4 classic ${b.theme}${small ? ' a5' : ''}`}>{d.cancelled && <div className="void">CANCELLED</div>}
    <p className="kind"><b>{docTitle(d, b)}</b>{copy && <i>{copy}</i>}</p>
    <div className="frame">
      <header className="cols"><div className="from">{b.logo && <img className="logo" src={b.logo} alt="" />}<div><h2>{b.name}</h2><p>{b.address}</p><p>{b.gstin && <><span className="keep"><b>GSTIN</b> {b.gstin}</span> </>}{b.phone && <span className="keep"><b>Mobile</b> {b.phone}</span>}</p>{(b.email || b.pan) && <p>{b.email && <>{b.email} </>}{b.pan && <><b>PAN</b> {b.pan}</>}</p>}</div></div><div className="facts2">{facts.filter(f => f[1]).map(([k, v]) => <p key={k}><small>{k}</small><b>{v}</b></p>)}</div></header>
      <section className="cols"><div><small>{buy ? 'Bill From' : 'Bill To'}</small><b>{d.partyName}</b>{d.partyAddress && <p>{d.partyAddress}</p>}{d.partyPhone && <p>Mobile {d.partyPhone}</p>}{d.partyGstin && <p>GSTIN {d.partyGstin}</p>}{d.taxed && <p>{buy ? 'Supplier state' : 'Place of supply'} {STATES[d.stateCode]} ({d.stateCode})</p>}</div><div><small>Ship To</small><b>{d.partyName}</b><p>{d.shipTo || d.partyAddress}</p></div></section>
      <table className="items"><thead><tr><th>S.No</th><th>Items</th>{d.taxed && <th>HSN</th>}<th className="r">Qty.</th>{!!free && <th className="r">Free</th>}{!!mrp && <th className="r">MRP</th>}<th className="r">Rate</th>{d.taxed && <th className="r">Tax</th>}<th className="r">Amount</th></tr></thead>
        <tbody>{d.lines.map((l, i) => { const x = c.lines[i], pic = o.pictures && s.items.find(y => y.id === l.itemId)?.picture; return <tr key={i}><td>{i + 1}</td><td>{pic && <img className="pic" src={pic} alt="" />}{l.name}{l.about && <small className="pre">{l.about}</small>}{l.batch && <small>Batch {l.batch}{l.mfg && `, made ${niceDate(l.mfg)}`}{l.exp && `, expires ${niceDate(l.exp)}`}</small>}{l.serials && <small>Serial {l.serials.split(/[\n,]+/).map(z => z.trim()).filter(Boolean).join(', ')}</small>}{l.disc > 0 && <small>Discount {qtyText(l.disc)}%</small>}</td>{d.taxed && <td>{l.hsn}</td>}<td className="r">{qtyText(l.qty)} {l.unit}</td>{!!free && <td className="r">{l.free ? qtyText(l.free) : ''}</td>}{!!mrp && <td className="r">{l.mrp ? num(l.mrp) : ''}</td>}<td className="r">{num(d.taxed && l.inclusive ? Math.round(l.rate * 100 / (100 + l.gst)) : l.rate)}</td>{d.taxed && <td className="r">{num(x.tax)}<small>({l.gst}%)</small></td>}<td className="r">{num(x.total)}</td></tr> })}
          <tr className="space">{Array.from({ length: n }, (_, i) => <td key={i} />)}</tr></tbody>
        <tbody className="sums">{c.discount > 0 && sum('Discount given', c.discount)}{c.tcs > 0 && sum(`TCS ${d.tcs}%`, c.tcs)}{c.roundOff !== 0 && sum('Round off', c.roundOff)}{sum('Total amount', c.total, 'all')}{money2 && !d.cancelled && <>{sum(buy ? 'Paid amount' : 'Received amount', c.total - due)}{sum('Balance due', due)}</>}{bal !== undefined && bal !== 0 && sum(bal > 0 ? 'Total party balance' : 'Advance with us', Math.abs(bal))}</tbody></table>
      {d.taxed && <table className="hsn"><thead><tr><th>HSN/SAC</th><th className="r">Taxable Value</th>{d.interstate ? <><th className="r">IGST Rate</th><th className="r">Amount</th></> : <><th className="r">CGST Rate</th><th className="r">Amount</th><th className="r">SGST Rate</th><th className="r">Amount</th></>}<th className="r">Total Tax Amount</th></tr></thead>
        <tbody>{[...hsn].map(([k, r]) => <tr key={k}><td>{r.hsn || '-'}</td><td className="r">{num(r.taxable)}</td>{d.interstate ? <><td className="r">{r.gst}%</td><td className="r">{num(r.igst)}</td></> : <><td className="r">{r.gst / 2}%</td><td className="r">{num(r.cgst)}</td><td className="r">{r.gst / 2}%</td><td className="r">{num(r.sgst)}</td></>}<td className="r">{num(r.igst + r.cgst + r.sgst)}</td></tr>)}<tr className="all"><td>Total</td><td className="r">{num(c.taxable)}</td>{d.interstate ? <><td /><td className="r">{num(c.igst)}</td></> : <><td /><td className="r">{num(c.cgst)}</td><td /><td className="r">{num(c.sgst)}</td></>}<td className="r">{num(c.tax)}</td></tr></tbody></table>}
      <section><small>Total Amount (in words)</small><p>{inWords(c.total)}</p>{b.reg === 'composition' && d.type === 'sale' && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}{d.irn && <p className="irn">IRN {d.irn}</p>}</section>
      {(d.notes || (!buy && pay.bank) || qr) && <section className="cols three">{d.notes && <div><small>Notes</small><p className="pre">{d.notes}</p></div>}{!buy && pay.bank && <div><small>Bank Details</small><p className="pre">{pay.bank}</p></div>}{qr && <div className="qr"><div><small>Payment QR Code</small><p>UPI ID {pay.upi}</p></div><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /></div>}</section>}
      <section className="cols last"><div>{!buy && b.terms && <><small>Terms and Conditions</small><p className="pre">{b.terms}</p></>}</div>{o.receiver && !buy && <div className="sign"><i /><small>Receiver’s signature</small></div>}<div className="sign">{b.sign ? <img src={b.sign} alt="Signature" /> : <i />}<small>{b.signatory || 'Authorised signatory'} for</small><b>{b.name}</b></div></section>
    </div></article>
}
function Slip({ d, b, due, narrow }: { d: Doc; b: Business; due: number; narrow?: boolean }) {
  const c = calc(d), qr = useQr({ ...b, upi: usePay(b, d).upi }, d, due)
  if (optOf(b).hidePhone) b = { ...b, phone: '' }
  return <article className={`sheet slip${narrow ? ' narrow' : ''}`}>{d.cancelled && <b>CANCELLED</b>}<h2>{b.name}</h2><p>{b.address}</p><p>{b.phone}</p>{b.gstin && <p>GSTIN {b.gstin}</p>}<hr /><p><b>{docTitle(d, b)}</b></p><p>{d.number}, {niceDate(d.date)}</p><p>{d.partyName}</p>{d.partyGstin && <p>GSTIN {d.partyGstin}</p>}{d.transport && <p>{[d.transport.name && `Sent by ${d.transport.name}`, transportText(d.transport)].filter(Boolean).join(', ')}</p>}<hr />
    <table><tbody>{d.lines.map((l, i) => <tr key={i}><td>{l.name}<small>{qtyText(l.qty)}{l.free ? ` + ${qtyText(l.free)} free` : ''} {l.unit} × {num(l.rate)}{l.disc > 0 && `, less ${l.disc}%`}{d.taxed && `, GST ${l.gst}%`}</small></td><td className="r">{num(c.lines[i].total)}</td></tr>)}</tbody></table><hr />
    <table><tbody>{c.tax > 0 && <tr><td>Taxable</td><td className="r">{num(c.taxable)}</td></tr>}{c.igst > 0 && <tr><td>IGST</td><td className="r">{num(c.igst)}</td></tr>}{c.cgst > 0 && <><tr><td>CGST</td><td className="r">{num(c.cgst)}</td></tr><tr><td>SGST</td><td className="r">{num(c.sgst)}</td></tr></>}{c.tcs > 0 && <tr><td>TCS</td><td className="r">{num(c.tcs)}</td></tr>}{c.roundOff !== 0 && <tr><td>Round off</td><td className="r">{num(c.roundOff)}</td></tr>}<tr className="grand"><td>Total</td><td className="r">{money(c.total)}</td></tr>{due > 0 && <tr><td>Balance due</td><td className="r">{num(due)}</td></tr>}</tbody></table>
    {qr && <img src={qr} alt="UPI QR code" />}<p>Thank you, visit again</p></article>
}

/** Files for the government sites, and boxes to keep the numbers they give back. */
function GovModal({ d, onClose }: { d: Doc; onClose: () => void }) {
  const s = useStore(), [tab, setTab] = useState<'eway' | 'einvoice'>('eway'), [km, setKm] = useState(d.km ?? 0), [no, setNo] = useState({ ewayNo: d.ewayNo ?? '', irn: d.irn ?? '' }), cur = { ...d, km }, need = govNeeds(s, cur, tab), eway = tab === 'eway'
  const patch = (x: Partial<Doc>, say: string) => act(st => ({ ...st, docs: st.docs.map(y => (y.id === d.id ? { ...y, ...x } : y)) }), say)
  return <Modal title="E-way bill and e-invoice" onClose={onClose}><Tabs value={tab} onChange={setTab} options={d.type === 'challan' ? [['eway', 'E-way bill']] : [['eway', 'E-way bill'], ['einvoice', 'E-invoice']]} />
    {eway && <Field label="Distance in km" hint="From your shop to the customer"><NumInput value={km} onChange={v => setKm(Math.round(Math.abs(v)))} /></Field>}
    {need.length > 0 ? <div className="note"><b>Still needed:</b><ul className="steps">{need.map(n => <li key={n}>{n}</li>)}</ul></div> : <ul className="steps"><li>Press the button to download the file.</li><li>Sign in at {eway ? 'ewaybillgst.gov.in and choose E-Waybill, Generate Bulk' : 'einvoice1.gst.gov.in and choose E-Invoice, Bulk Upload'}.</li><li>Upload the file. Copy the number they give you into the box below.</li></ul>}
    <div className="actions left"><button className="btn primary" disabled={need.length > 0} onClick={() => { if (eway) patch({ km }, 'Distance saved'); download(`${tab}_${d.number.replace(/\W+/g, '-')}.json`, JSON.stringify(eway ? ewayJson(s, cur) : einvoiceJson(s, d), null, 1), 'application/json') }}>Download file</button></div>
    <p className="sub">We have not tried this file on the government site yet. Check every detail there before you confirm.</p>
    <Form onSave={() => { if (patch({ ewayNo: no.ewayNo.trim(), irn: no.irn.trim() }, 'Saved. It will print on the bill.')) onClose() }}><div className="grid">{eway ? <Field label="E-way bill number" wide><input inputMode="numeric" autoComplete="off" value={no.ewayNo} onChange={e => setNo({ ...no, ewayNo: e.target.value })} /></Field> : <Field label="IRN" wide><input autoComplete="off" value={no.irn} onChange={e => setNo({ ...no, irn: e.target.value })} /></Field>}</div><div className="modal-foot"><button className="btn">Save number</button></div></Form></Modal>
}

type Size = 'a4' | 'a5' | 'slip' | 'mini'
const SIZES: [Size, string, string?][] = [['a4', 'A4 full page'], ['a5', 'A5 half page'], ['slip', 'Receipt roll, 3 inch', '80 mm printer'], ['mini', 'Receipt roll, 2 inch', '58 mm printer']]
const COPIES: Record<string, string[]> = { 1: [''], 2: ['Original for recipient', 'Duplicate for supplier'], 3: ['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'] }
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* only for this visit */ } }, kept = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const PAPER: Record<Size, string> = { a4: 'A4;margin:10mm', a5: 'A5;margin:7mm', slip: '80mm auto;margin:0', mini: '58mm auto;margin:0' }

/** Shows a full paper page inside a narrow screen. Printing ignores the shrinking. */
export function Fit({ width, children }: { width: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [k, set] = useState(1)
  useEffect(() => { const el = ref.current!, o = new ResizeObserver(() => { if (!matchMedia('print').matches) { const c = getComputedStyle(el); set(Math.min(1, (el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)) / width)) } }); o.observe(el); return () => o.disconnect() }, [width])
  return <div ref={ref} className="fit"><div className="paper" style={{ zoom: k }}>{children}</div></div>
}
export function DocView({ doc: d, print: now }: { doc: Doc; print?: boolean }) {
  const s = useStore(), b = s.business!, due = derive(s).due.get(d.id) ?? 0, k = DOC[d.type], c = calc(d)
  const [size, setSize] = useState<Size>(now ? (kept('galla-slip', 'slip') as Size) : (kept('galla-paper', 'a4') as Size)), [copies, setCopies] = useState(kept('galla-copies', '1')), [open, setOpen] = useState<'' | 'pay' | 'ask' | 'carry' | 'gov' | 'qr'>(''), [why, setWhy] = useState('')
  useEffect(() => { if (now) { const h = setTimeout(() => { history.replaceState(null, '', `#/doc/${d.id}`); printPage(toast, d.number, size) }, 600); return () => clearTimeout(h) } }, [])
  const made = s.docs.find(x => x.id === d.convertedTo), src = s.docs.find(x => x.id === d.linkedId), after = s.docs.filter(x => x.linkedId === d.id && x.id !== made?.id), pays = s.payments.filter(p => p.docId === d.id), page = size === 'a4' || size === 'a5', sets = page && d.type === 'sale' ? COPIES[copies] ?? [''] : ['']
  const own = usePay(b, d)
  const msg = `${b.name}\n${docTitle(d, b)} ${d.number}, ${niceDate(d.date)}\n${d.lines.map(l => `${l.name} × ${qtyText(l.qty)}`).join('\n')}\nTotal: ${money(c.total)}${d.transport ? `\nSent by: ${[d.transport.name, transportText(d.transport)].filter(Boolean).join(', ')}` : ''}${due > 0 && d.type === 'sale' ? `\nBalance due: ${money(due)}${own.upi ? `\nPay by UPI: ${own.upi}` : ''}` : ''}`
  const live = !d.cancelled, name = k.simple.toLowerCase(), close = () => setOpen('')
  const more: Action[] = [
    ...(live ? [{ l: `Edit this ${name}`, about: 'Fix a mistake in the items, price or name', I: Pencil, href: `#/edit/${d.id}` }] : []),
    { l: 'Make a copy', about: `A new ${name} with the same items`, I: Copy, href: `#/new/${d.type}?from=${d.id}` },
    ...(live && (k.pay || d.type === 'proforma' || d.type === 'challan') && d.type !== 'creditNote' && d.type !== 'debitNote' ? [{ l: d.transport ? 'Change transport details' : 'Add transport details', about: 'Transporter, LR number, vehicle and bundles', I: Truck, run: () => setOpen('carry') }] : []),
    ...(live && k.side === 'sale' && ['sale', 'challan', 'saleReturn', 'creditNote'].includes(d.type) ? [{ l: 'E-way bill and e-invoice', about: 'File for the government site', I: FileCheck2, run: () => setOpen('gov') }] : []),
    ...(live && d.type === 'sale' ? [{ l: 'Sales return', about: 'Takes the goods back into stock', I: Undo2, href: `#/new/saleReturn?from=${d.id}` }, ...(d.partyId ? [{ l: 'Credit note', about: 'Reduces the price, no goods come back', I: FileMinus2, href: `#/new/creditNote?from=${d.id}` }] : [])] : []),
    ...(live && d.type === 'purchase' ? [{ l: 'Purchase return', about: 'Returns goods to this supplier', I: Undo2, href: `#/new/purchaseReturn?from=${d.id}` }, { l: 'Debit note', about: 'Reduces what you owe, no goods go back', I: FileMinus2, href: `#/new/debitNote?from=${d.id}` }] : []),
    ...(live ? [{ l: `Cancel this ${name}`, about: 'The number stays on record, but it no longer counts', I: Ban, run: () => setOpen('ask'), danger: true }] : []),
  ]
  const qr = useQr({ ...b, upi: own.upi }, d, due), state = statusOf(s, d, today())
  const phone = usePhone(), file = `${docTitle(d, b)} ${d.number}`, share = () => (isApp ? sharePdf(toast, file, size, msg) : shareBill(d, b, due, msg)), last = s.logs.findLast(x => x.href === `#/doc/${d.id}`)
  const convert = live && !made && (d.type === 'quote' || d.type === 'proforma' || d.type === 'challan') ? <a className="btn primary" href={`#/new/sale?from=${d.id}`}><FilePlus2 />Convert to Invoice</a> : live && !made && d.type === 'po' ? <a className="btn primary" href={`#/new/purchase?from=${d.id}`}><FilePlus2 />Convert to Purchase</a> : null
  const links = (made || src || after.length > 0 || (d.cancelled && d.reason)) && <>{d.cancelled && d.reason && <span className="sub">Cancelled: {d.reason}</span>}{made && <a className="btn small" href={`#/doc/${made.id}`}>See {made.number}</a>}{src && <a className="btn small" href={`#/doc/${src.id}`}>Made from {src.number}</a>}{after.map(x => <a key={x.id} className="btn small" href={`#/doc/${x.id}`}>{DOC[x.type].simple} {x.number}</a>)}</>
  const paper = <div className="filters noprint"><div className="narrow"><Choice label="Paper size" value={size} options={SIZES} onChange={v => { setSize(v); keep('galla-paper', v); if (v === 'slip' || v === 'mini') keep('galla-slip', v) }} /></div>{page && d.type === 'sale' && <div className="narrow"><Choice label="Copies" value={copies} options={[['1', 'One copy'], ['2', 'Original and duplicate'], ['3', 'Original, duplicate, triplicate']]} onChange={v => { setCopies(v); keep('galla-copies', v) }} /></div>}</div>
  const sheets = <Fit width={size === 'a4' ? 794 : size === 'a5' ? 560 : 1}>{sets.map((x, i) => page ? <Sheet key={i} d={d} b={b} due={due} copy={x} small={size === 'a5'} /> : <Slip key={i} d={d} b={b} due={due} narrow={size === 'mini'} />)}</Fit>
  const pageCss = <style>{`@page{size:${PAPER[size]}${page ? ';@top-left{content:" "}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:11px "Source Sans 3 Variable",sans-serif;color:#566a6e}' : ''}}`}</style>, name2 = d.partyId ? d.partyName : 'Cash customer'
  const wa: Action[] = live && d.type !== 'purchase' ? [{ l: 'Send on WhatsApp', about: 'The details with a link that opens the bill', I: MessageCircle, run: () => void shareBill(d, b, due, msg) }] : []
  return <Page look="bill-view" title={phone ? titled(d.type) : name2} sub={phone ? `#${d.number}` : `${k.simple} ${d.number}, ${niceDate(d.date)}`} back={`#/docs/${d.type}`} tools={phone && <>{live && <a className="icon-btn" aria-label="Edit" href={`#/edit/${d.id}`}><PencilLine /></a>}{live && <button type="button" className="icon-btn red" aria-label="Delete" onClick={() => setOpen('ask')}><Trash2 /></button>}<Menu label="More" icon={EllipsisVertical} items={[...wa, ...more]} /></>}>
    {pageCss}
    {phone ? <><div className="peek">{sheets}</div>
        <section className="docbar noprint"><div className="doc-sum"><span>{last && <small className="last"><History aria-hidden />Last Activity by {last.who}</small>}<b className="two">{name2}</b>{d.partyPhone && <small>{d.partyPhone}</small>}</span><span className="bal"><b>{money(c.total)}</b><em className={['Paid', 'Converted'].includes(state) ? 'in' : ['Unpaid', 'Overdue', 'Part paid'].includes(state) ? 'out' : ''}>{statusWord(state)}</em>{due > 0 && due < c.total && live && <small>{money(due)} left</small>}</span></div>
          {live && k.pay === 'in' && due > 0 && <button type="button" className="btn qr-btn" onClick={() => setOpen('qr')}><QrCode aria-hidden />Collect via QR</button>}
          {live && k.pay && due > 0 && <div className="pair"><button type="button" className="btn" onClick={() => setOpen('pay')}><RupeeDown />Record Manually</button>{k.pay === 'in' && <button type="button" className="btn wa" onClick={() => void askPay(d, b, due)}><MessageCircle aria-hidden /><span>Share Payment Link</span></button>}</div>}{convert}
          <div className="doc-last"><button type="button" onClick={() => printPage(toast, file, size)}><i><Printer aria-hidden /></i>Print</button><button type="button" onClick={() => savePdf(toast, file, size)}><i><Download aria-hidden /></i>Download</button><button type="button" onClick={() => void share()}><i><Forward aria-hidden /></i>Share</button></div></section>
        {links && <section className="card summary noprint">{links}</section>}{paper}
        <div className="done-bar noprint"><a className="btn primary" href="#/">Done</a></div></>
      : <><section className="card summary noprint"><span className="bal"><b>{money(c.total)}</b><small>Total</small></span><Badge s={statusOf(s, d, today())} />{live && k.pay && due > 0 && <span className="bal"><b className="out">{money(due)}</b><small>Left to pay</small></span>}{links}</section>
        <div className="doc-acts noprint">{convert}{live && <a className="btn" href={`#/edit/${d.id}`}><PencilLine />Edit</a>}
          {live && d.type !== 'purchase' && <button className="btn wa" onClick={() => void shareBill(d, b, due, msg)}><MessageCircle />Send on WhatsApp</button>}
          <button className="btn" onClick={() => printPage(toast, file, size)}><Printer />Print or save PDF</button>
          {live && k.pay && due > 0 && <button className="btn" onClick={() => setOpen('pay')}>{k.pay === 'in' ? <ArrowDownToLine /> : <ArrowUpFromLine />}{k.pay === 'in' ? 'Payment in' : 'Payment out'}</button>}
          <Menu label="More" items={more} /></div>{paper}{sheets}</>}
    {pays.length > 0 && <section className="card noprint"><h2>Payments for this</h2><ul className="rows">{pays.map(p => <li key={p.id}><span>{niceDate(p.date)}<small>{p.pts ? `${p.pts} reward points` : p.amount ? p.mode : p.tds ? 'TDS' : 'Discount'}, {p.number}</small></span><b>{money(settles(p))}</b></li>)}</ul></section>}
    {open === 'pay' && k.pay && <PaymentForm dir={k.pay} partyId={d.partyId} docId={d.id} onClose={close} />}
    {open === 'carry' && <TransportForm doc={d} onClose={close} />}{open === 'gov' && <GovModal d={d} onClose={close} />}
    {open === 'qr' && <Modal title="Collect via QR" onClose={close}><div className="upi">{qr ? <><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /><b>{money(due)}</b><p className="sub">{own.upi}<br />Scan the QR code using any UPI app. Then press Record Manually, because the money goes straight to your bank.</p></> : <><b>Add your UPI ID first</b><a className="btn primary" href="#/settings/bills/bank">Add UPI ID</a></>}</div></Modal>}
    {open === 'ask' && <Modal title={`Cancel ${d.number}?`} onClose={close}><p>{k.pay && 'Stock and balances go back to how they were. '}{pays.length > 0 && (d.partyId ? `The ${money(pays.reduce((a, p) => a + p.amount, 0))} already paid is kept as an advance for ${d.partyName}. ` : 'The payment is removed too, as if you gave the money back. ')}The number stays on record, because GST needs it. You cannot undo this.</p><Field label="Why? (if you want)"><input autoComplete="off" value={why} onChange={e => setWhy(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={close}>No, keep it</button><button className="btn danger" onClick={() => { act(x => cancelDoc(x, d.id, why.trim()), `${d.number} cancelled`); close() }}>Yes, cancel it</button></div></Modal>}
  </Page>
}
