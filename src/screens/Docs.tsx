import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { commit, getState, useStore } from '../store.ts'
import { Badge, Empty, Field, NumInput, Page, Picker, SearchBox, go, toast } from '../ui.tsx'
import { DOC, GST_RATES } from '../domain/types.ts'
import type { Business, Doc, DocType, Item, Line, Mode, Party } from '../domain/types.ts'
import { calc, calcBill } from '../domain/calc.ts'
import { derive, nextNumber, saveDoc, statusOf } from '../domain/ledger.ts'
import type { Draft } from '../domain/ledger.ts'
import { STATES, addDays, money, niceDate, qtyText, today } from '../domain/util.ts'
import { PartyForm, StateSelect } from './Parties.tsx'
import { ItemForm } from './Items.tsx'
import { ModeSelect } from './Money.tsx'

const TABS: Record<'sale' | 'purchase', DocType[]> = { sale: ['sale', 'quote', 'proforma', 'saleReturn'], purchase: ['purchase', 'po', 'purchaseReturn'] }

export function DocList({ type }: { type: DocType }) {
  const s = useStore(), now = today(), due = derive(s).due, k = DOC[type]
  const [q, setQ] = useState(''), [f, setF] = useState(''), [n, setN] = useState(50)
  const all = s.docs.filter(d => d.type === type).map(d => ({ d, st: statusOf(s, d, now) }))
  const list = all.filter(({ d, st }) => (!f || st === f) && `${d.number} ${d.partyName} ${d.partyPhone} ${d.refNo}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.d.date.localeCompare(a.d.date) || b.d.seq - a.d.seq)
  const make = <a className="btn primary" href={`#/new/${type}`}><Plus />New {k.label.toLowerCase()}</a>
  return <Page title={k.side === 'sale' ? 'Sales' : 'Purchases'} actions={make}>
    <div className="tabs">{TABS[k.side].map(t => <a key={t} href={`#/docs/${t}`} aria-current={t === type ? 'page' : undefined}>{DOC[t].plural}</a>)}</div>
    <div className="filters"><SearchBox value={q} onChange={setQ} label="Search number or party" />
      <select aria-label="Status" value={f} onChange={e => setF(e.target.value)}><option value="">All statuses</option>{[...new Set(all.map(x => x.st))].map(x => <option key={x}>{x}</option>)}</select></div>
    <section className="card">{list.length ? <ul className="rows">{list.slice(0, n).map(({ d, st }) => <li key={d.id} className={d.cancelled ? 'off' : ''}><a href={`#/doc/${d.id}`}><span>{d.partyName}<small>{d.number}, {niceDate(d.date)}</small></span><Badge s={st} /><span className="bal"><b>{money(calc(d).total)}</b>{st !== 'Paid' && (due.get(d.id) ?? 0) > 0 && <small>{money(due.get(d.id)!)} due</small>}</span></a></li>)}</ul>
      : all.length ? <Empty title="No matches" text="Try another name, number or status." /> : <Empty title={`No ${k.plural.toLowerCase()} yet`} text="They will be listed here once you make one.">{make}</Empty>}
      {list.length > n && <button className="btn" onClick={() => setN(n + 100)}>Show more</button>}</section>
  </Page>
}

export const lineFor = (i: Item, type: DocType, b: Business): Line => {
  const buy = DOC[type].side === 'purchase'
  return { itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, qty: 1, rate: buy ? i.purchasePrice : i.salePrice, inclusive: buy ? b.reg !== 'regular' : i.inclusive, disc: 0, gst: i.gst, cost: i.purchasePrice }
}
export const blank = (type: DocType, b: Business): Draft => ({
  type, date: today(), dueDate: type === 'sale' || type === 'purchase' ? addDays(today(), b.dueDays) : '', partyId: '', partyName: 'Walk-in customer', partyPhone: '', partyGstin: '', partyAddress: '',
  stateCode: b.state, interstate: false, taxed: DOC[type].side === 'purchase' || b.reg === 'regular', lines: [], disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '',
})
export const withParty = (p: Party, b: Business) => ({ partyId: p.id, partyName: p.name, partyPhone: p.phone, partyGstin: p.gstin, partyAddress: p.address, stateCode: p.state, interstate: p.state !== b.state })

export function DocForm({ type, edit, from = '', party = '' }: { type: DocType; edit?: Doc; from?: string; party?: string }) {
  const s = useStore(), b = s.business!, k = DOC[type], buy = k.side === 'purchase', isReturn = type === 'saleReturn' || type === 'purchaseReturn'
  const [d, set] = useState<Draft>(() => {
    if (edit) return edit
    const src = s.docs.find(x => x.id === from), p = s.parties.find(x => x.id === party), base = blank(type, b)
    if (src) return { ...base, partyId: src.partyId, partyName: src.partyName, partyPhone: src.partyPhone, partyGstin: src.partyGstin, partyAddress: src.partyAddress, stateCode: src.stateCode, interstate: src.interstate, taxed: src.taxed, lines: src.lines, disc: src.disc, linkedId: src.id }
    return p ? { ...base, ...withParty(p, b) } : base
  })
  const [paid, setPaid] = useState(0), [full, setFull] = useState(false), [mode, setMode] = useState<Mode>('Cash')
  const [newParty, setNewParty] = useState<string | null>(null), [newItem, setNewItem] = useState<string | null>(null)
  const up = (x: Partial<Draft>) => set(o => ({ ...o, ...x }))
  const line = (i: number, x: Partial<Line>) => up({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) })
  const c = calcBill(d), st = derive(s).stock
  const already = edit ? s.payments.filter(p => p.docId === edit.id).reduce((a, p) => a + p.amount, 0) : 0
  const walkIn = !d.partyId && !buy, left = Math.max(0, c.total - already)
  const pay = !k.pay ? 0 : walkIn || full ? left : paid
  const pick = (p?: Party) => p ? up(withParty(p, b)) : up({ partyId: '', partyName: 'Walk-in customer', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: b.state, interstate: false })
  const addItem = (i: Item) => set(o => { const at = o.lines.findIndex(l => l.itemId === i.id); return { ...o, lines: at >= 0 ? o.lines.map((l, j) => (j === at ? { ...l, qty: l.qty + 1 } : l)) : [...o.lines, lineFor(i, type, b)] } })
  const save = () => {
    try { const r = saveDoc(getState(), d, { amount: pay, mode }); commit(r.state); toast(`${r.doc.number} saved`); go(`/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) }
  }
  const chosen = !!d.partyId || !buy
  return <Page title={edit ? `Edit ${edit.number}` : `New ${k.label.toLowerCase()}`} back={edit ? `#/doc/${edit.id}` : `#/docs/${type}`} actions={<button className="btn primary" onClick={save}>Save</button>}>
    <form className="bill" onSubmit={e => { e.preventDefault(); save() }}>
      <section className="card grid four">
        <Field label={buy ? 'Supplier' : 'Customer'} wide>
          {chosen && <div className="chosen"><span>{d.partyName}<small>{d.partyId ? [d.partyPhone, d.partyGstin, STATES[d.stateCode]].filter(Boolean).join(', ') : 'Paid in full now. Pick a customer to give credit.'}</small></span>{d.partyId && !already && !d.linkedId && <button type="button" className="btn small" onClick={() => pick()}>Change</button>}</div>}
          {!d.partyId && !d.linkedId && !already && <Picker placeholder={buy ? 'Search suppliers' : 'Search customers'} createLabel={buy ? 'Add new supplier' : 'Add new customer'} options={s.parties.slice().sort((x, y) => Number(y.kind === (buy ? 'supplier' : 'customer')) - Number(x.kind === (buy ? 'supplier' : 'customer')) || x.name.localeCompare(y.name)).map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={id => pick(s.parties.find(p => p.id === id))} onCreate={setNewParty} />}
        </Field>
        <Field label="Number"><output>{edit?.number ?? nextNumber(s, type, d.date || today()).number}</output></Field>
        <Field label="Date"><input type="date" required value={d.date} onChange={e => up({ date: e.target.value, ...(d.dueDate && e.target.value ? { dueDate: addDays(e.target.value, b.dueDays) } : {}) })} /></Field>
        {(type === 'sale' || type === 'purchase') && !walkIn && <Field label="Due date"><input type="date" value={d.dueDate} onChange={e => up({ dueDate: e.target.value })} /></Field>}
        {buy && <Field label="Supplier’s bill number"><input value={d.refNo} onChange={e => up({ refNo: e.target.value })} /></Field>}
        {!buy && d.taxed && <Field label="Place of supply" hint={d.interstate ? 'Other state: IGST applies' : 'Same state: CGST and SGST apply'}><StateSelect value={d.stateCode} disabled={isReturn && !!d.linkedId} onChange={v => up({ stateCode: v, interstate: v !== b.state })} /></Field>}
      </section>

      <section className="card"><h2>Items</h2>
        {!!d.lines.length && <div className="lines"><div className="line lhead" aria-hidden><span>Item</span><span>Quantity</span><span>Price (₹)</span><span>Disc. %</span>{d.taxed && <span>GST</span>}<span className="r">Amount</span><span /></div>
          {d.lines.map((l, i) => { const have = st.get(l.itemId), short = k.stock < 0 && !edit && s.items.find(x => x.id === l.itemId)?.kind === 'product' && have !== undefined && l.qty > have
            return <div className={d.taxed ? 'line' : 'line untaxed'} key={i}>
              <div className="lname">{l.itemId ? <b>{l.name}</b> : <input aria-label="Item name" placeholder="Describe this line" value={l.name} onChange={e => line(i, { name: e.target.value })} />}<small className={short ? 'err' : ''}>{short ? `Only ${qtyText(have)} ${l.unit} in stock` : l.hsn && `HSN ${l.hsn}`}</small></div>
              <label><span>Quantity</span><NumInput aria-label={`Quantity of ${l.name}`} value={l.qty} onChange={v => line(i, { qty: v })} /></label>
              <label><span>Price (₹)</span><NumInput aria-label={`Price of ${l.name}`} moneyValue value={l.rate} onChange={v => line(i, { rate: v })} />{d.taxed && l.gst > 0 && <button type="button" className="mini" onClick={() => line(i, { inclusive: !l.inclusive })} title="Switch between price with GST and price before GST">{l.inclusive ? 'with GST' : 'before GST'}</button>}</label>
              <label><span>Disc. %</span><NumInput aria-label={`Discount on ${l.name}`} value={l.disc} onChange={v => line(i, { disc: v })} /></label>
              {d.taxed && <label><span>GST</span><select aria-label={`GST on ${l.name}`} value={l.gst} onChange={e => line(i, { gst: Number(e.target.value) })}>{GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}</select></label>}
              <b className="r lamt">{money(c.lines[i].total)}</b>
              <button type="button" className="icon-btn" aria-label={`Remove ${l.name || 'line'}`} onClick={() => up({ lines: d.lines.filter((_, j) => j !== i) })}><Trash2 /></button>
            </div> })}</div>}
        {!(isReturn && d.linkedId) && <div className="add-line"><Picker placeholder="Search or scan an item" createLabel="Add new item" options={s.items.filter(i => !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: `${money(buy ? i.purchasePrice : i.salePrice)}${i.kind === 'product' ? `, ${qtyText(st.get(i.id) ?? 0)} ${i.unit} in stock` : ''}` }))} onPick={id => addItem(s.items.find(i => i.id === id)!)} onCreate={setNewItem} />
          <button type="button" className="btn" onClick={() => up({ lines: [...d.lines, { itemId: '', name: '', hsn: '', unit: 'OTH', qty: 1, rate: 0, inclusive: false, disc: 0, gst: d.taxed ? 18 : 0, cost: 0 }] })}>Add a charge</button></div>}
      </section>

      <div className="split">
        <section className="card"><Field label="Notes on this document"><textarea rows={3} value={d.notes} onChange={e => up({ notes: e.target.value })} /></Field></section>
        <section className="card sums">
          <div><span>Subtotal</span><b>{money(c.gross)}</b></div>
          <div><label htmlFor="bd">Bill discount %</label><NumInput id="bd" value={d.disc} onChange={v => up({ disc: v })} /></div>
          {c.discount > 0 && <div><span>Total discount</span><b>{money(-c.discount)}</b></div>}
          {d.interstate ? c.igst > 0 && <div><span>IGST</span><b>{money(c.igst)}</b></div> : c.tax > 0 && <><div><span>CGST</span><b>{money(c.cgst)}</b></div><div><span>SGST</span><b>{money(c.sgst)}</b></div></>}
          <div><label><input type="checkbox" checked={d.roundOff} onChange={e => up({ roundOff: e.target.checked })} /> Round to nearest rupee</label><b>{money(c.roundOff)}</b></div>
          <div className="grand"><span>Total</span><b>{money(c.total)}</b></div>
          {k.pay && <>{already > 0 && <div><span>Already {k.pay === 'in' ? 'received' : 'paid'}</span><b>{money(already)}</b></div>}
            {!walkIn && left > 0 && <div><label><input type="checkbox" checked={full} onChange={e => setFull(e.target.checked)} /> {isReturn ? 'Refunded in full' : k.pay === 'in' ? 'Received in full' : 'Paid in full'}</label>{!full && <NumInput moneyValue aria-label={k.pay === 'in' ? 'Amount received (₹)' : 'Amount paid (₹)'} value={paid} onChange={setPaid} />}</div>}
            {(pay > 0 || walkIn) && <div><span>Paid by</span><ModeSelect value={mode} onChange={setMode} /></div>}
            {!isReturn && <div><span>Balance due</span><b className={left - pay > 0 ? 'out' : ''}>{money(left - pay)}</b></div>}</>}
          <button className="btn primary big">Save {k.label.toLowerCase()}</button>
        </section>
      </div>
    </form>
    {newParty !== null && <PartyForm kind={buy ? 'supplier' : 'customer'} name={newParty} onClose={() => setNewParty(null)} onSaved={id => pick(getState().parties.find(p => p.id === id))} />}
    {newItem !== null && <ItemForm name={newItem} onClose={() => setNewItem(null)} onSaved={addItem} />}
  </Page>
}
