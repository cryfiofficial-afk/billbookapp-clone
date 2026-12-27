import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, CalendarDays, Check, ImagePlus, ScanLine, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Minus, Plus, Search, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { SyncChip } from './screens/Cloud.tsx'
import { commit, getState } from './store.ts'
import type { State } from './domain/types.ts'
import type { PayStatus } from './domain/ledger.ts'
import { addDays, isoDate, niceDate, toPaise, today } from './domain/util.ts'
import { isApp, scanCode } from './native.ts'

/* Every control here is our own. Do not use select, date inputs, datalist or the browser's error bubbles in screens. */

/** Three boxes in a pile */
export const Stack = (p: { 'aria-hidden'?: boolean }) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M8 3h8v8H8zM2.500 13h8v8h-8zM13.500 13h8v8h-8zM12 3v3M6.500 13v3M17.500 13v3" /></svg>

export const go = (h: string) => { location.hash = h }

/* Phone layout: the same width as in the styles */
const narrow = matchMedia('(max-width:860px)')
export const usePhone = () => useSyncExternalStore(f => { narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f) }, () => narrow.matches)

/* Back goes to the screen before, but never into a form that was already saved. */
const TABS = ['#/', '#/parties', '#/items', '#/grow', '#/more'], isForm = (h: string) => /^#\/(new|edit)\/|\/new$/.test(h)
let trail: string[] = []
export function visited() {
  const h = (location.hash || '#/').replace(/\?print(=1)?$/, '')
  if (TABS.includes(h)) trail = [h]
  else if (trail.at(-2) === h) trail.pop()
  else if (trail.at(-1) !== h) trail.push(h)
}
let guard: (() => boolean) | null = null
/** While `on`, Back calls `ask` first, so typed work is not lost. */
export function useGuard(on: boolean, ask: () => void) { useEffect(() => { if (!on) return; const g = () => { ask(); return true }; guard = g; return () => { if (guard === g) guard = null } }, [on]) }
export function goBack(up = '#/', sure = false) {
  if (!sure && guard?.()) return
  const from = trail.pop()
  while (trail.length && (isForm(trail.at(-1)!) || trail.at(-1) === from)) trail.pop()
  location.hash = trail.at(-1) ?? up
}
/** The phone's Back button. Says false when there is nowhere to go back to. */
export function phoneBack() {
  const win = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
  if (win) { win.dispatchEvent(new Event('cancel', { cancelable: true })); return true }
  const h = location.hash || '#/'
  if (h === '#/') return false
  if (TABS.includes(h)) go('/'); else goBack(document.querySelector('.back')?.getAttribute('href') ?? '#/')
  return true
}

/* Text size, remembered on this device */
export type Size = 'normal' | 'big' | 'huge'
export const textSize = (): Size => { try { return (localStorage.getItem('galla-size') as Size) || 'normal' } catch { return 'normal' } }
export const applySize = (v: Size = textSize()) => { document.documentElement.dataset.size = v; try { localStorage.setItem('galla-size', v) } catch { /* still applies until closed */ } }

/* Messages. A popover sits above open windows, so an error is never hidden behind one. */
let show: (m: string, bad?: boolean) => void = () => {}
export const toast = (m: string, bad = false) => show(m, bad)
export function Toaster() {
  const [t, set] = useState<{ m: string; bad: boolean; k: number } | null>(null), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { show = (m, bad = false) => set({ m, bad, k: Date.now() }) }, [])
  useEffect(() => {
    const el = ref.current
    try { el?.hidePopover() } catch { /* was not open */ }
    if (!t) return
    try { el?.showPopover() } catch { /* older browser: shown in place */ }
    const h = setTimeout(() => set(null), t.bad ? 8000 : 4000)
    return () => clearTimeout(h)
  }, [t])
  return <><Sure /><div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">{t && <div key={t.k} className={t.bad ? 'toast bad' : 'toast'}>{t.bad ? <X aria-hidden /> : <Check aria-hidden />}{t.m}</div>}</div></>
}
interface Question { title: string; text: string; yes: string; run: () => void; no?: string }
let askNow: (q: Question) => void = () => {}
/** Asks before anything is removed for good. */
export const sure = (title: string, text: string, yes: string, run: () => void) => askNow({ title, text, yes, run })
/** Before typed work is thrown away. */
export const leaving = (run: () => void) => askNow({ title: 'Leave without saving?', text: 'What you typed here will be lost.', yes: 'Leave', no: 'Keep working', run })
function Sure() {
  const [q, set] = useState<Question | null>(null)
  useEffect(() => { askNow = set }, [])
  return q && <Modal title={q.title} onClose={() => set(null)}><p>{q.text}</p><div className="modal-foot"><button type="button" className="btn" onClick={() => set(null)}>{q.no ?? 'No, keep it'}</button><button type="button" className="btn danger" onClick={() => { set(null); q.run() }}>{q.yes}</button></div></Modal>
}
/** Runs an action on the latest state and saves it. Rule violations become a message. */
export function act(fn: (s: State) => State, done?: string): boolean {
  try { commit(fn(getState())); if (done) toast(done); return true } catch (e) { toast((e as Error).message, true); return false }
}

