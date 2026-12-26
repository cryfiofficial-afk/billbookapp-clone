import { useState } from 'react'
import { ChevronDown, Plus, Printer, Square, SquareCheckBig, Trash2 } from 'lucide-react'
import { commit, getState, useStore } from '../store.ts'
import { Badge, Choice, DateField, Empty, Field, Fold, Form, Grid, Group, NumInput, Page, Picker, SearchBox, Seg, Stepper, Switch, go, toast } from '../ui.tsx'
import { DOC, GST_RATES, optOf, settles, stockQty, unitWord } from '../domain/types.ts'
import type { Business, Doc, DocType, Item, Line, Mode, Party } from '../domain/types.ts'
import { calc, calcBill } from '../domain/calc.ts'
import { derive, lastPrices, nextNumber, placeKey, priceFor, saveDoc, statusOf } from '../domain/ledger.ts'
import type { Draft } from '../domain/ledger.ts'
import { STATES, addDays, money, niceDate, qtyText, today } from '../domain/util.ts'
import { PartyForm, StateSelect } from './Parties.tsx'
import { ItemForm } from './Items.tsx'
import { PayWith } from './Money.tsx'
import { TransportFields } from './Transport.tsx'
import { RangePick, allTime } from './Reports.tsx'
import { Sheet } from './DocView.tsx'

const SAY: Record<DocType, { about: string; pays: [string, string, string] }> = {
  sale: { about: 'Bills you gave to customers', pays: ['Paid full', 'Paid some', 'Will pay later'] },
  quote: { about: 'Tell a customer your price before they buy', pays: ['', '', ''] },
  proforma: { about: 'Sent before the real invoice', pays: ['', '', ''] },
  challan: { about: 'Goes with the goods, before the invoice. Stock changes when you make the invoice', pays: ['', '', ''] },
  saleReturn: { about: 'Goods that customers gave back', pays: ['Gave all money back', 'Gave some back', 'Reduce what they owe'] },
  creditNote: { about: 'Reduces what a customer owes, without goods coming back', pays: ['Gave all money back', 'Gave some back', 'Reduce what they owe'] },
  purchase: { about: 'Goods you bought from suppliers', pays: ['Paid full', 'Paid some', 'Pay later'] },
  po: { about: 'Goods you asked a supplier to send', pays: ['', '', ''] },
  purchaseReturn: { about: 'Goods you gave back to a supplier', pays: ['Got all money back', 'Got some back', 'Reduce what we owe'] },
  debitNote: { about: 'Reduces what you owe a supplier, without goods going back', pays: ['Got all money back', 'Got some back', 'Reduce what we owe'] },
}

