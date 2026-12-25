import { useState } from 'react'
import { getState, useStore } from '../store.ts'
import { Field, Form, Group, Modal, Picker, act } from '../ui.tsx'
import type { Doc, Transport } from '../domain/types.ts'
import { setTransport } from '../domain/ledger.ts'
import { PartyForm } from './Parties.tsx'

export const noTransport: Transport = { id: '', name: '', gstin: '', vehicle: '', lr: '', bundles: '' }
/** One line for the bill, message and screens. */
export const transportText = (t: Transport) => [t.vehicle && `Vehicle ${t.vehicle}`, t.lr && `LR No. ${t.lr}`, t.bundles && `Bundles ${t.bundles}`].filter(Boolean).join(', ')

export function TransportFields({ value, onChange }: { value?: Transport; onChange: (t: Transport) => void }) {
  const s = useStore(), t = value ?? noTransport, [add, setAdd] = useState<string | null>(null), up = (x: Partial<Transport>) => onChange({ ...t, ...x })
  const pick = (id: string) => { const p = getState().parties.find(x => x.id === id); if (p) up({ id: p.id, name: p.name, gstin: p.gstin }) }
  return <><div className="grid">
    <Group label="Transporter" wide>{t.name ? <div className="chosen"><span>{t.name}{t.gstin && <small>{t.gstin}</small>}</span><button type="button" className="btn small" onClick={() => up({ id: '', name: '', gstin: '' })}>Change</button></div>
      : <Picker placeholder="Find transporter" createLabel="Add new transporter" options={s.parties.filter(p => p.kind === 'transporter').sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={pick} onCreate={setAdd} />}</Group>
    <Field label="LR number" hint="From the lorry receipt"><input autoComplete="off" value={t.lr} onChange={e => up({ lr: e.target.value })} /></Field>
    <Field label="Vehicle number"><input autoComplete="off" autoCapitalize="characters" placeholder="TN 47 AB 1234" value={t.vehicle} onChange={e => up({ vehicle: e.target.value.toUpperCase() })} /></Field>
    <Field label="Number of bundles"><input inputMode="numeric" autoComplete="off" value={t.bundles} onChange={e => up({ bundles: e.target.value.replace(/\D/g, '') })} /></Field>
  </div>{add !== null && <PartyForm kind="transporter" name={add} onClose={() => setAdd(null)} onSaved={pick} />}</>
}
/** Adds or changes transport on a saved bill, because the LR number often comes later. */
export function TransportForm({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [t, set] = useState(doc.transport)
  return <Modal title="Transport details" onClose={onClose}><Form onSave={() => { if (act(s => setTransport(s, doc.id, t), 'Transport details saved')) onClose() }}>
    <TransportFields value={t} onChange={set} /><div className="modal-foot"><button className="btn primary">Save</button></div></Form></Modal>
}
