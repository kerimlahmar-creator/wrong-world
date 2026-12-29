/**
 * Looks over the student's shoulder while they write. A right line gets a small tick and no words.
 * Only a wrong one makes the teacher speak up, once, and then it's quiet again for a while.
 *
 * Other tools that watch a page taught us the times. Over the Shoulder waits 2.5 seconds for the pen to rest. In a study
 * with 117 adults, the tutor kept quiet for at least 45 seconds after it spoke. Every look counts toward the student's
 * Claude plan, so there are 10 seconds between two of them.
 */
import type { Box, Of } from '../board/script.ts'

const [PAUSE, BETWEEN, QUIET] = [2500, 10_000, 45_000]

/** What Claude saw on the page. `hint` is about the last wrong line, because that's where the student is writing. */
export type Seen = { lines: Of<'read'>[]; marks: Box[]; hint: string }

type Hears = {
  /** Asks Claude about the page as it is now. Null when there's nothing to look at. */
  look(signal: AbortSignal): Promise<Seen | null>
  /** `fresh` is true when there's a new mistake, and `speak` when it's time to say something about the last one. `solved` is true when one is gone. */
  onSeen(seen: Seen, now: { fresh: boolean; speak: boolean; solved: boolean }): void
  onTrouble(error: Error): void
}

export function createWatcher({ look, onSeen, onTrouble }: Hears) {
  let on = false
  let timer = 0
  let busy: AbortController | null = null
  let looked = -Infinity
  let spoke = -Infinity
  /** Wrong lines the teacher already said something about. */
  const told = new Set<string>()
  /** The lines that were wrong in the last look. */
  let wrong: string[] = []
  let seen: Seen | null = null
  /** True when the page changed while Claude was still looking. */
  let again = false

  function plan(pause: number) {
    clearTimeout(timer)
    timer = window.setTimeout(() => void run(), Math.max(pause, looked + BETWEEN - Date.now()))
  }

  async function run() {
    if (!on) return
    if (busy) { again = true; return }
    const mine = busy = new AbortController()
    looked = Date.now()
    again = false
    try {
      const next = await look(mine.signal)
      if (mine.signal.aborted || !next) return
      seen = next
      const now = next.lines.filter(({ is }) => is === 'wrong').map(({ text }) => text)
      const newest = now.at(-1)
      const speak = newest !== undefined && next.hint !== '' && !told.has(newest) && Date.now() - spoke > QUIET
      if (speak) { told.add(newest); spoke = Date.now() }
      const fresh = now.some((line) => !wrong.includes(line))
      const solved = !fresh && now.length < wrong.length && next.lines.some(({ is }) => is === 'right')
      wrong = now
      onSeen(next, { fresh, speak, solved })
    } catch (error) {
      if (!mine.signal.aborted) { watcher.on = false; onTrouble(error as Error) }
    } finally {
      if (busy === mine) busy = null
      if (on && again) plan(PAUSE)
    }
  }

  const watcher = {
    get on() { return on },
    set on(next: boolean) {
      if (next === on) return
      on = next
      if (!on) watcher.rest()
    },
    /** The last thing Claude saw. */
    get seen() { return seen },
    /** The page looks different, so a line may be finished once the pen rests. */
    changed() { if (on) plan(PAUSE) },
    /** Looks right away, for example because the student just asked for it. */
    now() { if (on) { looked = -Infinity; plan(0) } },
    /** Stops looking until something changes. */
    rest() { clearTimeout(timer); busy?.abort(); busy = null; again = false; seen = null; wrong = [] },
    /** Another page has other mistakes. */
    forget() { watcher.rest(); told.clear(); spoke = -Infinity },
  }
  return watcher
}

export type Watcher = ReturnType<typeof createWatcher>
