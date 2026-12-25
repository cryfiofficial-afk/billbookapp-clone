import { createRoot } from 'react-dom/client'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/500.css'
import '@fontsource/mukta/600.css'
import '@fontsource/mukta/700.css'
import './styles.css'
import { App } from './App.tsx'
import { loadStore } from './store.ts'
import { startCloud } from './cloud.ts'

const root = createRoot(document.getElementById('root')!)
loadStore().then(() => { root.render(<App />); startCloud() }, () => root.render(<div className="empty"><strong>Galla cannot open its storage</strong><p>Private windows and some browser settings block it. Open Galla in a normal browser window.</p></div>))
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
