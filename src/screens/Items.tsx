import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore } from '../store.ts'
import { Empty, Field, Modal, NumInput, Page, SearchBox, Seg, act } from '../ui.tsx'
import { DOC, GST_RATES, UNITS } from '../domain/types.ts'
import type { Item } from '../domain/types.ts'
import { adjustStock, derive, removeItem, saveItem } from '../domain/ledger.ts'
import { money, niceDate, qtyText, today, uid } from '../domain/util.ts'

export function ItemForm({ item, name = '', onClose, onSaved }: { item?: Item; name?: string; onClose: () => void; onSaved?: (i: Item) => void }) {
  const s = useStore(), gst = s.business!.reg === 'regular'
  const [i, set] = useState<Item>(item ?? { id: uid(), name, kind: 'product', sku: '', hsn: '', unit: 'PCS', category: '', gst: gst ? 5 : 0, salePrice: 0, inclusive: true, purchasePrice: 0, openingStock: 0, lowStock: 0, archived: false })
  const up = (x: Partial<Item>) => set({ ...i, ...x })
  return <Modal title={item ? 'Edit item' : 'New item'} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); if (act(x => saveItem(x, i), 'Item saved')) { onSaved?.(i); onClose() } }}>
      <div className="grid">
        <Field label="Type" wide><Seg label="Type" value={i.kind} options={[['product', 'Product'], ['service', 'Service']]} onChange={v => up({ kind: v })} /></Field>
        <Field label="Name" wide><input required autoFocus value={i.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Sale price (₹)"><NumInput moneyValue value={i.salePrice} onChange={v => up({ salePrice: v })} /></Field>
        <Field label="Sale price is"><select value={i.inclusive ? '1' : '0'} onChange={e => up({ inclusive: e.target.value === '1' })}><option value="1">Including GST</option><option value="0">Before GST</option></select></Field>
        <Field label="GST rate" hint="Many textiles are 5%. Costlier pieces can be 18%, so confirm with your accountant."><select value={i.gst} onChange={e => up({ gst: Number(e.target.value) })}>{GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}</select></Field>
        <Field label={i.kind === 'service' ? 'SAC code' : 'HSN code'}><input inputMode="numeric" maxLength={8} value={i.hsn} onChange={e => up({ hsn: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Purchase price (₹)" hint={gst ? 'Before GST' : 'Including GST'}><NumInput moneyValue value={i.purchasePrice} onChange={v => up({ purchasePrice: v })} /></Field>
        <Field label="Unit"><select value={i.unit} onChange={e => up({ unit: e.target.value })}>{UNITS.map(u => <option key={u}>{u}</option>)}</select></Field>
        <Field label="Item code or barcode" hint="Click here and scan"><input value={i.sku} onChange={e => up({ sku: e.target.value.trim() })} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} /></Field>
        <Field label="Category"><input list="cats" value={i.category} onChange={e => up({ category: e.target.value })} /><datalist id="cats">{[...new Set(s.items.map(x => x.category))].filter(Boolean).map(c => <option key={c} value={c} />)}</datalist></Field>
        {i.kind === 'product' && <><Field label="Opening stock"><NumInput value={i.openingStock} onChange={v => up({ openingStock: v })} /></Field>
          <Field label="Low stock alert at"><NumInput value={i.lowStock} onChange={v => up({ lowStock: v })} /></Field></>}
      </div>
      <div className="modal-foot">{item && <button type="button" className="btn danger" onClick={() => { if (act(x => removeItem(x, i.id), 'Item removed. Old bills keep it.')) onClose() }}>Remove</button>}<button className="btn primary">Save item</button></div>
    </form>
  </Modal>
}

function StockModal({ item, onClose }: { item: Item; onClose: () => void }) {
  const s = useStore(), now = derive(s).stock.get(item.id) ?? 0
  const [dir, setDir] = useState<'add' | 'remove'>('add'), [qty, setQty] = useState(0), [reason, setReason] = useState('')
  const moves = [
    ...s.adjustments.filter(a => a.itemId === item.id).map(a => ({ date: a.date, what: a.reason || 'Adjustment', qty: a.qty })),
    ...s.docs.filter(d => !d.cancelled && DOC[d.type].stock).flatMap(d => d.lines.filter(l => l.itemId === item.id).map(l => ({ date: d.date, what: `${d.number}, ${d.partyName}`, qty: l.qty * DOC[d.type].stock }))),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50)
  return <Modal title={item.name} onClose={onClose}>
    <p className="stock-now"><b>{qtyText(now)} {item.unit}</b> in stock</p>
    <form onSubmit={e => { e.preventDefault(); if (act(x => adjustStock(x, { date: today(), itemId: item.id, qty: dir === 'add' ? qty : -qty, reason }), 'Stock updated')) { setQty(0); setReason('') } }}>
      <div className="grid"><Field label="Change" wide><Seg label="Change" value={dir} options={[['add', 'Add stock'], ['remove', 'Remove stock']]} onChange={setDir} /></Field>
        <Field label={`Quantity (${item.unit})`}><NumInput value={qty} onChange={v => setQty(Math.abs(v))} /></Field><Field label="Reason"><input value={reason} onChange={e => setReason(e.target.value)} placeholder="Damaged, recount" /></Field></div>
      <div className="modal-foot"><button className="btn primary">Update stock</button></div>
    </form>
    <h3>Stock history</h3><ul className="rows small">{moves.map((m, i) => <li key={i}><span>{m.what}<small>{niceDate(m.date)}</small></span><b className={m.qty > 0 ? 'in' : 'out'}>{m.qty > 0 ? '+' : '−'}{qtyText(Math.abs(m.qty))}</b></li>)}<li><span>Opening stock</span><b>{qtyText(item.openingStock)}</b></li></ul>
  </Modal>
}

export function Items() {
  const s = useStore(), st = derive(s).stock
  const [q, setQ] = useState(''), [f, setF] = useState<'all' | 'low'>('all'), [edit, setEdit] = useState<Item | 'new' | null>(null), [stock, setStock] = useState<Item | null>(null)
  const live = s.items.filter(i => !i.archived), isLow = (i: Item) => i.kind === 'product' && (st.get(i.id) ?? 0) <= i.lowStock
  const list = live.filter(i => (f === 'all' || isLow(i)) && `${i.name} ${i.sku} ${i.category} ${i.hsn}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
  return <Page title="Items" actions={<button className="btn primary" onClick={() => setEdit('new')}><Plus />New item</button>}>
    <div className="filters"><SearchBox value={q} onChange={setQ} label="Search name, code or category" /><Seg label="Show" value={f} options={[['all', 'All'], ['low', `Low stock (${live.filter(isLow).length})`]]} onChange={setF} /></div>
    <section className="card">{list.length ? <div className="scroll"><table className="stack"><thead><tr><th>Item</th><th>GST</th><th className="r">Sale price</th><th className="r">Purchase price</th><th className="r">In stock</th></tr></thead>
      <tbody>{list.map(i => <tr key={i.id}><td><button className="cell-link" onClick={() => setEdit(i)}>{i.name}</button><small>{[i.sku, i.category].filter(Boolean).join(', ')}</small></td><td data-l="GST">{i.gst}%</td><td className="r" data-l="Sale">{money(i.salePrice)}</td><td className="r" data-l="Purchase">{money(i.purchasePrice)}</td>
        <td className="r" data-l="Stock">{i.kind === 'service' ? 'Service' : <button className={isLow(i) ? 'btn small low' : 'btn small'} onClick={() => setStock(i)} aria-label={`Adjust stock of ${i.name}`}>{qtyText(st.get(i.id) ?? 0)} {i.unit}{isLow(i) && ', low'}</button>}</td></tr>)}</tbody></table></div>
      : live.length ? <Empty title="No matches" text="Try a shorter name or another filter." /> : <Empty title="No items yet" text="Add what you sell. Stock then goes up with purchases and down with sales." />}</section>
    {edit && <ItemForm item={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}{stock && <StockModal item={stock} onClose={() => setStock(null)} />}
  </Page>
}
