import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// Names the parts that load later in index.html, so sw.js saves them too and they work with no internet.
const later: Plugin = { name: 'later-parts', transformIndexHtml: { order: 'post', handler: (_, { bundle, chunk }) => Object.values(bundle ?? {}).filter(x => x.type === 'chunk' && x !== chunk).map(x => ({ tag: 'link', attrs: { rel: 'prefetch', href: `/${x.fileName}` }, injectTo: 'head' as const })) } }
export default defineConfig({ plugins: [react(), later] })
