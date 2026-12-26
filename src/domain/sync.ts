// Sync rules, with no network or storage code, so two devices can be simulated in tests.
import { emptyState } from './types.ts'
import type { State } from './types.ts'

type Rec = Record<string, unknown> & { id?: string }
export interface Row { kind: string; id: string; data: Rec; deleted: boolean; rev: number }
export type PushReply = { kind: string; id: string; ok: true; rev: number } | (Row & { ok: false })
export interface Change { kind: string; id: string; data: Rec | null; deleted: boolean; base: number }
export interface Meta {
  owner: string; email: string; series: string
  cursor: number // newest revision fetched
  revs: Record<string, number>
  dirty: Record<string, Rec | null> // changed here but not sent yet -> the last version both sides agreed on
}
export interface Api { pull(since: number): Promise<Row[]>; push(c: Change[]): Promise<PushReply[]> }

// Business goes last, so a new device cannot start billing before the older bills have arrived.
const EXTRA = ['accounts', 'godowns', 'moves', 'staff', 'attendance', 'staffPays', 'autos', 'logs'] as const
const LISTS = ['parties', 'items', 'docs', 'payments', 'expenses', 'transfers', 'adjustments', ...EXTRA] as const
const isExtra = (k: string) => (EXTRA as readonly string[]).includes(k)
/** The online database accepts a fixed set of kinds. Newer lists travel inside 'adjustments' as `list~id`, so nobody has to change the database. */
const pack = <T extends { kind: string; id: string }>(x: T): T => (isExtra(x.kind) ? { ...x, kind: 'adjustments', id: `${x.kind}~${x.id}` } : x)
const unpack = <T extends { kind: string; id: string }>(x: T): T => { const i = x.id.indexOf('~'); return x.kind === 'adjustments' && i > 0 && isExtra(x.id.slice(0, i)) ? { ...x, kind: x.id.slice(0, i), id: x.id.slice(i + 1) } : x }
export const wired = (api: Api): Api => ({ pull: async n => (await api.pull(n)).map(unpack), push: async c => (await api.push(c.map(pack))).map(unpack) })
/** An older version of the app may have filed the newer lists under adjustments. Put them where they belong. */
export function refile(s: State, m: Meta | null): { state: State; meta: Meta | null } {
  if (!m) return { state: s, meta: m }
  const revs = { ...m.revs }, out = { ...s } as unknown as Record<string, Rec[]>
  let moved = false
  for (const [key, rev] of Object.entries(m.revs)) {
    const [kind, id] = split(key), to = unpack({ kind, id })
    if (to.kind === kind) continue
    moved = true
    const rec = out.adjustments.find(r => r.id === to.id && !('itemId' in r && 'reason' in r))
    delete revs[key]; revs[keyOf(to.kind, to.id)] = rev
    if (rec) { out.adjustments = out.adjustments.filter(r => r !== rec); if (!out[to.kind].some(r => r.id === to.id)) out[to.kind] = [...out[to.kind], rec] }
  }
  return moved ? { state: out as unknown as State, meta: { ...m, revs } } : { state: s, meta: m }
}
const keyOf = (kind: string, id: string) => `${kind}:${id}`
const split = (key: string) => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)] as const }

/** Deep equality that ignores key order, because Postgres reorders JSON keys. */
export function eq(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Rec, y = b as Rec
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => eq(x[k], y[k]))
}
const find = (s: State, key: string): Rec | null => {
  const [kind, id] = split(key)
  return kind === 'business' ? s.business as Rec | null : ((s[kind as 'docs'] as unknown as Rec[]).find(r => r.id === id) ?? null)
}

export const newMeta = (owner: string, email: string, series: string): Meta => ({ owner, email, series, cursor: 0, revs: {}, dirty: {} })

/** Notes every record that differs between two states as waiting to be sent. */
export function markDirty(m: Meta, prev: State, next: State): Meta {
  const dirty = { ...m.dirty }
  const note = (key: string, a: Rec | null, b: Rec | null) => { if (a !== b && !eq(a, b) && !(key in dirty)) dirty[key] = a }
  for (const k of LISTS) if (prev[k] !== next[k]) {
    const a = new Map((prev[k] as { id: string }[]).map(r => [r.id, r as unknown as Rec])), b = new Map((next[k] as { id: string }[]).map(r => [r.id, r as unknown as Rec]))
    for (const id of new Set([...a.keys(), ...b.keys()])) note(keyOf(k, id), a.get(id) ?? null, b.get(id) ?? null)
  }
  if (prev.business !== next.business) note('business:main', prev.business as Rec | null, next.business as Rec | null)
  return { ...m, dirty }
}

