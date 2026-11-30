import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { StoreProvider } from './app/store'
import { BoardScreen } from './board/BoardScreen'
import { HostScreen } from './host/HostScreen'
import { PracticeProvider } from './host/Practice'
import { hostSession } from './lib/host'
import { useRoute } from './lib/router'
import './index.css'

// A look is one token file. ?look=board or ?look=daylight previews another; the default is Cash.
const look = new URLSearchParams(location.search).get('look')
if (look) document.documentElement.dataset.look = look

/** Three doors: the host screen, the room's board, and the app everyone else uses. The host's phone, while it
 *  makes the kickoff practice bet, runs that same app on practice money. */
function Root() {
  const route = useRoute()
  if (route.name === 'host') return <HostScreen routeKey={route.key} />
  if (route.name === 'board') return <BoardScreen />
  if (hostSession.practice && hostSession.key) return <PracticeProvider><App /></PracticeProvider>
  return <StoreProvider><App /></StoreProvider>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