type Paid = 'all' | 'paid' | 'unpaid' | 'cancelled'
export function DocList({ type }: { type: DocType }) {
  const s = useStore(), now = today(), due = derive(s).due, k = DOC[type], bill = type === 'sale' || type === 'purchase'
  const [q, setQ] = useState(''), [f, setF] = useState<Paid>('all'), [range, setRange] = useState(allTime), [sel, setSel] = useState<string[] | null>(null)
  const all = s.docs.filter(d => d.type === type), inTime = all.filter(d => d.date >= range.from && d.date <= range.to && `${d.number} ${d.partyName} ${d.partyPhone} ${d.refNo} ${d.poNo ?? ''} ${d.lines.map(l => l.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
  const left = (d: Doc) => due.get(d.id) ?? 0, live = inTime.filter(d => !d.cancelled), total = live.reduce((a, d) => a + calc(d).total, 0), unpaid = live.reduce((a, d) => a + left(d), 0)
  const list = inTime.filter(d => f === 'all' || (f === 'cancelled' ? d.cancelled : !d.cancelled && (f === 'paid') === (left(d) <= 0))).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
  const make = <a className="btn primary" href={`#/new/${type}`}><Plus />Create {k.simple.toLowerCase()}</a>, card = (v: Paid, l: string, n: number, c = '') => <button type="button" aria-pressed={f === v} onClick={() => setF(f === v ? 'all' : v)}><span>{l}</span><b className={c}>{money(n)}</b></button>
  const tick = (id: string) => setSel(x => x!.includes(id) ? x!.filter(y => y !== id) : [...x!, id])
  return <Page title={k.simples} sub={SAY[type].about} actions={<>{list.length > 0 && k.side === 'sale' && <button className="btn" onClick={() => setSel(sel ? null : [])}><Printer />{sel ? 'Stop choosing' : 'Print many'}</button>}{make}</>}>
    {sel && <style>{'@page{size:A4;margin:10mm;@top-left{content:" "}@bottom-left{content:" "}}'}</style>}
    {all.length > 0 && <>{bill && <section className="figures">{card('all', type === 'sale' ? 'Total sales' : 'Total purchases', total)}{card('paid', 'Paid', total - unpaid, 'in')}{card('unpaid', 'Unpaid', unpaid, 'out')}</section>}
      <div className="filters"><SearchBox value={q} onChange={setQ} label="Find by party, number or item" /><RangePick value={range} onChange={setRange} all />{all.some(d => d.cancelled) && <div className="chips"><button aria-pressed={f === 'cancelled'} onClick={() => setF(f === 'cancelled' ? 'all' : 'cancelled')}>Cancelled</button></div>}</div></>}
    {sel && <div className="note picked"><span>{sel.length} chosen</span><button className="btn small" onClick={() => setSel(list.map(d => d.id))}>Choose all {list.length}</button><button className="btn small primary" disabled={!sel.length} onClick={() => print()}>Print or save PDF</button></div>}
    <section className="card noprint">{list.length ? <Grid heads={[{ h: k.side === 'sale' ? 'Customer' : 'Supplier' }, { h: 'Date', wide: true }, { h: 'Number', wide: true }, ...(bill ? [{ h: 'Due by', wide: true }] : []), { h: 'Amount', r: true }, { h: 'Status', r: true }]} rows={list.map(d => ({ id: d.id, ...(sel ? { run: () => tick(d.id) } : { href: `#/doc/${d.id}` }), off: d.cancelled && !sel, cells: [<>{sel && (sel.includes(d.id) ? <SquareCheckBig className="tick" aria-label="Chosen" /> : <Square className="tick" aria-label="Not chosen" />)}{d.partyName}<small className="thin">{niceDate(d.date)}, {d.number}</small></>, niceDate(d.date), d.number, ...(bill ? [left(d) > 0 && !d.cancelled ? niceDate(d.dueDate) : ''] : []), <>{money(calc(d).total)}{left(d) > 0 && left(d) < calc(d).total && !d.cancelled && <small>{money(left(d))} left</small>}</>, <Badge key="s" s={statusOf(s, d, now)} />] }))} />
      : all.length ? <Empty title="Nothing found" text="Try another name, or choose other dates." /> : <Empty title="Nothing here yet" text={`${SAY[type].about}.`}>{make}</Empty>}</section>
    {sel && <div className="many">{s.docs.filter(d => sel.includes(d.id)).map(d => <Sheet key={d.id} d={d} b={s.business!} due={left(d)} />)}</div>}
  </Page>
}

export const lineFor = (i: Item, type: DocType, b: Business, partyId = ''): Line => {
  const buy = DOC[type].side === 'purchase'
  return { itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, qty: 1, rate: buy ? i.purchasePrice : priceFor(i, partyId, 1), inclusive: buy ? b.reg !== 'regular' : i.inclusive, disc: buy ? 0 : i.disc ?? 0, gst: i.gst, cost: i.purchasePrice, ...(i.mrp ? { mrp: i.mrp } : {}), ...(i.about && !buy ? { about: i.about } : {}) }
}
/** Changes the quantity, and the price with it if the price was the automatic one. */
export const withQty = (l: Line, qty: number, i: Item | undefined, partyId: string): Line => {
  const per = l.per || 1, auto = (q: number) => (i ? Math.round(priceFor(i, partyId, q * per) * per) : -1)
  return { ...l, qty, ...(i && l.rate === auto(l.qty) ? { rate: auto(qty) } : {}) }
}
export const blank = (type: DocType, b: Business): Draft => ({
  type, date: today(), dueDate: type === 'sale' || type === 'purchase' ? addDays(today(), b.dueDays) : '', partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '',
  stateCode: b.state, interstate: false, taxed: DOC[type].side === 'purchase' || b.reg === 'regular', lines: [], disc: 0, roundOff: true, notes: '', refNo: '', linkedId: '',
})
export const withParty = (p: Party, b: Business) => ({ partyId: p.id, partyName: p.name, partyPhone: p.phone, partyGstin: p.gstin, partyAddress: p.address, stateCode: p.state, interstate: p.state !== b.state })
const charge = (gst: number, name = ''): Line => ({ itemId: '', name, hsn: '', unit: 'OTH', qty: 1, rate: 0, inclusive: false, disc: 0, gst, cost: 0 })

/** Hands lines from another screen (an online order) to the next new bill. */
let waiting: Pick<Draft, 'lines' | 'notes' | 'partyId'> | null = null
export const startFrom = (x: typeof waiting) => { waiting = x }

export function DocForm({ type, edit, from = '', party = '' }: { type: DocType; edit?: Doc; from?: string; party?: string }) {
  const s = useStore(), b = s.business!, k = DOC[type], say = SAY[type], buy = k.side === 'purchase', isReturn = type === 'saleReturn' || type === 'purchaseReturn', isNote = type === 'creditNote' || type === 'debitNote', o = optOf(b)
  const [d, set] = useState<Draft>(() => {
    if (edit) return edit
    const src = s.docs.find(x => x.id === from), p = s.parties.find(x => x.id === party), base = blank(type, b)
    if (from === 'order' && waiting) { const w = waiting, q = s.parties.find(x => x.id === w.partyId); return { ...base, ...(q ? withParty(q, b) : {}), lines: w.lines, notes: w.notes } }
    const terms = s.parties.find(x => x.id === src?.partyId)?.creditDays
    if (src) return { ...base, ...(base.dueDate && terms ? { dueDate: addDays(base.date, terms) } : {}), partyId: src.partyId, partyName: src.partyName, partyPhone: src.partyPhone, partyGstin: src.partyGstin, partyAddress: src.partyAddress, stateCode: src.stateCode, interstate: src.interstate, taxed: src.taxed, lines: isNote ? [charge(src.lines[0]?.gst ?? 0, 'Price difference')].map(l => ({ ...l, hsn: src.lines[0]?.hsn ?? '' })) : src.lines, disc: isNote ? 0 : src.disc, linkedId: src.type === type ? '' : src.id, ...(isReturn || isNote ? { godown: src.godown } : { transport: src.transport, shipTo: src.shipTo, poNo: src.poNo, fields: src.fields, notes: src.notes, godown: src.godown }) }
    return p ? { ...base, ...withParty(p, b), ...(base.dueDate && p.creditDays ? { dueDate: addDays(base.date, p.creditDays) } : {}) } : base
  })
  // Nothing is chosen at first for a new bill, so credit is never given by accident.
  const [how, setHow] = useState<'full' | 'part' | 'later' | ''>(edit ? 'later' : ''), [paid, setPaid] = useState(0), [way, setWay] = useState<{ mode: Mode; acc: string }>({ mode: 'Cash', acc: '' }), [pts, setPts] = useState(0), [offBy, setOffBy] = useState<'pc' | 'rs'>('pc'), [more, setMore] = useState(-1)
  const [newParty, setNewParty] = useState<string | null>(null), [newItem, setNewItem] = useState<string | null>(null)
  const up = (x: Partial<Draft>) => set(o => ({ ...o, ...x }))
  const line = (i: number, x: Partial<Line>) => up({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...x } : l)) })
  const c = calcBill(d), der = derive(s), st = der.stock, itemOf = (id: string) => s.items.find(x => x.id === id), who = s.parties.find(x => x.id === d.partyId), days = who?.creditDays || b.dueDays
  const already = edit ? s.payments.filter(p => p.docId === edit.id).reduce((a, p) => a + settles(p), 0) : 0
  const walkIn = !d.partyId && !buy, left = Math.max(0, c.total - already), ask = !!k.pay && !walkIn && left > 0
  const points = type === 'sale' && !edit && o.loyalty ? Math.min(der.points.get(d.partyId) ?? 0, Math.floor(left / 100)) : 0, used = Math.min(pts, points)
  const pay = !k.pay ? 0 : walkIn || how === 'full' ? left - used * 100 : how === 'part' ? paid : 0
  const pick = (p?: Party) => p ? up({ ...withParty(p, b), shipTo: '', ...(d.dueDate ? { dueDate: addDays(d.date, p.creditDays || b.dueDays) } : {}), ...(buy ? {} : { lines: d.lines.map(l => { const i = itemOf(l.itemId), per = l.per || 1; return i && l.rate === Math.round(priceFor(i, '', l.qty * per) * per) ? { ...l, rate: Math.round(priceFor(i, p.id, l.qty * per) * per) } : l }) }) }) : up({ shipTo: '', partyId: '', partyName: 'Cash customer', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: b.state, interstate: false })
  const addItem = (i: Item) => set(o => { const at = o.lines.findIndex(l => l.itemId === i.id); return { ...o, lines: at >= 0 ? o.lines.map((l, j) => (j === at ? (buy ? { ...l, qty: l.qty + 1 } : withQty(l, l.qty + 1, i, o.partyId)) : l)) : [...o.lines, lineFor(i, type, b, o.partyId)] } })
  const setQty = (i: number, qty: number) => line(i, buy ? { qty } : withQty(d.lines[i], qty, itemOf(d.lines[i].itemId), d.partyId))
  const setUnit = (i: number, alt: boolean) => { const l = d.lines[i], it = itemOf(l.itemId)!, per = alt ? 1 / it.altRate! : 1; line(i, { unit: alt ? it.altUnit! : it.unit, per: alt ? per : undefined, rate: Math.round((l.rate / (l.per || 1)) * per) }) }
  const save = (again = false) => {
    if (buy && !d.partyId) return toast('Choose the supplier first.', true)
    if (!d.lines.length) return toast('Add at least one item.', true)
    if (ask && !how) return toast('Choose an answer in step 3, Payment.', true)
    if (ask && how === 'part' && !paid) return toast('Enter how much was paid.', true)
    try { const r = saveDoc(getState(), d, [{ amount: pay, ...way }, ...(used ? [{ amount: 0, mode: 'Cash' as Mode, disc: used * 100, pts: used }] : [])]); commit(r.state); toast(`Saved. Number ${r.doc.number}`); go(again ? `/new/${type}?n=${r.doc.id}` : `/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) }
  }
  const locked = !!d.linkedId || already > 0
  const people = s.parties.filter(p => p.kind !== 'transporter' && !p.off).sort((x, y) => Number(y.kind === (buy ? 'supplier' : 'customer')) - Number(x.kind === (buy ? 'supplier' : 'customer')) || x.name.localeCompare(y.name))
  return <Page title={`${edit ? 'Edit' : 'Create'} ${k.simple.toLowerCase()}`} sub={edit?.number ?? `Number ${nextNumber(s, type, d.date || today()).number}`} back={edit ? `#/doc/${edit.id}` : `#/docs/${type}`}>
    <Form className="bill" onSave={() => save()}>
      <section className="card"><h2 className="stepno"><i>1</i>{buy ? 'Which supplier?' : 'Which customer?'}</h2>
        <div className="grid">
          <div className="wide">
            {(d.partyId || !buy) && <div className="chosen"><span>{d.partyId ? d.partyName : 'Cash customer'}<small>{d.partyId ? [d.partyPhone, d.partyGstin, STATES[d.stateCode]].filter(Boolean).join(', ') : 'No name needed. They pay the full amount now.'}{d.partyId && !!der.balance.get(d.partyId) && <em className={der.balance.get(d.partyId)! > 0 ? 'in' : 'out'}>{der.balance.get(d.partyId)! > 0 ? `They owe you ${money(der.balance.get(d.partyId)!)}` : `You owe them ${money(-der.balance.get(d.partyId)!)}`}</em>}</small></span>{d.partyId && !locked && <button type="button" className="btn small" onClick={() => pick()}>Change</button>}</div>}
            {!d.partyId && !locked && <>{!buy && <p className="or-line">or choose a name, if they will pay later or need a GST bill</p>}<Picker placeholder={buy ? 'Find supplier' : 'Find customer'} createLabel={buy ? 'Add new supplier' : 'Add new customer'} options={people.map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={id => pick(s.parties.find(p => p.id === id))} onCreate={setNewParty} /></>}
          </div>
          <Group label="Date"><DateField label="Date" value={d.date} onChange={v => up({ date: v, ...(d.dueDate ? { dueDate: addDays(v, days) } : {}) })} /></Group>
          {buy && <Field label="Number on supplier’s bill"><input value={d.refNo} autoComplete="off" onChange={e => up({ refNo: e.target.value })} /></Field>}
          {!!who?.ship?.length && !buy && <Group label="Deliver to"><Choice label="Deliver to" value={d.shipTo ?? ''} options={[['', 'Billing address', who.address], ...who.ship.map((a): [string, string] => [a, a])]} onChange={v => up({ shipTo: v })} /></Group>}
          {(o.godown || s.godowns.length > 0) && !isNote && type !== 'po' && type !== 'quote' && <Group label={k.stock > 0 ? 'Goods go into' : 'Goods go from'}><Choice label="Godown" value={d.godown ?? ''} options={[['', 'Main location'], ...s.godowns.map((g): [string, string] => [g.id, g.name])]} onChange={v => up({ godown: v })} /></Group>}
        </div>
        {type === 'sale' && !!who?.creditLimit && (der.balance.get(who.id) ?? 0) + left - pay > who.creditLimit && !edit && <p className="note bad">With this bill, {who.name} will owe {money((der.balance.get(who.id) ?? 0) + left - pay)}. The credit limit is {money(who.creditLimit)}.</p>}
        {d.taxed && d.interstate && <p className="note">{STATES[d.stateCode]} is outside your state, so this uses IGST.</p>}
      </section>

      <section className="card"><h2 className="stepno"><i>2</i>{isReturn ? 'Which items came back?' : isNote ? 'What is it for?' : 'Items'}</h2>
        {isReturn && d.linkedId && <p className="sub">Set how many are returned. Remove the items that are not.</p>}
        {!!d.lines.length && <div className="lines">
          {d.lines.map((l, i) => { const it = itemOf(l.itemId), have = s.godowns.length ? der.at.get(placeKey(l.itemId, d.godown)) : st.get(l.itemId), short = k.stock < 0 && !edit && it?.kind === 'product' && have !== undefined && stockQty(l) > have, seen = o.lastPrices && more === i ? lastPrices(s, d.partyId, l.itemId, k.side === 'sale' ? 'sale' : 'purchase') : []
            const lots = o.batch && it ? [...der.batches].filter(([key, v]) => key.startsWith(`${it.id}|`) && (v.qty > 0 || key.endsWith(`|${l.batch}`))).map(([key, v]) => ({ no: key.slice(it.id.length + 1), ...v })).sort((x, y) => (x.exp || '9').localeCompare(y.exp || '9')) : []
            return <div className="line" key={i}>
              <div className="lname">{l.itemId ? <b>{l.name}</b> : <input aria-label="Name of this charge" placeholder="Like packing or freight" value={l.name} onChange={e => line(i, { name: e.target.value })} />}{short && <small className="err">You have only {qtyText(have / (l.per || 1))} {unitWord(l.unit)} {d.godown ? 'there' : 'in stock'}</small>}{l.batch && <small>Batch {l.batch}{l.exp && `, expires ${niceDate(l.exp)}`}{l.exp && l.exp < d.date && <em className="out"> Expired</em>}</small>}</div>
              <Group label={l.itemId ? `Quantity (${unitWord(l.unit)})` : 'Quantity'}><Stepper name={l.name} value={l.qty} onChange={v => setQty(i, v)} /></Group>
              <Field label="Price"><NumInput aria-label={`Price of ${l.name}`} moneyValue value={l.rate} onChange={v => line(i, { rate: v })} /></Field>
              <div className="lamt"><b>{money(c.lines[i].total)}</b>{d.taxed && <small>{l.gst ? `with ${l.gst}% GST` : 'no GST'}{l.disc > 0 && `, ${qtyText(l.disc)}% off`}</small>}</div>
              <div className="lbtns"><button type="button" className="mini" aria-expanded={more === i} aria-label={`More for ${l.name || 'this charge'}`} onClick={() => setMore(more === i ? -1 : i)}>{d.taxed ? 'GST, discount' : 'Discount'}<ChevronDown aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Remove ${l.name || 'this charge'}`} onClick={() => { setMore(-1); up({ lines: d.lines.filter((_, j) => j !== i) }) }}><Trash2 /></button></div>
              {more === i && <div className="lmore grid">
                {seen.length > 0 && <Group label="Last prices for this party. Tap to use" wide><div className="chips">{seen.map((x, j) => <button type="button" key={j} onClick={() => line(i, { rate: x.rate, inclusive: x.inclusive })}>{money(x.rate)}<small>{niceDate(x.date)}</small></button>)}</div></Group>}
                {it?.altUnit && !!it.altRate && <Group label="Billed in" wide><Seg label="Billed in" value={l.per ? 'alt' : 'main'} options={[['main', unitWord(it.unit)], ['alt', unitWord(it.altUnit)]]} onChange={v => setUnit(i, v === 'alt')} /></Group>}
                <Field label="Discount %"><NumInput aria-label={`Discount on ${l.name}`} value={l.disc} onChange={v => line(i, { disc: v })} /></Field>
                {o.free && l.itemId && <Field label="Free quantity"><NumInput value={l.free ?? 0} onChange={v => line(i, { free: Math.abs(v) || undefined })} /></Field>}
                {d.taxed && <><Group label="GST rate"><Choice label={`GST on ${l.name || 'this charge'}`} value={String(l.gst)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST (0%)'])} onChange={v => line(i, { gst: Number(v) })} /></Group>
                  {!l.itemId && <Field label="SAC code"><input inputMode="numeric" maxLength={8} autoComplete="off" value={l.hsn} onChange={e => line(i, { hsn: e.target.value.replace(/\D/g, '') })} /></Field>}
                  <Group label="The price you typed is" wide><Seg label="The price you typed is" value={l.inclusive ? 'in' : 'ex'} options={[['in', 'With GST'], ['ex', 'Without GST']]} onChange={v => line(i, { inclusive: v === 'in' })} /></Group></>}
                {o.batch && l.itemId && (k.stock > 0 && !isReturn ? <><Field label="Batch number"><input autoComplete="off" value={l.batch ?? ''} onChange={e => line(i, { batch: e.target.value.trim() || undefined })} /></Field><Group label="Made on"><DateField label="Made on" none="Not known" value={l.mfg ?? ''} onChange={v => line(i, { mfg: v })} /></Group><Group label="Expires on"><DateField label="Expires on" none="No expiry" value={l.exp ?? ''} onChange={v => line(i, { exp: v })} /></Group></>
                  : lots.length > 0 && <Group label="Batch"><Choice label="Batch" value={l.batch ?? ''} options={[['', 'No batch'], ...lots.map((x): [string, string, string] => [x.no, x.no, `${qtyText(x.qty)} in stock${x.exp ? `, expires ${niceDate(x.exp)}` : ''}`])]} onChange={v => line(i, { batch: v || undefined, exp: lots.find(x => x.no === v)?.exp, mfg: lots.find(x => x.no === v)?.mfg })} /></Group>)}
                {o.serial && l.itemId && <Field label="Serial or IMEI numbers" hint="One in each line, or with commas" wide><textarea rows={2} value={l.serials ?? ''} onChange={e => line(i, { serials: e.target.value || undefined })} /></Field>}
                {l.itemId && <Field label="Description to print" wide><textarea rows={2} value={l.about ?? ''} onChange={e => line(i, { about: e.target.value || undefined })} /></Field>}</div>}
            </div> })}</div>}
        {!(isReturn && d.linkedId) && <div className="add-line"><Picker placeholder="Find or scan an item" createLabel="Add new item" options={s.items.filter(i => !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: `${money(buy ? i.purchasePrice : priceFor(i, d.partyId, 1))}${i.kind === 'product' ? `, ${qtyText(st.get(i.id) ?? 0)} ${unitWord(i.unit)} in stock` : ''}` }))} onPick={id => addItem(s.items.find(i => i.id === id)!)} onCreate={setNewItem} />
          <button type="button" className="btn" onClick={() => up({ lines: [...d.lines, charge(d.taxed ? 18 : 0)] })}><Plus />Add extra charge</button></div>}
      </section>

      {k.pay && c.total > 0 && <section className="card"><h2 className="stepno"><i>3</i>Payment</h2>
        {already > 0 && <p className="sub">{money(already)} is already recorded on this. {money(left)} is left.</p>}
        {ask && <Seg label="How much is paid?" value={how} options={[['full', say.pays[0]], ['part', say.pays[1]], ['later', already ? 'Nothing more now' : say.pays[2]]]} onChange={setHow} />}
        {walkIn && <p className="sub">Take {money(left)} now.</p>}
        {points > 0 && <div className="grid"><Field label="Use reward points" hint={`${who!.name} can use up to ${points}. 1 point = ₹1`}><NumInput value={used} onChange={v => setPts(Math.max(0, Math.floor(v)))} /></Field></div>}
        <div className="grid">
          {ask && how === 'part' && <Field label="How much?"><NumInput moneyValue aria-label="How much was paid" value={paid} onChange={setPaid} /></Field>}
          {left > 0 && (walkIn || how === 'full' || how === 'part') && <PayWith value={way} onChange={setWay} />}
          {ask && !isReturn && (how === 'part' || how === 'later') && <Group label={buy ? 'You will pay the rest by' : 'They will pay the rest by'}><DateField label="Pay by" none="No fixed date" value={d.dueDate} onChange={v => up({ dueDate: v })} /></Group>}
        </div></section>}

      {!isNote && type !== 'quote' && type !== 'po' && <Fold title="Transport" about={d.transport?.name || 'Transporter, LR number and vehicle'} open={!!d.transport}><TransportFields value={d.transport} onChange={transport => up({ transport })} /></Fold>}

      <Fold title="Discount, notes and more" about="Only if you need it" open={!!edit && !!(d.disc || d.notes || d.poNo || d.tcs)}><div className="grid">
        <div><Field label={offBy === 'pc' ? 'Discount on the whole bill (%)' : 'Discount on the whole bill (₹)'} hint={d.disc > 0 ? `${money(calcBill({ ...d, disc: 0, roundOff: false }).total - calcBill({ ...d, roundOff: false }).total)} less` : undefined}>{offBy === 'pc' ? <NumInput value={Number(d.disc.toFixed(4))} onChange={v => up({ disc: v })} /> : <NumInput moneyValue value={Math.round((calcBill({ ...d, disc: 0, roundOff: false }).total * d.disc) / 100)} onChange={v => { const g = calcBill({ ...d, disc: 0, roundOff: false }).total; up({ disc: g ? Math.min(100, (v / g) * 100) : 0 }) }} />}</Field><Seg label="Discount in" value={offBy} options={[['pc', '%'], ['rs', '₹']]} onChange={setOffBy} /></div>
        {!buy && d.taxed && <Group label="State where goods go" hint={d.interstate ? 'Outside your state: IGST' : 'Same state: CGST and SGST'}><StateSelect label="State where goods go" value={d.stateCode} disabled={isReturn && !!d.linkedId} onChange={v => up({ stateCode: v, interstate: v !== b.state })} /></Group>}
        {o.po && <Field label="PO number"><input autoComplete="off" value={d.poNo ?? ''} onChange={e => up({ poNo: e.target.value })} /></Field>}
        {o.eway && !buy && <Field label="E-way bill number"><input inputMode="numeric" autoComplete="off" value={d.ewayNo ?? ''} onChange={e => up({ ewayNo: e.target.value })} /></Field>}
        {s.staff.some(x => !x.off) && !buy && <Group label="Sold by"><Choice label="Sold by" value={d.staffId ?? ''} options={[['', 'Not set'], ...s.staff.filter(x => !x.off).map((x): [string, string] => [x.id, x.name])]} onChange={v => up({ staffId: v })} /></Group>}
        {s.accounts.some(a => !a.off) && !buy && <Group label="Bank to print"><Choice label="Bank to print" value={d.account ?? ''} options={[['', 'Main bank'], ...s.accounts.filter(a => !a.off).map((a): [string, string] => [a.id, a.name])]} onChange={v => up({ account: v })} /></Group>}
        {type === 'sale' && <Field label="TCS (%)" hint="Only if your accountant asks for it"><NumInput value={d.tcs ?? 0} onChange={v => up({ tcs: v || undefined })} /></Field>}
        {o.docFields.map(f => <Field key={f} label={f}><input autoComplete="off" value={d.fields?.[f] ?? ''} onChange={e => up({ fields: { ...d.fields, [f]: e.target.value } })} /></Field>)}
        <Field label="Note to print" wide><textarea rows={2} value={d.notes} onChange={e => up({ notes: e.target.value })} /></Field>
        <div className="wide"><Switch on={d.roundOff} onChange={v => up({ roundOff: v })}>Round the total to full rupees</Switch></div>
      </div></Fold>

      <div className="savebar"><div className="sums">{c.discount > 0 && <small>Discount {money(c.discount)}</small>}{c.tax > 0 && <small>{d.interstate ? 'IGST' : 'GST'} {money(c.tax)} included</small>}<span>Total</span><b>{money(c.total)}</b>{ask && pay > 0 && left - pay > 0 && <small className="err">{money(left - pay)} left to pay</small>}</div>
        {!edit && <button type="button" className="btn again" onClick={() => save(true)}>Save and new</button>}<button className="btn primary big">Save</button></div>
    </Form>
    {newParty !== null && <PartyForm kind={buy ? 'supplier' : 'customer'} name={newParty} onClose={() => setNewParty(null)} onSaved={id => pick(getState().parties.find(p => p.id === id))} />}
    {newItem !== null && <ItemForm name={newItem} onClose={() => setNewItem(null)} onSaved={addItem} />}
  </Page>
}
