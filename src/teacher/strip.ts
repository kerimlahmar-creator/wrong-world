/** The strip under the board. It shows what the teacher says, and what you can do about it, in the student's language. */
import { t } from '../language/language.ts'

export type Offer = { label: string; run(): void; main?: boolean }

/** Puts a button in `place` for everything the student can do now, instead of the ones that were there. */
export function showOffers(place: HTMLElement, list: Offer[]) {
  // Someone who works with the keyboard shouldn't lose their place when a button goes away.
  if (place.contains(document.activeElement)) document.querySelector<HTMLElement>('#surface')?.focus({ preventScroll: true })
  place.replaceChildren(...list.map(({ label, run, main }) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: t(label), className: main ? 'main' : '' })
    button.addEventListener('click', run)
    return button
  }))
}

export function createStrip(find: <T extends Element = HTMLElement>(id: string) => T) {
  const said = find('said')
  const offers = find('offers')
  let clock = 0

  const strip = {
    /** Adds a line. Earlier ones stay, further up. */
    show(text: string, who: 'teacher' | 'student' | 'trouble' = 'teacher') {
      strip.wait(null)
      if (who !== 'student') text = t(text)
      const last = said.lastElementChild
      if (last?.textContent === text && last.className === who) return
      const line = Object.assign(document.createElement('p'), { className: who, textContent: text })
      said.append(line)
      while (said.children.length > 40) said.firstElementChild!.remove()
      said.scrollTop = said.scrollHeight
    },
    /** Shows that something takes a while, and for how long already. */
    wait(text: string | null) {
      clearInterval(clock)
      find('waiting').hidden = text === null
      if (text === null) return
      find('waiting-text').textContent = t(text)
      const since = Date.now()
      const tick = () => { const s = Math.round((Date.now() - since) / 1000); find('seconds').textContent = s > 2 ? `${s} s` : '' }
      tick()
      clock = window.setInterval(tick, 1000)
    },
    /** Buttons that go with the last line. */
    offer(...list: Offer[]) {
      showOffers(offers, list)
      said.scrollTop = said.scrollHeight // the buttons take some room, so the last line may need another row
    },
    clear() { said.replaceChildren(); strip.offer(); strip.wait(null) },
  }
  return strip
}

export type Strip = ReturnType<typeof createStrip>
