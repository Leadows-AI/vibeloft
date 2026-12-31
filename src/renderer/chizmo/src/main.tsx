import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { useUi } from './actions'
import { startBridge } from './embed'
import { embedded } from './mode'
import { App } from './ui/App'

if (embedded) {
  document.documentElement.dataset.embed = ''
  startBridge(theme => useUi.getState().set({ theme }))
}

createRoot(document.getElementById('root')!).render(<App />)
