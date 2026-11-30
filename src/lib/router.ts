import { useEffect, useState } from 'react'

export type Route =
  | { name: 'guide' }
  | { name: 'venture'; n: number }
  | { name: 'invest'; n: number }
  | { name: 'account' }
  | { name: 'card'; code: string }   // #/v/<code>: the QR on a table card
  | { name: 'door'; code: string }   // #/door/<code>: the door sign
  | { name: 'link'; token: string }  // #/me/<token>: a personal link
  | { name: 'host'; key?: string }   // #/host: the host screen (#/host/<key> is the host link)
  | { name: 'board' }                // #/board: the room's board, for the projector

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'host') return { name: 'host', key: parts[1] }
  if (parts[0] === 'board') return { name: 'board' }
  if (parts[0] === 'v' && parts[1]) return { name: 'card', code: parts[1] }
  if (parts[0] === 'door' && parts[1]) return { name: 'door', code: parts[1] }
  if (parts[0] === 'me' && parts[1]) return { name: 'link', token: parts[1] }
  if (parts[0] === 'venture' && /^\d+$/.test(parts[1] ?? '')) return { name: 'venture', n: Number(parts[1]) }
  if (parts[0] === 'invest' && /^\d+$/.test(parts[1] ?? '')) return { name: 'invest', n: Number(parts[1]) }
  if (parts[0] === 'account') return { name: 'account' }
  return { name: 'guide' }
}

// Each screen the app itself opens remembers how many of the app's own screens lie behind it in this tab.
const depth = () => (history.state as { dd?: number } | null)?.dd ?? 0

export function go(path: string, replace = false) {
  const url = '#/' + path.replace(/^\/+/, '')
  if (replace) history.replaceState({ dd: depth() }, '', url)
  else history.pushState({ dd: depth() + 1 }, '', url)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

/** Back to the screen the person came from inside the app (its scroll and filter kept). Someone who arrived
 *  straight on this screen from a link, a card or another site goes to the guide, never out of the app. */
export function back() {
  if (depth() > 0) history.back()
  else go('')
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(location.hash))
  useEffect(() => {
    const on = () => setRoute(parse(location.hash))
    window.addEventListener('hashchange', on)
    window.addEventListener('popstate', on)
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('popstate', on) }
  }, [])
  return route
}
