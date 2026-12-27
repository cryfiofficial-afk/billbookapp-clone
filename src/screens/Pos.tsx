import { useEffect, useRef, useState } from 'react'
import { Pause, Printer } from 'lucide-react'
import { commit, getState, useStore } from '../store.ts'
import { Empty, Field, Fold, NumInput, Page, Picker, Seg, Stepper, go, toast } from '../ui.tsx'
import { MODES, optOf, unitWord } from '../domain/types.ts'
import type { Line, Mode } from '../domain/types.ts'
import { calcBill } from '../domain/calc.ts'
import { derive, priceFor, saveDoc } from '../domain/ledger.ts'
import { addDays, money, qtyText, today } from '../domain/util.ts'
import { blank, lineFor, withParty, withQty } from './Docs.tsx'
import { PartyForm } from './Parties.tsx'

interface Cart { lines: Line[]; partyId: string; disc: number; mode: Mode; given: number; split: Partial<Record<Mode, number>> | null; pts: number }
const fresh = (): Cart => ({ lines: [], partyId: '', disc: 0, mode: 'Cash', given: 0, split: null, pts: 0 })
let kept: { carts: Cart[]; at: number } = { carts: [fresh()], at: 0 } // held bills stay while the app is open

export function Pos() {
  const s = useStore(), b = s.business!, d = derive(s), [all, setAll] = useState(kept), [cat, setCat] = useState(''), [add, setAdd] = useState<string | null>(null), cart = all.carts[all.at]
  kept = all
  const up = (x: Partial<Cart>) => setAll(a => ({ ...a, carts: a.carts.map((c, i) => (i === a.at ? { ...c, ...x } : c)) }))
  const live = s.items.filter(i => !i.archived), cats = [...new Set(live.map(i => i.category))].filter(Boolean), party = s.parties.find(p => p.id === cart.partyId), item = (id: string) => s.items.find(i => i.id === id)
  const draft = { ...blank('sale', b), ...(party ? { ...withParty(party, b), dueDate: addDays(today(), party.creditDays || b.dueDays) } : { dueDate: '' }), lines: cart.lines, disc: cart.disc }, total = calcBill(draft).total
  const points = party && optOf(b).loyalty ? Math.min(d.points.get(party.id) ?? 0, Math.floor(total / 100)) : 0, pts = Math.min(cart.pts, points), toPay = total - pts * 100
  const split = cart.split, paid = split ? MODES.reduce((a, m) => a + (split[m] ?? 0), 0) : toPay
  const addItem = (id: string) => { const i = live.find(x => x.id === id)!, l = cart.lines.find(x => x.itemId === id); up({ lines: l ? cart.lines.map(x => (x === l ? withQty(l, l.qty + 1, i, cart.partyId) : x)) : [...cart.lines, lineFor(i, 'sale', b, cart.partyId)] }) }
  // Empty while typing a new number is fine; the minus button at 1 takes the item off the bill.
  const qty = (l: Line, n: number) => up({ lines: cart.lines.map(x => (x === l ? withQty(l, n, item(l.itemId), cart.partyId) : x)) })
  const pick = (id: string) => { const p = getState().parties.find(x => x.id === id); up({ partyId: id, pts: 0, lines: cart.lines.map(l => { const i = item(l.itemId); return i && l.rate === priceFor(i, cart.partyId, l.qty) ? { ...l, rate: priceFor(i, p?.id ?? '', l.qty) } : l }) }) }
  const hold = () => { if (cart.lines.length) setAll(a => ({ carts: [...a.carts, fresh()], at: a.carts.length })); else toast('This bill is empty.', true) }
  const save = (print: boolean) => {
    if (!cart.lines.length) return toast('Tap an item first.', true)
    if (split && paid > toPay) return toast('The payments are more than the total.', true)
    try {
      const pays = split ? MODES.map(mode => ({ mode, amount: split[mode] ?? 0 })) : [{ mode: cart.mode, amount: toPay }]
      const r = saveDoc(getState(), draft, [...pays, ...(pts ? [{ mode: 'Cash' as Mode, amount: 0, disc: pts * 100, pts }] : [])]); commit(r.state); toast(`Saved. Number ${r.doc.number}`)
      const left = all.carts.filter((_, i) => i !== all.at); kept = { carts: left.length ? left : [fresh()], at: 0 }; setAll(kept)
      if (print) go(`/doc/${r.doc.id}?print=1`)
    } catch (e) { toast((e as Error).message, true) }
  }
  const keys = useRef({ hold, save }); keys.current = { hold, save }
  useEffect(() => { const f = (e: KeyboardEvent) => { const run = { F8: () => keys.current.hold(), F9: () => keys.current.save(false), F10: () => keys.current.save(true) }[e.key]; if (run && !document.querySelector('dialog[open]')) { e.preventDefault(); run() } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  return <Page title="POS Billing" sub="Tap or scan the items, then take the money" back="#/"><div className="pos">
    <section>{all.carts.length > 1 && <div className="chips">{all.carts.map((c, i) => <button key={i} aria-pressed={i === all.at} onClick={() => setAll({ ...all, at: i })}>Bill {i + 1}{c.lines.length > 0 && `, ${money(calcBill({ ...draft, lines: c.lines, disc: c.disc }).total)}`}</button>)}</div>}
      <Picker placeholder="Find or scan an item" options={live.map(i => ({ id: i.id, name: i.name, code: i.sku, meta: money(i.salePrice) }))} onPick={addItem} />
      {cats.length > 1 && <div className="chips">{['', ...cats].map(c => <button key={c} aria-pressed={c === cat} onClick={() => setCat(c)}>{c || 'All'}</button>)}</div>}
      {live.length ? <div className="tiles">{live.filter(i => !cat || i.category === cat).map(i => { const n = cart.lines.find(l => l.itemId === i.id)?.qty, have = d.stock.get(i.id) ?? 0; return <button key={i.id} className={n ? 'on' : ''} onClick={() => addItem(i.id)}>{i.picture && <img src={i.picture} alt="" />}<span>{i.name}</span><b>{money(i.salePrice)}</b><small className={i.kind === 'product' && have <= 0 ? 'out' : ''}>{i.kind === 'service' ? 'Service' : `${qtyText(have)} ${unitWord(i.unit)} left`}</small>{n ? <i>{qtyText(n)}</i> : null}</button> })}</div>
        : <Empty title="No items yet" text="Add your items first. Then you can tap them here to sell."><a className="btn primary" href="#/items">Add items</a></Empty>}
      {cart.lines.length > 0 && <button className="btn primary big tocart" onClick={() => document.querySelector('.cart')?.scrollIntoView({ behavior: 'smooth' })}>See the bill, {money(toPay)}</button>}</section>
    <section className="card cart"><div className="cart-head"><h2>This bill</h2><button className="btn small" onClick={hold}><Pause />Hold<kbd>F8</kbd></button></div>
      {party ? <div className="chosen"><span>{party.name}<small>{party.phone}{points > 0 && ` ${points} points`}</small></span><button className="btn small" onClick={() => pick('')}>Remove</button></div> : <Picker placeholder="Cash customer, or find a name" createLabel="Add new customer" options={s.parties.filter(p => p.kind === 'customer' && !p.off).map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={pick} onCreate={setAdd} />}
      {cart.lines.length ? <><ul className="rows">{cart.lines.map(l => { const i = item(l.itemId), short = i?.kind === 'product' && l.qty > (d.stock.get(l.itemId) ?? 0); return <li key={l.itemId}><span>{l.name}<small className={short ? 'out' : ''}>{short ? `Only ${qtyText(d.stock.get(l.itemId) ?? 0)} in stock` : `${money(l.rate)} each`}</small></span><Stepper name={l.name} value={l.qty} onChange={n => qty(l, n)} onRemove={() => up({ lines: cart.lines.filter(x => x !== l) })} /></li> })}</ul>
        <div className="total"><span>Total</span><b>{money(toPay)}</b></div>
        {split ? <div className="grid">{MODES.filter(m => m !== 'Cheque').map(m => <Field key={m} label={m}><NumInput moneyValue value={split[m] ?? 0} onChange={v => up({ split: { ...split, [m]: v } })} /></Field>)}<p className={`wide ${paid === toPay ? 'in' : 'out'}`}>{paid === toPay ? 'All paid' : paid > toPay ? `${money(paid - toPay)} too much` : `${money(toPay - paid)} left${party ? `, ${party.name} pays later` : '. Choose a name if they pay later'}`}</p></div>
          : <><Seg label="Payment mode" value={cart.mode} options={MODES.map(m => [m, m])} onChange={mode => up({ mode })} />
            {cart.mode === 'Cash' && <Field label="Customer gave (if you need change)"><NumInput moneyValue value={cart.given} onChange={given => up({ given })} /></Field>}
            {cart.mode === 'Cash' && cart.given > toPay && <p className="change">Give back <b>{money(cart.given - toPay)}</b></p>}</>}
        <Fold title="Discount and more" about="Split payment, pay later, points" open={!!split}><Field label="Discount %"><NumInput value={cart.disc} onChange={v => up({ disc: Math.min(100, v) })} /></Field>{points > 0 && <Field label="Use reward points" hint={`Up to ${points}. 1 point = ₹1`}><NumInput value={pts} onChange={v => up({ pts: Math.max(0, Math.floor(v)) })} /></Field>}
          <button className="btn" onClick={() => up({ split: split ? null : { Cash: 0 } })}>{split ? 'One payment only' : 'Split payment or pay later'}</button></Fold>
        <button className="btn primary big" onClick={() => save(true)}><Printer />Save and print<kbd>F10</kbd></button><button className="btn big" onClick={() => save(false)}>Save, next bill<kbd>F9</kbd></button></> : <p className="sub">Tap an item to add it here.</p>}</section>
  </div>{add !== null && <PartyForm name={add} onClose={() => setAdd(null)} onSaved={pick} />}</Page>
}
