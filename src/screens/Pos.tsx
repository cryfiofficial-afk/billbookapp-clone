import { useState } from 'react'
import { commit, getState, useStore } from '../store.ts'
import { Empty, Field, Fold, NumInput, Page, Picker, Stepper, go, toast } from '../ui.tsx'
import { unitWord } from '../domain/types.ts'
import type { Line, Mode } from '../domain/types.ts'
import { calcBill } from '../domain/calc.ts'
import { derive, saveDoc } from '../domain/ledger.ts'
import { money, qtyText } from '../domain/util.ts'
import { blank, lineFor } from './Docs.tsx'
import { ModeSelect } from './Money.tsx'

export function Pos() {
  const s = useStore(), b = s.business!, st = derive(s).stock
  const [lines, setLines] = useState<Line[]>([]), [mode, setMode] = useState<Mode>('Cash'), [cat, setCat] = useState(''), [given, setGiven] = useState(0), [disc, setDisc] = useState(0)
  const live = s.items.filter(i => !i.archived), cats = [...new Set(live.map(i => i.category))].filter(Boolean)
  const draft = { ...blank('sale', b), dueDate: '', lines, disc }, total = calcBill(draft).total
  const add = (id: string) => setLines(ls => ls.some(l => l.itemId === id) ? ls.map(l => (l.itemId === id ? { ...l, qty: l.qty + 1 } : l)) : [...ls, lineFor(live.find(i => i.id === id)!, 'sale', b)])
  // Empty while typing a new number is fine; the minus button at 1 takes the item off the bill.
  const qty = (l: Line, n: number) => setLines(ls => n === 0 && l.qty === 1 ? ls.filter(x => x.itemId !== l.itemId) : ls.map(x => (x.itemId === l.itemId ? { ...x, qty: n } : x)))
  const save = () => { try { const r = saveDoc(getState(), draft, { amount: total, mode }); commit(r.state); toast(`Saved. Number ${r.doc.number}`); go(`/doc/${r.doc.id}`) } catch (e) { toast((e as Error).message, true) } }
  return <Page title="Quick cash sale" sub="Tap the items, then take the money" back="#/"><div className="pos">
    <section><Picker placeholder="Find or scan an item" options={live.map(i => ({ id: i.id, name: i.name, code: i.sku, meta: money(i.salePrice) }))} onPick={add} />
      {cats.length > 1 && <div className="chips">{['', ...cats].map(c => <button key={c} aria-pressed={c === cat} onClick={() => setCat(c)}>{c || 'All'}</button>)}</div>}
      {live.length ? <div className="tiles">{live.filter(i => !cat || i.category === cat).map(i => { const n = lines.find(l => l.itemId === i.id)?.qty; return <button key={i.id} className={n ? 'on' : ''} onClick={() => add(i.id)}><span>{i.name}</span><b>{money(i.salePrice)}</b><small>{i.kind === 'service' ? 'Service' : `${qtyText(st.get(i.id) ?? 0)} ${unitWord(i.unit)} left`}</small>{n ? <i>{qtyText(n)}</i> : null}</button> })}</div>
        : <Empty title="No items yet" text="Add your items first. Then you can tap them here to sell."><a className="btn primary" href="#/items">Add items</a></Empty>}</section>
    <section className="card cart"><h2>This bill</h2>
      {lines.length ? <><ul className="rows">{lines.map(l => <li key={l.itemId}><span>{l.name}<small>{money(l.rate)} each</small></span><Stepper name={l.name} value={l.qty} onChange={n => qty(l, n)} /></li>)}</ul>
        <div className="total"><span>Total</span><b>{money(total)}</b></div>
        <ModeSelect value={mode} onChange={setMode} />
        {mode === 'Cash' && <Field label="Customer gave (if you need change)"><NumInput moneyValue value={given} onChange={setGiven} /></Field>}
        {mode === 'Cash' && given > total && <p className="change">Give back <b>{money(given - total)}</b></p>}
        <Fold title="Give a discount"><Field label="Discount %"><NumInput value={disc} onChange={setDisc} /></Field></Fold>
        <button className="btn primary big" onClick={save}>Take {money(total)}</button></> : <p className="sub">Tap an item to add it here.</p>}</section>
  </div></Page>
}
