import { useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { download, useStore } from '../store.ts'
import { DateField, Group, Page } from '../ui.tsx'
import { REPORTS, toCsv } from '../domain/reports.ts'
import { addDays, fyStart, niceDate, num, today } from '../domain/util.ts'

const monthStart = (d: string) => d.slice(0, 8) + '01'
const presets = () => { const t = today(), m = monthStart(t), pe = addDays(m, -1), f = fyStart(t), lf = `${Number(f.slice(0, 4)) - 1}-04-01`
  return { 'This month': [m, t], 'Last month': [monthStart(pe), pe], 'This year (from April)': [f, t], 'Last year': [lf, addDays(f, -1)], Today: [t, t] } as Record<string, [string, string]> }
const OWN = ['pnl', 'outstanding', 'stock', 'items', 'daybook']

export function Reports({ id }: { id: string }) {
  const s = useStore(), r = REPORTS.find(x => x.id === id), P = presets()
  const [name, setName] = useState('This month'), [range, setRange] = useState(P['This month'])
  if (!r) return <Page title="Reports" sub="See how the shop is doing">{([['For you', true], ['For your accountant', false]] as const).map(([t, own]) => <section key={t} className="reports"><h2>{t}</h2><div className="report-list">{REPORTS.filter(x => OWN.includes(x.id) === own).map(x => <a key={x.id} href={`#/reports/${x.id}`}><b>{x.name}</b><span>{x.about}</span></a>)}</div></section>)}</Page>
  const [from, to] = r.asOfNow ? [today(), today()] : range, tables = r.run(s, from, to)
  return <Page title={r.name} sub={r.about} back="#/reports" actions={<><button className="btn" onClick={() => print()}><Printer />Print</button><button className="btn primary" onClick={() => download(`${r.id}_${from}_${to}.csv`, toCsv(tables), 'text/csv')}><Download />Save for Excel</button></>}>
    <style>{'@page{size:A4 landscape;margin:10mm;@top-left{content:" "}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:11px "DM Sans Variable",sans-serif;color:#566a6e}}'}</style>
    {!r.asOfNow && <div className="noprint"><div className="chips">{[...Object.keys(P), 'Choose dates'].map(x => <button key={x} aria-pressed={name === x} onClick={() => { setName(x); if (P[x]) setRange(P[x]) }}>{x}</button>)}</div>
      {name === 'Choose dates' && <div className="grid dates"><Group label="From"><DateField label="From" value={from} onChange={v => setRange([v, to])} /></Group><Group label="To"><DateField label="To" value={to} onChange={v => setRange([from, v])} /></Group></div>}</div>}
    <p className="sub">{s.business!.name}, {r.asOfNow ? `as of ${niceDate(to)}` : `${niceDate(from)} to ${niceDate(to)}`}</p>
    {r.gst && s.business!.reg !== 'regular' && <p className="note">Your shop is not set as a regular GST business, so your sales here carry no GST.</p>}
    {r.gst && <p className="note">Give this to your accountant to file the GST return. It cannot be uploaded to the GST website as it is.</p>}
    {tables.map(t => <section className="card" key={t.title}><h2>{t.title}</h2>{t.note && <p className="sub">{t.note}</p>}
      {t.rows.length ? <div className="scroll"><table><thead><tr>{t.cols.map((c, i) => <th key={i} className={c.type ? 'r' : ''}>{c.label}</th>)}</tr></thead><tbody>{t.rows.map((x, i) => <tr key={i}>{x.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr>)}</tbody>
        {t.total && <tfoot><tr>{t.total.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr></tfoot>}</table></div> : <p className="sub">Nothing in these dates.</p>}</section>)}
  </Page>
}
const cell = (v: string | number, t?: 'money' | 'num') => typeof v !== 'number' ? v : t === 'money' ? num(v) : v.toLocaleString('en-IN', { maximumFractionDigits: 3 })
