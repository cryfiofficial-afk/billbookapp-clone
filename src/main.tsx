import { createRoot } from 'react-dom/client'
import '@fontsource-variable/source-sans-3'
import './styles.css'
import { App } from './App.tsx'
import { loadStore } from './store.ts'
import { startCloud } from './cloud.ts'
import { applySize, phoneBack } from './ui.tsx'
import { isApp, startApp } from './native.ts'

applySize()
startApp(phoneBack)

const root = createRoot(document.getElementById('root')!)
loadStore().then(() => { root.render(<App />); startCloud() }, () => root.render(<div className="empty"><strong>Galla cannot open its storage</strong><p>Private windows and some browser settings block it. Open Galla in a normal browser window.</p></div>))
// The Android app carries its own files, so an old saved copy must never cover a new version.
if (!isApp && import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
