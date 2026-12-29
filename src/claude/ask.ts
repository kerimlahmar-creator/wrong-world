/** Asks Claude about the page, and says in plain words what to do when that doesn't work. */
import { language } from '../language/language.ts'
import { use } from './claude.ts'
import { buildPrompt, buildWatch, type Ask } from './prompt.ts'

/** A problem the student can read about on the board. */
export class AskError extends Error {}

const TROUBLE: Record<string, string> = {
  not_granted: 'This whiteboard isn’t allowed to use Claude. Reload the page and choose Allow when it asks.',
  sampling_disabled: 'Claude is turned off for this page or this account.',
  rate_limited: 'You’ve reached a limit on your Claude plan. Try again later.',
  image_rejected: 'Claude couldn’t open this photo. Take a new one.',
  images_unavailable: 'Claude can’t look at photos here. Open the whiteboard on claude.ai.',
  refused: 'Claude didn’t want to answer this one. Try asking it another way.',
  session_expired: 'You’ve been signed out of Claude. Sign in again, then reload this page.',
}

type Page = { width: number; height: number; file: Blob; typed?: string | undefined }

async function send(prompt: string, images: Blob[], signal: AbortSignal, onText: (answer: string) => void): Promise<string> {
  const sample = await use('sample')
  if (!sample) throw new AskError('Claude can’t answer here. Open this whiteboard on claude.ai and sign in. The example pages work anywhere.')
  const limits = images.length ? await sample.limits().catch(() => null) : null
  if (limits && !limits.images) throw new AskError(TROUBLE.images_unavailable!)
  try {
    const { text } = await sample(prompt, { ...(images.length ? { images } : {}), signal, cache: false, onText: ({ text }) => onText(text) })
    return text
  } catch (error) {
    const { code = '' } = error as { code?: string }
    if (signal.aborted || code === 'cancelled') throw new AskError('')
    throw new AskError(TROUBLE[code] ?? 'Claude didn’t answer. Check your internet, then try again.')
  }
}

export const askClaude = (ask: Omit<Ask, 'photo' | 'drawn'> & {
  photo: Page | null
  /** A picture of the board, when the student drew something on it. */
  board: Blob | null
  signal: AbortSignal
  /** Hears the whole answer so far, again and again while it arrives. */
  onText(answer: string): void
}) => send(buildPrompt({ ...ask, drawn: ask.board !== null, language: language.now }), [ask.photo?.file, ask.board].filter((image) => image != null), ask.signal, ask.onText)

/** Only reads along: which lines are right so far? */
export const readAlong = (page: Page, signal: AbortSignal) => send(buildWatch(page, language.now), [page.file], signal, () => {})
