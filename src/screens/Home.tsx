import { useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Bell, Calculator as CalculatorIcon, ChevronRight, EllipsisVertical, MessageCircle, Palette, Plus, QrCode, Settings, Store, X } from 'lucide-react'
import { staffMode, useStore } from '../store.ts'
import { Badge, Empty, Grid, Menu, Page, Seg, usePhone } from '../ui.tsx'
import { DOC } from '../domain/types.ts'
import { calc } from '../domain/calc.ts'
import { derive, statusOf } from '../domain/ledger.ts'
import { addDays, isoDate, money, moneyShort, monthName, niceDate, today } from '../domain/util.ts'
import { Letter, QuickAdd, allDeals } from './Cards.tsx'
import { PaymentForm } from './Money.tsx'
import { TodoRows, todos } from './Grow.tsx'

const short = (p: number) => { const r = p / 100, [d, u] = r >= 1e7 ? [1e7, ' Cr'] : r >= 1e5 ? [1e5, ' L'] : r >= 1e3 ? [1e3, 'K'] : [1, '']; return `₹\u00a0${Number((r / d).toFixed(1))}${u}` }
const RANGES: ['7' | '30' | '90' | '365', string][] = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']]

function SalesChart() {
  const s = useStore(), now = today(), [span, setSpan] = useState<(typeof RANGES)[number][0]>('7'), days = Number(span), from = addDays(now, 1 - days)
  const sales = s.docs.filter(x => !x.cancelled && (x.type === 'sale' || x.type === 'saleReturn') && x.date >= from && x.date <= now).map(x => ({ date: x.date, bill: x.type === 'sale', amt: (x.type === 'sale' ? 1 : -1) * calc(x).total }))
  // One bar per day up to a month, per week for 90 days, per month for a year
  const step = days <= 30 ? 1 : 7
  const bars = days === 365
    ? Array.from({ length: 12 }, (_, i) => { const [y, m] = now.split('-').map(Number), k = isoDate(new Date(y, m - 12 + i, 1)).slice(0, 7); return { name: `${monthName(k)} ${k.slice(0, 4)}`, tick: monthName(k), v: sales.reduce((a, x) => a + (x.date.startsWith(k) ? x.amt : 0), 0) } })
    : Array.from({ length: Math.ceil(days / step) }, (_, i, n = Math.ceil(days / step)) => { const end = addDays(now, -(n - 1 - i) * step), start = addDays(end, 1 - step), show = days === 7 || (n - 1 - i) % (days === 30 ? 7 : 4) === 0
      return { name: step === 1 ? niceDate(end) : `${niceDate(start)} to ${niceDate(end)}`, tick: show ? niceDate(end).slice(0, -5) : '', v: sales.reduce((a, x) => a + (x.date >= start && x.date <= end ? x.amt : 0), 0) } })
  const max = Math.max(...bars.map(x => x.v), 1)
  return <section className="card"><h2>Sales Report</h2><div className="home-seg"><Seg label="Show" value={span} options={RANGES} onChange={setSpan} /></div>
    <div className="figures two"><div><span>Sales</span><b>{money(sales.reduce((a, x) => a + x.amt, 0))}</b></div><div><span>Invoices made</span><b>{sales.filter(x => x.bill).length}</b></div></div>
    {bars.some(x => x.v) ? <><div className="bars" role="img" aria-label={bars.filter(x => x.v).map(x => `${x.name} ${money(x.v)}`).join(', ')}>
      {bars.map(x => <div key={x.name} className="bar" tabIndex={0}><span className="tip">{x.name}<b>{money(x.v)}</b></span>{bars.length <= 7 && x.v > 0 && <em>{short(x.v)}</em>}<i style={{ height: `${Math.max(0, x.v) / max * 100}%` }} /></div>)}</div>
      <div className="axis" aria-hidden>{bars.map(x => <span key={x.name}>{x.tick}</span>)}</div></> : <Empty title="" text="No sales in this time." />}</section>
}

