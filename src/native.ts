import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'

/* The Android app and the website share every screen. Only what a web page cannot do inside an app is here. */
interface Page { name: string; width?: number; height?: number }
interface Paper {
  print(o: Page): Promise<void>
  pdf(o: Page & { share?: boolean; text?: string }): Promise<{ where?: string }>
  save(o: { name: string; type: string; text: string }): Promise<{ where?: string }>
  open(o: { url: string }): Promise<void>
  scan(): Promise<{ code: string }>
  contact(): Promise<{ name: string; phone: string }>
  unlock(): Promise<{ ok: boolean; secure?: boolean }>
}
const plugin = registerPlugin<Paper>('Paper')
const paper: Paper = { print: o => { used = Date.now(); return plugin.print(o) }, pdf: o => { used = Date.now(); return plugin.pdf(o) }, save: o => { used = Date.now(); return plugin.save(o) }, open: o => plugin.open(o), scan: () => { used = Date.now(); return plugin.scan() }, contact: () => { used = Date.now(); return plugin.contact() }, unlock: () => { used = Date.now(); return plugin.unlock() } }
export const isApp = Capacitor.isNativePlatform()

/** Links sent to customers must open the website, not a page inside this phone. */
export const SITE = isApp ? 'https://vtex-galla.netlify.app' : location.origin

/** Paper sizes in mm. A receipt roll is as long as the receipt. */
export type PaperKind = 'a4' | 'a5' | 'wide' | 'slip' | 'mini' | 'l50' | 'l38' | 'voucher'
const SIZE: Record<PaperKind, [number, number]> = { a4: [210, 297], a5: [148, 210], wide: [297, 210], voucher: [210, 148], slip: [80, 0], mini: [58, 0], l50: [50, 25], l38: [38, 25] }
const page = (name: string, kind: PaperKind): Page => {
  const [width, h] = SIZE[kind], el = document.querySelector('.slip')
  // 96 screen dots are 25.4 mm. The slip is scaled to the roll, with a little space at the end.
  const height = h || (el ? Math.ceil((el.scrollHeight / el.scrollWidth) * width) + 12 : 200)
  return { name, width, height }
}

type Say = (m: string, bad?: boolean) => void
const run = async (say: Say, f: () => Promise<{ where?: string } | void>) => { try { const r = await f(); if (r?.where) say(`Saved in ${r.where}`) } catch (e) { say((e as Error).message, true) } }

export const printPage = (say: Say, name: string, kind: PaperKind = 'a4') => { if (isApp) void run(say, () => paper.print(page(name, kind))); else print() }
/** On the website the print window has "Save as PDF", so it does both jobs. */
export const savePdf = (say: Say, name: string, kind: PaperKind = 'a4') => { if (isApp) void run(say, () => paper.pdf(page(name, kind))); else print() }
export const sharePdf = (say: Say, name: string, kind: PaperKind, text: string) => run(say, () => paper.pdf({ ...page(name, kind), share: true, text }))
export const saveText = (say: Say, name: string, text: string, type: string) => run(say, () => paper.save({ name, text, type }))
export const openLink = (say: Say, url: string) => { if (isApp) void run(say, () => paper.open({ url })); else window.open(url, '_blank', 'noopener') }
export const scanCode = async () => (await paper.scan()).code

/** One name from the phone's contact list. Android shows the list, so the app never reads the others. */
interface Book { select(what: string[]): Promise<{ name?: string[]; tel?: string[] }[]> }
const book = () => (navigator as unknown as { contacts?: Book }).contacts
export const canContact = () => isApp || !!book()
export async function pickContact() {
  if (isApp) return paper.contact()
  const [c] = (await book()!.select(['name', 'tel'])) ?? []
  return { name: c?.name?.[0] ?? '', phone: c?.tel?.[0] ?? '' }
}
/** App lock: asks for the phone's own fingerprint or screen lock. */
export const lockOn = () => { try { return isApp && localStorage.getItem('galla-lock') === '1' } catch { return false } }
export const setLock = (on: boolean) => { try { localStorage.setItem('galla-lock', on ? '1' : '') } catch { /* stays off */ } }
/** False when the phone itself has no PIN, pattern or fingerprint, so the lock would never ask. */
export const phoneIsSafe = async () => { try { const r = await paper.unlock(); return { ok: r.ok, secure: r.secure !== false } } catch { return { ok: false, secure: true } } }
export const unlock = async () => { try { return (await paper.unlock()).ok } catch { return true } } // never lock the owner out by a fault

/** Calls `f` when the app comes back after a minute away. Our own print, share and scan screens do not count. */
export function onReturn(f: () => void) {
  if (!isApp) return
  let left = 0
  const h = App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) left = Date.now() - used < 3000 ? 0 : Date.now()
    else { if (left && Date.now() - left > 60000) f(); left = 0 }
  })
  return () => { void h.then(x => x.remove()) }
}
let used = 0 // when one of our own outside screens was opened last

/** The phone's own Back button, and order links opened from WhatsApp. */
export function startApp(back: () => boolean) {
  if (!isApp) return
  void App.addListener('backButton', () => { if (!back()) void App.exitApp() })
  void App.addListener('appUrlOpen', ({ url }) => { const h = url.indexOf('#/'); if (url.startsWith(SITE) && h > 0) location.hash = url.slice(h) })
}
