import '@fontsource/kaisei-decol/700.css'
import './ui/styles.css'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App.tsx'
import { startAt } from './ui/route.ts'
import { store } from './ui/store.ts'

store.claim()

// 挑戦の途中なら、留守のあいだの様子をすぐに見せる
if (store.get().run) startAt({ name: 'run' })

createRoot(document.getElementById('root')!).render(<App />)