/** `actions` are the main buttons: beside the title on a computer, floating at the bottom on a phone. `tools` are small ones that stay at the top. */
export function Page({ title, sub, back, root, look, tools, actions, children }: { look?: string; title: string; sub?: string; back?: string; root?: boolean; tools?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Galla` }, [title])
  return <div className={['page', actions && 'floats', look].filter(Boolean).join(' ')}>
    <header className="head">
      {!root && <a className={back ? 'back' : 'back only-phone'} href={back ?? '#/'} onClick={e => { e.preventDefault(); goBack(back) }}><ArrowLeft aria-hidden /><span>Back</span></a>}
      <div className="title"><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div><SyncChip />{tools && <div className="tools">{tools}</div>}{actions && <div className="actions">{actions}</div>}
    </header>{children}
  </div>
}
/** `full` fills a phone screen, with a back arrow like any other screen. */
export function Modal({ title, onClose, light, full, look, head, children }: { title: string; onClose: () => void; light?: boolean; full?: boolean; look?: string; head?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const typed = useRef(false)
  useEffect(() => { const el = ref.current!, f = (e: Event) => { if ((e.target as HTMLElement).closest('form')) typed.current = true }; el.showModal(); el.addEventListener('input', f); return () => el.removeEventListener('input', f) }, [])
  const shut = () => { if (typed.current) leaving(onClose); else onClose() }
  // In a portal, so a window opened from inside a form or label is not part of it.
  return createPortal(<dialog ref={ref} className={[full && 'full', look].filter(Boolean).join(' ') || undefined} aria-label={title} onCancel={e => { if (e.target !== e.currentTarget) return; e.preventDefault(); shut() }} onKeyDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (light && e.target === e.currentTarget) shut() }}>
    <div className="sheet-body"><div className="modal-head">{head ?? <h2>{title}</h2>}<button type="button" className="icon-btn" onClick={shut} aria-label="Close">{full && <ArrowLeft className="only-phone" />}<X /></button></div>{children}</div>
  </dialog>, document.body)
}
/** Checks required boxes itself and says what is missing next to the box. */
export function Form({ onSave, className, children }: { onSave: () => void; className?: string; children: ReactNode }) {
  return <form noValidate className={className} onSubmit={e => {
    e.preventDefault(); e.stopPropagation()
    const bad = e.currentTarget.querySelector<HTMLInputElement>('input:invalid,textarea:invalid')
    if (!bad) return onSave()
    const box = bad.closest('.field'), say = bad.validity.valueMissing ? 'Please fill this in' : 'Please check this'
    box?.setAttribute('data-bad', say); bad.setAttribute('aria-invalid', 'true')
    bad.addEventListener('input', () => { box?.removeAttribute('data-bad'); bad.removeAttribute('aria-invalid') }, { once: true })
    bad.focus(); toast(`${box?.querySelector('span')?.textContent?.replace('*', '') ?? 'One box'}: ${say.toLowerCase()}`, true)
  }}>{children}</form>
}
export function Field({ label, hint, error, wide, must, children }: { must?: boolean; label: string; hint?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return <label className={wide ? 'field wide' : 'field'}><span>{label}{must && <i className="must">*</i>}</span>{children}{error ? <small className="err">{error}</small> : hint && <small>{hint}</small>}</label>
}
/** Same look as Field, for controls made of buttons (a label would press the first one). */
export function Group({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return <div className={wide ? 'field wide' : 'field'}><span>{label}</span>{children}{hint && <small>{hint}</small>}</div>
}
/** Extra details, kept out of the way until wanted. */
export function Fold({ title, about, icon: Icon, open: start = false, children }: { icon?: LucideIcon; title: string; about?: string; open?: boolean; children: ReactNode }) {
  const [open, set] = useState(start)
  return <div className={open ? 'fold open' : 'fold'}><button type="button" aria-expanded={open} onClick={() => set(!open)}>{Icon && <Icon aria-hidden className="lead" />}<span>{title}{about && <small>{about}</small>}</span><ChevronDown aria-hidden /></button>{open && <div className="fold-in">{children}</div>}</div>
}
/** Keeps what you typed ("12.") while reporting a clean number. */
export function NumInput({ value, onChange, moneyValue, ...rest }: { value: number; onChange: (n: number) => void; moneyValue?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const parse = (s: string) => (moneyValue ? toPaise(s) : Number(s) || 0)
  const text = (n: number) => (n ? String(moneyValue ? n / 100 : n) : '')
  const [t, set] = useState(text(value))
  if (parse(t) !== value) set(text(value))
  const box = <input inputMode="decimal" placeholder="0" autoComplete="off" {...rest} value={t} onFocus={e => e.target.select()}
    onChange={e => { const s = e.target.value.replace(/,/g, ''); if (/^-?\d*\.?\d*$/.test(s)) { set(s); onChange(parse(s)) } }} />
  return moneyValue ? <span className="rupee"><i aria-hidden>₹</i>{box}</span> : box
}
/** A number saved when you leave the box, or the screen. An empty box on the way is never saved. */
export function LateNum({ value, onSave, max = Infinity, moneyValue }: { value: number; onSave: (v: number) => void; max?: number; moneyValue?: boolean }) {
  const [v, set] = useState(value), now = useRef(() => {})
  now.current = () => { const n = Math.min(max, Math.abs(v)) || value; if (n !== v) set(n); if (n !== value) onSave(n) }
  useEffect(() => () => now.current(), [])
  return <NumInput moneyValue={moneyValue} value={v} onChange={set} onBlur={() => now.current()} />
}
/** Password box with our own show button. */
export function Secret(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [on, set] = useState(false)
  return <span className="secret"><input {...props} type={on ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} /><button type="button" className="icon-btn" aria-label={on ? 'Hide password' : 'Show password'} onClick={e => { e.preventDefault(); set(!on) }}>{on ? <EyeOff /> : <Eye />}</button></span>
}
/** Minus and plus around a number. `onRemove` is for the minus button at 1, so an empty box while typing removes nothing. */
export function Stepper({ value, onChange, onRemove, name }: { value: number; onChange: (n: number) => void; onRemove?: () => void; name: string }) {
  return <div className="step"><button type="button" aria-label={`One less ${name}`} onClick={() => (onRemove && value <= 1 ? onRemove() : onChange(Math.max(0, value - 1)))}><Minus /></button><NumInput aria-label={`Quantity of ${name}`} value={value} onChange={onChange} /><button type="button" aria-label={`One more ${name}`} onClick={() => onChange(value + 1)}><Plus /></button></div>
}
export function SearchBox({ value, onChange, label }: { value: string; onChange: (s: string) => void; label: string }) {
  return <div className="search"><Search aria-hidden /><input value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} autoComplete="off" />{value && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => onChange('')}><X /></button>}</div>
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T | ''; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>
}
export function Switch({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => onChange(!on)}><i aria-hidden /><span>{children}</span></button>
}
/** One choice from a list, opened as large rows. Replaces the browser's dropdown. */
export function Choice<T extends string>({ label, value, options, onChange, disabled, face }: { label: string; value: T; options: [T, string, string?][]; onChange: (v: T) => void; disabled?: boolean; face?: ReactNode }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), cur = options.find(o => o[0] === value)
  const close = () => { setOpen(false); setQ('') }
  return <><button type="button" className={face ? 'pill' : 'pick'} aria-pressed={face ? value !== options[0][0] : undefined} disabled={disabled} aria-haspopup="dialog" aria-label={`${label}: ${cur?.[1] ?? 'choose'}`} onClick={e => { e.preventDefault(); setOpen(true) }}>{face ?? <><span>{cur?.[1] ?? 'Choose'}</span><ChevronDown aria-hidden /></>}</button>
    {open && <Modal light title={label} onClose={close}>{options.length > 10 && <SearchBox value={q} onChange={setQ} label="Type to find" />}
      <ul className="choices">{options.filter(o => o[1].toLowerCase().includes(q.trim().toLowerCase())).map(([v, l, about]) => <li key={v}><button type="button" aria-pressed={v === value} ref={el => { if (v === value && !q) el?.scrollIntoView({ block: 'nearest' }) }} onClick={() => { onChange(v); close() }}><span>{l}{about && <small>{about}</small>}</span>{v === value && <Check aria-hidden />}</button></li>)}</ul></Modal>}</>
}
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Our own calendar. `none` adds a button that clears the date. */
export function DateField({ label, value, onChange, none, small }: { label: string; value: string; onChange: (iso: string) => void; none?: string; small?: string }) {
  const [open, setOpen] = useState(false), t = today(), [ym, setYm] = useState((value || t).slice(0, 7)), [jump, setJump] = useState<'' | 'year' | 'month'>('')
  const [y, m] = ym.split('-').map(Number), first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate()
  const move = (n: number) => setYm(isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7))
  const pick = (d: string) => { onChange(d); setOpen(false) }
  const near = value === t ? 'Today, ' : value === addDays(t, -1) ? 'Yesterday, ' : ''
  return <><button type="button" className={small ? 'mini-btn' : 'pick'} aria-haspopup="dialog" aria-label={`${label}: ${value ? niceDate(value) : none ?? 'choose'}`} onClick={e => { e.preventDefault(); setYm((value || t).slice(0, 7)); setJump(''); setOpen(true) }}>{small ?? <><span>{value ? near + niceDate(value) : none ?? 'Choose a date'}</span><CalendarDays aria-hidden /></>}</button>
    {open && <Modal light title={label} onClose={() => setOpen(false)}>
      <div className="chips"><button type="button" onClick={() => pick(t)}>Today</button><button type="button" onClick={() => pick(addDays(t, -1))}>Yesterday</button>{none && <button type="button" onClick={() => pick('')}>{none}</button>}</div>
      <div className="cal-head"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft /></button><button type="button" className="plain" aria-label={`${FULL[m - 1]} ${y}, change month or year`} onClick={() => setJump(jump ? '' : 'year')}><b aria-live="polite">{FULL[m - 1]} {y}</b><ChevronDown aria-hidden /></button><button type="button" className="icon-btn" aria-label="Next month" onClick={() => move(1)}><ChevronRight /></button></div>
      {jump === 'year' ? <div className="years">{Array.from({ length: 105 }, (_, i) => Number(t.slice(0, 4)) + 5 - i).map(x => <button type="button" key={x} aria-pressed={x === y} onClick={() => { setYm(`${x}-${ym.slice(5)}`); setJump('month') }}>{x}</button>)}</div>
      : jump === 'month' ? <div className="years">{FULL.map((x, i) => <button type="button" key={x} aria-pressed={i + 1 === m} onClick={() => { setYm(`${y}-${String(i + 1).padStart(2, '0')}`); setJump('') }}>{x}</button>)}</div>
      : <div className="cal">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <small key={d} aria-hidden>{d}</small>)}
        {Array.from({ length: days }, (_, i) => { const d = `${ym}-${String(i + 1).padStart(2, '0')}`; return <button type="button" key={d} style={i ? undefined : { gridColumnStart: first + 1 }} aria-label={niceDate(d)} aria-pressed={d === value} className={d === t ? 'now' : ''} onClick={() => pick(d)}>{i + 1}</button> })}</div>}</Modal>}</>
}
export interface Action { l: string; about?: string; I: LucideIcon; href?: string; run?: () => void; danger?: boolean }
/** Less-used actions, each with a line saying what it does. */
export function Menu({ label, items, icon: Icon, lead: Lead }: { label: string; items: Action[]; icon?: LucideIcon; lead?: LucideIcon }) {
  const [open, set] = useState(false)
  if (!items.length) return null
  return <>{Icon ? <button type="button" className="icon-btn" aria-label={label} aria-haspopup="dialog" onClick={() => set(true)}><Icon /></button> : <button type="button" className="btn" aria-haspopup="dialog" onClick={() => set(true)}>{Lead && <Lead aria-hidden />}{label}{!Lead && <ChevronDown aria-hidden />}</button>}
    {open && <Modal light title={label} onClose={() => set(false)}><ul className="choices">{items.map(({ l, about, I, href, run, danger }) => { const inner = <><I aria-hidden /><span>{l}{about && <small>{about}</small>}</span><ChevronRight aria-hidden /></>
      return <li key={l}>{href ? <a href={href} onClick={() => set(false)}>{inner}</a> : <button type="button" className={danger ? 'danger' : ''} onClick={() => { set(false); run?.() }}>{inner}</button>}</li> })}</ul></Modal>}</>
}
export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => <div className="empty">{title && <strong>{title}</strong>}<p>{text}</p>{children}</div>
const TONE: Record<PayStatus, [string, string]> = { Paid: ['good', 'Paid'], 'Part paid': ['warn', 'Partially Paid'], Unpaid: ['bad', 'Unpaid'], Overdue: ['bad', 'Overdue'], Cancelled: ['mute', 'Cancelled'], Open: ['open', 'Open'], Converted: ['good', 'Bill made'], Issued: ['info', 'Done'] }
export const statusWord = (s: PayStatus) => TONE[s][1]
export const Badge = ({ s }: { s: PayStatus }) => <span className={`badge ${TONE[s][0]}`}>{TONE[s][1]}</span>

/** A list that is a table on a computer. Columns marked wide are left out on a phone. */
export interface Head { h: string; r?: boolean; wide?: boolean }
export interface Row { id: string; href?: string; run?: () => void; off?: boolean; cells: ReactNode[] | (() => ReactNode[]) }
export function Grid({ heads, rows, first = 50, cards }: { heads: Head[]; rows: Row[]; first?: number; cards?: boolean }) {
  const [n, setN] = useState(first)
  const c = (i: number) => [heads[i].r ? 'r' : '', heads[i].wide ? 'wide' : ''].join(' ')
  return <><table className={cards ? 'list cards' : 'list'}><thead><tr>{heads.map((h, i) => <th key={i} className={c(i)}>{h.h}</th>)}</tr></thead>
    <tbody>{rows.slice(0, n).map(r => <tr key={r.id} className={r.off ? 'off' : r.href || r.run ? 'tap' : ''} onClick={e => { if ((e.target as HTMLElement).closest('a,button')) return; if (r.href) go(r.href.slice(1)); else r.run?.() }}>
      {(typeof r.cells === 'function' ? r.cells() : r.cells).map((x, i) => <td key={i} className={c(i)}>{i ? x : r.href ? <a href={r.href}>{x}</a> : r.run ? <button type="button" onClick={r.run}>{x}</button> : x}</td>)}</tr>)}</tbody></table>
    {rows.length > n && <button type="button" className="btn" onClick={() => setN(n + 100)}>Show more</button>}</>
}
export const Tabs = <T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) => <div className="tabs" role="tablist">{options.map(([v, l]) => <button type="button" role="tab" key={v} aria-selected={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>

/** Opens a file and hands over its text. */
export function FileButton({ label, accept, onText, primary }: { label: string; accept: string; onText: (t: string) => void; primary?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return <><button type="button" className={primary ? 'btn primary' : 'btn'} onClick={() => ref.current?.click()}>{label}</button><input ref={ref} type="file" accept={accept} hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { onText(await f.text()) } catch (x) { toast((x as Error).message, true) } }} /></>
}
/** A picture, made small enough to sync and to store on a phone. */
export function PictureField({ label, value, onChange, size = 260 }: { label: string; value?: string; onChange: (v: string) => void; size?: number }) {
  const ref = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    try {
      const img = await createImageBitmap(f), k = Math.min(1, size / Math.max(img.width, img.height)), c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
      onChange(c.toDataURL('image/jpeg', 0.82))
    } catch { toast('This picture could not be opened. Try a JPG or PNG.', true) }
  }
  return <Group label={label}><div className="picture">{value ? <img src={value} alt={label} /> : <i><ImagePlus aria-hidden /></i>}<button type="button" className="btn small" onClick={() => ref.current?.click()}>{value ? 'Change' : 'Choose picture'}</button>{value && <button type="button" className="btn small" onClick={() => onChange('')}>Remove</button>}
    <input ref={ref} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f) }} /></div></Group>
}
/** Camera barcode scanning, on phones whose browser can read barcodes. */
interface Reader { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
const canScan = () => isApp || ('BarcodeDetector' in window && !!navigator.mediaDevices)
function Scanner({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLVideoElement>(null), done = useRef(onCode)
  useEffect(() => {
    let live = true, stream: MediaStream | undefined
    void (async () => {
      try {
        const reader = new (window as unknown as { BarcodeDetector: new () => Reader }).BarcodeDetector()
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!live || !ref.current) return stream.getTracks().forEach(t => t.stop())
        ref.current.srcObject = stream; await ref.current.play()
        while (live) { const [hit] = await reader.detect(ref.current).catch(() => []); if (hit && live) { done.current(hit.rawValue); return } await new Promise(r => setTimeout(r, 180)) }
      } catch { if (live) { toast('The camera could not be opened. Allow the camera for this app and try again.', true); onClose() } }
    })()
    return () => { live = false; stream?.getTracks().forEach(t => t.stop()) }
  }, [])
  return <Modal title="Scan barcode" onClose={onClose}><video ref={ref} className="scan" muted playsInline /><p className="sub">Hold the barcode in front of the camera.</p></Modal>
}
export interface Option { id: string; name: string; meta?: string; code?: string }
/** Type-to-search picker. Enter picks the top match, and an exact code (barcode scanner) always wins. */
export function Picker({ options, onPick, onCreate, placeholder, createLabel, autoFocus }: { options: Option[]; onPick: (id: string) => void; onCreate?: (name: string) => void; placeholder: string; createLabel?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), [scan, setScan] = useState(false)
  const id = useId(), k = q.trim().toLowerCase()
  const exact = k ? options.filter(o => o.code?.toLowerCase() === k) : []
  const list = exact.length ? exact : options.filter(o => !k || `${o.name} ${o.meta ?? ''} ${o.code ?? ''}`.toLowerCase().includes(k)).slice(0, 40)
  const n = list.length + (onCreate ? 1 : 0)
  const choose = (i: number) => {
    if (i < list.length) onPick(list[i].id); else if (onCreate) onCreate(q.trim()); else return
    setQ(''); setAt(0); setOpen(false)
  }
  const found = (c: string) => { setScan(false); const o = options.find(x => x.code?.toLowerCase() === c.toLowerCase()); if (o) onPick(o.id); else { setQ(c); toast(`No item has the code ${c}.`, true) } }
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
    {options.some(o => o.code) && canScan() && <button type="button" className="icon-btn" aria-label="Scan with camera" onClick={() => { if (isApp) scanCode().then(c => { if (c) found(c) }, e => toast((e as Error).message, true)); else setScan(true) }}><ScanLine /></button>}
    {scan && <Scanner onClose={() => setScan(false)} onCode={found} />}
    {open && <ul id={id} role="listbox">
      {list.map((o, i) => <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={e => { e.preventDefault(); choose(i) }}><span>{o.name}</span><small>{o.meta}</small></li>)}
      {!list.length && <li className="none">{k ? 'Nothing with that name' : 'Nothing here yet'}</li>}
      {onCreate && <li id={`${id}-${list.length}`} role="option" aria-selected={at === list.length} className="create" onMouseDown={e => { e.preventDefault(); choose(list.length) }}><Plus aria-hidden />{createLabel}{q.trim() && ` “${q.trim()}”`}</li>}
    </ul>}
  </div>
}
