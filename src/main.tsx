import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { StoreProvider } from './app/store'
import './index.css'

// A look is one token file. ?look=board or ?look=daylight previews another; the default is Cash.
const look = new URLSearchParams(location.search).get('look')
if (look) document.documentElement.dataset.look = look

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
