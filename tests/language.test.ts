import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXAMPLES } from '../src/examples/pages.ts'
import { LANGUAGES, t, type Code, type Words } from '../src/language/language.ts'

const wordsIn = (code: Code): Words => LANGUAGES[code].words
const OTHERS = (Object.keys(LANGUAGES) as Code[]).filter((code) => code !== 'en')
const LESSONS = 'src/examples/answers'
const read = (path: string) => readFileSync(path, 'utf8')
const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

/** What's left of a lesson without its words: the tags and every place and number in them. */
const bones = (lesson: string) => lesson
  .replace(/(<(?:say|ask|choice|title|write|note|slider|text|curve|point|line|arrow)\b[^>]*>)[^<]*/g, '$1')
  .replace(/ (?:say|title)="[^"]*"/g, '').replace(/\\text\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim()
/** Each formula in it. Another language may put them in another order. */
const formulas = (lesson: string) => (lesson.match(/\$[^$]+\$/g) ?? []).sort()

describe.each(OTHERS)('the teacher in another language: %s', (code) => {
  const words = wordsIn(code)
  it('knows every sentence, with the same blanks to fill in', () => {
    expect(Object.keys(words).sort()).toEqual(Object.keys(wordsIn('es')).sort())
    for (const [english, other] of Object.entries(words)) {
      expect(other.trim(), english).not.toBe('')
      expect(blanks(other), english).toEqual(blanks(english))
    }
  })
  it('calls every button by the name that’s on it', () => {
    for (const [english, other] of Object.entries(words)) for (const [, name] of english.matchAll(/“(.+?)”/g)) expect(other, english).toContain(`“${words[name!]}”`)
  })
  it.each(readdirSync(LESSONS).filter((file) => file.endsWith('.txt')))('draws the same lesson: %s', (file) => {
    const [english, other] = [read(`${LESSONS}/${file}`), read(`${LESSONS}/${code}/${file}`)]
    expect(bones(other)).toBe(bones(english))
    expect(formulas(other)).toEqual(formulas(english))
  })
})

describe('the example worlds', () => {
  it.each(OTHERS)('are known in %s, for the list of worlds and for a card', (code) => {
    const worlds = readdirSync(LESSONS).filter((file) => file.endsWith('-check.txt')).flatMap((file) => [...read(`${LESSONS}/${file}`).matchAll(/<world class="(.+?)" idea="(.+?)">(.+?)</g)])
    expect(worlds).toHaveLength(5)
    for (const [, ...parts] of worlds) for (const part of parts) expect(Object.keys(wordsIn(code))).toContain(part)
  })
})

describe('the words on the page', () => {
  /** Every file of the page, without its comments. The prompt is for Claude, and always in English. */
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts') && !/language\/|prompt\.ts/.test(file))
  const code = files.map((file) => read(`src/${file}`).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, '')).join('\n')
  /** The homework on the example pages stays in English. */
  const known = new Set([...Object.keys(wordsIn('es')), ...EXAMPLES.flatMap(({ printed }) => printed)])

  it('are all in the lists, so nothing stays in English', () => {
    const sentences = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(([, text]) => text!).filter((text) => /^[A-Z“{].* .*[.?!…:]$/.test(text) && !/^\{|[<>=$]/.test(text))
    expect(sentences.length).toBeGreaterThan(60)
    expect(sentences.filter((sentence) => !known.has(sentence))).toEqual([])
  })
  it('are in the lists when they’re in the page itself', () => {
    const page = read('index.html').replace(/[\s\S]*<body>|<script[\s\S]*?<\/script>|<svg[\s\S]*?<\/svg>|<h1[\s\S]*?<\/h1>|<!--[\s\S]*?-->/g, '')
    const written = [...page.matchAll(/>([^<>]*[a-z]{2}[^<>]*)</g), ...page.matchAll(/ (?:aria-label|placeholder|title)="([^"]+)"/g)].map(([, text]) => text!.trim())
    expect(written.length).toBeGreaterThan(30)
    expect(written.filter((text) => !known.has(text))).toEqual([])
  })
})

describe('looking up a sentence', () => {
  it('fills in the blanks', () => expect(t('Back {when}', { when: t('on {weekday}', { weekday: 'viernes' }, 'es') }, 'es')).toBe('Vuelve el viernes'))
  it('leaves alone what isn’t in the list, such as what Claude says', () => expect(t('Look at x = {x}.', {}, 'es')).toBe('Look at x = {x}.'))
  it('gives English back as it is', () => expect(t('Your world', {}, 'en')).toBe('Your world'))
})
