import { useEffect, useState } from 'react'
import { Delete, Settings } from 'lucide-react'
import { staffMode } from '../store.ts'
import { Field, Form, Modal, NumInput, Page, toast } from '../ui.tsx'
import { calcStart, calcValue, press } from '../domain/keys.ts'
import { PaymentForm } from './Money.tsx'

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 }), saved = () => { try { return Number(localStorage.getItem('galla-gst')) || 12 } catch { return 12 } }
const KEYS: [string, string][] = [['7', ''], ['8', ''], ['9', ''], ['%', 'op'], ['AC', 'ac'], ['4', ''], ['5', ''], ['6', ''], ['-', 'op'], ['÷', 'op'], ['1', ''], ['2', ''], ['3', ''], ['+', 'op tall'], ['×', 'op'], ['0', ''], ['00', ''], ['.', ''], ['=', 'op']]
const typed: Record<string, string> = { Enter: '=', '*': '×', x: '×', '/': '÷', Backspace: '⌫', Delete: 'AC', c: 'AC' }
/** A counter calculator. Cash IN and Cash OUT carry the number to a payment. */
export function Calculator() {
  const [s, set] = useState(calcStart), [rate, setRate] = useState(saved), [ask, setAsk] = useState(false), [draft, setDraft] = useState(rate), [pay, setPay] = useState<'in' | 'out' | ''>('')
  const hit = (k: string) => set(x => press(x, k)), v = calcValue(s), paise = Math.max(0, Math.round(v * 100)), show = (t: string) => { const [a, b] = t.split('.'); return inr.format(Number(a)) + (b === undefined ? '' : `.${b}`) }
  useEffect(() => {
    if (ask || pay) return
    const f = (e: KeyboardEvent) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = typed[e.key] ?? e.key; if (/^(\d|[-+.%=×÷⌫]|AC)$/.test(k)) { e.preventDefault(); hit(k) } }
    addEventListener('keydown', f); return () => removeEventListener('keydown', f)
  }, [ask, pay])
  const key = (k: string, c = '', label = k, does = k) => <button type="button" key={k} className={c} aria-label={label} onClick={() => hit(does)}>{k}</button>
  return <Page look="calc" title="Calculator" back="#/more" tools={<button type="button" className="icon-btn" aria-label="GST rate for the +GST key" onClick={() => { setDraft(rate); setAsk(true) }}><Settings /></button>}>
    <section className="screen" aria-live="polite"><small>{s.acc !== null && s.op ? `${inr.format(s.acc)} ${s.op}` : s.note || '\u00a0'}</small><b>{s.fresh && s.op ? inr.format(v) : s.cur ? show(s.cur) : '0'}</b><button type="button" className="icon-btn" aria-label="Erase one" onClick={() => hit('⌫')}><Delete /></button></section>
    <div className="keys top">{key('GT', '', 'Grand total')}{key('MU', '', 'Mark up')}<button type="button" className="cash in" onClick={() => (paise > 0 ? setPay('in') : toast('Type the amount first.', true))}>Cash IN</button><button type="button" className="cash out" disabled={!!staffMode()} onClick={() => (paise > 0 ? setPay('out') : toast('Type the amount first.', true))}>Cash OUT</button></div>
    <div className="keys">{['+3%', '+5%', '+18%', '+40%'].map(k => key(k, '', `Add ${k.slice(1)} GST`))}{key('+GST', '', `Add ${rate}% GST`, `+${rate}%`)}{['-3%', '-5%', '-18%', '-40%'].map(k => key(k, '', `Take out ${k.slice(1)} GST`))}{key('-GST', '', `Take out ${rate}% GST`, `-${rate}%`)}
      {KEYS.map(([k, c]) => key(k, c || 'num'))}</div>
    {pay && <PaymentForm dir={pay} amount={paise} onClose={() => setPay('')} onDone={() => set(calcStart)} />}
    {ask && <Modal title="Rate for the +GST key" onClose={() => setAsk(false)}><Form onSave={() => { const r = Math.min(100, Math.max(0, draft)) || 12; setRate(r); try { localStorage.setItem('galla-gst', String(r)) } catch { /* only until closed */ } setAsk(false) }}><Field label="GST %"><NumInput autoFocus value={draft} onChange={setDraft} /></Field><div className="modal-foot"><button className="btn primary big">Save</button></div></Form></Modal>}
  </Page>
}
