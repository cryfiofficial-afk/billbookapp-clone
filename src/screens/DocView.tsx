import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { MessageCircle, Pencil, Printer } from 'lucide-react'
import { useStore } from '../store.ts'
import { Badge, Modal, Page, Seg, act } from '../ui.tsx'
import { DOC } from '../domain/types.ts'
import type { Business, Doc } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { cancelDoc, derive, statusOf } from '../domain/ledger.ts'
import { byRate } from '../domain/reports.ts'
import { STATES, inWords, money, niceDate, num, qtyText, today } from '../domain/util.ts'
import { waLink } from './Parties.tsx'
import { PaymentForm } from './Money.tsx'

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

function Sheet({ d, b, due }: { d: Doc; b: Business; due: number }) {
  const c = calc(d), qr = useQr(b, d, due), s = useStore(), src = s.docs.find(x => x.id === d.linkedId), buy = DOC[d.type].side === 'purchase'
  const paidShown = d.type === 'sale' || d.type === 'purchase'
  return <article className={`sheet a4 ${b.theme}`}>
    {d.cancelled && <div className="void">CANCELLED</div>}
    <header><div><h2>{b.name}</h2><p>{b.address}</p><p>{[b.phone, b.email].filter(Boolean).join(' · ')}</p>{b.gstin && <p><b>GSTIN {b.gstin}</b></p>}</div>
      <div className="r"><h3>{docTitle(d, b)}</h3><p><b>{d.number}</b></p><p>Date {niceDate(d.date)}</p>{d.dueDate && d.partyId && <p>Due {niceDate(d.dueDate)}</p>}{d.refNo && <p>Supplier bill {d.refNo}</p>}{src && <p>Against {src.number}, {niceDate(src.date)}</p>}</div></header>
    <section className="to"><div><small>{buy ? 'Supplier' : 'Bill to'}</small><b>{d.partyName}</b><p>{d.partyAddress}</p><p>{d.partyPhone}</p>{d.partyGstin && <p>GSTIN {d.partyGstin}</p>}</div>{d.taxed && <div><small>{buy ? 'Supplier state' : 'Place of supply'}</small><b>{STATES[d.stateCode]} ({d.stateCode})</b></div>}</section>
    <table><thead><tr><th>#</th><th>Item</th>{d.taxed && <th>HSN</th>}<th className="r">Qty</th><th className="r">Rate</th>{d.taxed && <><th className="r">Taxable</th><th className="r">GST</th></>}<th className="r">Amount</th></tr></thead>
      <tbody>{d.lines.map((l, i) => { const x = c.lines[i]; return <tr key={i}><td>{i + 1}</td><td>{l.name}{l.disc > 0 && <small>Discount {l.disc}%</small>}</td>{d.taxed && <td>{l.hsn}</td>}<td className="r">{qtyText(l.qty)} {l.unit}</td><td className="r">{num(d.taxed && l.inclusive ? Math.round(l.rate * 100 / (100 + l.gst)) : l.rate)}</td>{d.taxed && <><td className="r">{num(x.taxable)}</td><td className="r">{num(x.tax)}<small>{l.gst}%</small></td></>}<td className="r">{num(x.total)}</td></tr> })}</tbody></table>
    <section className="foot"><div>
      <p><small>Amount in words</small>{inWords(c.total)}</p>
      {d.taxed && <table className="tax"><thead><tr><th>GST rate</th><th className="r">Taxable</th>{d.interstate ? <th className="r">IGST</th> : <><th className="r">CGST</th><th className="r">SGST</th></>}</tr></thead><tbody>{byRate(d).map(r => <tr key={r.gst}><td>{r.gst}%</td><td className="r">{num(r.taxable)}</td>{d.interstate ? <td className="r">{num(r.igst)}</td> : <><td className="r">{num(r.cgst)}</td><td className="r">{num(r.sgst)}</td></>}</tr>)}</tbody></table>}
      {b.reg === 'composition' && d.type === 'sale' && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}
    </div><div className="tot">
      {d.disc > 0 && <p><span>Bill discount</span><b>{d.disc}%</b></p>}
      {c.tax > 0 && <><p><span>Taxable amount</span><b>{num(c.taxable)}</b></p><p><span>GST</span><b>{num(c.tax)}</b></p></>}
      {c.roundOff !== 0 && <p><span>Round off</span><b>{num(c.roundOff)}</b></p>}
      <p className="grand"><span>Total</span><b>{money(c.total)}</b></p>
      {paidShown && !d.cancelled && <><p><span>Settled</span><b>{num(c.total - due)}</b></p><p><span>Balance due</span><b>{num(due)}</b></p></>}
    </div></section>
    <section className="end"><div>{d.notes && <p className="pre"><small>Notes</small>{d.notes}</p>}{!buy && b.bank && <p className="pre"><small>Bank details</small>{b.bank}</p>}{!buy && b.terms && <p className="pre"><small>Terms</small>{b.terms}</p>}</div>
      {qr && <div className="qr"><img src={qr} alt={`UPI QR code to pay ${money(due)}`} /><small>Scan to pay by UPI</small></div>}
      <div className="sign"><span>For {b.name}</span><i /><small>{b.signatory || 'Authorised signatory'}</small></div></section>
  </article>
}
function Slip({ d, b, due }: { d: Doc; b: Business; due: number }) {
  const c = calc(d), qr = useQr(b, d, due)
  return <article className="sheet slip">{d.cancelled && <b>CANCELLED</b>}<h2>{b.name}</h2><p>{b.address}</p><p>{b.phone}</p>{b.gstin && <p>GSTIN {b.gstin}</p>}<hr /><p><b>{docTitle(d, b)}</b></p><p>{d.number}, {niceDate(d.date)}</p><p>{d.partyName}</p>{d.partyGstin && <p>GSTIN {d.partyGstin}</p>}<hr />
    <table><tbody>{d.lines.map((l, i) => <tr key={i}><td>{l.name}<small>{qtyText(l.qty)} {l.unit} × {num(l.rate)}{l.disc > 0 && `, less ${l.disc}%`}{d.taxed && `, GST ${l.gst}%`}</small></td><td className="r">{num(c.lines[i].total)}</td></tr>)}</tbody></table><hr />
    <table><tbody>{c.tax > 0 && <tr><td>Taxable</td><td className="r">{num(c.taxable)}</td></tr>}{c.igst > 0 && <tr><td>IGST</td><td className="r">{num(c.igst)}</td></tr>}{c.cgst > 0 && <><tr><td>CGST</td><td className="r">{num(c.cgst)}</td></tr><tr><td>SGST</td><td className="r">{num(c.sgst)}</td></tr></>}{c.roundOff !== 0 && <tr><td>Round off</td><td className="r">{num(c.roundOff)}</td></tr>}<tr className="grand"><td>Total</td><td className="r">{money(c.total)}</td></tr>{due > 0 && <tr><td>Balance due</td><td className="r">{num(due)}</td></tr>}</tbody></table>
    {qr && <img src={qr} alt="UPI QR code" />}<p>Thank you, visit again</p></article>
}

