import type { ReactNode } from 'react'

// Builders wrote their demo cards in Markdown. This shows their words as they wrote them:
// paragraphs, lists, bold, italics, code and links. Nothing is run as HTML.
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  // the last alternative: a link to a file in the builder's own repo opens nothing here, so it shows as its words
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])|(https?:\/\/[^\s<>)\]]+)|\[([^\]]+)\]\((?!https?:\/\/)[^)\s]+\))/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}-${i++}`
    if (m[2]) out.push(<strong key={k} className="font-semibold text-ink">{m[2]}</strong>)
    else if (m[3]) out.push(<code key={k} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.86em]">{m[3]}</code>)
    else if (m[4]) out.push(<a key={k} href={m[5]} target="_blank" rel="noreferrer noopener" className="underline decoration-line-strong underline-offset-2">{m[4]}</a>)
    else if (m[6]) out.push(<em key={k}>{m[6]}</em>)
    else if (m[7]) {
      const url = m[7].replace(/[.,;:!?]+$/, '')
      out.push(<a key={k} href={url} target="_blank" rel="noreferrer noopener" className="break-all underline decoration-line-strong underline-offset-2">{url.replace(/^https?:\/\//, '')}</a>)
      if (url.length < m[7].length) out.push(m[7].slice(url.length))
    }
    else if (m[8]) out.push(m[8])
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Markdown marks off, for a line that is shown as plain words. */
const bare = (s: string) => s.replace(/\r/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`]+)`/g, '$1')
  .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '').replace(/\s+/g, ' ').trim()

/** The first whole sentence of a builder's text, in their words. A full stop inside a file name or a number does not end it. */
export function firstSentence(text: string): string {
  const s = bare(text)
  const m = /[.!?](?=\s+["'“‘(]?[A-Z])/.exec(s)
  return m ? s.slice(0, m.index + 1) : s
}

/** How long the live job takes, as the builder put it ("about 4 minutes"), found in their own sentence; null if they gave no figure. */
export function runTime(text: string | null): string | null {
  if (!text) return null
  const m = /(?:(about|around|roughly|under|over|less than|nearly|approximately)\s+)?(\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?)\s*(minutes?|mins?|seconds?|secs?|hours?)\b/i.exec(bare(text))
  if (!m) return null
  const unit = m[3].toLowerCase().replace(/^mins?$/, 'minutes').replace(/^secs?$/, 'seconds')
  return `${m[1] ? m[1].toLowerCase() + ' ' : ''}${m[2].replace(/\s*(?:-|–)\s*/, ' to ')} ${unit}`
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  let i = 0, b = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const ordered = /^\s*\d+[.)]\s+/.test(line)
    const bullet = /^\s*[-*•]\s+/.test(line)
    if (ordered || bullet) {
      const items: string[] = []
      const mark = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/
      while (i < lines.length && (mark.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (mark.test(lines[i])) items.push(lines[i].replace(mark, ''))
        else items[items.length - 1] += ' ' + lines[i].trim()
        i++
      }
      const List = ordered ? 'ol' : 'ul'
      blocks.push(
        <List key={b++} className={ordered ? 'list-decimal space-y-1.5 pl-5 marker:text-ink-muted' : 'list-disc space-y-1.5 pl-5 marker:text-ink-muted'}>
          {items.map((it, j) => <li key={j}>{inline(it, `l${b}-${j}`)}</li>)}
        </List>,
      )
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^\s*(\d+[.)]|[-*•])\s+/.test(lines[i])) { para.push(lines[i].trim()); i++ }
    blocks.push(<p key={b++}>{inline(para.join(' '), `p${b}`)}</p>)
  }
  // a long file path or address in a builder's words breaks inside the screen, never past it
  return <div className={`${className ?? 'space-y-3'} [overflow-wrap:anywhere]`}>{blocks}</div>
}
