/**
 * The teacher's voice. Where claude.ai offers one, it's a Claude voice.
 * Everywhere else the lines are silent, and take about as long as reading them does.
 */
import { use, type Tts } from '../claude/claude.ts'
import { language, LANGUAGES } from '../language/language.ts'
import { THIN } from './aloud.ts'

export type Line = {
  /** True when it begins, false when something stopped it before that. */
  began: Promise<boolean>
  /** When it's over, for whatever reason. */
  over: Promise<void>
}
export const SILENCE: Line = { began: Promise.resolve(true), over: Promise.resolve() }

const KEY = 'wrong-world-voice'
/** Chinese has no spaces, and about three of its characters take as long as two words. */
const words = (text: string) => (text.match(/\p{Script=Han}/gu)?.length ?? 0) / 1.5 + (text.match(/[^\s\p{Script=Han}\p{P}]+/gu)?.length ?? 0)
/** About how long it takes to say something, in seconds. */
export const timeToSay = (text: string) => 0.5 + words(text) / 2.7
const timeToRead = (text: string) => Math.max(1.5, 0.9 + words(text) / 3.6)

/** `onChange` hears when the voice starts, stops, or becomes available. `onStop` hears when the student stopped it, or left. */
export function createVoice(onChange: () => void, onStop: () => void) {
  let tts: Tts | null = null
  let wanted: string | null = null
  try { wanted = localStorage.getItem(KEY) } catch { /* it asks again next time */ }
  let state = 'idle'
  let count = 0
  /** After too much talking, the voice needs a break until then. */
  let quietUntil = 0
  /** Lines that haven't begun yet. */
  const waiting = new Map<string, () => void>()
  let skip = () => {}

  void use('tts').then((found) => {
    tts = found
    found?.onState((now) => { state = now.state; onChange() })
    found?.onLine(({ id }) => { if (id) { waiting.get(id)?.(); waiting.delete(id) } })
    onChange()
  })

  /** Without a sound: it only takes the time to read it. */
  function silent(text: string): Line {
    const over = new Promise<void>((done) => {
      const timer = setTimeout(done, timeToRead(text) * 1000)
      skip = () => { clearTimeout(timer); done() }
    })
    return { began: Promise.resolve(true), over }
  }

  const voice = {
    get offered() { return tts !== null },
    /** Null until the student chose. */
    get chosen() { return wanted },
    get on() { return tts !== null && wanted === 'yes' },
    get talking() { return state !== 'idle' },
    choose(on: boolean) {
      wanted = on ? 'yes' : 'no'
      try { localStorage.setItem(KEY, wanted) } catch { /* only for this visit, then */ }
      if (!on) voice.stop()
      onChange()
    },

    /** Says a line after the ones before it, with a pause of `gap` seconds in between. */
    say(text: string, gap = 0): Line {
      if (!voice.on || Date.now() < quietUntil) return silent(text)
      const words = text.replaceAll(THIN, ' ').slice(0, 2000)
      const id = `line-${++count}`
      let begin: (yes: boolean) => void = () => {}
      const began = new Promise<boolean>((done) => { begin = done })
      waiting.set(id, () => begin(true))
      // In English it's only named for plain text, because a sentence from Spanish class shouldn't be read as English.
      const { voice: tongue } = LANGUAGES[language.now]
      const spoken = tongue === 'en' && /[^\x00-\x7f’‘“”–—…°²³]/.test(words) ? {} : { language: tongue }
      // A voice that never answers shouldn't stop the lesson. The line before this one may still take a while, though.
      let patience = 0
      const tooLong = new Promise<never>((_, fail) => { patience = window.setTimeout(() => fail({ code: 'too_long' }), (30 + gap + 2 * timeToSay(words)) * 1000) })
      const added = tts!.add([{ text: words, id, ...(gap ? { gapBeforeMs: Math.round(gap * 1000) } : {}) }], spoken)
      const over = Promise.race([added, tooLong]).then(() => begin(true), (error: { code?: string; reason?: string; retryAfterMs?: number }) => {
        const { code, reason, retryAfterMs } = error ?? {}
        if (code === 'stopped') { begin(false); if (reason !== 'stopped' && reason !== 'replaced') onStop(); return }
        // Off for now. The button turns it on again.
        if (code === 'too_long') { wanted = 'no'; tts?.stop().catch(() => {}); onChange() }
        // No voice right now. The words are on the screen, so the lesson goes on without it.
        if (code === 'not_granted' || code === 'unavailable') { tts = null; onChange() }
        if (code === 'rate_limited') quietUntil = Date.now() + (retryAfterMs ?? 60_000)
        begin(true)
        return silent(text).over
      }).finally(() => { clearTimeout(patience); waiting.delete(id) })
      return { began, over }
    },
    /** Quiet now. Lines that were waiting won't be said either. */
    stop() { skip(); tts?.stop().catch(() => {}) },
    /** Ends the time to read a silent line. */
    skip() { if (!voice.on) skip() },
  }
  return voice
}

export type Voice = ReturnType<typeof createVoice>
