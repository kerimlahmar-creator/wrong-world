/**
 * Everything the page says about a line: what you see, a question to think about, and why it happened.
 * What you see comes first. The why stays locked until a fix has been tried.
 */
import { GIVEN, textbook } from './physics/ramp.ts'
import type { Reading } from './physics/line.ts'
import type { Event, Scene } from './physics/scene.ts'
import type { SlipId } from './physics/slips.ts'

export const LETTERS = { a: 'a', N: 'N', f: 'f', F: 'F', Fnet: 'F net', Fg: 'mg' } as const
const UNITS = { a: 'm/s²', N: 'N', f: 'N', F: 'N', Fnet: 'N', Fg: 'N' } as const

const three = (x: number) => String(Number(x.toPrecision(3)))

const SEEN: Record<Event, string> = {
  match: 'Your world and the real world match.',
  'moves-on-flat': 'On flat ground, your block takes off by itself.',
  uphill: 'You let go, and your block slides up the ramp.',
  'lifts-off': 'Your ramp pushes too hard and throws the block off.',
  sinks: 'Your ramp doesn’t push hard enough, so the block sinks into it.',
  hangs: 'The ramp points straight up, and your block just stays there.',
  outfalls: 'With the ramp straight up, your block falls faster than a dropped ball.',
  'floats-down': 'With the ramp straight up, your block falls slower than a dropped ball.',
  'ignores-grip': 'This ramp is so rough that a real block stays put. Yours slides anyway.',
  stuck: 'Your block never moves.',
  faster: 'Your block gets to the bottom too soon.',
  slower: 'Your block gets to the bottom too late.',
}

const ASK: Record<Event, string> = {
  match: '',
  'moves-on-flat': 'What’s left of your line when θ is 0? What should be left?',
  uphill: 'Which part of your line points up the ramp? Should it be able to win?',
  'lifts-off': 'How much of the block’s weight presses into a ramp this steep?',
  sinks: 'On flat ground the ramp holds up the whole weight, mg. What does your line give when θ is 0?',
  hangs: 'What does your line give when θ is 90°? What should a block do there?',
  outfalls: 'Nothing falls faster than g on its own. What are the units of your line?',
  'floats-down': 'Nothing holds the block back here. What does your line give when θ is 90°?',
  'ignores-grip': 'What is trying to hold the block still? Find it in your line.',
  stuck: 'Work out the pull along the ramp and the friction. Which one is bigger?',
  faster: 'What slows a block down on a ramp? Check that it’s in your line, with the right sign.',
  slower: 'What’s holding your block back more than it should?',
}

export function whatYouSee(reading: Reading, scene: Scene): { seen: string; ask: string } {
  if (reading.right) {
    return reading.quantity === 'a'
      ? { seen: SEEN.match, ask: 'That’s the answer. Change the ramp and see if they ever come apart.' }
      : { seen: `${LETTERS[reading.quantity]} is right.`, ask: 'Your world and the real world match so far. Now use it to find a.' }
  }
  if (reading.number === 'slipped') {
    return { seen: 'Your equation is right, but the number after it isn’t.', ask: 'Put it in your calculator again, one piece at a time.' }
  }
  if (reading.slips.includes('radians')) return { seen: SEEN[scene.event], ask: 'Is your calculator in degree mode?' }
  if (reading.number === 'unknown') {
    return { seen: SEEN[scene.event], ask: 'Type the formula you used instead of the number, and your world can show where it goes wrong.' }
  }
  if (scene.event === 'match') {
    return { seen: 'Your line is off, but on this ramp you can’t tell.', ask: 'Change the ramp until the two worlds come apart.' }
  }
  if (scene.event === 'hangs' && reading.slips.some((id) => id.startsWith('friction'))) {
    return { seen: SEEN.hangs, ask: 'Friction only works if something presses the block against the ramp. What’s pressing it here?' }
  }
  if (scene.event === 'outfalls' && !reading.slips.includes('is-force')) {
    return { seen: SEEN.outfalls, ask: 'What does your line give when θ is 90°? What should a falling block do?' }
  }
  return { seen: SEEN[scene.event], ask: ASK[scene.event] }
}

/** For a bare number: "7.51 is what you get from a = g cos θ − μg sin θ." */
export function whereTheNumberCameFrom(reading: Reading): string | null {
  if (reading.right || reading.number !== 'matched') return null
  if (reading.slips.includes('radians')) return 'That’s the number a calculator gives in radian mode.'
  return reading.guess ? `That’s the number you’d get from ${LETTERS[reading.quantity]} = ${reading.guess}, so your world uses that.` : null
}

