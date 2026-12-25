import { useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { download, useStore } from '../store.ts'
import { Field, Page } from '../ui.tsx'
import { REPORTS, toCsv } from '../domain/reports.ts'
import { addDays, fyStart, niceDate, num, today } from '../domain/util.ts'

const monthStart = (d: string) => d.slice(0, 8) + '01'
const presets = () => { const t = today(), m = monthStart(t), pe = addDays(m, -1), f = fyStart(t), lf = `${Number(f.slice(0, 4)) - 1}-04-01`
  return { 'This month': [m, t], 'Last month': [monthStart(pe), pe], 'This financial year': [f, t], 'Last financial year': [lf, addDays(f, -1)], Today: [t, t] } as Record<string, [string, string]> }

export function Reports({ id }: { id: string }) {
  const s = useStore(), r = REPORTS.find(x => x.id === id), P = presets()
  const [name, setName] = useState('This month'), [range, setRange] = useState(P['This month'])
  if (!r) return <Page title="Reports"><div className="report-list">{REPORTS.map(x => <a key={x.id} href={`#/reports/${x.id}`}><b>{x.name}</b><span>{x.about}</span></a>)}</div></Page>
  const [from, to] = r.asOfNow ? [today(), today()] : range, tables = r.run(s, from, to)
  return <Page title={r.name} back="#/reports" actions={<><button className="btn" onClick={() => print()}><Printer />Print</button><button className="btn primary" onClick={() => download(`${r.id}_${from}_${to}.csv`, toCsv(tables), 'text/csv')}><Download />Download CSV</button></>}>
    <style>{'@page{size:A4 landscape;margin:10mm}'}</style>
    {!r.asOfNow && <div className="filters"><Field label="Period"><select value={name} onChange={e => { setName(e.target.value); if (P[e.target.value]) setRange(P[e.target.value]) }}>{[...Object.keys(P), 'Custom'].map(x => <option key={x}>{x}</option>)}</select></Field>
      {name === 'Custom' && <><Field label="From"><input type="date" value={from} onChange={e => e.target.value && setRange([e.target.value, to])} /></Field><Field label="To"><input type="date" value={to} onChange={e => e.target.value && setRange([from, e.target.value])} /></Field></>}</div>}
    <p className="sub">{s.business!.name}, {r.asOfNow ? `as of ${niceDate(to)}` : `${niceDate(from)} to ${niceDate(to)}`}</p>
    {r.gst && s.business!.reg !== 'regular' && <p className="note">Your business is not set as a regular GST taxpayer, so your sales here carry no GST.</p>}
    {r.gst && <p className="note">Use this to prepare your return, and check it with your accountant before you file. It cannot be uploaded to the GST portal as it is.</p>}
    {tables.map(t => <section className="card" key={t.title}><h2>{t.title}</h2>{t.note && <p className="sub">{t.note}</p>}
      {t.rows.length ? <div className="scroll"><table><thead><tr>{t.cols.map((c, i) => <th key={i} className={c.type ? 'r' : ''}>{c.label}</th>)}</tr></thead><tbody>{t.rows.map((x, i) => <tr key={i}>{x.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr>)}</tbody>
        {t.total && <tfoot><tr>{t.total.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr></tfoot>}</table></div> : <p className="sub">Nothing in this period.</p>}</section>)}
  </Page>
}
const cell = (v: string | number, t?: 'money' | 'num') => typeof v !== 'number' ? v : t === 'money' ? num(v) : v.toLocaleString('en-IN', { maximumFractionDigits: 3 })
