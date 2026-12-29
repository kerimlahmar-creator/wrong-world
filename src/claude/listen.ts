/** The microphone button. The student talks, and the words land where they'd otherwise type. */
import { use, type Dictation } from './claude.ts'

export function setUpMic(button: HTMLElement, field: () => HTMLInputElement, { onStart, onHeard, say }: {
  onStart(): void
  /** True when these words were all that's needed. Then they don't have to be sent with a button. */
  onHeard(text: string): boolean
  say(text: string): void
}) {
  let mic: Dictation | null = null
  let into: HTMLInputElement | null = null
  /** What's certain so far. The rest is still a guess. */
  let sure = ''
  /** True once it hears something. Before that, it says it's idle for a moment. */
  let started = false

  function stop(goThere = true) {
    if (!into) return
    if (goThere) into.focus()
    into = null
    button.setAttribute('aria-pressed', 'false')
    mic?.stop().catch(() => {})
  }

  button.addEventListener('click', () => {
    if (!mic) return
    if (into) return stop()
    onStart()
    into = field()
    started = false
    sure = into.value ? `${into.value.trimEnd()} ` : ''
    button.setAttribute('aria-pressed', 'true')
    mic.start().catch((error: { code?: string }) => {
      into = null
      button.setAttribute('aria-pressed', 'false')
      if (error?.code === 'not_granted') button.hidden = true
      say(error?.code === 'dismissed' ? 'The microphone is still off. Press it again if you’d like to talk.' : 'I can’t hear you here. You can type instead.')
    })
  })

  void use('dictation').then((found) => {
    if (!found) return
    mic = found
    button.hidden = false
    found.onPartial(({ text }) => { if (into) into.value = sure + (sure ? text : text.trimStart()) })
    found.onFinal(({ text }) => {
      if (!into) return
      sure += sure ? text : text.trimStart()
      into.value = sure
      if (!onHeard(sure)) return
      into.value = ''
      stop(false)
    })
    found.onState(({ state }) => { if (state !== 'idle') started = true; else if (started) stop() })
  })

  return {
    stop: () => stop(),
    /** The same as pressing the button. */
    press() { button.click() },
    /** False when there's no microphone here, or the student doesn't want to use it. */
    get ready() { return mic !== null && !button.hidden },
    get listening() { return into !== null },
  }
}
