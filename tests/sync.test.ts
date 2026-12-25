import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { emptyState } from '../src/domain/types.ts'
import type { Item, Line, Party, State } from '../src/domain/types.ts'
import { addPayment, cancelDoc, deletePayment, deleteParty, derive, saveDoc, saveItem, saveParty, setSeries } from '../src/domain/ledger.ts'
import { eq, markDirty, newMeta, syncOnce, uploadAll } from '../src/domain/sync.ts'
import type { Api, Change, Meta } from '../src/domain/sync.ts'
import { demoState, newBusiness } from '../src/domain/demo.ts'

// The real setup.sql on real Postgres (in WebAssembly), with Supabase's roles and auth.uid() recreated.
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b'
const pg = new PGlite()
await pg.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users(id uuid primary key); insert into auth.users values ('${A}'),('${B}');
  create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;`)
const sql = readFileSync(new URL('../database/setup.sql', import.meta.url), 'utf8')
await pg.exec(sql); await pg.exec(sql)
const as = <T>(user: string, q: string, args: unknown[], role = 'authenticated') => pg.transaction(async tx => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ sub: user }) : ''])
  await tx.exec(`set local role ${role}`)
  return (await tx.query<{ r: T }>(q, args)).rows[0]?.r as T
})
const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const api = (u: string): Api => ({ pull: s => as(u, 'select public.galla_pull($1) r', [s]), push: c => as(u, 'select public.galla_push($1) r', [wire(c)]) })

class Device {
  state: State = emptyState(); meta!: Meta; api: Api; user: string
  constructor(user: string) { this.user = user; this.api = api(user) }
  async join(id: string, s?: State) { this.meta = newMeta(this.user, '', await as(this.user, 'select public.galla_device($1,$2) r', [id, id])); if (s) { this.state = s; this.meta = uploadAll(this.meta, s) } return this }
  do(f: (s: State) => State) { setSeries(this.meta.series); const n = f(this.state); this.meta = markDirty(this.meta, this.state, n); this.state = n }
  sync(a = this.api) { return syncOnce({ get: () => this, set: (s, m) => { this.state = s; this.meta = m } }, a) }
}
const party: Party = { id: 'c', name: 'Cust', kind: 'customer', phone: '', gstin: '', address: '', state: '33', opening: 0 }
const item: Item = { id: 'i', name: 'Towel', kind: 'product', sku: '', hsn: '6302', unit: 'PCS', category: '', gst: 0, salePrice: 10000, inclusive: true, purchasePrice: 5000, openingStock: 100, lowStock: 0, archived: false }
const line: Line = { itemId: 'i', name: 'Towel', hsn: '6302', unit: 'PCS', qty: 1, rate: 10000, inclusive: true, disc: 0, gst: 0, cost: 5000 }
const shop = (): State => ({ ...emptyState(), business: { ...newBusiness(), name: 'Shop' }, parties: [party], items: [item] })
const sell = (s: State, qty = 1, id?: string) => saveDoc(s, { id, type: 'sale', date: '2026-12-01', dueDate: '', partyId: 'c', partyName: 'Cust', partyPhone: '', partyGstin: '', partyAddress: '', stateCode: '33', interstate: false, taxed: false, lines: [{ ...line, qty }], disc: 0, roundOff: false, notes: '', refNo: '', linkedId: '' }, { amount: 0, mode: 'Cash' }).state
const sorted = (s: State) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? [...v].sort((a, b) => a.id < b.id ? -1 : 1) : v]))
const same = (x: Device, y: Device) => { assert.ok(eq(sorted(x.state), sorted(y.state)), 'devices differ'); assert.deepEqual([Object.keys(x.meta.dirty), Object.keys(y.meta.dirty)], [[], []]) }
const pair = async () => { await pg.exec('delete from public.galla_shops'); const pc = await new Device(A).join('pc', shop()); await pc.sync(); const ph = await new Device(A).join('ph'); await ph.sync(); same(pc, ph); return [pc, ph] as const }
const settle = async (...d: Device[]) => { for (let i = 0; i < 2; i++) for (const x of d) await x.sync() }

test('both devices bill offline: separate numbers, one set of totals', async () => {
  const [pc, ph] = await pair()
  pc.do(s => sell(s)); pc.do(s => sell(s, 2)); ph.do(s => sell(s, 3))
  await settle(pc, ph); same(pc, ph)
  assert.deepEqual(pc.state.docs.map(d => d.number).sort(), ['INV/26-27/001', 'INV/26-27/002', 'INV/26-27/B001'])
  assert.equal(derive(ph.state).stock.get('i'), 94); assert.equal(derive(ph.state).balance.get('c'), 60000)
})

test('a large shop uploads and downloads whole, in pages', async () => {
  await pg.exec('delete from public.galla_shops')
  let s = demoState(); for (let i = 0; i < 1100; i++) s = { ...s, parties: [...s.parties, { ...party, id: `p${i}` }] }
  const pc = await new Device(A).join('pc', s); await pc.sync()
  const ph = await new Device(A).join('ph'); await ph.sync(); same(pc, ph)
})

test('different fields of one item merge; the same bill edited twice keeps the first and reports it', async () => {
  const [pc, ph] = await pair()
  pc.do(s => saveItem(s, { ...item, salePrice: 12000 })); ph.do(s => saveItem(s, { ...item, name: 'Bath towel' }))
  pc.do(s => sell(s)); await settle(pc, ph)
  assert.equal(ph.state.items[0].salePrice, 12000); assert.equal(ph.state.items[0].name, 'Bath towel')
  const id = pc.state.docs[0].id
  pc.do(s => sell(s, 5, id)); ph.do(s => sell(s, 7, id))
  await pc.sync(); assert.deepEqual(await ph.sync(), ['INV/26-27/001'])
  await settle(pc, ph); same(pc, ph); assert.equal(ph.state.docs[0].lines[0].qty, 5)
})

test('cancelled here, paid there: the bill stays cancelled and the money becomes an advance', async () => {
  const [pc, ph] = await pair()
  pc.do(s => sell(s)); await settle(pc, ph)
  const id = pc.state.docs[0].id
  pc.do(s => cancelDoc(s, id)); ph.do(s => addPayment(s, { dir: 'in', date: '2026-12-02', partyId: 'c', amount: 10000, mode: 'UPI', note: '', docId: id }))
  await settle(ph, pc); same(pc, ph)
  assert.equal(pc.state.docs[0].cancelled, true); assert.equal(derive(pc.state).balance.get('c'), -10000)
  pc.do(s => sell(s)); assert.equal(derive(pc.state).due.get(pc.state.docs.find(d => !d.cancelled)!.id), 0)
})

test('a party deleted on one device survives if the other billed it, in either order', async () => {
  for (const first of [0, 1]) {
    const d = await pair(); const [pc, ph] = d
    pc.do(s => deleteParty(s, 'c')); ph.do(s => sell(s))
    await d[first].sync(); await d[1 - first].sync(); await settle(pc, ph); same(pc, ph)
    assert.equal(pc.state.parties.length, 1)
  }
})

test('deletions travel; a lost reply or a change made mid-sync loses nothing', async () => {
  const [pc, ph] = await pair()
  pc.do(s => addPayment(s, { dir: 'in', date: '2026-12-02', partyId: 'c', amount: 500, mode: 'Cash', note: '', docId: '' })); await settle(pc, ph)
  ph.do(s => deletePayment(s, s.payments[0].id)); await settle(ph, pc); assert.equal(pc.state.payments.length, 0)
  pc.do(s => sell(s))
  await assert.rejects(pc.sync({ ...pc.api, push: async c => { await pc.api.push(c); throw new Error('network') } }))
  await settle(pc, ph); same(pc, ph); assert.equal(ph.state.docs.length, 1)
  let once = true
  pc.do(s => saveParty(s, { ...party, phone: '1' }))
  await pc.sync({ ...pc.api, push: async c => { const r = await pc.api.push(c); if (once) { once = false; pc.do(s => saveParty(s, { ...party, phone: '2' })) } return r } })
  await settle(pc, ph); same(pc, ph); assert.equal(ph.state.parties[0].phone, '2')
})

test('nobody can reach another shop, and signed-out users reach nothing', async () => {
  const [pc] = await pair()
  const c: Change = { kind: 'parties', id: 'c', data: { id: 'c', name: 'Hacked' }, deleted: false, base: 999 }
  assert.deepEqual(await api(B).pull(0), []); await api(B).push([c]); await pc.sync()
  assert.equal(pc.state.parties[0].name, 'Cust')
  for (const role of ['anon', 'authenticated']) for (const t of ['records', 'shops', 'devices']) await assert.rejects(as(A, `select 1 r from public.galla_${t}`, [], role), /permission denied/)
  await assert.rejects(as('', 'select public.galla_pull(0) r', [], 'anon'), /permission denied/)
  await assert.rejects(as('', 'select public.galla_push($1) r', [[c]]), /sign in/)
})
