import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/outfit'
import './styles.css'
import { App } from './App.tsx'
import { loadStore } from './store.ts'
import { startCloud } from './cloud.ts'
import { applySize } from './ui.tsx'

applySize()

const root = createRoot(document.getElementById('root')!)
loadStore().then(() => { root.render(<App />); startCloud() }, () => root.render(<div className="empty"><strong>Galla cannot open its storage</strong><p>Private windows and some browser settings block it. Open Galla in a normal browser window.</p></div>))
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
