import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { useStore } from '../store.ts'
import { Choice, Empty, Field, Fold, Form, Group, Modal, NumInput, Page, SearchBox, Seg, act } from '../ui.tsx'
import { DOC, GST_RATES, UNITS, unitWord } from '../domain/types.ts'
import type { Item } from '../domain/types.ts'
import { adjustStock, derive, removeItem, saveItem } from '../domain/ledger.ts'
import { money, niceDate, qtyText, today, uid } from '../domain/util.ts'

export function ItemForm({ item, name = '', onClose, onSaved }: { item?: Item; name?: string; onClose: () => void; onSaved?: (i: Item) => void }) {
  const s = useStore(), gst = s.business!.reg === 'regular'
  const [i, set] = useState<Item>(item ?? { id: uid(), name, kind: 'product', sku: '', hsn: '', unit: 'PCS', category: '', gst: gst ? 5 : 0, salePrice: 0, inclusive: true, purchasePrice: 0, openingStock: 0, lowStock: 0, archived: false })
  const up = (x: Partial<Item>) => set({ ...i, ...x }), cats = [...new Set(s.items.map(x => x.category))].filter(c => c && c !== i.category)
  return <Modal title={item ? `Change ${item.name}` : 'New item'} onClose={onClose}>
    <Form onSave={() => { if (act(x => saveItem(x, i), `${i.name.trim()} saved`)) { onSaved?.(i); onClose() } }}>
      <div className="grid">
        <Field label="Item name" wide><input required autoFocus autoComplete="off" value={i.name} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Selling price"><NumInput moneyValue value={i.salePrice} onChange={v => up({ salePrice: v })} /></Field>
        <Group label="Sold by"><Choice label="Sold by" value={i.unit} options={UNITS.map(u => [u, unitWord(u)])} onChange={v => up({ unit: v })} /></Group>
        {gst && <Group label="Is GST inside that price?" wide><Seg label="Is GST inside that price?" value={i.inclusive ? '1' : '0'} options={[['1', 'Yes, included'], ['0', 'No, add it extra']]} onChange={v => up({ inclusive: v === '1' })} /></Group>}
        <Group label="GST rate" hint="Many textiles are 5%. Please confirm with your accountant."><Choice label="GST rate" value={String(i.gst)} options={GST_RATES.map(r => [String(r), r ? `${r}%` : 'No GST (0%)'])} onChange={v => up({ gst: Number(v) })} /></Group>
        <Field label={i.kind === 'service' ? 'SAC code' : 'HSN code'} hint="GST code for this item. Ask your accountant."><input inputMode="numeric" autoComplete="off" maxLength={8} value={i.hsn} onChange={e => up({ hsn: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Buying price" hint={gst ? 'Without GST. Used to work out profit.' : 'Used to work out profit.'}><NumInput moneyValue value={i.purchasePrice} onChange={v => up({ purchasePrice: v })} /></Field>
        {i.kind === 'product' && <Field label={item ? 'Stock when you started' : 'How many you have now'}><NumInput value={i.openingStock} onChange={v => up({ openingStock: v })} /></Field>}
      </div>
      <Fold title="Barcode, group and stock warning" about="Only if you need it"><div className="grid">
        <Field label="Barcode or item code" hint="Tap here, then scan"><input autoComplete="off" value={i.sku} onChange={e => up({ sku: e.target.value.trim() })} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} /></Field>
        {i.kind === 'product' && <Field label="Warn me when stock falls to"><NumInput value={i.lowStock} onChange={v => up({ lowStock: v })} /></Field>}
        <div className="wide"><Field label="Group" hint="Like Towels or Bedsheets"><input autoComplete="off" value={i.category} onChange={e => up({ category: e.target.value })} /></Field>{cats.length > 0 && <div className="chips">{cats.slice(0, 8).map(c => <button type="button" key={c} onClick={() => up({ category: c })}>{c}</button>)}</div>}</div>
        <Group label="What is it?" wide><Seg label="What is it?" value={i.kind} options={[['product', 'Goods'], ['service', 'Work or service']]} onChange={v => up({ kind: v })} /></Group>
      </div></Fold>
      <div className="modal-foot">{item && <button type="button" className="btn danger" onClick={() => { if (act(x => removeItem(x, i.id), 'Item removed. Old bills still show it.')) onClose() }}>Remove</button>}<button className="btn primary">Save item</button></div>
    </Form>
  </Modal>
}

function StockModal({ item, onEdit, onClose }: { item: Item; onEdit: () => void; onClose: () => void }) {
  const s = useStore(), now = derive(s).stock.get(item.id) ?? 0, u = unitWord(item.unit)
  const [dir, setDir] = useState<'add' | 'remove'>('add'), [qty, setQty] = useState(0), [reason, setReason] = useState('')
  const moves = [
    ...s.adjustments.filter(a => a.itemId === item.id).map(a => ({ date: a.date, what: a.reason || 'Corrected by hand', qty: a.qty })),
    ...s.docs.filter(d => !d.cancelled && DOC[d.type].stock).flatMap(d => d.lines.filter(l => l.itemId === item.id).map(l => ({ date: d.date, what: `${DOC[d.type].simple}, ${d.partyName}`, qty: l.qty * DOC[d.type].stock }))),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50)
  return <Modal title={item.name} onClose={onClose}>
    <div className="stock-now"><span>{item.kind === 'product' ? <><b>{qtyText(now)} {u}</b> in stock</> : 'Work or service, so no stock'}<small>Sell at {money(item.salePrice)}, bought at {money(item.purchasePrice)}, GST {item.gst}%</small></span><button type="button" className="btn" onClick={onEdit}><Pencil />Change item</button></div>
    {item.kind === 'product' && <><Fold title="Correct the stock" about="If the count in the shop is different">
      <Form onSave={() => { if (act(x => adjustStock(x, { date: today(), itemId: item.id, qty: dir === 'add' ? qty : -qty, reason }), 'Stock corrected')) { setQty(0); setReason('') } }}>
        <div className="grid"><Group label="What do you want to do?" wide><Seg label="What do you want to do?" value={dir} options={[['add', 'Add more'], ['remove', 'Take away']]} onChange={setDir} /></Group>
          <Field label={`How many (${u})`}><NumInput value={qty} onChange={v => setQty(Math.abs(v))} /></Field><Field label="Why?"><input autoComplete="off" value={reason} onChange={e => setReason(e.target.value)} placeholder="Damaged, counted again" /></Field></div>
        <div className="modal-foot"><button className="btn primary">Save stock</button></div>
      </Form></Fold>
      <h3>What came in and went out</h3><ul className="rows">{moves.map((m, i) => <li key={i}><span>{m.what}<small>{niceDate(m.date)}</small></span><b className={m.qty > 0 ? 'in' : 'out'}>{m.qty > 0 ? '+' : '−'}{qtyText(Math.abs(m.qty))}</b></li>)}<li><span>Stock when you started</span><b>{qtyText(item.openingStock)}</b></li></ul></>}
  </Modal>
}

export function Items({ show = '' }: { show?: string }) {
  const s = useStore(), st = derive(s).stock
  const [q, setQ] = useState(''), [f, setF] = useState<'all' | 'low'>(show === 'low' ? 'low' : 'all'), [edit, setEdit] = useState<Item | 'new' | null>(null), [open, setOpen] = useState('')
  const live = s.items.filter(i => !i.archived), isLow = (i: Item) => i.kind === 'product' && (st.get(i.id) ?? 0) <= i.lowStock, lows = live.filter(isLow).length
  const list = live.filter(i => (f === 'all' || isLow(i)) && `${i.name} ${i.sku} ${i.category} ${i.hsn}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), item = live.find(i => i.id === open)
  return <Page title="Items and stock" sub="Tap an item to see or change it" actions={<button className="btn primary" onClick={() => setEdit('new')}><Plus />Add item</button>}>
    {live.length > 0 && <SearchBox value={q} onChange={setQ} label="Find an item" />}
    {(lows > 0 || f === 'low') && <div className="chips"><button aria-pressed={f === 'all'} onClick={() => setF('all')}>All</button><button aria-pressed={f === 'low'} onClick={() => setF('low')}>Low stock ({lows})</button></div>}
    <section className="card">{list.length ? <ul className="rows">{list.map(i => <li key={i.id}><button type="button" className="row-btn" onClick={() => setOpen(i.id)}><span>{i.name}<small>{[`${money(i.salePrice)} each`, i.category].filter(Boolean).join(', ')}</small></span><span className="bal">{i.kind === 'service' ? <small>Service</small> : <><b className={isLow(i) ? 'out' : ''}>{qtyText(st.get(i.id) ?? 0)} {unitWord(i.unit)}</b><small>{isLow(i) ? 'Low stock' : 'in stock'}</small></>}</span></button></li>)}</ul>
      : live.length ? <Empty title="Nothing found" text="Try a shorter name, or press All." /> : <Empty title="No items yet" text="Add what you sell. Stock goes up when you buy and down when you sell." />}</section>
    {item && <StockModal item={item} onEdit={() => { setEdit(item); setOpen('') }} onClose={() => setOpen('')} />}{edit && <ItemForm item={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
  </Page>
}