const changed = (base: Rec | null, now: Rec) => [...new Set([...Object.keys(base ?? {}), ...Object.keys(now)])].filter(k => !eq(base?.[k], now[k]))
/** Both sides changed one record. Returns the result, and whether something typed on this device was dropped. */
export function merge(kind: string, base: Rec | null, mine: Rec | null, theirs: Row): { data: Rec | null; lost: boolean } {
  if (theirs.deleted) return { data: null, lost: !!mine }
  if (!mine) return { data: theirs.data, lost: true }
  const ours = changed(base, mine), other = changed(base, theirs.data)
  if (kind === 'docs') {
    // A bill must stay consistent, so two different edits are never mixed. A cancellation always survives.
    const flags = (ks: string[]) => ks.every(k => k === 'cancelled' || k === 'convertedTo')
    if (!flags(ours) && !flags(other)) return { data: { ...theirs.data, cancelled: !!mine.cancelled || !!theirs.data.cancelled }, lost: !eq(mine, theirs.data) }
  }
  return { data: { ...theirs.data, ...Object.fromEntries(ours.map(k => [k, mine[k]])) }, lost: false }
}

export function applyRows(state: State, meta: Meta, rows: Row[], force = false): { state: State; meta: Meta; lost: string[] } {
  const m = { ...meta, revs: { ...meta.revs }, dirty: { ...meta.dirty } }, s = { ...state }, lost: string[] = []
  const maps = new Map<string, Map<string, Rec>>()
  const list = (k: string) => { let x = maps.get(k); if (!x) maps.set(k, (x = new Map((s[k as 'docs'] as unknown as Rec[]).map(r => [r.id!, r])))); return x }
  for (const r of rows) {
    const key = keyOf(r.kind, r.id)
    if (!force) m.cursor = Math.max(m.cursor, r.rev)
    if (!force && r.rev <= (m.revs[key] ?? 0)) continue
    if (r.kind !== 'business' && !(LISTS as readonly string[]).includes(r.kind)) continue
    let data = r.deleted ? null : r.data
    if (key in m.dirty) {
      const mine = r.kind === 'business' ? s.business as Rec | null : list(r.kind).get(r.id) ?? null
      const res = merge(r.kind, m.dirty[key], mine, r)
      data = res.data
      if (res.lost) lost.push(String(r.data.number || r.data.name || r.data.partyName || r.data.category || 'One entry'))
      if (eq(data, r.deleted ? null : r.data)) delete m.dirty[key]; else m.dirty[key] = r.data
    }
    m.revs[key] = r.rev
    if (r.kind === 'business') s.business = data as unknown as State['business']
    else if (data) list(r.kind).set(r.id, data); else list(r.kind).delete(r.id)
  }
  for (const [k, v] of maps) (s as unknown as Record<string, unknown>)[k] = [...v.values()]
  return { state: s, meta: m, lost }
}

export interface Box { get(): { state: State; meta: Meta | null }; set(s: State, m: Meta): void }
/** Fetch, then send, until both sides agree. The user may keep working meanwhile, so state is re-read after every wait. */
export async function syncOnce(box: Box, api: Api): Promise<string[]> {
  const lost: string[] = []
  const owner = box.get().meta?.owner
  const live = () => { const b = box.get(); if (!b.meta || b.meta.owner !== owner) throw new Error('Signed out'); return { state: b.state, meta: b.meta } }
  const take = (rows: Row[], force = false) => { const b = live(), r = applyRows(b.state, b.meta, rows, force); box.set(r.state, r.meta); lost.push(...r.lost) }
  for (let more = true; more;) { const rows = await api.pull(live().meta.cursor); if (rows.length) take(rows); more = rows.length >= 500 }
  for (let round = 0; round < 200; round++) {
    const { state, meta } = live()
    const keys = Object.keys(meta.dirty).sort((a, b) => Number(a === 'business:main') - Number(b === 'business:main')).slice(0, 300)
    if (!keys.length) break
    const sent = new Map(keys.map(k => [k, find(state, k)]))
    const reply = await api.push(keys.map(k => { const [kind, id] = split(k), data = sent.get(k)!; return { kind, id, data, deleted: !data, base: meta.revs[k] ?? 0 } }))
    const now = live(), m = { ...now.meta, revs: { ...now.meta.revs }, dirty: { ...now.meta.dirty } }
    for (const r of reply) if (r.ok) {
      const k = keyOf(r.kind, r.id), was = sent.get(k) ?? null
      m.revs[k] = r.rev
      if (eq(find(now.state, k), was)) delete m.dirty[k]; else m.dirty[k] = was // edited again while sending
    }
    box.set(now.state, m)
    const clash = reply.filter((r): r is Row & { ok: false } => !r.ok)
    if (clash.length) take(clash, true)
  }
  return lost
}

export const isSample = (s: State) => !!s.business && (!!s.business.sample || ['Sample Textile Shop', 'Sample Hardware Store'].includes(s.business.name))
export const uploadAll = (m: Meta, s: State) => markDirty(m, emptyState(), s)
