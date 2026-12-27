import { useEffect, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { ArrowLeftRight, Barcode, ChevronDown, CirclePlus, ListFilter, Download, FolderUp, FileSpreadsheet, IndianRupee, Minus, Pencil, Plus, Printer, Trash2, Search, Settings, SlidersHorizontal, Warehouse } from 'lucide-react'
import { printPage } from '../native.ts'
import type { PaperKind } from '../native.ts'
import { Letter } from './Cards.tsx'
import { download, getState, staffMode, useStore } from '../store.ts'
import { Choice, DateField, Empty, Field, Fold, Form, Grid, Group, Menu, Modal, NumInput, Page, PictureField, Picker, SearchBox, Seg, Stepper, Switch, Tabs, act, go, toast, usePhone } from '../ui.tsx'
import { DOC, GST_RATES, UNITS, optOf, stockQty, unitWord } from '../domain/types.ts'
import type { Item } from '../domain/types.ts'
import { adjustStock, deleteGodown, derive, moveStock, placeKey, removeItem, saveGodown, saveItem } from '../domain/ledger.ts'
import { REPORTS, stockValue, toCsv } from '../domain/reports.ts'
import { itemsFrom } from '../domain/files.ts'
import { money, niceDate, qtyText, stockText, today, uid } from '../domain/util.ts'
import { ImportModal } from './Parties.tsx'

const freeCode = () => { const used = new Set(getState().items.map(i => i.sku)); let c = ''; do c = String(Math.floor(1e11 + Math.random() * 9e11)); while (used.has(c)); return c }

export function ItemForm({ item, name = '', onClose, onSaved }: { item?: Item; name?: string; onClose: () => void; onSaved?: (i: Item) => void }) {
  const s = useStore(), gst = s.business!.reg === 'regular', o = optOf(s.business), service = (i: Item) => i.kind === 'service'
  const [i, set] = useState<Item>(item ?? { id: uid(), name, kind: 'product', sku: '', hsn: '', unit: 'PCS', category: '', gst: gst ? 5 : 0, salePrice: 0, inclusive: true, purchasePrice: 0, openingStock: 0, lowStock: 0, archived: false })
  const up = (x: Partial<Item>) => set({ ...i, ...x }), cats = [...new Set(s.items.map(x => x.category))].filter(c => c && c !== i.category)
  return <Modal title={item ? `Edit ${item.name}` : 'Create item'} onClose={onClose}>
    <Form onSave={() => { if (i.altUnit && !(i.altRate && i.altRate > 0)) return toast('Enter how many are in one, for the second unit.', true); if (act(x => saveItem(x, i), `${i.name.trim()} saved`)) { onSaved?.(i); onClose() } }}>
      <div className="grid">
        <Group label="Item type" wide><Seg label="Item type" value={i.kind} options={[['product', 'Product'], ['service', 'Service']]} onChange={v => up({ kind: v })} /></Group>
        <Field label="Item name" wide><input required autoFocus autoComplete="off" value={i.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Selling price"><NumInput moneyValue value={i.salePrice} onChange={v => up({ salePrice: v })} /></Field>
        <Group label="Unit"><Choice label="Unit" value={i.unit} options={UNITS.map(u => [u, unitWord(u)])} onChange={v => up({ unit: v })} /></Group>
        {gst && <Group label="Is GST inside that price?" wide><Seg label="Is GST inside that price?" value={i.inclusive ? '1' : '0'} options={[['1', 'With GST'], ['0', 'Without GST']]} onChange={v => up({ inclusive: v === '1' })} /></Group>}
        <Group label="GST rate" hint="Many textiles are 5%. Please confirm with your accountant."><Choice label="GST rate" value={String(i.gst)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST (0%)'])} onChange={v => up({ gst: Number(v) })} /></Group>
        <Field label={service(i) ? 'SAC code' : 'HSN code'}><input inputMode="numeric" autoComplete="off" maxLength={8} value={i.hsn} onChange={e => up({ hsn: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Purchase price" hint={gst ? 'Without GST. Used to work out profit.' : 'Used to work out profit.'}><NumInput moneyValue value={i.purchasePrice} onChange={v => up({ purchasePrice: v })} /></Field>
        {!service(i) && <Field label="Opening stock" hint="What you had on the first day"><NumInput value={i.openingStock} onChange={v => up({ openingStock: v })} /></Field>}
        <div className="wide"><Field label="Category" hint="Like Towels or Bedsheets"><input autoComplete="off" value={i.category} onChange={e => up({ category: e.target.value })} /></Field>{cats.length > 0 && <div className="chips">{cats.slice(0, 8).map(c => <button type="button" key={c} onClick={() => up({ category: c })}>{c}</button>)}</div>}</div>
      </div>
      <Fold title="Stock details" about="Item code, barcode, low stock warning, second unit" open={!!(i.sku || i.lowStock || i.altUnit)}><div className="grid">
        <div><Field label="Item code or barcode" hint="Tap here, then scan"><input autoComplete="off" value={i.sku} onChange={e => up({ sku: e.target.value.trim() })} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} /></Field>{!i.sku && <button type="button" className="btn small" onClick={() => up({ sku: freeCode() })}><Barcode />Generate barcode</button>}</div>
        {!service(i) && <><Field label="Low stock warning at"><NumInput value={i.lowStock} onChange={v => up({ lowStock: v })} /></Field>
          <Group label="Second unit" hint="To bill in a smaller unit too"><Choice label="Second unit" value={i.altUnit ?? ''} options={[['', 'None'], ...UNITS.filter(u => u !== i.unit).map((u): [string, string] => [u, unitWord(u)])]} onChange={v => up({ altUnit: v || undefined, altRate: v ? i.altRate : undefined })} /></Group>
          {i.altUnit && <Field label={`How many ${unitWord(i.altUnit)} in 1 ${unitWord(i.unit)}?`}><NumInput value={i.altRate ?? 0} onChange={v => up({ altRate: Math.abs(v) })} /></Field>}</>}
      </div></Fold>
      <Fold title="More prices" about="MRP, wholesale price, usual discount" open={!!(i.mrp || i.wholesale || i.disc)}><div className="grid">
        <Field label="MRP"><NumInput moneyValue value={i.mrp ?? 0} onChange={v => up({ mrp: v || undefined })} /></Field>
        <Field label="Usual discount (%)" hint="Filled in on every new bill"><NumInput value={i.disc ?? 0} onChange={v => up({ disc: Math.min(100, v) || undefined })} /></Field>
        <Field label="Wholesale price"><NumInput moneyValue value={i.wholesale ?? 0} onChange={v => up({ wholesale: v || undefined })} /></Field>
        <Field label="Wholesale from how many?" hint={`At least this many ${unitWord(i.unit)}`}><NumInput value={i.wholesaleMin ?? 0} onChange={v => up({ wholesaleMin: v || undefined })} /></Field>
      </div></Fold>
      <Fold title="Picture, description and other details" about="Also for your online catalogue" open={!!(i.picture || i.about || i.fields)}><div className="grid">
        <PictureField label="Picture" value={i.picture} onChange={v => up({ picture: v || undefined })} />
        <Field label="Description"><textarea rows={3} value={i.about ?? ''} onChange={e => up({ about: e.target.value || undefined })} /></Field>
        {o.itemFields.map(f => <Field key={f} label={f}><input autoComplete="off" value={i.fields?.[f] ?? ''} onChange={e => up({ fields: { ...i.fields, [f]: e.target.value } })} /></Field>)}
        <div className="wide"><Switch on={i.online !== false} onChange={v => up({ online: v })}>Show in the online catalogue</Switch></div>
      </div></Fold>
      <div className="modal-foot">{item && <button type="button" className="btn danger" onClick={() => { if (act(x => removeItem(x, i.id), 'Item removed. Old bills still show it.')) onClose() }}>Remove</button>}<button className="btn primary">Save item</button></div>
    </Form>
  </Modal>
}

function AdjustModal({ item, way, onClose }: { item: Item; way?: 'add' | 'remove'; onClose: () => void }) {
  const s = useStore(), o = optOf(s.business), u = unitWord(item.unit), now = derive(s).stock.get(item.id) ?? 0
  const [dir, setDir] = useState<'add' | 'remove'>(way ?? 'add'), [more, setMore] = useState(!way), [qty, setQty] = useState(0), [reason, setReason] = useState(''), [date, setDate] = useState(today()), [godown, setGodown] = useState(''), [batch, setBatch] = useState(''), [exp, setExp] = useState('')
  return <Modal title={way ? (way === 'add' ? 'Add Stock' : 'Reduce Stock') : `Adjust stock of ${item.name}`} onClose={onClose}><Form onSave={() => { if (act(x => adjustStock(x, { date, itemId: item.id, qty: dir === 'add' ? qty : -qty, reason, ...(godown ? { godown } : {}), ...(batch ? { batch, exp } : {}) }), 'Stock adjusted')) onClose() }}>
    <div className="grid">{!way && <Group label="What do you want to do?" wide><Seg label="What do you want to do?" value={dir} options={[['add', 'Add stock'], ['remove', 'Reduce stock']]} onChange={setDir} /></Group>}{way && <><Group label="Date" wide><DateField label="Date" value={date} onChange={setDate} /></Group><p className="now-row wide"><span>Current Stock</span><b>{stockText(now)} {item.unit}</b></p></>}
      <Field label={way ? `${way === 'add' ? 'Add' : 'Reduce'} quantity (${item.unit})` : `How many (${u})`} hint={`${qtyText(now)} ${u} now, ${qtyText(now + (dir === 'add' ? qty : -qty))} after this`}><NumInput autoFocus value={qty} onChange={v => setQty(Math.abs(v))} /></Field>{!way && <Group label="Date"><DateField label="Date" value={date} onChange={setDate} /></Group>}
      {s.godowns.length > 0 && <Group label="Godown"><Choice label="Godown" value={godown} options={[['', 'Main location'], ...s.godowns.map((g): [string, string] => [g.id, g.name])]} onChange={setGodown} /></Group>}
      {o.batch && <><Field label="Batch number"><input autoComplete="off" value={batch} onChange={e => setBatch(e.target.value.trim())} /></Field>{batch && <Group label="Expires on"><DateField label="Expires on" none="No expiry" value={exp} onChange={setExp} /></Group>}</>}
      {!more && <button type="button" className="plain wide" onClick={() => setMore(true)}><Plus aria-hidden />Add Remark</button>}{more && <Field label={way ? 'Remark' : 'Why?'} wide><input autoComplete="off" value={reason} onChange={e => setReason(e.target.value)} placeholder="Damaged, counted again" /></Field>}</div>
    <div className="modal-foot"><button className="btn primary">{way ? 'Save' : 'Save stock'}</button></div></Form></Modal>
}
function PartyPrices({ item }: { item: Item }) {
  const s = useStore(), set = (id: string, v?: number) => act(x => saveItem(x, { ...x.items.find(i => i.id === item.id)!, prices: Object.fromEntries(Object.entries({ ...item.prices, [id]: v }).filter(e => e[1] !== undefined)) as Record<string, number> }))
  const own = Object.entries(item.prices ?? {})
  return <><p className="sub">When you choose this party on a bill, this price is filled in by itself. The usual price is {money(item.salePrice)}.</p>
    <div className="lines">{own.map(([id, v]) => <div className="ship" key={id}><Field label={s.parties.find(p => p.id === id)?.name ?? 'Deleted party'}><NumInput moneyValue value={v} onChange={n => set(id, n)} /></Field><button type="button" className="icon-btn" aria-label="Remove this price" onClick={() => set(id)}><Trash2 /></button></div>)}</div>
    <Picker placeholder="Find a party to give a special price" options={s.parties.filter(p => p.kind === 'customer' && !p.off && !(p.id in (item.prices ?? {}))).map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={id => set(id, item.salePrice)} /></>
}
type Tab = 'details' | 'info' | 'moves' | 'prices' | 'where'
export function ItemPage({ item }: { item: Item }) {
  const s = useStore(), d = derive(s), o = optOf(s.business), now = d.stock.get(item.id) ?? 0, u = unitWord(item.unit), goods = item.kind === 'product'
  const [tab, setTab] = useState<Tab>('details'), [edit, setEdit] = useState(false), [adj, setAdj] = useState<'' | 'add' | 'remove' | 'any'>(''), [del, setDel] = useState(false), phone = usePhone(), [label, setLabel] = useState(false)
  const moves = [
    ...s.adjustments.filter(a => a.itemId === item.id).map(a => ({ id: a.id, date: a.date, what: a.reason || 'Stock adjusted', qty: a.qty, href: undefined as string | undefined })),
    ...s.docs.filter(x => !x.cancelled && DOC[x.type].stock).flatMap(x => x.lines.filter(l => l.itemId === item.id).map((l, i) => ({ id: x.id + i, date: x.date, what: `${DOC[x.type].simple}, ${x.partyName}`, qty: stockQty(l) * DOC[x.type].stock, href: `#/doc/${x.id}` }))),
  ].sort((a, b) => b.date.localeCompare(a.date))
  const batches = [...d.batches].filter(([k, b]) => k.startsWith(`${item.id}|`) && b.qty), info: [string, string | undefined][] = [['Selling price', `${money(item.salePrice)} ${item.inclusive ? 'with' : 'without'} GST`], ['Purchase price', money(item.purchasePrice)], ['MRP', item.mrp ? money(item.mrp) : ''], ['Wholesale price', item.wholesale ? `${money(item.wholesale)}, from ${item.wholesaleMin ?? 0} ${u}` : ''], ['GST rate', `${item.gst}%`], [goods ? 'HSN code' : 'SAC code', item.hsn], ['Item code', item.sku], ['Category', item.category], ['Low stock warning at', goods ? `${qtyText(item.lowStock)} ${u}` : ''], ['Second unit', item.altUnit ? `1 ${u} = ${item.altRate} ${unitWord(item.altUnit)}` : ''], ['Description', item.about], ...o.itemFields.map((f): [string, string | undefined] => [f, item.fields?.[f]])]
  // Newest first, with the stock left after each change
  let left = now
  const line = moves.map(m => { const after = left; left -= m.qty; return { ...m, after } }), dash = (v?: number) => (v ? money(v) : '--')
  const pops = <>{edit && <ItemForm item={item} onClose={() => setEdit(false)} />}{adj && <AdjustModal item={item} way={adj === 'any' ? undefined : adj} onClose={() => setAdj('')} />}{label && <Labels start={[item.id]} onClose={() => setLabel(false)} />}</>
  if (phone) return <Page look="thing" title={item.name} back="#/items" tools={<><button type="button" className="mini-btn" onClick={() => setEdit(true)}>Edit</button><button type="button" className="mini-btn red" onClick={() => setDel(true)}>Del</button></>}
    actions={goods && <><button type="button" className="btn primary" onClick={() => setAdj('add')}><Plus aria-hidden />Add Stock</button><button type="button" className="btn less" onClick={() => setAdj('remove')}><Minus aria-hidden />Reduce Stock</button></>}>
    <section className="flat"><h2>{item.name}</h2><small>Category: <b>{item.category || 'None'}</b></small></section>
    <section className="flat six">{([['Sale Price', money(item.salePrice)], ['Purchase Price', money(item.purchasePrice)], ['Stock Quantity', goods ? <span key="q" className={now <= item.lowStock ? 'out' : ''}>{stockText(now)} {item.unit}</span> : '--'], ['Stock Value', goods ? money(Math.round(Math.max(0, now) * (o.valueAt === 'sell' ? item.salePrice : item.purchasePrice))) : '--'], ['Wholesale Price', dash(item.wholesale)], ['MRP', dash(item.mrp)]] as const).map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</section>
    <Tabs value={tab === 'details' && goods ? 'moves' : tab} onChange={setTab} options={[...(goods ? [['moves', 'Item Timeline'] as [Tab, string]] : [['details', 'Details'] as [Tab, string]]), ...(goods ? [['info', 'Details'] as [Tab, string]] : []), ['prices', 'Party Prices'], ...(goods && (s.godowns.length || batches.length) ? [['where', 'Godowns'] as [Tab, string]] : [])]} />
    {goods && (tab === 'details' || tab === 'moves') && <div className="time"><p><span>Activity</span><span>Change</span><span>Final Stock Units</span></p>{line.slice(0, 200).map(m => <a key={m.id} href={m.href}><span><b>{m.what}</b><small>{niceDate(m.date)}</small></span><span>{qtyText(m.qty)} {u}</span><span>{qtyText(m.after)} {u}</span></a>)}<div><span><b>Opening Stock</b></span><span>{qtyText(item.openingStock)} {u}</span><span>{qtyText(item.openingStock)} {u}</span></div></div>}
    {(tab === 'info' || (tab === 'details' && !goods)) && <section className="card"><dl className="facts">{info.filter(x => x[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><button type="button" className="btn" onClick={() => (item.sku ? setLabel(true) : toast('Edit this item and add a barcode first.', true))}><Barcode aria-hidden />Print barcode</button></section>}
    {tab === 'prices' && <section className="card"><PartyPrices item={item} /></section>}
    {tab === 'where' && <section className="card">{s.godowns.length > 0 && <Grid heads={[{ h: 'Godown' }, { h: 'Stock', r: true }]} rows={[{ id: '', name: 'Main location' }, ...s.godowns].map(g => ({ id: g.id || 'main', cells: [g.name, `${qtyText(d.at.get(placeKey(item.id, g.id)) ?? 0)} ${u}`] }))} />}{batches.length > 0 && <Grid heads={[{ h: 'Batch' }, { h: 'Expires on' }, { h: 'Stock', r: true }]} rows={batches.map(([k, b]) => ({ id: k, cells: [k.slice(k.indexOf('|') + 1), niceDate(b.exp) || 'No expiry', qtyText(b.qty)] }))} />}</section>}
    {pops}{del && <Modal title={`Delete ${item.name}?`} onClose={() => setDel(false)}><p>It goes away from your item list. Old bills still show it.</p><div className="modal-foot"><button type="button" className="btn" onClick={() => setDel(false)}>No, keep it</button><button type="button" className="btn danger" onClick={() => { if (act(x => removeItem(x, item.id), 'Item deleted')) go('/items') }}>Yes, delete</button></div></Modal>}
  </Page>
  return <Page title={item.name} sub={item.category || undefined} back="#/items" actions={<><button className="btn" onClick={() => (item.sku ? setLabel(true) : toast('Edit this item and add a barcode first.', true))}><Barcode />Barcode</button><button className="btn" onClick={() => setEdit(true)}><Pencil />Edit</button></>}>
    <section className="card summary">{item.picture && <img className="thumb" src={item.picture} alt="" />}{goods ? <><span className="bal"><b className={now <= item.lowStock ? 'out' : ''}>{qtyText(now)} {u}</b><small>{now <= item.lowStock ? 'Low stock' : 'In stock'}</small></span><span className="bal"><b>{money(Math.round(Math.max(0, now) * (o.valueAt === 'sell' ? item.salePrice : item.purchasePrice)))}</b><small>Stock value</small></span><button className="btn primary" onClick={() => setAdj('any')}>Adjust stock</button></> : <p className="sub">Service, so no stock</p>}</section>
    <Tabs value={tab} onChange={setTab} options={[['details', 'Item details'], ...(goods ? [['moves', 'Stock details'] as [Tab, string]] : []), ['prices', 'Party wise prices'], ...(goods && (s.godowns.length || batches.length) ? [['where', 'Godowns and batches'] as [Tab, string]] : [])]} />
    <section className="card">
      {tab === 'details' && <dl className="facts">{info.filter(x => x[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {tab === 'moves' && <Grid heads={[{ h: 'Details' }, { h: 'Date', wide: true }, { h: 'Quantity', r: true }]} rows={[...moves.map(m => ({ id: m.id, href: m.href, cells: [<>{m.what}<small className="thin">{niceDate(m.date)}</small></>, niceDate(m.date), <b key="q" className={m.qty > 0 ? 'in' : 'out'}>{m.qty > 0 ? '+' : '−'}{qtyText(Math.abs(m.qty))}</b>] })), { id: 'open', cells: ['Opening stock', '', qtyText(item.openingStock)] }]} />}
      {tab === 'prices' && <PartyPrices item={item} />}
      {tab === 'where' && <>{s.godowns.length > 0 && <Grid heads={[{ h: 'Godown' }, { h: 'Stock', r: true }]} rows={[{ id: '', name: 'Main location' }, ...s.godowns].map(g => ({ id: g.id || 'main', cells: [g.name, `${qtyText(d.at.get(placeKey(item.id, g.id)) ?? 0)} ${u}`] }))} />}
        {batches.length > 0 && <Grid heads={[{ h: 'Batch' }, { h: 'Expires on' }, { h: 'Stock', r: true }]} rows={batches.map(([k, b]) => ({ id: k, cells: [k.slice(k.indexOf('|') + 1), niceDate(b.exp) || 'No expiry', qtyText(b.qty)] }))} />}</>}
    </section>
    {edit && <ItemForm item={item} onClose={() => setEdit(false)} />}{adj && <AdjustModal item={item} way={adj === 'any' ? undefined : adj} onClose={() => setAdj('')} />}{label && <Labels start={[item.id]} onClose={() => setLabel(false)} />}
  </Page>
}

const Code = ({ value }: { value: string }) => { const ref = useRef<SVGSVGElement>(null); useEffect(() => { if (ref.current) try { JsBarcode(ref.current, value, { format: 'CODE128', height: 34, width: 1.5, margin: 0, fontSize: 11, displayValue: true }) } catch { /* a code with letters outside the standard */ } }, [value]); return <svg ref={ref} /> }
const PAPER: Record<string, [string, string, string]> = { a4: ['A4 sheet, 40 labels', 'A4;margin:8mm', 'four'], l50: ['Label printer, 50 × 25 mm', '50mm 25mm;margin:1mm', 'one'], l38: ['Label printer, 38 × 25 mm', '38mm 25mm;margin:1mm', 'one'] }
/** Barcode labels with the shop name, item, code and price. */
function Labels({ start, onClose }: { start: string[]; onClose: () => void }) {
  const s = useStore(), coded = s.items.filter(i => i.sku && !i.archived), [n, setN] = useState<Record<string, number>>(Object.fromEntries(start.map(id => [id, 1]))), [paper, setPaper] = useState('a4')
  const list = coded.filter(i => n[i.id] !== undefined), all = list.flatMap(i => Array.from({ length: Math.min(500, Math.floor(n[i.id])) }, () => i))
  return <Modal title="Print barcode labels" onClose={onClose}><style>{`@page{size:${PAPER[paper][1]}}`}</style>
    <div className="noprint"><Group label="Paper"><Choice label="Paper" value={paper} options={Object.entries(PAPER).map(([k, v]): [string, string] => [k, v[0]])} onChange={setPaper} /></Group>
      <ul className="rows">{list.map(i => <li key={i.id}><span>{i.name}<small>{i.sku}</small></span><Stepper name={i.name} value={n[i.id]} onChange={v => setN({ ...n, [i.id]: v })} /></li>)}</ul>
      <Picker placeholder="Add another item" options={coded.filter(i => n[i.id] === undefined).map(i => ({ id: i.id, name: i.name, code: i.sku, meta: i.sku }))} onPick={id => setN({ ...n, [id]: 1 })} />
      <div className="modal-foot"><button className="btn primary" disabled={!all.length} onClick={() => printPage(toast, 'Barcode labels', paper as PaperKind)}><Printer />Print {all.length} {all.length === 1 ? 'label' : 'labels'}</button></div></div>
    <div className={`labels ${PAPER[paper][2]}`}>{all.map((i, k) => <div key={k}><small>{s.business!.name}</small><Code value={i.sku} /><b>{i.name}</b><span>{i.mrp ? `MRP ${money(i.mrp)}` : money(i.salePrice)}</span></div>)}</div></Modal>
}
function BulkPrices({ onClose }: { onClose: () => void }) {
  const s = useStore(), live = s.items.filter(i => !i.archived).sort((a, b) => a.name.localeCompare(b.name)), [e, setE] = useState<Record<string, Partial<Item>>>({}), [q, setQ] = useState('')
  const up = (id: string, x: Partial<Item>) => setE({ ...e, [id]: { ...e[id], ...x } }), n = Object.keys(e).length
  return <Modal title="Change many prices" onClose={onClose}><Form onSave={() => { if (act(x => ({ ...x, items: x.items.map(i => (e[i.id] ? { ...i, ...e[i.id] } : i)) }), `${n} items changed`)) onClose() }}><SearchBox value={q} onChange={setQ} label="Find an item" />
    <div className="lines">{live.filter(i => i.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60).map(i => { const v = { ...i, ...e[i.id] }; return <div className="bulk" key={i.id}><b>{i.name}</b><Field label="Selling price"><NumInput aria-label={`Selling price of ${i.name}`} moneyValue value={v.salePrice} onChange={x => up(i.id, { salePrice: x })} /></Field><Field label="Purchase price"><NumInput aria-label={`Purchase price of ${i.name}`} moneyValue value={v.purchasePrice} onChange={x => up(i.id, { purchasePrice: x })} /></Field><Field label="Warn at"><NumInput aria-label={`Low stock warning of ${i.name}`} value={v.lowStock} onChange={x => up(i.id, { lowStock: x })} /></Field></div> })}</div>
    <div className="modal-foot"><button className="btn primary" disabled={!n}>Save {n || ''} changes</button></div></Form></Modal>
}

export function Items({ show = '' }: { show?: string }) {
  const s = useStore(), st = derive(s).stock, o = optOf(s.business)
  const [q, setQ] = useState(''), [f, setF] = useState<'all' | 'low'>(show === 'low' ? 'low' : 'all'), [cat, setCat] = useState(''), [n, setN] = useState(40), [open, setOpen] = useState<'' | 'new' | 'load' | 'labels' | 'prices'>(''), [sort, setSort] = useState<'name' | 'new' | 'less' | 'more'>('name')
  const live = s.items.filter(i => !i.archived), isLow = (i: Item) => i.kind === 'product' && (st.get(i.id) ?? 0) <= i.lowStock, lows = live.filter(isLow).length, cats = [...new Set(live.map(i => i.category))].filter(Boolean)
  const list = live.filter(i => (f === 'all' || isLow(i)) && (!cat || i.category === cat) && `${i.name} ${i.sku} ${i.category} ${i.hsn} ${Object.values(i.fields ?? {}).join(' ')}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (sort === 'new' ? s.items.indexOf(b) - s.items.indexOf(a) : sort === 'less' ? (st.get(a.id) ?? 0) - (st.get(b.id) ?? 0) : sort === 'more' ? (st.get(b.id) ?? 0) - (st.get(a.id) ?? 0) : 0) || a.name.localeCompare(b.name))
  const close = () => setOpen(''), phone = usePhone(), [find, setFind] = useState(false), [adj, setAdj] = useState<Item | null>(null)
  const bulk = [
      { l: 'Add many from Excel', about: 'Upload a CSV file or paste from Excel', I: FileSpreadsheet, run: () => setOpen('load') }, { l: 'Change many prices', about: 'Edit prices of all items on one page', I: IndianRupee, run: () => setOpen('prices') }, { l: 'Print barcode labels', about: 'On A4 paper or a label printer', I: Barcode, run: () => setOpen('labels') },
      { l: 'Download all items', about: 'Stock summary for Excel', I: Download, run: () => download(`stock_${today()}.csv`, toCsv(REPORTS.find(r => r.id === 'stock')!.run(s, today(), today())), 'text/csv') }], catPick = cats.length > 0 && <div className="narrow"><Choice label="Category" value={cat} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} /></div>
  return <Page root title="Items" sub="What you sell, with stock and prices" tools={phone && <><button type="button" className="icon-btn" aria-label="Search items" aria-expanded={find} onClick={() => { setFind(!find); setQ('') }}><Search /></button>{!staffMode() && <a className="icon-btn" href="#/settings/bills/stock" aria-label="Item settings"><Settings /></a>}</>}
    actions={<><button className="btn primary" onClick={() => setOpen('new')}><CirclePlus aria-hidden />{phone ? 'Create New Item' : 'Create Item'}</button><Menu label="Bulk Action" lead={FolderUp} items={[...bulk, { l: 'Godowns', about: 'Keep stock in more than one place', I: Warehouse, href: '#/godowns' }]} /></>}>
    {live.length > 0 && (phone ? <>{find && <label className="bigsearch"><Search aria-hidden /><input autoFocus autoComplete="off" aria-label="Find by name, code or HSN" placeholder="Find by name, code or HSN" value={q} onChange={e => setQ(e.target.value)} /></label>}<div className="pills"><button type="button" className="pill" aria-pressed={f === 'low'} onClick={() => setF(f === 'low' ? 'all' : 'low')}>Low Stock{lows > 0 && ` (${lows})`}</button>
        {cats.length > 0 && <Choice label="Category" face={<>{cat || 'Select Category'}<ChevronDown aria-hidden /></>} value={cat} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={setCat} />}
        <Choice label="Filter By" face={<>Filter By<ListFilter aria-hidden /></>} value={sort} options={[['name', 'By name, A to Z'], ['new', 'Added last'], ['less', 'Least stock first'], ['more', 'Most stock first']]} onChange={setSort} /></div></>
      : <><section className="figures two"><a href="#/reports/stock"><span>Stock value</span><b>{money(stockValue(s))}</b><small>at {o.valueAt === 'sell' ? 'selling' : 'purchase'} price</small></a><button type="button" aria-pressed={f === 'low'} onClick={() => setF(f === 'low' ? 'all' : 'low')}><span>Low stock</span><b className={lows ? 'out' : ''}>{lows} {lows === 1 ? 'item' : 'items'}</b><small>{f === 'low' ? 'Press to see all items' : 'Press to see only these'}</small></button></section>
      <div className="filters"><SearchBox value={q} onChange={setQ} label="Find by name, code or HSN" />{catPick}</div></>)}
    {phone && list.length > 0 ? <><ul className="deals">{list.slice(0, n).map(i => <li key={i.id} className="deal item"><a href={`#/item/${i.id}`}><Letter name={i.name} picture={i.picture} /><span><b className="two">{i.name}</b><span className="prices"><small>Sales Price<b>{money(i.salePrice)}</b></small><small>Purchase Price<b>{money(i.purchasePrice)}</b></small></span></span><span className="bal">{i.kind === 'service' ? <small>Service</small> : <><b className={isLow(i) ? 'out' : ''}>{stockText(st.get(i.id) ?? 0)}</b><small>{i.unit}</small></>}</span></a>{i.kind === 'product' && <button type="button" className="icon-btn adj" aria-label={`Adjust stock of ${i.name}`} onClick={() => setAdj(i)}><SlidersHorizontal /></button>}</li>)}</ul>{list.length > n && <button type="button" className="btn" onClick={() => setN(n + 60)}>Show more</button>}
        <section className="card made"><b>Add Multiple Items at once</b><button type="button" className="btn small" onClick={() => setOpen('load')}><Plus aria-hidden />Add Bulk Items</button></section></>
      : <section className="card">{list.length ? <Grid heads={[{ h: 'Item name' }, { h: 'Item code', wide: true }, { h: 'Stock', r: true }, { h: 'Selling price', r: true }, { h: 'Purchase price', r: true, wide: true }]} rows={list.map(i => ({ id: i.id, href: `#/item/${i.id}`, cells: [<>{i.name}{i.category && <small>{i.category}</small>}</>, i.sku, i.kind === 'service' ? 'Service' : <span key="s" className={isLow(i) ? 'out' : ''}>{qtyText(st.get(i.id) ?? 0)} {unitWord(i.unit)}</span>, money(i.salePrice), money(i.purchasePrice)] }))} />
      : live.length ? <Empty title="Nothing found" text="Try a shorter name, or choose all categories." /> : <Empty title="No items yet" text="Add what you sell. Stock goes up when you buy and down when you sell." />}</section>}
    {adj && <AdjustModal item={adj} onClose={() => setAdj(null)} />}
    {open === 'new' && <ItemForm onClose={close} />}{open === 'labels' && <Labels start={[]} onClose={close} />}{open === 'prices' && <BulkPrices onClose={close} />}
    {open === 'load' && <ImportModal title="Add many items" about="Only the name is needed. Columns can be in any order." sample="Item name, Item code, HSN, Selling price, Purchase price, MRP, GST %, Opening stock, Unit, Category" read={x => itemsFrom(x, s)} onSave={xs => act(x => ({ ...x, items: [...x.items, ...xs] }), `${xs.length} items added`)} onClose={close} />}
  </Page>
}

export function Godowns() {
  const s = useStore(), at = derive(s).at, [g, setG] = useState<{ id: string; name: string; address: string } | null>(null), [mv, setMv] = useState<{ itemId: string; from: string; to: string; qty: number; date: string } | null>(null)
  const places: [string, string][] = [['', 'Main location'], ...s.godowns.map((x): [string, string] => [x.id, x.name])], name = (id: string) => places.find(p => p[0] === id)?.[1] ?? 'Main location', item = s.items.find(i => i.id === mv?.itemId)
  const worth = (id: string) => s.items.reduce((a, i) => a + Math.round(Math.max(0, at.get(placeKey(i.id, id)) ?? 0) * i.purchasePrice), 0)
  return <Page title="Godowns" sub="Stock kept in more than one place" back="#/items" actions={<>{s.godowns.length > 0 && <button className="btn" onClick={() => setMv({ itemId: '', from: '', to: s.godowns[0].id, qty: 0, date: today() })}><ArrowLeftRight />Move stock</button>}<button className="btn primary" onClick={() => setG({ id: uid(), name: '', address: '' })}><Plus />Create godown</button></>}>
    <section className="card"><Grid heads={[{ h: 'Godown' }, { h: 'Address', wide: true }, { h: 'Stock value', r: true }]} rows={[{ id: '', name: 'Main location', address: s.business!.address }, ...s.godowns].map(x => ({ id: x.id || 'main', run: x.id ? () => setG(s.godowns.find(y => y.id === x.id)!) : undefined, cells: [x.name, x.address, money(worth(x.id))] }))} /><p className="sub">Choose the godown on each sales or purchase invoice. See item wise stock in <a className="link" href="#/reports/godowns">Stock Summary, Godown Wise</a>.</p></section>
    {s.moves.length > 0 && <section className="card"><h2>Stock moved</h2><ul className="rows">{s.moves.slice().reverse().slice(0, 50).map(m => <li key={m.id}><span>{s.items.find(i => i.id === m.itemId)?.name ?? 'Removed item'}<small>{niceDate(m.date)}, {name(m.from)} to {name(m.to)}</small></span><b>{qtyText(m.qty)}</b><button className="icon-btn" aria-label="Undo this move" onClick={() => act(x => ({ ...x, moves: x.moves.filter(y => y.id !== m.id) }), 'Move removed')}><Trash2 /></button></li>)}</ul></section>}
    {g && <Modal title={g.name || 'New godown'} onClose={() => setG(null)}><Form onSave={() => { if (act(x => saveGodown(x, g), 'Godown saved')) setG(null) }}><div className="grid"><Field label="Godown name" wide><input required autoFocus autoComplete="off" value={g.name} onChange={e => setG({ ...g, name: e.target.value })} /></Field><Field label="Address" wide><textarea rows={2} value={g.address} onChange={e => setG({ ...g, address: e.target.value })} /></Field></div><div className="modal-foot">{s.godowns.some(x => x.id === g.id) && <button type="button" className="btn danger" onClick={() => { if (act(x => deleteGodown(x, g.id), 'Godown deleted')) setG(null) }}>Delete</button>}<button className="btn primary">Save</button></div></Form></Modal>}
    {mv && <Modal title="Move stock" onClose={() => setMv(null)}><Form onSave={() => { if (act(x => moveStock(x, mv), 'Stock moved')) setMv(null) }}><div className="grid">
      <Group label="Item" wide>{item ? <div className="chosen"><span>{item.name}<small>{qtyText(at.get(placeKey(item.id, mv.from)) ?? 0)} {unitWord(item.unit)} in {name(mv.from)}</small></span><button type="button" className="btn small" onClick={() => setMv({ ...mv, itemId: '' })}>Change</button></div> : <Picker autoFocus placeholder="Find an item" options={s.items.filter(i => i.kind === 'product' && !i.archived).map(i => ({ id: i.id, name: i.name, code: i.sku }))} onPick={itemId => setMv({ ...mv, itemId })} />}</Group>
      <Group label="From"><Choice label="From" value={mv.from} options={places} onChange={from => setMv({ ...mv, from })} /></Group><Group label="To"><Choice label="To" value={mv.to} options={places} onChange={to => setMv({ ...mv, to })} /></Group><Field label="How many?"><NumInput value={mv.qty} onChange={qty => setMv({ ...mv, qty: Math.abs(qty) })} /></Field><Group label="Date"><DateField label="Date" value={mv.date} onChange={date => setMv({ ...mv, date })} /></Group></div><div className="modal-foot"><button className="btn primary">Move</button></div></Form></Modal>}
  </Page>
}
