import { useEffect, useState } from 'react'

export type Route =
  | { name: 'guide' }
  | { name: 'venture'; n: number }
  | { name: 'invest'; n: number }
  | { name: 'account' }
  | { name: 'card'; code: string }   // #/v/<code>: the QR on a table card
  | { name: 'door'; code: string }   // #/door/<code>: the door sign
  | { name: 'link'; token: string }  // #/me/<token>: a personal link

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'v' && parts[1]) return { name: 'card', code: parts[1] }
  if (parts[0] === 'door' && parts[1]) return { name: 'door', code: parts[1] }
  if (parts[0] === 'me' && parts[1]) return { name: 'link', token: parts[1] }
  if (parts[0] === 'venture' && /^\d+$/.test(parts[1] ?? '')) return { name: 'venture', n: Number(parts[1]) }
  if (parts[0] === 'invest' && /^\d+$/.test(parts[1] ?? '')) return { name: 'invest', n: Number(parts[1]) }
  if (parts[0] === 'account') return { name: 'account' }
  return { name: 'guide' }
}

export function go(path: string, replace = false) {
  const url = '#/' + path.replace(/^\/+/, '')
  if (replace) history.replaceState(null, '', url)
  else history.pushState(null, '', url)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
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
