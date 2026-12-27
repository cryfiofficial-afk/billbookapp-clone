import { useState } from 'react'
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react'
import { hasCloud } from '../config.ts'
import { signIn, signOut, syncNow, useCloud } from '../cloud.ts'
import { download, getMeta, getState, useStore } from '../store.ts'
import { today } from '../domain/util.ts'
import { Field, Form, Modal, Secret, go, toast } from '../ui.tsx'

function useSync() {
  useStore()
  const c = useCloud(), m = getMeta(), n = m ? Object.keys(m.dirty).length : 0
  const text = !m ? '' : c.phase === 'auth' ? 'Sign in again' : c.phase === 'error' ? 'Online saving problem' : c.phase === 'offline' ? (n ? `No internet, ${n} waiting` : 'No internet') : n ? 'Saving online' : c.phase === 'busy' && !c.last ? 'Connecting' : 'Saved online'
  return { c, m, n, text }
}
export function SyncChip() {
  const { c, m, text } = useSync()
  if (!m) return null
  const I = c.phase === 'offline' ? CloudOff : c.phase === 'auth' || c.phase === 'error' ? CloudAlert : Cloud
  return <a className={`sync ${c.phase}`} href="#/settings"><I aria-hidden />{text}</a>
}
export function SignIn({ email: start = '' }: { email?: string }) {
  const [email, setEmail] = useState(start), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [both, setBoth] = useState<'' | 'both' | 'sample'>('')
  const run = async (useCloudCopy = false) => {
    setBusy(true)
    try { const r = await signIn(email.trim(), pw, useCloudCopy); if (r !== 'done') setBoth(r); else { setBoth(''); toast('Signed in') } } catch (e) { toast((e as Error).message, true) }
    setBusy(false)
  }
  return <><Form onSave={() => void run()}><div className="grid">
    <Field label="Email"><input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></Field>
    <Field label="Password"><Secret required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field></div>
    <div className="modal-foot"><button className="btn primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div></Form>
    {both && <Modal title={both === 'sample' ? 'Leave the sample shop?' : 'Use your online records?'} onClose={() => setBoth('')}><p>{both === 'sample' ? 'This device has the sample shop, and something was added or changed in it. Signing in removes all of it from this device. If you made real bills here, save a copy first.' : <>Your online database already has records, and so does this device. They cannot be combined. If you continue, this device’s records are replaced by the online ones. Download a backup first if you need them.</>}</p>
      <div className="modal-foot"><button className="btn" onClick={() => download(`galla-backup-${today()}.json`, JSON.stringify({ app: 'galla', version: 2, savedOn: today(), data: getState() }), 'application/json')}>Save a copy</button><button className="btn" onClick={() => setBoth('')}>Keep this device as it is</button><button className="btn danger" disabled={busy} onClick={() => run(true)}>{both === 'sample' ? 'Remove and sign in' : 'Use online records'}</button></div></Modal>}</>
}
export function CloudCard({ bare }: { bare?: boolean }) {
  const { c, m, n, text } = useSync(), [ask, setAsk] = useState(false)
  if (!hasCloud) return null
  if (!m) return <section className="card"><h2>Phone and computer</h2><p className="sub">Sign in with the same email on both, and they show the same bills. Start with the one that already has your bills.</p><SignIn /></section>
  const inner = <>
    <p className="sub">{m.email}. {text}{c.last > 0 && c.phase !== 'auth' && `, last checked at ${new Date(c.last).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`}. {m.series ? `Bills made here have ${m.series} in the number, like INV/26-27/${m.series}001.` : 'Bills made here have plain numbers, like INV/26-27/001.'}</p>
    {c.detail && <p className="note">{c.detail}</p>}
    {c.phase === 'auth' && <SignIn email={m.email} />}
    <div className="actions left"><button type="button" className="btn" onClick={() => void syncNow()}><RefreshCw />Check now</button><button type="button" className="btn" onClick={() => setAsk(true)}>Sign out</button></div>
    {ask && <Modal title="Sign out on this device?" onClose={() => setAsk(false)}><p>{n ? `${n} ${n === 1 ? 'change has' : 'changes have'} not reached the online database. Signing out now loses ${n === 1 ? 'it' : 'them'}.` : 'Your records are removed from this device and stay safe online. Sign in to get them back.'}</p>
      <div className="modal-foot"><button className="btn" onClick={() => setAsk(false)}>Stay signed in</button><button className="btn danger" onClick={() => { setAsk(false); void signOut().then(() => go('/')) }}>{n ? 'Sign out and lose changes' : 'Sign out'}</button></div></Modal>}</>
  return bare ? <div className="linked">{inner}</div> : <section className="card"><h2>Phone and computer</h2>{inner}</section>
}
