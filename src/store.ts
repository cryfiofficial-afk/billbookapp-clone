import { useSyncExternalStore } from 'react'
import { DOC, emptyState } from './domain/types.ts'
import type { Log, State } from './domain/types.ts'
import { uid } from './domain/util.ts'
import { markDirty, refile } from './domain/sync.ts'
import type { Meta } from './domain/sync.ts'
import { setSeries } from './domain/ledger.ts'
import { isApp, saveText } from './native.ts'
import { toast } from './ui.tsx'

// Each collection is one IndexedDB record; only the ones that changed are written.
let db: IDBDatabase
let state = emptyState()
let meta: Meta | null = null // set once this device is linked to the online database
let afterCommit = () => {}
export const onCommit = (f: () => void) => { afterCommit = f }
let queue: Promise<unknown> = Promise.resolve()
const subs = new Set<() => void>()
const channel = new BroadcastChannel('galla')
const keys = Object.keys(emptyState()) as (keyof State)[]
const emit = () => subs.forEach(f => f())

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('galla', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('data')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const read = () => new Promise<{ next: State; m: Meta | null }>((ok, no) => {
  const tx = db.transaction('data'), next = emptyState() as unknown as Record<string, unknown>
  for (const k of keys) { const r = tx.objectStore('data').get(k); r.onsuccess = () => { if (r.result !== undefined) next[k] = r.result } }
  let m: Meta | null = null
  const r = tx.objectStore('data').get('sync'); r.onsuccess = () => { m = r.result ?? null }
  tx.oncomplete = () => ok({ next: next as unknown as State, m })
  tx.onerror = () => no(tx.error)
})
// Records and their sync notes are written together, so a crash cannot separate them.
const write = (prev: State | null, next: State, m: Meta | null) => new Promise<void>((ok, no) => {
  const tx = db.transaction('data', 'readwrite')
  for (const k of keys) if (!prev || prev[k] !== next[k]) tx.objectStore('data').put(next[k], k)
  tx.objectStore('data').put(m, 'sync')
  tx.oncomplete = () => ok()
  tx.onerror = tx.onabort = () => no(tx.error)
})

export async function loadStore() {
  db = await open()
  const load = async () => { const r = await read(); const f = refile(r.next, r.m); state = f.state; meta = f.meta; setSeries(meta?.series ?? '') }
  await load()
  // Another tab saved something: pick it up, so two open tabs cannot overwrite each other.
  channel.onmessage = async () => { let q; do { q = queue; await q; await load() } while (q !== queue); emit() }
}
let onFail: (m: string) => void = () => {}
export const onSaveError = (f: (m: string) => void) => { onFail = f }

/** Who is using this device. Staff mode hides money screens; see Settings. */
export interface StaffMode { name: string; pin: string }
export const staffMode = (): StaffMode | null => { try { return JSON.parse(localStorage.getItem('galla-staff') ?? 'null') } catch { return null } }
export const setStaffMode = (m: StaffMode | null) => { if (m) localStorage.setItem('galla-staff', JSON.stringify(m)); else localStorage.removeItem('galla-staff'); state = { ...state }; emit() }

const KEEP = 3000 // newest audit entries kept
type Any = { id: string; name?: string; number?: string; partyName?: string; category?: string; cancelled?: boolean; type?: string; dir?: string; itemId?: string; amount?: number }
/** One audit line for every record a person added, changed or removed. */
function logged(prev: State, next: State): State {
  const at = new Date().toISOString(), who = staffMode()?.name ?? 'Owner', out: Log[] = []
  const say = (what: string, href = '') => out.push({ id: uid(), at, who, what, href })
  if (prev.business && next.business && prev.business !== next.business) say('Changed shop settings', '#/settings')
  const LABEL: Partial<Record<keyof State, string>> = { parties: 'party', items: 'item', docs: '', payments: 'payment', expenses: 'expense', transfers: 'money transfer', adjustments: 'stock adjustment', accounts: 'bank account', godowns: 'godown', moves: 'stock transfer', staff: 'staff', staffPays: 'staff payment', autos: 'automated bill' }
  for (const [k, label] of Object.entries(LABEL) as [keyof State, string][]) {
    const a = prev[k] as unknown as Any[], b = next[k] as unknown as Any[]
    if (a === b) continue
    const was = new Map(a.map(x => [x.id, x])), is = new Set(b.map(x => x.id))
    const name = (x: Any) => { const item = x.itemId ? next.items.find(i => i.id === x.itemId)?.name : ''; return `${k === 'docs' ? DOC[x.type as 'sale'].simple.toLowerCase() : label} ${x.number || x.name || x.category || item || ''}${x.partyName && k !== 'docs' ? ` for ${x.partyName}` : ''}`.trim() }
    const href = (x: Any) => (k === 'docs' ? `#/doc/${x.id}` : k === 'parties' ? `#/party/${x.id}` : k === 'items' ? `#/item/${x.id}` : '')
    const added = b.filter(x => !was.has(x.id)), changed = b.filter(x => was.has(x.id) && was.get(x.id) !== x), gone = a.filter(x => !is.has(x.id))
    // A saved bill also touches its items and linked papers. Only say what the person did.
    const side = (k === 'items' || k === 'docs' || k === 'payments') && (prev.docs !== next.docs) && (k !== 'docs' || added.length > 0)
    for (const [verb, xs] of [['Added', added], ['Changed', side ? [] : changed], ['Deleted', gone]] as const) {
      if (xs.length > 5) say(`${verb} ${xs.length} ${k === 'docs' ? 'bills' : label + ' entries'}`)
      else for (const x of xs) say(`${verb === 'Changed' && x.cancelled && !was.get(x.id)!.cancelled ? 'Cancelled' : verb} ${name(x)}`, verb === 'Deleted' ? '' : href(x))
    }
  }
  return out.length ? { ...next, logs: [...next.logs, ...out].slice(-KEEP) } : next
}

export function commit(next: State, all = false) {
  const prev = state
  if (!all && prev.business) next = logged(prev, next)
  if (meta) meta = markDirty(meta, prev, next)
  save(all ? null : prev, next)
  if (!prev.business && next.business) navigator.storage?.persist?.()
  if (meta) afterCommit()
}
/** Used by sync: replaces records and sync notes without marking anything as changed here. */
export function setBoth(next: State, m: Meta | null) {
  const prev = state
  meta = m
  setSeries(m?.series ?? '')
  save(prev, next)
}
export const getMeta = () => meta
function save(prev: State | null, next: State) {
  const m = meta
  state = next
  emit()
  queue = queue.then(() => write(prev, next, m)).then(
    () => channel.postMessage(1),
    () => onFail('Could not save to this device. Free some storage, then download a backup from Settings.'))
}
export const getState = () => state
export const useStore = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, getState)

export function parseBackup(text: string): State {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('This file is not a Galla backup.') }
  const d = (raw as { app?: string; data?: State })
  if (d?.app !== 'galla' || !d.data?.business || ['parties', 'items', 'docs', 'payments', 'expenses', 'transfers', 'adjustments'].some(k => !Array.isArray(d.data![k as 'docs']))) throw new Error('This file is not a complete Galla backup.')
  return Object.fromEntries(keys.map(k => [k, d.data![k] ?? []])) as unknown as State
}
export function download(name: string, text: string, type: string) {
  if (isApp) return void saveText(toast, name, text, type)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
