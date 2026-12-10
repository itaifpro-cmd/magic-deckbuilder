import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './index.css'
import { applyAccent } from './lib/accent'
import { useSettings } from './store/settings'

registerSW({ immediate: true })

// Accent colour: apply before the first paint, then follow the setting (also when it syncs in from the cloud)
applyAccent(useSettings.getState().accent)
useSettings.subscribe((s, prev) => {
  if (s.accent !== prev.accent) applyAccent(s.accent)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
