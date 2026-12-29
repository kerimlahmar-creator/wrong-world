/**
 * Helps to place the camera. A sign next to its picture says if it can read the page, and if not, the one thing to change.
 * In a study where a tutor watched students write, 19 of 169 people gave up because the camera couldn't see their page well.
 */
import type { Point } from '../board/path.ts'
import { t, translate } from '../language/language.ts'
import { isCut, type Trouble } from './follow.ts'
import { apart } from './vote.ts'
import type { Look } from './worker.ts'

/** Still looking, something has to change, or it can see the page well. */
export type Level = 'wait' | 'fix' | 'good'
/** What the sign can be about: something is wrong, it only just started to look, it has a guess, or it can read everything. */
export type About = Trouble | 'looking' | 'unsure' | 'fine'
type Sign = { level: Level; says: string; todo: string }

const SIGNS: Record<About, Sign> = {
  looking: { level: 'wait', says: 'Looking for your page…', todo: 'All four corners have to be in the picture.' },
  lost: { level: 'wait', says: 'I can’t find your page yet.', todo: 'Point the camera at it from up close.' },
  unsure: { level: 'fix', says: 'Is this your page?', todo: 'Look at the yellow line around it.' },
  paused: { level: 'fix', says: 'There’s no picture right now.', todo: 'Wait a moment, or pick another camera.' },
  dark: { level: 'fix', says: 'It’s too dark here.', todo: 'Turn on a lamp.' },
  hands: { level: 'fix', says: 'I can’t see the edges of your page.', todo: 'Take your hands off it for a second.' },
  cut: { level: 'fix', says: 'I only see part of your page.', todo: 'Slide the camera back until all four corners show.' },
  far: { level: 'fix', says: 'Your page is too far away to read.', todo: 'Move the camera closer, or stand it on a few books.' },
  tiny: { level: 'fix', says: 'I can read most of your page.', todo: 'Some of it is blurry. Move the camera closer, or stand it on a few books.' },
  arm: { level: 'fix', says: 'Your arm is in the way.', todo: 'Put the camera across from you, or on your other side.' },
  empty: { level: 'good', says: 'I can see your whole page.', todo: 'Start writing, and it shows up on the board.' },
  fine: { level: 'good', says: 'I can read your page.', todo: 'Leave the camera where it is.' },
}
/** The student looks through a webcam, a phone, or an iPhone that's the camera of a Mac. */
export type Through = 'webcam' | 'phone' | 'iphone'
/** Sometimes there's something else to do. When an iPhone is the camera of a Mac, it has to stay locked, and only the student can zoom it out. */
const INSTEAD: Partial<Record<Through, Partial<Record<About, string>>>> = {
  phone: { paused: 'Wake up your phone.' },
  iphone: { paused: 'Lock your iPhone, and leave it locked.', lost: 'Zoom out to 0.5×, and move it until all four corners show.', cut: 'Zoom out to 0.5×, or slide your iPhone back.' },
}
const todo = (about: About, through: Through) => INSTEAD[through]?.[about] ?? SIGNS[about].todo

export const levelOf = (about: About): Level => SIGNS[about].level
/** What the sign says, in one sentence after the other, for the teacher. */
export const advice = (about: About, through: Through): string => `${t(SIGNS[about].says)} ${t(todo(about, through))}`

/** Milliseconds: how long something has to stay the same before the sign says it, and how long good news takes. */
const [LASTS, GOOD] = [900, 400]
/** After looking for so long, it says that it can't find the page. A guess that stays in the same place for `STAYS` helps to say what's missing, and after `ASK` it's worth a question. */
const [PATIENT, STAYS, ASK, PLACE] = [5000, 1300, 3000, 0.02]
/** How long the student sees the sign before their page goes onto the board: when all is well, and when they could still make it better. */
const [ENJOY, FIX] = [1400, 6000]

/** Decides what the sign says. `onSay` hears it when that changes. */
export function createAim(onSay: (about: About) => void) {
  let now: About = 'looking'
  let next: About = now
  /** Since when `now` is on the sign, since when `next` is true, and since when it's been looking. */
  let [shown, since, started] = [0, 0, 0]
  /** Where the page could be, and since when it's there. */
  let [guess, guessed]: [Point[] | null, number] = [null, 0]

  return {
    get now() { return now },
    /** Hears what the camera sees, a few times a second. */
    hear({ corners, found, sure, trouble }: Pick<Look, 'corners' | 'found' | 'sure' | 'trouble'>, time = Date.now()) {
      if (!started) started = shown = time
      // While it isn't sure, this is only a guess. With hands on the page, it can't be sure.
      const seen = found && trouble !== 'lost' && (sure || trouble === 'hands')
      if (seen || !corners || !guess || apart(corners, guess, { width: 1, height: 1 }) > PLACE) [guess, guessed] = [seen ? null : corners, time]
      if (seen) started = time
      const lies = guess ? time - guessed : 0
      const about = seen ? trouble ?? 'fine' : trouble === 'dark' || trouble === 'paused' ? trouble : lies >= STAYS && isCut(guess!, 1, 1) ? 'cut' : lies >= ASK ? 'unsure' : time - started < PATIENT ? 'looking' : 'lost'
      if (about !== next) [next, since] = [about, time]
      if (next !== now && time - since >= (levelOf(next) === 'good' ? GOOD : LASTS)) { [now, shown] = [next, time]; onSay(now) }
    },
    /** True when the student had time to read the sign, and their page can go onto the board. */
    done: (time = Date.now()) => time - shown >= (levelOf(now) === 'good' ? ENJOY : now === 'tiny' || now === 'arm' ? FIX : Infinity),
  }
}

/** One symbol for each level (style.css): a ring that turns, an exclamation mark, and a check mark. */
export const SYMBOL = `<svg class="symbol" viewBox="0 0 48 48" aria-hidden="true">
  <circle class="wait" cx="24" cy="24" r="19"/><g class="fix"><circle cx="24" cy="24" r="22"/><path d="M 24 12 v 15 M 24 35 v 0.1"/></g><g class="good"><circle cx="24" cy="24" r="22"/><path d="M 13 25 l 8 8 l 15 -17"/></g></svg>`

/** Fills a sign: the symbol, what the camera sees, and what to do about it. A phone shows it too, but the buttons for an answer are on the computer. */
export function showSign(place: HTMLElement, about: About, through: Through, onPhone = false) {
  const { level, says } = SIGNS[about]
  if (!place.firstChild) place.innerHTML = `${SYMBOL}<b></b> <span></span>`
  place.dataset.level = level
  place.querySelector('b')!.textContent = says
  place.querySelector('span')!.textContent = onPhone && about === 'unsure' ? 'Answer on your computer.' : todo(about, through)
  translate(place)
}
