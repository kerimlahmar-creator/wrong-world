/**
 * The language that the teacher talks in and that the buttons are in. The student's homework always stays as it is.
 * In the code, everything is in English. `t` looks up the same sentence in the student's language.
 */
import chinese from './chinese.ts'
import portuguese from './portuguese.ts'
import spanish from './spanish.ts'
import vietnamese from './vietnamese.ts'

/** From an English sentence to the same one in another language. `{then}` is a place where something gets filled in. */
export type Words = Record<string, string>
type Entry = {
  /** What people who speak it call it, and what Claude calls it. */
  name: string; english: string
  /** For the voice. */
  voice: string
  /** What a school word looks like with the English one next to it. */
  term: string
  words: Words
}

/** These four are at home with 8 in 10 students who are still learning English in US public schools (NCES, fall 2021). */
export const LANGUAGES = {
  en: { name: 'English', english: 'English', voice: 'en', term: '', words: {} },
  es: { name: 'Español', english: 'Spanish', voice: 'es', term: 'la pendiente (slope)', words: spanish },
  zh: { name: '中文', english: 'Chinese, in simplified characters,', voice: 'zh', term: '斜率 (slope)', words: chinese },
  vi: { name: 'Tiếng Việt', english: 'Vietnamese', voice: 'vi', term: 'hệ số góc (slope)', words: vietnamese },
  pt: { name: 'Português', english: 'Brazilian Portuguese', voice: 'pt-BR', term: 'a inclinação (slope)', words: portuguese },
} satisfies Record<string, Entry>
export type Code = keyof typeof LANGUAGES

const KEY = 'wrong-world-language'
const isCode = (code: string | null | undefined): code is Code => code != null && code in LANGUAGES

/** The one they picked last time, or else the one their browser is in. */
function first(): Code {
  try { const kept = localStorage.getItem(KEY); if (isCode(kept)) return kept } catch { /* then it's the browser's */ }
  return globalThis.navigator?.languages?.map((tag) => tag.slice(0, 2)).find(isCode) ?? 'en'
}

let now = first()
export const language = {
  get now(): Code { return now },
  set now(next: Code) {
    now = next
    try { localStorage.setItem(KEY, next) } catch { /* only for this visit, then */ }
  },
}

/** A sentence in the student's language. One that isn't in the list, such as Claude's own, stays as it is. */
export function t(english: string, fill: Record<string, string | number> = {}, code = now): string {
  const words: Words = LANGUAGES[code].words
  return (words[english] ?? english).replace(/\{(\w+)\}/g, (blank, name: string) => String(fill[name] ?? blank))
}

/** What each piece of the page says in English, so it can change its language again and again. */
const originals = new WeakMap<Node, string>()
/** Changes the words that are written in the page itself. */
export function translate(root: Element) {
  const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (words.nextNode()) {
    const node = words.currentNode as Text
    const english = originals.get(node) ?? node.data
    if (!english.trim() || node.parentElement?.closest('[translate=no]')) continue
    originals.set(node, english)
    node.data = english.replace(/\S(?:.*\S)?/s, (sentence) => t(sentence))
  }
  for (const element of [root, ...root.querySelectorAll('*')]) for (const name of ['aria-label', 'placeholder', 'title']) {
    const attribute = element.getAttributeNode(name)
    if (!attribute) continue
    const english = originals.get(attribute) ?? attribute.value
    originals.set(attribute, english)
    attribute.value = t(english)
  }
}