export function Home() {
  const s = useStore(), d = derive(s), now = today(), phone = usePhone(), staff = !!staffMode(), [pay, setPay] = useState(false), bal = [...d.balance.values()]
  const collect = bal.reduce((a, v) => a + Math.max(0, v), 0), owe = -bal.reduce((a, v) => a + Math.min(0, v), 0), monday = addDays(now, -((new Date(`${now}T12:00`).getDay() + 6) % 7))
  const week = s.docs.reduce((a, x) => a + (x.cancelled || x.date < monday || x.date > now ? 0 : x.type === 'sale' ? calc(x).total : x.type === 'saleReturn' ? -calc(x).total : 0), 0)
  const list = todos(s, now), recent = s.docs.filter(x => DOC[x.type].pay).reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 9)
  const mixed = phone ? allDeals(s, '', !staff).slice(0, 15) : [], [wide, setWide] = useState(false), [promo, setPromo] = useState(() => { try { return !localStorage.getItem('galla-promo') } catch { return true } })
  const shut = () => { setPromo(false); try { localStorage.setItem('galla-promo', '1') } catch { /* back next time */ } }
  const tile = (h: string, b: string, t: React.ReactNode, c = '') => <a href={`#/${h}`} className={c}><span><b>{b}</b><small>{t}</small></span><ChevronRight aria-hidden /></a>
  const cash = (n: number) => (phone ? moneyShort(n) : money(n))
  return <Page root look="home" title={phone ? s.business!.name : 'Dashboard'} tools={phone && <Menu label="More" icon={EllipsisVertical} items={[{ l: 'Calculator', about: 'With GST, Cash IN and Cash OUT', I: CalculatorIcon, href: '#/calculator' }, { l: 'Reminders', about: list.length ? `${list.length} to look at` : 'Nothing pending', I: Bell, href: '#/reminders' }, { l: 'UPI Payment Link', about: 'Show your QR code', I: QrCode, href: '#/upi' }, ...(staff ? [] : [{ l: 'Settings', about: 'Shop, invoice and account', I: Settings, href: '#/settings' }])]} />}
    actions={<><button type="button" className="btn" onClick={() => setPay(true)}>{phone ? 'Received Payment' : 'Receive Payment'}</button><QuickAdd /><a className="btn primary" href="#/new/sale"><Plus aria-hidden />Bill / Invoice</a></>}>
    {phone && <a className="me" href={staff ? '#/more' : '#/settings/business'} aria-label="Shop details"><Letter round name={s.business!.name} picture={s.business!.logo} /></a>}
    {phone && promo && !staff && <div className="promo"><p>Make GST e-Invoice & e-Way Bill files on Mobile easily!</p><a href="#/settings/bills/gov">Try now <ArrowRight aria-hidden /></a><i aria-hidden><b>e-Invoice</b><QrCode /><u /><u /><u /></i><button type="button" aria-label="Hide this" onClick={shut}><X /></button></div>}
    {!staff && <section className="figures tiles6" aria-label="Your money">
      {tile('parties/owe', cash(collect), <>To Collect <ArrowDown aria-hidden /></>, 'good')}{tile('parties/pay', cash(owe), <>To Pay <ArrowUp aria-hidden /></>, 'bad')}
      {phone && wide && <>{tile('reports/stock', 'Stock Value', 'Value of Items')}{tile('docs/sale', cash(week), 'This week’s sale')}</>}
      {(!phone || wide) && tile('cash', phone ? 'Total Balance' : money(d.cash + d.bank), phone ? 'Cash + Bank Balance' : 'Total Cash + Bank Balance')}{phone && wide && tile('reports', 'Reports', 'Sales, Party, GST...')}
      {phone && <button type="button" className="fold-tiles" aria-expanded={wide} onClick={() => setWide(!wide)}>{wide ? <>Less <ArrowUp aria-hidden /></> : <>More <ArrowDown aria-hidden /></>}</button>}</section>}
    {phone && list.length > 0 && <a className="strip-link" href="#/reminders"><Bell aria-hidden /><span>{list.length === 1 ? '1 reminder for today' : `${list.length} reminders for today`}</span><ChevronRight aria-hidden /></a>}
    {phone && <section className="discover"><div className="row"><h2 className="label">Discover</h2><a href="#/grow">More for you<ChevronRight aria-hidden /></a></div><nav aria-label="Discover">{([['upi', 'Online Payments', 'Collect via any UPI app', QrCode, 'g'], ['settings/bills/theme', 'Invoice Themes', '5 designs, 6 colors', Palette, 'o'], ['store', 'Online Store', 'Orders on WhatsApp', Store, 'v'], ['calculator', 'Calculator', 'GST in one tap', CalculatorIcon, 'b'], ['marketing', 'WhatsApp Marketing', 'Offers and greetings', MessageCircle, 'g']] as const).filter(x => !staff || !x[0].startsWith('settings')).map(([h, l, about, I, c]) => <a key={h} href={`#/${h}`}><i className={c}><I aria-hidden /></i><b>{l}</b><small>{about}</small></a>)}</nav></section>}
    {phone ? <><div className="row"><h2 className="label">Recent Transactions</h2><a className="view" href="#/docs/all">View all<ChevronRight aria-hidden /></a></div>{mixed.length ? <><ul className="deals">{mixed.map(x => x.el)}</ul></> : <section className="card"><Empty title="No bills yet" text="Press Bill / Invoice to make the first one. You can add the party and items as you go." /></section>}</>
      : <div className={staff ? '' : 'split'}><section className="card"><h2>Latest Transactions</h2>{recent.length ? <Grid heads={[{ h: 'Date' }, { h: 'Type' }, { h: 'Number' }, { h: 'Party Name' }, { h: 'Amount', r: true }, { h: 'Status', r: true }]} rows={recent.map(x => ({ id: x.id, href: `#/doc/${x.id}`, cells: [niceDate(x.date), DOC[x.type].simple, x.number, x.partyName, money(calc(x).total), <Badge key="b" s={statusOf(s, x, now)} />] }))} /> : <Empty title="No bills yet" text="Press Bill / Invoice to make the first one. You can add the party and items as you go." />}{recent.length > 0 && <a className="btn" href="#/docs/all">See All Transactions</a>}</section>{!staff && <SalesChart />}</div>}
    {!phone && list.length > 0 && <section className="card"><h2>To do</h2><TodoRows list={list.slice(0, 3)} />{list.length > 3 && <a className="btn" href="#/reminders">See all {list.length}</a>}</section>}
    {pay && <PaymentForm dir="in" onClose={() => setPay(false)} />}
  </Page>
}
