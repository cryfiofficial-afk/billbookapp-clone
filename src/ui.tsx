import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Search, X } from 'lucide-react'
import { SyncChip } from './screens/Cloud.tsx'
import { commit, getState } from './store.ts'
import type { State } from './domain/types.ts'
import type { PayStatus } from './domain/ledger.ts'
import { toPaise } from './domain/util.ts'

export const go = (h: string) => { location.hash = h }

/* Toasts */
let show: (m: string, bad?: boolean) => void = () => {}
export const toast = (m: string, bad = false) => show(m, bad)
export function Toaster() {
  const [t, set] = useState<{ m: string; bad: boolean; k: number } | null>(null)
  useEffect(() => { show = (m, bad = false) => set({ m, bad, k: Date.now() }) }, [])
  useEffect(() => { if (t) { const h = setTimeout(() => set(null), t.bad ? 6000 : 3000); return () => clearTimeout(h) } }, [t])
  return <div className="toasts" role="status" aria-live="polite">{t && <div key={t.k} className={t.bad ? 'toast bad' : 'toast'}>{t.m}</div>}</div>
}
/** Runs an action on the latest state and saves it. Rule violations become a message. */
export function act(fn: (s: State) => State, done?: string): boolean {
  try { commit(fn(getState())); if (done) toast(done); return true } catch (e) { toast((e as Error).message, true); return false }
}

export function Page({ title, back, actions, children }: { title: string; back?: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Galla` }, [title])
  return <div className="page">
    <header className="head">
      {back && <a className="icon-btn" href={back} aria-label="Back"><ArrowLeft /></a>}
      <h1>{title}</h1><SyncChip /><div className="actions">{actions}</div>
    </header>{children}
  </div>
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onKeyDown={e => e.stopPropagation()}>
    <div className="modal-head"><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X /></button></div>{children}
  </dialog>
}
export function Field({ label, hint, error, wide, children }: { label: string; hint?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return <label className={wide ? 'field wide' : 'field'}><span>{label}</span>{children}{error ? <small className="err">{error}</small> : hint && <small>{hint}</small>}</label>
}
/** Keeps what you typed ("12.") while reporting a clean number. */
export function NumInput({ value, onChange, moneyValue, ...rest }: { value: number; onChange: (n: number) => void; moneyValue?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const parse = (s: string) => (moneyValue ? toPaise(s) : Number(s) || 0)
  const text = (n: number) => (n ? String(moneyValue ? n / 100 : n) : '')
  const [t, set] = useState(text(value))
  if (parse(t) !== value) set(text(value))
  return <input inputMode="decimal" placeholder="0" {...rest} value={t} onFocus={e => e.target.select()}
    onChange={e => { const s = e.target.value.replace(/,/g, ''); if (/^-?\d*\.?\d*$/.test(s)) { set(s); onChange(parse(s)) } }} />
}
export function SearchBox({ value, onChange, label }: { value: string; onChange: (s: string) => void; label: string }) {
  return <div className="search"><Search aria-hidden /><input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} /></div>
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>
}
export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => <div className="empty"><strong>{title}</strong><p>{text}</p>{children}</div>
const TONE: Record<PayStatus, string> = { Paid: 'good', 'Part paid': 'warn', Unpaid: 'warn', Overdue: 'bad', Cancelled: 'mute', Open: 'info', Converted: 'good', Issued: 'info' }
export const Badge = ({ s }: { s: PayStatus }) => <span className={`badge ${TONE[s]}`}>{s}</span>

export interface Option { id: string; name: string; meta?: string; code?: string }
/** Type-to-search picker. Enter picks the top match, and an exact code (barcode scanner) always wins. */
export function Picker({ options, onPick, onCreate, placeholder, createLabel, autoFocus }: { options: Option[]; onPick: (id: string) => void; onCreate?: (name: string) => void; placeholder: string; createLabel?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0)
  const id = useId(), k = q.trim().toLowerCase()
  const exact = k ? options.filter(o => o.code?.toLowerCase() === k) : []
  const list = exact.length ? exact : options.filter(o => !k || `${o.name} ${o.meta ?? ''} ${o.code ?? ''}`.toLowerCase().includes(k)).slice(0, 40)
  const n = list.length + (onCreate ? 1 : 0)
  const choose = (i: number) => {
    if (i < list.length) onPick(list[i].id); else if (onCreate) onCreate(q.trim()); else return
    setQ(''); setAt(0); setOpen(false)
  }
  return <div className="picker" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <Search aria-hidden />
    <input role="combobox" aria-expanded={open} aria-controls={id} aria-activedescendant={open && n ? `${id}-${at}` : undefined} aria-label={placeholder} placeholder={placeholder} value={q} autoFocus={autoFocus} autoComplete="off"
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={e => { setQ(e.target.value); setAt(0); setOpen(true) }}
      onKeyDown={e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(Math.min(n - 1, at + 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) }
        else if (e.key === 'Enter') { e.preventDefault(); if (open && n && (k || at)) choose(at) }
        else if (e.key === 'Escape') setOpen(false)
      }} />
    {open && <ul id={id} role="listbox">
      {list.map((o, i) => <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={e => { e.preventDefault(); choose(i) }}><span>{o.name}</span><small>{o.meta}</small></li>)}
      {onCreate && <li id={`${id}-${list.length}`} role="option" aria-selected={at === list.length} className="create" onMouseDown={e => { e.preventDefault(); choose(list.length) }}>{createLabel}{q.trim() && ` “${q.trim()}”`}</li>}
      {!n && <li className="none">No matches</li>}
    </ul>}
  </div>
}