export function DocView({ doc: d }: { doc: Doc }) {
  const s = useStore(), b = s.business!, due = derive(s).due.get(d.id) ?? 0, k = DOC[d.type], c = calc(d)
  const [size, setSize] = useState<'a4' | 'slip'>('a4'), [pay, setPay] = useState(false), [ask, setAsk] = useState(false)
  const made = s.docs.find(x => x.id === d.convertedTo), src = s.docs.find(x => x.id === d.linkedId), pays = s.payments.filter(p => p.docId === d.id)
  const msg = `${b.name}\n${docTitle(d, b)} ${d.number}, ${niceDate(d.date)}\n${d.lines.map(l => `${l.name} × ${qtyText(l.qty)}`).join('\n')}\nTotal: ${money(c.total)}${due > 0 && d.type === 'sale' ? `\nBalance due: ${money(due)}${b.upi ? `\nPay by UPI: ${b.upi}` : ''}` : ''}`
  const live = !d.cancelled
  return <Page title={d.number} back={`#/docs/${d.type}`} actions={<>
    {live && <a className="btn" href={`#/edit/${d.id}`}><Pencil />Edit</a>}
    {live && d.type !== 'purchase' && <a className="btn" target="_blank" rel="noreferrer" href={waLink(d.partyPhone, msg)}><MessageCircle />WhatsApp</a>}
    {live && k.pay && due > 0 && <button className="btn" onClick={() => setPay(true)}>Record payment</button>}
    <button className="btn primary" onClick={() => print()}><Printer />Print or save PDF</button></>}>
    <style>{`@page{size:${size === 'a4' ? 'A4;margin:10mm' : '80mm auto;margin:3mm'}}`}</style>
    <div className="filters noprint"><Badge s={statusOf(s, d, today())} />
      <Seg label="Paper" value={size} options={[['a4', 'A4 page'], ['slip', 'Receipt roll']]} onChange={setSize} />
      {live && (d.type === 'quote' || d.type === 'proforma') && !made && <a className="btn small" href={`#/new/sale?from=${d.id}`}>Convert to invoice</a>}
      {live && d.type === 'po' && !made && <a className="btn small" href={`#/new/purchase?from=${d.id}`}>Convert to purchase bill</a>}
      {live && d.type === 'sale' && <a className="btn small" href={`#/new/saleReturn?from=${d.id}`}>Goods returned</a>}
      {live && d.type === 'purchase' && <a className="btn small" href={`#/new/purchaseReturn?from=${d.id}`}>Return to supplier</a>}
      {live && <button className="btn small danger" onClick={() => setAsk(true)}>Cancel document</button>}
      {made && <a className="link" href={`#/doc/${made.id}`}>Converted to {made.number}</a>}{src && <a className="link" href={`#/doc/${src.id}`}>From {src.number}</a>}</div>
    <div className="paper">{size === 'a4' ? <Sheet d={d} b={b} due={due} /> : <Slip d={d} b={b} due={due} />}</div>
    {pays.length > 0 && <section className="card noprint"><h2>Payments on this bill</h2><ul className="rows">{pays.map(p => <li key={p.id}><span>{p.number}<small>{niceDate(p.date)}, {p.mode}</small></span><b>{money(p.amount)}</b></li>)}</ul></section>}
    {pay && k.pay && <PaymentForm dir={k.pay} partyId={d.partyId} docId={d.id} onClose={() => setPay(false)} />}
    {ask && <Modal title={`Cancel ${d.number}?`} onClose={() => setAsk(false)}><p>The number stays on record, which GST requires. {k.pay && 'Stock and balances go back to what they were. '}{pays.length > 0 && (d.partyId ? `${money(pays.reduce((a, p) => a + p.amount, 0))} already paid becomes an advance for ${d.partyName}.` : 'The payment is removed too, as if refunded.')} You cannot undo this.</p>
      <div className="modal-foot"><button className="btn" onClick={() => setAsk(false)}>Keep it</button><button className="btn danger" onClick={() => { act(x => cancelDoc(x, d.id), `${d.number} cancelled`); setAsk(false) }}>Cancel document</button></div></Modal>}
  </Page>
}
