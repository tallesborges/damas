import '@fontsource-variable/gabarito'
import '@fontsource/shrikhand/latin.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { keepOffline } from './offline'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
void keepOffline()
