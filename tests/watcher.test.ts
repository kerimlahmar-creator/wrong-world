import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Of, Verdict } from '../src/board/script.ts'
import { createWatcher, type Seen } from '../src/teacher/watcher.ts'

beforeEach(() => { vi.useFakeTimers(); (globalThis as any).window = globalThis })
afterEach(() => vi.useRealTimers())

const line = (text: string, is: Verdict): Of<'read'> => ({ kind: 'read', text, is, box: null, source: '' })
const right: Seen = { lines: [line('a', 'right')], marks: [], hint: '' }
const wrong = (...texts: string[]): Seen => ({ lines: [line('a', 'right'), ...texts.map((text) => line(text, 'wrong'))], marks: [], hint: 'Try zero.' })

function setUp(answers: (Seen | Error)[], takes = 1000) {
  const looks: number[] = []
  const heard: { fresh: boolean; speak: boolean; solved: boolean }[] = []
  const trouble: string[] = []
  const start = Date.now()
  const watcher = createWatcher({
    async look(signal) {
      looks.push(Date.now() - start)
      const next = answers[Math.min(looks.length, answers.length) - 1]!
      await new Promise((done) => setTimeout(done, takes))
      if (signal.aborted) throw new Error('stopped')
      if (next instanceof Error) throw next
      return next
    },
    onSeen: (_, now) => heard.push(now),
    onTrouble: (error) => trouble.push(error.message),
  })
  watcher.on = true
  return { watcher, looks, heard, trouble }
}

it('waits until the pen rests', async () => {
  const { watcher, looks } = setUp([right])
  for (let i = 0; i < 5; i++) { watcher.changed(); await vi.advanceTimersByTimeAsync(2000) }
  expect(looks).toEqual([])
  await vi.advanceTimersByTimeAsync(600)
  expect(looks).toEqual([10_500])
})
it('doesn’t look all the time, but never misses the last line', async () => {
  const { watcher, looks } = setUp([right], 4000)
  watcher.now()
  await vi.advanceTimersByTimeAsync(1000)
  watcher.changed() // while Claude is still looking
  await vi.advanceTimersByTimeAsync(20_000)
  expect(looks).toEqual([0, 10_000])
  await vi.advanceTimersByTimeAsync(60_000)
  expect(looks).toHaveLength(2)
})
it('speaks up about a mistake once, and then not again for a while', async () => {
  const { watcher, heard } = setUp([wrong('b'), wrong('b'), wrong('c'), wrong('c'), right])
  for (let i = 0; i < 5; i++) { watcher.changed(); await vi.advanceTimersByTimeAsync(i === 3 ? 40_000 : 11_000) }
  expect(heard.map(({ speak }) => speak)).toEqual([true, false, false, false, false])
  expect(heard.map(({ fresh }) => fresh)).toEqual([true, false, true, false, false]) // the second mistake gets a ring, but no words yet
  expect(heard.map(({ solved }) => solved)).toEqual([false, false, false, false, true])
  const later = setUp([wrong('b'), wrong('c')])
  later.watcher.changed()
  await vi.advanceTimersByTimeAsync(50_000)
  later.watcher.changed()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(later.heard.map(({ speak }) => speak)).toEqual([true, true])
})
it('notices a mistake in the next problem, and when one of two is fixed', async () => {
  const { watcher, heard } = setUp([wrong('b'), wrong('b', 'c'), wrong('b', 'c'), wrong('c'), wrong('d')])
  for (let i = 0; i < 5; i++) { watcher.changed(); await vi.advanceTimersByTimeAsync(50_000) }
  expect(heard).toEqual([
    { fresh: true, speak: true, solved: false },
    { fresh: true, speak: true, solved: false },
    { fresh: false, speak: false, solved: false },
    { fresh: false, speak: false, solved: true },
    { fresh: true, speak: true, solved: false },
  ])
})
it('stops when it’s turned off, when the page is gone, or when Claude can’t answer', async () => {
  const off = setUp([right])
  off.watcher.changed()
  off.watcher.on = false
  await vi.advanceTimersByTimeAsync(20_000)
  expect(off.looks).toEqual([])
  const gone = setUp([right], 3000)
  gone.watcher.now()
  await vi.advanceTimersByTimeAsync(1000)
  gone.watcher.rest()
  await vi.advanceTimersByTimeAsync(20_000)
  expect([gone.heard, gone.trouble]).toEqual([[], []])
  const broken = setUp([new Error('A limit.')])
  broken.watcher.now()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(broken.trouble).toEqual(['A limit.'])
  expect(broken.watcher.on).toBe(false)
})