const WHY: Record<SlipId, string> = {
  'pull-cos': 'You used cos for the pull along the ramp. Flat ground has no pull along it, and sin 0 is 0 while cos 0 is 1. So the pull is mg sin θ.',
  'pull-all': 'You used all of gravity. The ramp holds up part of it, so only mg sin θ pulls along the ramp.',
  'pull-tan': 'You used tan for the pull along the ramp. The weight mg is the longest side of the triangle, so the side along the ramp is mg sin θ.',
  'pull-over': 'You divided by sin θ. The pull is only a part of the weight, so it has to be smaller than mg: multiply by sin θ instead.',
  'pull-missing': 'The pull along the ramp is missing. Gravity pulls the block down the ramp with mg sin θ.',
  'friction-sign': 'You added friction. It works against the motion, so it points up the ramp and has to be subtracted.',
  'friction-sin': 'You used sin inside friction. Friction is μN, and the ramp’s push N is mg cos θ.',
  'friction-flat': 'You used N = mg inside friction. That’s only true on flat ground. On a ramp N is mg cos θ, and on a wall it’s zero.',
  'friction-missing': 'Friction is missing. Because μ isn’t zero, a force μN points up the ramp and slows the block down.',
  'friction-bare': 'You used μ by itself. It’s only a number without units. The friction force is μN, which is μmg cos θ.',
  'friction-heavy': 'You took a force away from an acceleration. μmg cos θ is in newtons, so divide it by m first. That leaves μg cos θ.',
  'friction-no-mu': 'μ is missing from friction. Friction is only a fraction of the ramp’s push: μN.',
  'friction-balance': 'You set friction equal to the pull. That’s only true while the block stays still. Once it slides, friction is μN.',
  'normal-flat': 'You used the whole weight. N = mg is only true on flat ground. On a ramp, only mg cos θ presses into it.',
  'normal-sin': 'You used sin for the ramp’s push. On flat ground the ramp holds up all of the weight, and cos 0 is 1 while sin 0 is 0. So N = mg cos θ.',
  'normal-tan': 'You used tan for the ramp’s push. The weight mg is the longest side of the triangle, so the side into the ramp is mg cos θ.',
  'normal-over': 'You divided where you should multiply. The ramp only holds up part of the weight, so N can’t be bigger than mg.',
  'is-force': 'That’s the total force in newtons, not the acceleration. Divide it by m.',
  'is-acceleration': 'That’s an acceleration, not a force. Multiply it by m.',
  'per-mass': 'You divided by m one time too many. g sin θ is already an acceleration.',
  'no-mass': 'The mass is missing. The weight is mg, not just g.',
  'no-g': 'g is missing. The weight is mg, not just m.',
  backwards: 'Your signs are flipped. The block slides down the ramp, so the pull is plus and friction is minus.',
  radians: 'Your calculator read 30 as 30 radians. Switch it to degree mode.',
}

export function why(reading: Reading): string[] {
  if (reading.right) return []
  if (reading.number === 'slipped') {
    return [`The equation is right. It comes out to ${three(textbook(reading.quantity, GIVEN))} ${UNITS[reading.quantity]}.`]
  }
  if (reading.slips.length) return reading.slips.map((id) => WHY[id])
  if (reading.number === 'unknown') return ['There’s no formula to check, only a number. Compare your steps with these.']
  return ['This isn’t one of the usual slips. Compare your line with these steps, one piece at a time.']
}

export type Step = { say: string; math: string }

/** The way to the right answer, with the homework's numbers. */
export const STEPS: Step[] = (() => {
  const n = (quantity: Parameters<typeof textbook>[0]) => three(textbook(quantity, GIVEN))
  return [
    { say: 'Gravity pulls the block along the ramp with', math: `mg sin θ = ${n('F')} N` },
    { say: 'It presses the block into the ramp, and the ramp pushes back just as hard:', math: `N = mg cos θ = ${n('N')} N` },
    { say: 'Friction is a fraction μ of that push, and points up the ramp:', math: `f = μN = ${n('f')} N` },
    { say: 'What’s left speeds the block up:', math: 'mg sin θ − μmg cos θ = ma' },
    { say: 'Every part has an m, so it cancels:', math: `a = g sin θ − μg cos θ = ${textbook('a', GIVEN).toFixed(2)} m/s²` },
  ]
})()

export const CHECK =
  'You can test any ramp answer without the answer key. Put in θ = 0: nothing should move. Put in θ = 90°: it should fall like a dropped ball, with a = g.'
