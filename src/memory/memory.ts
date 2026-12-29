/**
 * Remembers which wrong worlds a student ended up in, so the teacher can check on another day if they still would.
 * It's only kept in the student's own browser. Nobody else sees it, and everything works without it too.
 */
import { readScript } from '../board/script.ts'
import { language, LANGUAGES, t } from '../language/language.ts'

export type World = {
  /** Mistakes of the same kind have the same id. */
  id: string
  subject: string
  /** What's true there. It fits after "the world where". */
  then: string
  /** What you need to know to stay out of it. */
  idea: string
  /** The student's own line that led there. */
  line: string
  /** Set when it was one of the example pages. */
  example?: string
  /** The last day they ended up there, and on how many different days they did. */
  last: number
  days: number
  /** How many times they've stayed out since then, each time on another day. */
  stayedOut: number
  /** The day to ask again. Null when they've stayed out often enough. */
  due: number | null
}
export type Found = Pick<World, 'subject' | 'then' | 'idea' | 'line' | 'example'>

const KEY = 'wrong-world-been'
/** Days until the teacher asks again, first and after they stayed out. Studies agree that waiting helps, but not on how long. */
const WAITS = [2, 7]
const MOST = 60

/** The start of a day, so "tomorrow" is already true in the morning. */
export function day(time: number, later = 0): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + later).getTime()
}

/** "yesterday", "tomorrow", "on Friday" or "on January 9", in the student's language. */
export function when(time: number, now = Date.now(), code = language.now): string {
  const days = Math.round((day(time) - day(now)) / 86_400_000)
  if (Math.abs(days) <= 1) return t(['yesterday', 'today', 'tomorrow'][days + 1]!, {}, code)
  const name = (options: Intl.DateTimeFormatOptions) => new Date(time).toLocaleDateString(LANGUAGES[code].voice, options)
  return Math.abs(days) < 7 ? t('on {weekday}', { weekday: name({ weekday: 'long' }) }, code) : t('on {date}', { date: name({ month: 'long', day: 'numeric' }) }, code)
}

/** If every question was answered right on the first try. Null when one was skipped or is still open. */
export function firstTry(script: string): boolean | null {
  const blocks = readScript(script)
  const results = blocks.flatMap((block, i) => {
    if (block.kind !== 'ask' || !block.choices.some(({ right }) => right)) return []
    const next = blocks[i + 1]
    const picked = next?.kind === 'answer' && block.choices.find(({ text }) => text === next.text)
    return [picked ? picked.right : null]
  })
  return !results.length || results.includes(null) ? null : results.every(Boolean)
}

function load(): World[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((world) => typeof world?.id === 'string' && typeof world.then === 'string') : []
  } catch { return [] }
}

export function createMemory(now: () => number = Date.now) {
  let worlds = load()
  /** What it was like before the last visit, in case that never happened. */
  let before: World[] | null = null

  function keep(next: World[]) {
    worlds = next.slice(-MOST)
    try { localStorage.setItem(KEY, JSON.stringify(worlds)) } catch { /* then it's only remembered until the page closes */ }
  }
  function change(id: string, news: Partial<World>): World {
    keep(worlds.map((world) => (world.id === id ? { ...world, ...news } : world)))
    return worlds.find((world) => world.id === id)!
  }

  return {
    get all(): readonly World[] { return worlds },
    /** The ones to ask about today. What has waited longest comes first. */
    get due(): World[] { return worlds.filter(({ due }) => due !== null && due <= now()).sort((a, b) => a.due! - b.due!) },
    find: (id: string | undefined) => worlds.find((world) => world.id === id) ?? null,

    /** The student ended up in a world. `same` is one they know already. Twice on one day counts once. */
    visit(found: Found, same = worlds.find(({ example }) => example !== undefined && example === found.example)): World {
      before = worlds
      const [last, due] = [day(now()), day(now(), WAITS[0])]
      if (same) return change(same.id, { line: found.line, last, days: same.days + (same.last === last ? 0 : 1), stayedOut: 0, due })
      const world: World = { id: `${now()}-${Math.random().toString(36).slice(2, 8)}`, ...found, last, days: 1, stayedOut: 0, due }
      keep([...worlds, world])
      return world
    },
    /** That last visit never happened, because the line was misread. */
    undo() { if (before) keep(before); before = null },
    /**
     * They tried a new problem. Getting it right only counts on a day when it was due, because by then it could be forgotten.
     * Getting it wrong goes back one step, and not to the start.
     */
    score({ id, due, stayedOut }: World, right: boolean): World {
      if (!right) return change(id, { stayedOut: Math.max(0, stayedOut - 1), due: day(now(), WAITS[0]) })
      if (due === null || due > now()) return worlds.find((world) => world.id === id)!
      const wait = WAITS[stayedOut + 1]
      return change(id, { stayedOut: stayedOut + 1, due: wait === undefined ? null : day(now(), wait) })
    },
    /** Forgets everything, and gives back a way to undo that. */
    forget(): () => void { const all = worlds; keep([]); return () => keep(all) },
  }
}

export type Memory = ReturnType<typeof createMemory>
