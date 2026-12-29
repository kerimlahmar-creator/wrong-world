/** Reads the tags Claude writes. It forgives small slips, because a model writes them, not a program. */

export type Tag = { name: string; has: Record<string, string>; inside: Tag[]; text: string }

/** Tags that hold words. A "<" inside them is just a sign, as in "a < b". */
const WORDS = new Set(['read', 'fix', 'say', 'title', 'write', 'math', 'slider', 'choice', 'answer', 'text', 'curve', 'point', 'note', 'underline', 'world'])
/** Tags that hold other tags. Every other tag is a shape, and stands alone even if its "/" is missing. */
const HOLDERS = new Set(['sketch', 'graph', 'ask', 'g', 'svg'])

/** What follows the last quote of a value: another attribute, or the end of the tag. So a value can have a "word" in quotes. */
const AFTER = String.raw`(?:\s*\/?(?:>|$)|\s+[\w:-]+\s*(?:=|\/?(?:>|$)))`
const ATTRIBUTE = String.raw`([\w:-]+)(?:\s*=\s*(?:"((?:[^"]|"(?!${AFTER}))*)"(?=${AFTER})|'([^']*)'))?`
const OPEN = new RegExp(String.raw`<(?<name>[a-zA-Z][\w-]*)(?<has>(?:\s+${ATTRIBUTE})*)\s*(?<alone>\/?)>`, 'y')
const CLOSE = /<\/([a-zA-Z][\w-]*)\s*>/y
/** None of these can be in the middle of some words. So that's where the words end, even if Claude forgot to close them. */
const NEXT = /<(?:\/(?:sketch|graph|ask|svg|g)|read|mark|world|note|underline|fix|say|title|write|math|sketch|graph|slider|ask|answer|choice|text|curve|area|point|line|arrow|rect|circle|ellipse|polyline|polygon|path)(?=[\s>/])/gi
const SIGNS: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ', deg: '°', times: '×', minus: '−' }

const plain = (text: string) => text
  .replace(/<\/?(?:tspan|b|i|em|strong|sub|sup|br|p|span)(?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/gi, '')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, ten, sixteen, name) => {
    const code = ten ? Number(ten) : sixteen ? parseInt(sixteen, 16) : 0
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : SIGNS[name] ?? all
  })
  .trim()

const attributes = (text: string) =>
  Object.fromEntries([...text.matchAll(new RegExp(ATTRIBUTE, 'g'))].map(([, name, a, b]) => [name!.toLowerCase(), plain(a ?? b ?? 'yes')]))

const match = (pattern: RegExp, text: string, at: number) => { pattern.lastIndex = at; return pattern.exec(text) }

/** Reads the tag that starts at `from`. `null` means there's no whole tag there. */
export function readTag(source: string, from = 0, open: string[] = []): { tag: Tag; end: number } | null {
  const found = match(OPEN, source, from)
  if (!found) return null
  const { name: written, has, alone } = found.groups!
  const name = written!.toLowerCase()
  const tag: Tag = { name, has: attributes(has!), inside: [], text: '' }
  let at = from + found[0].length
  if (alone) return { tag, end: at }

  if (WORDS.has(name)) {
    const end = source.toLowerCase().indexOf(`</${name}`, at)
    NEXT.lastIndex = at
    const next = NEXT.exec(source)?.index ?? -1
    if (next >= 0 && (end < 0 || next < end)) {
      tag.text = plain(source.slice(at, next))
      return { tag, end: next }
    }
    const last = source.indexOf('>', end)
    if (end < 0 || last < 0) return null
    tag.text = plain(source.slice(at, end))
    return { tag, end: last + 1 }
  }
  if (!HOLDERS.has(name)) {
    // A line in a graph can have a label. Most shapes have no end at all.
    const next = source.indexOf('<', at)
    const closing = next < 0 ? null : match(CLOSE, source, next)
    if (closing?.[1]!.toLowerCase() !== name) return { tag, end: at }
    tag.text = plain(source.slice(at, next))
    return { tag, end: next + closing![0].length }
  }

  // Words between the inner tags belong to this one.
  let [words, start] = ['', at]
  const close = (end: number) => { tag.text = plain(words + source.slice(start, at)); return { tag, end } }
  while ((at = source.indexOf('<', at)) >= 0) {
    const closing = match(CLOSE, source, at)
    const closes = closing?.[1]!.toLowerCase()
    if (closes === name) return close(at + closing![0].length)
    if (closes && open.includes(closes)) return close(at) // this one was never closed, but the one around it is
    const inner = closing ? null : readTag(source, at, [...open, name])
    if (inner) { words += source.slice(start, at); tag.inside.push(inner.tag); at = start = inner.end }
    else at++
  }
  return null
}

/** Words that go inside a tag, so nothing in them can be taken for a tag. */
export const asText = (words: string) => words.replace(/&/g, '&amp;').replace(/</g, '&lt;')
