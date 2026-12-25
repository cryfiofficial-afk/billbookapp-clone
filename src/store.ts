import { useSyncExternalStore } from 'react'
import { emptyState } from './domain/types.ts'
import type { State } from './domain/types.ts'
import { markDirty } from './domain/sync.ts'
import type { Meta } from './domain/sync.ts'
import { setSeries } from './domain/ledger.ts'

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
  const load = async () => { const r = await read(); state = r.next; meta = r.m; setSeries(meta?.series ?? '') }
  await load()
  // Another tab saved something: pick it up, so two open tabs cannot overwrite each other.
  channel.onmessage = async () => { await queue; await load(); emit() }
}
let onFail: (m: string) => void = () => {}
export const onSaveError = (f: (m: string) => void) => { onFail = f }

export function commit(next: State, all = false) {
  const prev = state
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
  if (d?.app !== 'galla' || !d.data?.business || keys.some(k => k !== 'business' && !Array.isArray(d.data![k]))) throw new Error('This file is not a complete Galla backup.')
  return Object.fromEntries(keys.map(k => [k, d.data![k]])) as unknown as State
}
export function download(name: string, text: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
