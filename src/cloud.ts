import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CLOUD, hasCloud } from './config.ts'
import { getMeta, getState, onCommit, setBoth } from './store.ts'
import { emptyState } from './domain/types.ts'
import { isSample, newMeta, syncOnce, uploadAll, wired } from './domain/sync.ts'
import type { Api, PushReply, Row } from './domain/sync.ts'
import { uid } from './domain/util.ts'

// Loaded only when someone is signed in or signing in, so the app opens faster.
let client: Promise<SupabaseClient> | null = null
const online = () => (client ??= import('@supabase/supabase-js').then(m => m.createClient(CLOUD.url, CLOUD.key), e => { client = null; throw e }))
export type Phase = 'busy' | 'ok' | 'offline' | 'auth' | 'error'
let status: { phase: Phase; last: number; detail: string } = { phase: 'busy', last: 0, detail: '' }
const subs = new Set<() => void>()
const set = (x: Partial<typeof status>) => { status = { ...status, ...x }; subs.forEach(f => f()) }
export const useCloud = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => status)

async function call<T>(fn: string, args: object): Promise<T> {
  const { data, error } = await (await online()).rpc(fn, args).abortSignal(AbortSignal.timeout(20000))
  if (error) throw error
  return data as T
}
const api: Api = wired({ pull: s => call<Row[]>('galla_pull', { p_since: s }), push: c => call<PushReply[]>('galla_push', { p_changes: c }) })

let running = false, again = false, timer = 0
let onLost: (names: string[]) => void = () => {}
export const onConflict = (f: typeof onLost) => { onLost = f }

export async function syncNow() {
  if (!hasCloud || !getMeta()) return
  if (running) { again = true; return }
  if (!navigator.onLine) return set({ phase: 'offline' })
  running = true
  set({ phase: 'busy' })
  try {
    const { data } = await (await online()).auth.getSession()
    if (data.session?.user.id !== getMeta()?.owner) set({ phase: data.session || navigator.onLine ? 'auth' : 'offline' })
    else {
      // One tab at a time.
      const lost = await navigator.locks.request('galla-sync', () => syncOnce({ get: () => ({ state: getState(), meta: getMeta() }), set: setBoth }, api))
      set({ phase: 'ok', last: Date.now(), detail: '' })
      if (lost.length) onLost(lost)
    }
  } catch (e) {
    const m = String((e as Error)?.message ?? e)
    const net = !navigator.onLine || /fetch|network|timeout|timed out|abort/i.test(m)
    set({ phase: net ? 'offline' : /jwt|sign in/i.test(m) ? 'auth' : 'error', detail: net ? '' : m })
  }
  running = false
  if (again) { again = false; soon() }
}
const soon = () => { clearTimeout(timer); timer = window.setTimeout(syncNow, 700) }

export function startCloud() {
  if (!hasCloud) return
  onCommit(soon)
  addEventListener('online', syncNow)
  addEventListener('offline', () => set({ phase: 'offline' }))
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow() })
  setInterval(() => { if (!document.hidden) syncNow() }, 15000)
  syncNow()
}

const deviceId = () => { let id = localStorage.getItem('galla-device'); if (!id) localStorage.setItem('galla-device', (id = uid())); return id }
/** Resolves to 'both' when this device and the cloud each hold records, so the user can choose. */
export async function signIn(email: string, password: string, useCloudCopy = false): Promise<'done' | 'both' | 'sample'> {
  const { data, error } = await (await online()).auth.signInWithPassword({ email, password })
  if (error) throw new Error(/invalid/i.test(error.message) ? 'The email or password is wrong.' : /fetch|network/i.test(error.message) ? 'No connection. Check the internet and try again.' : error.message)
  const old = getMeta()
  if (old) {
    if (old.owner !== data.user.id) { await (await online()).auth.signOut({ scope: 'local' }); throw new Error('This device holds another account’s records. Sign out on this device first.') }
    void syncNow()
    return 'done'
  }
  const local = getState(), mine = !!local.business && !isSample(local)
  // The sample shop is never uploaded. If someone worked in it, say so before it goes.
  if (local.business && !mine && local.logs.length && !useCloudCopy) return 'sample'
  const cloudHas = (await api.pull(0)).length > 0
  if (mine && cloudHas && !useCloudCopy) return 'both'
  const kind = /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'Phone' : 'Computer'
  const meta = newMeta(data.user.id, email, await call<string>('galla_device', { p_id: deviceId(), p_name: kind }))
  if (mine && !cloudHas) setBoth(local, uploadAll(meta, local)); else setBoth(emptyState(), meta)
  await syncNow()
  if (status.phase === 'error') throw new Error(status.detail)
  return 'done'
}
export async function signOut() {
  await (await online()).auth.signOut({ scope: 'local' })
  setBoth(emptyState(), null)
  set({ phase: 'busy', last: 0, detail: '' })
}
/** Is this the password of the account this device is signed in to? */
export async function isOwner(password: string) {
  const m = getMeta()
  if (!m) return false
  const { data, error } = await (await online()).auth.signInWithPassword({ email: m.email, password })
  if (error) { if (/invalid/i.test(error.message)) return false; throw new Error('No connection. Check the internet and try again.') }
  return data.user.id === m.owner
}
