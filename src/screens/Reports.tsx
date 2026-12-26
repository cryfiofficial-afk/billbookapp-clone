import { useState } from 'react'
import { CalendarDays, ChevronDown, Download, FileArchive, Printer } from 'lucide-react'
import { download, useStore } from '../store.ts'
import { Choice, DateField, Fold, Group, Modal, Page, Picker, SearchBox } from '../ui.tsx'
import { REPORTS, toCsv } from '../domain/reports.ts'
import type { Filter } from '../domain/reports.ts'
import { tallyXml } from '../domain/files.ts'
import { addDays, fyStart, niceDate, num, today } from '../domain/util.ts'

export interface Range { name: string; from: string; to: string }
export const allTime: Range = { name: 'All time', from: '0000-00-00', to: '9999-99-99' }
const monthStart = (d: string) => d.slice(0, 8) + '01'
const presets = (): Range[] => { const t = today(), m = monthStart(t), pe = addDays(m, -1), f = fyStart(t), w = addDays(t, -((new Date(`${t}T12:00`).getDay() + 6) % 7)), q = `${t.slice(0, 5)}${String(Math.floor((Number(t.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`
  return [['Today', t, t], ['Yesterday', addDays(t, -1), addDays(t, -1)], ['This week', w, t], ['This month', m, t], ['Last month', monthStart(pe), pe], ['This quarter', q, t], ['This year (from April)', f, t], ['Last year', `${Number(f.slice(0, 4)) - 1}-04-01`, addDays(f, -1)]].map(([name, from, to]) => ({ name, from, to })) }
/** One button that opens the list of periods. */
export function RangePick({ value, onChange, all }: { value: Range; onChange: (r: Range) => void; all?: boolean }) {
  const [open, setOpen] = useState(false), [from, setFrom] = useState(monthStart(today())), [to, setTo] = useState(today()), pick = (r: Range) => { onChange(r); setOpen(false) }
  return <div className="narrow"><button type="button" className="pick" aria-haspopup="dialog" aria-label={`Dates: ${value.name}`} onClick={() => setOpen(true)}><CalendarDays aria-hidden /><span>{value.name}</span><ChevronDown aria-hidden /></button>
    {open && <Modal light title="Which dates?" onClose={() => setOpen(false)}><ul className="choices">{[...(all ? [allTime] : []), ...presets()].map(r => <li key={r.name}><button type="button" aria-pressed={r.name === value.name} onClick={() => pick(r)}><span>{r.name}</span></button></li>)}</ul>
      <Fold title="Choose dates"><div className="grid"><Group label="From"><DateField label="From" value={from} onChange={setFrom} /></Group><Group label="To"><DateField label="To" value={to} onChange={setTo} /></Group></div><div className="modal-foot"><button type="button" className="btn primary" onClick={() => pick({ name: `${niceDate(from)} to ${niceDate(to)}`, from, to })}>Use these dates</button></div></Fold></Modal>}</div>
}

