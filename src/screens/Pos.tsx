import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { commit, getState, useStore } from '../store.ts'
import { Empty, NumInput, Page, Picker, Seg, go, toast } from '../ui.tsx'
import { MODES } from '../domain/types.ts'
import type { Line, Mode } from '../domain/types.ts'
import { calcBill } from '../domain/calc.ts'
import { derive, saveDoc } from '../domain/ledger.ts'
import { money, qtyText } from '../domain/util.ts'
import { blank, lineFor } from './Docs.tsx'

export function Pos() {
  const s = useStore(), b = s.business!, st = derive(s).stock
  const [lines, setLines] = useState<Line[]>([]), [mode, setMode] = useState<Mode>('Cash'), [cat, setCat] = useState(''), [given, setGiven] = useState(0), [disc, setDisc] = useState(0)
  const live = s.items.filter(i => !i.archived), cats = [...new Set(live.map(i => i.category))].filter(Boolean)
  const draft = { ...blank('sale', b), dueDate: '', lines, disc }, total = calcBill(draft).total
  const add = (id: string) => setLines(ls => ls.some(l => l.itemId === id) ? ls.map(l => (l.itemId === id ? { ...l, qty: l.qty + 1 } : l)) : [...ls, lineFor(live.find(i => i.id === id)!, 'sale', b)])
  const qty = (id: string, n: number) => setLines(ls => ls.flatMap(l => (l.itemId !== id ? [l] : n > 0 ? [{ ...l, qty: n }] : [])))
  const save = () => { try { const r = saveDoc(getState(), draft, { amount: total, mode }); commit(r.state); toast(`${r.doc.number} saved`); go(`/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) } }
  return <Page title="Counter sale"><div className="pos">
    <section><Picker autoFocus placeholder="Scan a barcode or search" options={live.map(i => ({ id: i.id, name: i.name, code: i.sku, meta: money(i.salePrice) }))} onPick={add} />
      {cats.length > 1 && <div className="chips">{['', ...cats].map(c => <button key={c} aria-pressed={c === cat} onClick={() => setCat(c)}>{c || 'All'}</button>)}</div>}
      {live.length ? <div className="tiles">{live.filter(i => !cat || i.category === cat).map(i => <button key={i.id} onClick={() => add(i.id)}><span>{i.name}</span><b>{money(i.salePrice)}</b><small>{i.kind === 'service' ? 'Service' : `${qtyText(st.get(i.id) ?? 0)} ${i.unit} left`}</small></button>)}</div>
        : <Empty title="No items to sell yet" text="Add your items first, then tap or scan them here."><a className="btn primary" href="#/items">Go to items</a></Empty>}</section>
    <section className="card cart"><h2>This bill</h2>
      {lines.length ? <ul className="rows">{lines.map(l => <li key={l.itemId}><span>{l.name}<small>{money(l.rate)} each</small></span><div className="step"><button aria-label={`One less ${l.name}`} onClick={() => qty(l.itemId, l.qty - 1)}><Minus /></button><NumInput aria-label={`Quantity of ${l.name}`} value={l.qty} onChange={n => setLines(ls => ls.map(x => x.itemId === l.itemId ? { ...x, qty: n } : x))} /><button aria-label={`One more ${l.name}`} onClick={() => qty(l.itemId, l.qty + 1)}><Plus /></button></div></li>)}</ul> : <p className="sub">Tap an item to add it.</p>}
      <div className="sums"><div><label htmlFor="pd">Discount %</label><NumInput id="pd" value={disc} onChange={setDisc} /></div><div className="grand"><span>Total</span><b>{money(total)}</b></div>
        <Seg label="Paid by" value={mode} options={MODES.slice(0, 4).map(m => [m, m])} onChange={setMode} />
        {mode === 'Cash' && <div><label htmlFor="gv">Cash given (₹)</label><NumInput id="gv" moneyValue value={given} onChange={setGiven} /></div>}{mode === 'Cash' && given >= total && total > 0 && <div><span>Change to return</span><b>{money(given - total)}</b></div>}
        <button className="btn primary big" disabled={!lines.length} onClick={save}>Take {money(total)}</button></div></section>
  </div></Page>
}
