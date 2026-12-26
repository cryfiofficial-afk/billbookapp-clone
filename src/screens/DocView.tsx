import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { ArrowDownToLine, ArrowUpFromLine, Ban, Copy, FileCheck2, FilePlus2, FileMinus2, MessageCircle, Pencil, Printer, Truck, Undo2 } from 'lucide-react'
import { download, useStore } from '../store.ts'
import { Badge, Choice, Field, Form, Menu, Modal, NumInput, Page, Tabs, act } from '../ui.tsx'
import type { Action } from '../ui.tsx'
import { DOC, optOf, settles } from '../domain/types.ts'
import type { Business, Doc } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { cancelDoc, derive, statusOf } from '../domain/ledger.ts'
import { byRate } from '../domain/reports.ts'
import { einvoiceJson, ewayJson, govNeeds } from '../domain/files.ts'
import { STATES, inWords, money, niceDate, num, qtyText, today } from '../domain/util.ts'
import { PaymentForm } from './Money.tsx'
import { shareBill } from './Share.tsx'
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
function usePay(b: Business, d: Doc) {
  const a = useStore().accounts.find(x => x.id === d.account)
  return { upi: a?.upi || b.upi, bank: a ? [a.bank || a.name, a.number && `A/c ${a.number}`, a.ifsc && `IFSC ${a.ifsc}`].filter(Boolean).join(', ') : b.bank }
}
export function Sheet({ d, b, due, copy = '', small }: { d: Doc; b: Business; due: number; copy?: string; small?: boolean }) {
  const c = calc(d), pay = usePay(b, d), qr = useQr({ ...b, upi: pay.upi }, d, due), s = useStore(), o = optOf(b), src = s.docs.find(x => x.id === d.linkedId), buy = DOC[d.type].side === 'purchase'
  const paidShown = d.type === 'sale' || d.type === 'purchase', any = (f: (l: Doc['lines'][number]) => unknown) => d.lines.some(f), mrp = o.mrp && any(l => l.mrp), free = any(l => l.free), fields = Object.entries(d.fields ?? {}).filter(x => x[1]), bal = o.balance && d.partyId ? derive(s).balance.get(d.partyId) : undefined
  return <article className={`sheet a4 ${b.theme} ${o.layout}${small ? ' a5' : ''}`}>
    {d.cancelled && <div className="void">CANCELLED</div>}{copy && <p className="copy">{copy}</p>}
    <header><div className="from">{b.logo && <img className="logo" src={b.logo} alt="" />}<div><h2>{b.name}</h2><p>{b.address}</p><p>{[b.phone, b.email].filter(Boolean).join(' · ')}</p>{b.gstin && <p><b>GSTIN {b.gstin}</b></p>}{b.pan && <p>PAN {b.pan}</p>}</div></div>
      <div className="r"><h3>{docTitle(d, b)}</h3><p><b>{d.number}</b></p><p>Date {niceDate(d.date)}</p>{d.dueDate && d.partyId && <p>Due {niceDate(d.dueDate)}</p>}{d.refNo && <p>Supplier bill {d.refNo}</p>}{d.poNo && <p>PO No. {d.poNo}</p>}{d.ewayNo && <p>E-way bill {d.ewayNo}</p>}{fields.map(([k, v]) => <p key={k}>{k} {v}</p>)}{src && <p>Against {src.number}, {niceDate(src.date)}</p>}</div></header>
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
function Slip({ d, b, due, narrow }: { d: Doc; b: Business; due: number; narrow?: boolean }) {
  const c = calc(d), qr = useQr({ ...b, upi: usePay(b, d).upi }, d, due)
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

export function DocView({ doc: d, print: now }: { doc: Doc; print?: boolean }) {
  const s = useStore(), b = s.business!, due = derive(s).due.get(d.id) ?? 0, k = DOC[d.type], c = calc(d)
  const [size, setSize] = useState<Size>(now ? (kept('galla-slip', 'slip') as Size) : (kept('galla-paper', 'a4') as Size)), [copies, setCopies] = useState(kept('galla-copies', '1')), [open, setOpen] = useState<'' | 'pay' | 'ask' | 'carry' | 'gov'>(''), [why, setWhy] = useState('')
  useEffect(() => { if (now) { const h = setTimeout(() => { history.replaceState(null, '', `#/doc/${d.id}`); print() }, 600); return () => clearTimeout(h) } }, [])
  const made = s.docs.find(x => x.id === d.convertedTo), src = s.docs.find(x => x.id === d.linkedId), after = s.docs.filter(x => x.linkedId === d.id && x.id !== made?.id), pays = s.payments.filter(p => p.docId === d.id), page = size === 'a4' || size === 'a5', sets = page && d.type === 'sale' ? COPIES[copies] ?? [''] : ['']
  const msg = `${b.name}\n${docTitle(d, b)} ${d.number}, ${niceDate(d.date)}\n${d.lines.map(l => `${l.name} × ${qtyText(l.qty)}`).join('\n')}\nTotal: ${money(c.total)}${d.transport ? `\nSent by: ${[d.transport.name, transportText(d.transport)].filter(Boolean).join(', ')}` : ''}${due > 0 && d.type === 'sale' ? `\nBalance due: ${money(due)}${b.upi ? `\nPay by UPI: ${b.upi}` : ''}` : ''}`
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
  return <Page title={d.partyId ? d.partyName : 'Cash customer'} sub={`${k.simple} ${d.number}, ${niceDate(d.date)}`} back={`#/docs/${d.type}`}>
    <style>{`@page{size:${PAPER[size]}${page ? ';@top-left{content:" "}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:11px "DM Sans Variable",sans-serif;color:#566a6e}' : ''}}`}</style>
    <section className="card summary noprint"><span className="bal"><b>{money(c.total)}</b><small>Total</small></span><Badge s={statusOf(s, d, today())} />{live && k.pay && due > 0 && <span className="bal"><b className="out">{money(due)}</b><small>Left to pay</small></span>}
      {d.cancelled && d.reason && <span className="sub">Cancelled: {d.reason}</span>}{made && <a className="btn small" href={`#/doc/${made.id}`}>See {made.number}</a>}{src && <a className="btn small" href={`#/doc/${src.id}`}>Made from {src.number}</a>}{after.map(x => <a key={x.id} className="btn small" href={`#/doc/${x.id}`}>{DOC[x.type].simple} {x.number}</a>)}</section>
    <div className="doc-acts noprint">
      {live && !made && (d.type === 'quote' || d.type === 'proforma' || d.type === 'challan') && <a className="btn primary" href={`#/new/sale?from=${d.id}`}><FilePlus2 />Convert to invoice</a>}
      {live && !made && d.type === 'po' && <a className="btn primary" href={`#/new/purchase?from=${d.id}`}><FilePlus2 />Convert to purchase</a>}
      {live && d.type !== 'purchase' && <button className="btn wa" onClick={() => void shareBill(d, b, due, msg)}><MessageCircle />Send on WhatsApp</button>}
      <button className="btn" onClick={() => print()}><Printer />Print or save PDF</button>
      {live && k.pay && due > 0 && <button className="btn" onClick={() => setOpen('pay')}>{k.pay === 'in' ? <ArrowDownToLine /> : <ArrowUpFromLine />}{k.pay === 'in' ? 'Payment in' : 'Payment out'}</button>}
      <Menu label="More" items={more} /></div>
    <div className="filters noprint"><div className="narrow"><Choice label="Paper size" value={size} options={SIZES} onChange={v => { setSize(v); keep('galla-paper', v); if (v === 'slip' || v === 'mini') keep('galla-slip', v) }} /></div>{page && d.type === 'sale' && <div className="narrow"><Choice label="Copies" value={copies} options={[['1', 'One copy'], ['2', 'Original and duplicate'], ['3', 'Original, duplicate, triplicate']]} onChange={v => { setCopies(v); keep('galla-copies', v) }} /></div>}</div>
    <div className="paper">{sets.map((x, i) => page ? <Sheet key={i} d={d} b={b} due={due} copy={x} small={size === 'a5'} /> : <Slip key={i} d={d} b={b} due={due} narrow={size === 'mini'} />)}</div>
    {pays.length > 0 && <section className="card noprint"><h2>Payments for this</h2><ul className="rows">{pays.map(p => <li key={p.id}><span>{niceDate(p.date)}<small>{p.pts ? `${p.pts} reward points` : p.amount ? p.mode : p.tds ? 'TDS' : 'Discount'}, {p.number}</small></span><b>{money(settles(p))}</b></li>)}</ul></section>}
    {open === 'pay' && k.pay && <PaymentForm dir={k.pay} partyId={d.partyId} docId={d.id} onClose={close} />}
    {open === 'carry' && <TransportForm doc={d} onClose={close} />}{open === 'gov' && <GovModal d={d} onClose={close} />}
    {open === 'ask' && <Modal title={`Cancel ${d.number}?`} onClose={close}><p>{k.pay && 'Stock and balances go back to how they were. '}{pays.length > 0 && (d.partyId ? `The ${money(pays.reduce((a, p) => a + p.amount, 0))} already paid is kept as an advance for ${d.partyName}. ` : 'The payment is removed too, as if you gave the money back. ')}The number stays on record, because GST needs it. You cannot undo this.</p><Field label="Why? (if you want)"><input autoComplete="off" value={why} onChange={e => setWhy(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={close}>No, keep it</button><button className="btn danger" onClick={() => { act(x => cancelDoc(x, d.id, why.trim()), `${d.number} cancelled`); close() }}>Yes, cancel it</button></div></Modal>}
  </Page>
}