const GROUPS = [['Transaction', 'Transaction reports'], ['Item', 'Item reports'], ['Party', 'Party reports'], ['GST', 'GST reports']] as const
export function Reports({ id, party = '' }: { id: string; party?: string }) {
  const s = useStore(), r = REPORTS.find(x => x.id === id), [range, setRange] = useState(() => presets().find(x => x.name === (party ? 'This year (from April)' : 'This month'))!), [f, setF] = useState<Filter>(party ? { party } : {}), [q, setQ] = useState(''), [pack, setPack] = useState(false)
  if (!r) return <Page title="Reports" sub="See how the shop is doing" actions={<button className="btn" onClick={() => setPack(true)}><FileArchive />For your accountant</button>}>
    <SearchBox value={q} onChange={setQ} label="Find a report" />
    {GROUPS.map(([g, t]) => { const list = REPORTS.filter(x => x.group === g && `${x.name} ${x.about}`.toLowerCase().includes(q.toLowerCase())); return list.length > 0 && <section key={g} className="reports"><h2>{t}</h2><div className="report-list">{list.map(x => <a key={x.id} href={`#/reports/${x.id}`}><b>{x.name}</b><span>{x.about}</span></a>)}</div></section> })}
    {pack && <Modal title="For your accountant" onClose={() => setPack(false)}><p>Choose the dates, then send these files to your accountant.</p><RangePick value={range} onChange={setRange} /><div className="modal-foot"><button className="btn" onClick={() => download(`tally_${range.from}_${range.to}.xml`, tallyXml(s, range.from, range.to), 'application/xml')}>Tally file</button><button className="btn primary" onClick={() => download(`gst_reports_${range.from}_${range.to}.csv`, toCsv(REPORTS.filter(x => ['gstr1', 'gstr2', 'gstr3b', 'hsn', 'sales', 'purchases', 'explist'].includes(x.id)).flatMap(x => x.run(s, range.from, range.to))), 'text/csv')}>All GST reports for Excel</button></div><p className="sub">The Tally file has parties, items, sales and purchases. Ask your accountant to try it on a copy of the company first.</p></Modal>}</Page>
  const [from, to] = r.asOfNow ? [today(), today()] : [range.from, range.to], tables = r.run(s, from, to, f), by = r.by ?? [], who = s.parties.find(p => p.id === f.party), what = s.items.find(i => i.id === f.item), cats = [...new Set(s.items.map(i => i.category || 'No category'))].sort()
  return <Page title={r.name} sub={r.about} back="#/reports" actions={<><button className="btn" onClick={() => print()}><Printer />Print or PDF</button><button className="btn primary" onClick={() => download(`${r.id}_${from}_${to}.csv`, toCsv(tables), 'text/csv')}><Download />Excel</button></>}>
    <style>{'@page{size:A4 landscape;margin:10mm;@top-left{content:" "}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:11px "DM Sans Variable",sans-serif;color:#566a6e}}'}</style>
    <div className="filters noprint">{!r.asOfNow && <RangePick value={range} onChange={setRange} />}
      {by.includes('party') && (who ? <button className="btn" onClick={() => setF({ ...f, party: '' })}>{who.name}, change</button> : <Picker placeholder={r.id === 'statement' ? 'Choose a party' : 'All parties'} options={s.parties.filter(p => p.kind !== 'transporter').map(p => ({ id: p.id, name: p.name, meta: p.phone }))} onPick={v => setF({ ...f, party: v })} />)}
      {by.includes('item') && (what ? <button className="btn" onClick={() => setF({ ...f, item: '' })}>{what.name}, change</button> : <Picker placeholder="All items" options={s.items.map(i => ({ id: i.id, name: i.name, code: i.sku }))} onPick={v => setF({ ...f, item: v })} />)}
      {by.includes('category') && <div className="narrow"><Choice label="Category" value={f.category ?? ''} options={[['', 'All categories'], ...cats.map((c): [string, string] => [c, c])]} onChange={v => setF({ ...f, category: v })} /></div>}
      {by.includes('staff') && s.staff.length > 0 && <div className="narrow"><Choice label="Staff" value={f.staff ?? ''} options={[['', 'All staff'], ...s.staff.map((x): [string, string] => [x.id, x.name])]} onChange={v => setF({ ...f, staff: v })} /></div>}</div>
    <p className="sub">{s.business!.name}, {r.asOfNow ? `as of ${niceDate(to)}` : `${niceDate(from)} to ${niceDate(to)}`}</p>
    {r.gst && s.business!.reg !== 'regular' && <p className="note">Your shop is not set as a regular GST business, so your sales here carry no GST.</p>}
    {tables.map(t => <section className="card" key={t.title}><h2>{t.title}</h2>{t.note && <p className="sub">{t.note}</p>}
      {t.rows.length ? <div className="scroll"><table><thead><tr>{t.cols.map((c, i) => <th key={i} className={c.type ? 'r' : ''}>{c.label}</th>)}</tr></thead><tbody>{t.rows.map((x, i) => <tr key={i}>{x.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr>)}</tbody>
        {t.total && <tfoot><tr>{t.total.map((v, j) => <td key={j} className={t.cols[j].type ? 'r' : ''}>{cell(v, t.cols[j].type)}</td>)}</tr></tfoot>}</table></div> : <p className="sub">Nothing to show.</p>}</section>)}
  </Page>
}
const cell = (v: string | number, t?: 'money' | 'num') => typeof v !== 'number' ? v : t === 'money' ? num(v) : v.toLocaleString('en-IN', { maximumFractionDigits: 3 })
