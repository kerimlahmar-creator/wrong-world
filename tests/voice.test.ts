import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => { vi.useFakeTimers(); vi.resetModules() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('goes on without the voice when it never answers', async () => {
  const add = vi.fn(() => new Promise(() => {})) // never says a word
  const tts = { add, stop: async () => {}, onState: () => () => {}, onLine: () => () => {} }
  vi.stubGlobal('window', { claude: { use: async () => tts }, setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) })
  const { createVoice } = await import('../src/teacher/voice.ts')
  const voice = createVoice(() => {}, () => {})
  await vi.advanceTimersByTimeAsync(1)
  voice.choose(true)
  let over = false
  const line = voice.say('Look at this line.')
  void line.over.then(() => { over = true })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(over).toBe(false) // it could still be busy with the line before
  await vi.advanceTimersByTimeAsync(25_000)
  expect(await line.began).toBe(true)
  expect(over).toBe(true)
  expect(voice.on).toBe(false)
  void voice.say('And here is the next one.')
  expect(add).toHaveBeenCalledTimes(1)
  voice.choose(true) // and it can be tried again
  void voice.say('Can you hear me now?')
  expect(add).toHaveBeenCalledTimes(2)
})
