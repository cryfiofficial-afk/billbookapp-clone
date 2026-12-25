import { useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { commit, getState, useStore } from '../store.ts'
import { Badge, Choice, DateField, Empty, Field, Fold, Form, Group, NumInput, Page, Picker, SearchBox, Seg, Stepper, Switch, go, statusWord, toast } from '../ui.tsx'
import { DOC, GST_RATES, unitWord } from '../domain/types.ts'
import type { Business, Doc, DocType, Item, Line, Mode, Party } from '../domain/types.ts'
import { calc, calcBill } from '../domain/calc.ts'
import { derive, nextNumber, saveDoc, statusOf } from '../domain/ledger.ts'
import type { Draft, PayStatus } from '../domain/ledger.ts'
import { STATES, addDays, money, niceDate, qtyText, today } from '../domain/util.ts'
import { PartyForm, StateSelect } from './Parties.tsx'
import { ItemForm } from './Items.tsx'
import { ModeSelect } from './Money.tsx'
import { TransportFields } from './Transport.tsx'

const TABS: Record<'sale' | 'purchase', DocType[]> = { sale: ['sale', 'quote', 'proforma', 'saleReturn'], purchase: ['purchase', 'po', 'purchaseReturn'] }
const SAY: Record<DocType, { make: string; save: string; about: string; pays: [string, string, string] }> = {
  sale: { make: 'New bill', save: 'Save bill', about: 'Bills you gave to customers', pays: ['Paid full', 'Paid some', 'Will pay later'] },
  quote: { make: 'New price quote', save: 'Save price quote', about: 'Tell a customer your price before they buy', pays: ['', '', ''] },
  proforma: { make: 'New proforma bill', save: 'Save proforma bill', about: 'A trial bill, sent before the real one', pays: ['', '', ''] },
  saleReturn: { make: 'Goods returned', save: 'Save return', about: 'Goods that customers gave back', pays: ['Gave all money back', 'Gave some back', 'Reduce what they owe'] },
  purchase: { make: 'New purchase', save: 'Save purchase', about: 'Goods you bought from suppliers', pays: ['Paid full', 'Paid some', 'Pay later'] },
  po: { make: 'New order', save: 'Save order', about: 'Goods you asked a supplier to send', pays: ['', '', ''] },
  purchaseReturn: { make: 'Send goods back', save: 'Save return', about: 'Goods you gave back to a supplier', pays: ['Got all money back', 'Got some back', 'Reduce what we owe'] },
}

export function DocList({ type }: { type: DocType }) {
  const s = useStore(), now = today(), due = derive(s).due, k = DOC[type]
  const [q, setQ] = useState(''), [f, setF] = useState<PayStatus | 'all'>('all'), [n, setN] = useState(50)
  const all = s.docs.filter(d => d.type === type).map(d => ({ d, st: statusOf(s, d, now) }))
  const list = all.filter(({ d, st }) => (f === 'all' || st === f) && `${d.number} ${d.partyName} ${d.partyPhone} ${d.refNo}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.d.date.localeCompare(a.d.date) || b.d.seq - a.d.seq)
  const make = <a className="btn primary" href={`#/new/${type}`}><Plus />{SAY[type].make}</a>, kinds = [...new Set(all.map(x => x.st))]
  return <Page title={k.side === 'sale' ? 'Bills' : 'Purchases'} sub={SAY[type].about} actions={make}>
    <div className="tabs">{TABS[k.side].map(t => <a key={t} href={`#/docs/${t}`} aria-current={t === type ? 'page' : undefined}>{DOC[t].simples}</a>)}</div>
    {all.length > 0 && <SearchBox value={q} onChange={setQ} label="Find by name or number" />}
    {kinds.length > 1 && <div className="chips">{(['all', ...kinds] as const).map(x => <button key={x} aria-pressed={f === x} onClick={() => setF(x)}>{x === 'all' ? 'All' : statusWord(x)}</button>)}</div>}
    <section className="card">{list.length ? <ul className="rows">{list.slice(0, n).map(({ d, st }) => <li key={d.id} className={d.cancelled ? 'off' : ''}><a href={`#/doc/${d.id}`}><span>{d.partyName}<small>{niceDate(d.date)}, {d.number}</small></span><span className="bal"><b>{money(calc(d).total)}</b><Badge s={st} />{st === 'Part paid' && <small>{money(due.get(d.id) ?? 0)} left</small>}</span></a></li>)}</ul>
      : all.length ? <Empty title="Nothing found" text="Try another name, or press All." /> : <Empty title="Nothing here yet" text={`${SAY[type].about} will show here.`}>{make}</Empty>}
      {list.length > n && <button className="btn" onClick={() => setN(n + 100)}>Show more</button>}</section>
  </Page>
}

export const lineFor = (i: Item, type: DocType, b: Business): Line => {
  const buy = DOC[type].side === 'purchase'
  return { itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, qty: 1, rate: buy ? i.purchasePrice : i.salePrice, inclusive: buy ? b.reg !== 'regular' : i.inclusive, disc: 0, gst: i.gst, cost: i.purchasePrice }
}
export const blank = (type: DocType, b: Business): Draft => ({
  type, date: today(), dueDate: type === 'sale' || type === 'purchase' ? addDays(today(), b.dueDays) : '', partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '',
  stateCode: b.state, interstate: false, taxed: DOC[type].side === 'purchase' || b.reg === 'regular', lines: [], disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '',
})
export const withParty = (p: Party, b: Business) => ({ partyId: p.id, partyName: p.name, partyPhone: p.phone, partyGstin: p.gstin, partyAddress: p.address, stateCode: p.state, interstate: p.state !== b.state })

export function DocForm({ type, edit, from = '', party = '' }: { type: DocType; edit?: Doc; from?: string; party?: string }) {
  const s = useStore(), b = s.business!, k = DOC[type], say = SAY[type], buy = k.side === 'purchase', isReturn = type === 'saleReturn' || type === 'purchaseReturn'
  const [d, set] = useState<Draft>(() => {
    if (edit) return edit
    const src = s.docs.find(x => x.id === from), p = s.parties.find(x => x.id === party), base = blank(type, b)
    if (src) return { ...base, partyId: src.partyId, partyName: src.partyName, partyPhone: src.partyPhone, partyGstin: src.partyGstin, partyAddress: src.partyAddress, stateCode: src.stateCode, interstate: src.interstate, taxed: src.taxed, lines: src.lines, disc: src.disc, linkedId: src.id, ...(isReturn ? {} : { transport: src.transport }) }
    return p ? { ...base, ...withParty(p, b) } : base
  })
  // Nothing is chosen at first for a new bill, so credit is never given by accident.
  const [how, setHow] = useState<'full' | 'part' | 'later' | ''>(edit ? 'later' : ''), [paid, setPaid] = useState(0), [mode, setMode] = useState<Mode>('Cash'), [more, setMore] = useState(-1)
  const [newParty, setNewParty] = useState<string | null>(null), [newItem, setNewItem] = useState<string | null>(null)
  const up = (x: Partial<Draft>) => set(o => ({ ...o, ...x }))
  const line = (i: number, x: Partial<Line>) => up({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) })
  const c = calcBill(d), st = derive(s).stock
  const already = edit ? s.payments.filter(p => p.docId === edit.id).reduce((a, p) => a + p.amount, 0) : 0
  const walkIn = !d.partyId && !buy, left = Math.max(0, c.total - already), ask = !!k.pay && !walkIn && left > 0
  const pay = !k.pay ? 0 : walkIn || how === 'full' ? left : how === 'part' ? paid : 0
  const pick = (p?: Party) => p ? up(withParty(p, b)) : up({ partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: b.state, interstate: false })
  const addItem = (i: Item) => set(o => { const at = o.lines.findIndex(l => l.itemId === i.id); return { ...o, lines: at >= 0 ? o.lines.map((l, j) => (j === at ? { ...l, qty: l.qty + 1 } : l)) : [...o.lines, lineFor(i, type, b)] } })
  const save = () => {
    if (buy && !d.partyId) return toast('Choose the supplier first.', true)
    if (!d.lines.length) return toast('Add at least one item.', true)
    if (ask && !how) return toast('Choose an answer in step 3, Payment.', true)
    if (ask && how === 'part' && !paid) return toast('Enter how much was paid.', true)
    try { const r = saveDoc(getState(), d, { amount: pay, mode }); commit(r.state); toast(`Saved. Number ${r.doc.number}`); go(`/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) }
  }
  const locked = !!d.linkedId || already > 0
  const people = s.parties.filter(p => p.kind !== 'transporter').sort((x, y) => Number(y.kind === (buy ? 'supplier' : 'customer')) - Number(x.kind === (buy ? 'supplier' : 'customer')) || x.name.localeCompare(y.name))
  return <Page title={edit ? `Change ${k.simple.toLowerCase()}` : say.make} sub={edit?.number ?? `Number ${nextNumber(s, type, d.date || today()).number}`} back={edit ? `#/doc/${edit.id}` : `#/docs/${type}`}>
    <Form className="bill" onSave={save}>
      <section className="card"><h2 className="stepno"><i>1</i>{buy ? 'Which supplier?' : 'Which customer?'}</h2>
        <div className="grid">
          <div className="wide">
            {(d.partyId || !buy) && <div className="chosen"><span>{d.partyId ? d.partyName : 'Cash customer'}<small>{d.partyId ? [d.partyPhone, d.partyGstin, STATES[d.stateCode]].filter(Boolean).join(', ') : 'No name needed. They pay the full amount now.'}</small></span>{d.partyId && !locked && <button type="button" className="btn small" onClick={() => pick()}>Change</button>}</div>}
            {!d.partyId && !locked && <>{!buy && <p className="or-line">or choose a name, if they will pay later or need a GST bill</p>}<Picker placeholder={buy ? 'Find supplier' : 'Find customer'} createLabel={buy ? 'Add new supplier' : 'Add new customer'} options={people.map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={id => pick(s.parties.find(p => p.id === id))} onCreate={setNewParty} /></>}
          </div>
          <Group label="Date"><DateField label="Date" value={d.date} onChange={v => up({ date: v, ...(d.dueDate ? { dueDate: addDays(v, b.dueDays) } : {}) })} /></Group>
          {buy && <Field label="Number on supplier’s bill"><input value={d.refNo} autoComplete="off" onChange={e => up({ refNo: e.target.value })} /></Field>}
        </div>
        {d.taxed && d.interstate && <p className="note">{STATES[d.stateCode]} is outside your state, so this uses IGST.</p>}
      </section>

      <section className="card"><h2 className="stepno"><i>2</i>{isReturn ? 'Which items came back?' : 'Which items?'}</h2>
        {isReturn && d.linkedId && <p className="sub">Set how many are returned. Remove the items that are not.</p>}
        {!!d.lines.length && <div className="lines">
          {d.lines.map((l, i) => { const have = st.get(l.itemId), short = k.stock < 0 && !edit && s.items.find(x => x.id === l.itemId)?.kind === 'product' && have !== undefined && l.qty > have
            return <div className="line" key={i}>
              <div className="lname">{l.itemId ? <b>{l.name}</b> : <input aria-label="Name of this charge" placeholder="Like packing or freight" value={l.name} onChange={e => line(i, { name: e.target.value })} />}{short && <small className="err">You have only {qtyText(have)} {unitWord(l.unit)} in stock</small>}</div>
              <Group label={l.itemId ? `How many (${unitWord(l.unit)})` : 'How many'}><Stepper name={l.name} value={l.qty} onChange={v => line(i, { qty: v })} /></Group>
              <Field label="Price of one"><NumInput aria-label={`Price of ${l.name}`} moneyValue value={l.rate} onChange={v => line(i, { rate: v })} /></Field>
              <div className="lamt"><b>{money(c.lines[i].total)}</b>{d.taxed && <small>{l.gst ? `with ${l.gst}% GST` : 'no GST'}{l.disc > 0 && `, ${l.disc}% off`}</small>}</div>
              <div className="lbtns"><button type="button" className="mini" aria-expanded={more === i} aria-label={`${d.taxed ? 'GST, discount' : 'Discount'} for ${l.name || 'this charge'}`} onClick={() => setMore(more === i ? -1 : i)}>{d.taxed ? 'GST, discount' : 'Discount'}<ChevronDown aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Remove ${l.name || 'this charge'}`} onClick={() => { setMore(-1); up({ lines: d.lines.filter((_, j) => j !== i) }) }}><Trash2 /></button></div>
              {more === i && <div className="lmore grid"><Field label="Discount %"><NumInput aria-label={`Discount on ${l.name}`} value={l.disc} onChange={v => line(i, { disc: v })} /></Field>
                {d.taxed && <><Group label="GST rate"><Choice label={`GST on ${l.name || 'this charge'}`} value={String(l.gst)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST (0%)'])} onChange={v => line(i, { gst: Number(v) })} /></Group>
                  <Group label="The price you typed is" wide><Seg label="The price you typed is" value={l.inclusive ? 'in' : 'ex'} options={[['in', 'With GST'], ['ex', 'Without GST']]} onChange={v => line(i, { inclusive: v === 'in' })} /></Group></>}</div>}
            </div> })}</div>}
        {!(isReturn && d.linkedId) && <div className="add-line"><Picker placeholder="Find or scan an item" createLabel="Add new item" options={s.items.filter(i => !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: `${money(buy ? i.purchasePrice : i.salePrice)}${i.kind === 'product' ? `, ${qtyText(st.get(i.id) ?? 0)} ${unitWord(i.unit)} in stock` : ''}` }))} onPick={id => addItem(s.items.find(i => i.id === id)!)} onCreate={setNewItem} />
          <button type="button" className="btn" onClick={() => up({ lines: [...d.lines, { itemId: '', name: '', hsn: '', unit: 'OTH', qty: 1, rate: 0, inclusive: false, disc: 0, gst: d.taxed ? 18 : 0, cost: 0 }] })}><Plus />Packing or freight charge</button></div>}
      </section>

      {k.pay && c.total > 0 && <section className="card"><h2 className="stepno"><i>3</i>Payment</h2>
        {already > 0 && <p className="sub">{money(already)} is already recorded on this. {money(left)} is left.</p>}
        {ask && <Seg label="How much is paid?" value={how} options={[['full', say.pays[0]], ['part', say.pays[1]], ['later', already ? 'Nothing more now' : say.pays[2]]]} onChange={setHow} />}
        {walkIn && <p className="sub">Take {money(left)} now.</p>}
        <div className="grid">
          {ask && how === 'part' && <Field label="How much?"><NumInput moneyValue aria-label="How much was paid" value={paid} onChange={setPaid} /></Field>}
          {left > 0 && (walkIn || how === 'full' || how === 'part') && <Group label="Paid by" wide><ModeSelect value={mode} onChange={setMode} /></Group>}
          {ask && !isReturn && (how === 'part' || how === 'later') && <Group label={buy ? 'You will pay the rest by' : 'They will pay the rest by'}><DateField label="Pay by" none="No fixed date" value={d.dueDate} onChange={v => up({ dueDate: v })} /></Group>}
        </div></section>}

      {(k.pay || type === 'proforma') && <Fold title="Transport" about={d.transport?.name || 'Transporter, LR number and vehicle'} open={!!d.transport}><TransportFields value={d.transport} onChange={transport => up({ transport })} /></Fold>}

      <Fold title={k.pay ? 'Discount, notes and more' : 'Discount and notes'} about="Only if you need it"><div className="grid">
        <Field label="Discount on the whole bill (%)"><NumInput value={d.disc} onChange={v => up({ disc: v })} /></Field>
        {!buy && d.taxed && <Group label="State where goods go" hint={d.interstate ? 'Outside your state: IGST' : 'Same state: CGST and SGST'}><StateSelect label="State where goods go" value={d.stateCode} disabled={isReturn && !!d.linkedId} onChange={v => up({ stateCode: v, interstate: v !== b.state })} /></Group>}
        <Field label="Note to print" wide><textarea rows={2} value={d.notes} onChange={e => up({ notes: e.target.value })} /></Field>
        <div className="wide"><Switch on={d.roundOff} onChange={v => up({ roundOff: v })}>Round the total to full rupees</Switch></div>
      </div></Fold>

      <div className="savebar"><div className="sums">{c.discount > 0 && <small>Discount {money(c.discount)}</small>}{c.tax > 0 && <small>{d.interstate ? 'IGST' : 'GST'} {money(c.tax)} included</small>}<span>Total</span><b>{money(c.total)}</b>{ask && pay > 0 && left - pay > 0 && <small className="err">{money(left - pay)} left to pay</small>}</div>
        <button className="btn primary big">{say.save}</button></div>
    </Form>
    {newParty !== null && <PartyForm kind={buy ? 'supplier' : 'customer'} name={newParty} onClose={() => setNewParty(null)} onSaved={id => pick(getState().parties.find(p => p.id === id))} />}
    {newItem !== null && <ItemForm name={newItem} onClose={() => setNewItem(null)} onSaved={addItem} />}
  </Page>
}
