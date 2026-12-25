import { useState } from 'react'
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react'
import { hasCloud } from '../config.ts'
import { signIn, signOut, syncNow, useCloud } from '../cloud.ts'
import { getMeta, useStore } from '../store.ts'
import { Field, Modal, go, toast } from '../ui.tsx'

function useSync() {
  useStore()
  const c = useCloud(), m = getMeta(), n = m ? Object.keys(m.dirty).length : 0
  const text = !m ? '' : c.phase === 'auth' ? 'Sign in again' : c.phase === 'error' ? 'Sync problem' : c.phase === 'offline' ? (n ? `Offline, ${n} to send` : 'Offline') : n ? 'Sending' : c.phase === 'busy' && !c.last ? 'Connecting' : 'Synced'
  return { c, m, n, text }
}
export function SyncChip() {
  const { c, m, text } = useSync()
  if (!m) return null
  const I = c.phase === 'offline' ? CloudOff : c.phase === 'auth' || c.phase === 'error' ? CloudAlert : Cloud
  return <a className={`sync ${c.phase}`} href="#/settings"><I aria-hidden />{text}</a>
}
export function SignIn({ email: start = '' }: { email?: string }) {
  const [email, setEmail] = useState(start), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [both, setBoth] = useState(false)
  const run = async (useCloudCopy = false) => {
    setBusy(true)
    try { if (await signIn(email.trim(), pw, useCloudCopy) === 'both') setBoth(true); else { setBoth(false); toast('Signed in') } } catch (e) { toast((e as Error).message, true) }
    setBusy(false)
  }
  return <><form onSubmit={e => { e.preventDefault(); void run() }}><div className="grid">
    <Field label="Email"><input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></Field>
    <Field label="Password"><input type="password" required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field></div>
    <div className="modal-foot"><button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div></form>
    {both && <Modal title="Use your online records?" onClose={() => setBoth(false)}><p>Your online database already has records, and so does this device. They cannot be combined. If you continue, this device’s records are replaced by the online ones. Download a backup first if you need them.</p>
      <div className="modal-foot"><button className="btn" onClick={() => setBoth(false)}>Keep this device as it is</button><button className="btn danger" disabled={busy} onClick={() => run(true)}>Use online records</button></div></Modal>}</>
}
export function CloudCard({ bare }: { bare?: boolean }) {
  const { c, m, n, text } = useSync(), [ask, setAsk] = useState(false)
  if (!hasCloud) return null
  if (!m) return <section className="card"><h2>Phone and computer</h2><p className="sub">Sign in with the same account on each device to share one set of records. Start with the device that already has your bills.</p><SignIn /></section>
  const inner = <>
    <p className="sub">{m.email}. {text}{c.last > 0 && c.phase !== 'auth' && `, last checked at ${new Date(c.last).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`}. {m.series ? `Bills made on this device are numbered with ${m.series}, like INV/26-27/${m.series}001.` : 'Bills made on this device use the main number series.'}</p>
    {c.detail && <p className="note">{c.detail}</p>}
    {c.phase === 'auth' && <SignIn email={m.email} />}
    <div className="actions left"><button type="button" className="btn" onClick={() => void syncNow()}><RefreshCw />Sync now</button><button type="button" className="btn" onClick={() => setAsk(true)}>Sign out</button></div>
    {ask && <Modal title="Sign out on this device?" onClose={() => setAsk(false)}><p>{n ? `${n} ${n === 1 ? 'change has' : 'changes have'} not reached the online database. Signing out now loses ${n === 1 ? 'it' : 'them'}.` : 'Your records are removed from this device and stay safe online. Sign in to get them back.'}</p>
      <div className="modal-foot"><button className="btn" onClick={() => setAsk(false)}>Stay signed in</button><button className="btn danger" onClick={() => { setAsk(false); void signOut().then(() => go('/')) }}>{n ? 'Sign out and lose changes' : 'Sign out'}</button></div></Modal>}</>
  return bare ? <div className="linked">{inner}</div> : <section className="card"><h2>Phone and computer</h2>{inner}</section>
}
