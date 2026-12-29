/**
 * Picks the ramp that shows a mistake best.
 *
 * On the homework's own 30° ramp, many mistakes only look a bit too fast or a bit too slow. The same
 * mistake on flat ground can make a block take off by itself, and nobody needs a formula to see that's wrong.
 */
import { claimedMotion, GIVEN, realMotion, type Motion, type Situation } from './ramp.ts'
import type { Reading } from './line.ts'

export type Event =
  | 'match'
  | 'moves-on-flat' // sets off by itself on level ground
  | 'uphill'
  | 'lifts-off' // the ramp pushes too hard
  | 'sinks' // the ramp doesn't push hard enough
  | 'hangs' // stays on a ramp that points straight up
  | 'outfalls' // falls faster than a dropped ball
  | 'floats-down' // falls slower than a dropped ball, with nothing touching it
  | 'ignores-grip' // slides where friction should hold it
  | 'stuck' // stays where a real block slides
  | 'faster'
  | 'slower'

/** How wrong each thing looks to someone who has never seen a formula. */
const SHOCK: Record<Event, number> = {
  'moves-on-flat': 5.3, uphill: 5, 'lifts-off': 5, sinks: 5, hangs: 5.2, outfalls: 5,
  'ignores-grip': 4, stuck: 4,
  'floats-down': 2.5,
  faster: 1, slower: 1,
  match: 0,
}

export type Scene = { situation: Situation; event: Event; yours: Motion; real: Motion }

const TINY = 0.05 // m/s², too little to see

export function whatHappens(reading: Reading, situation: Situation): Scene {
  const real = realMotion(situation)
  const yours = reading.right ? real : claimedMotion(reading.quantity, reading.claim(situation), situation)
  return { situation, yours, real, event: nameEvent(yours, real, situation) }
}

function nameEvent(yours: Motion, real: Motion, s: Situation): Event {
  if (yours.away > TINY) return 'lifts-off'
  if (yours.away < -TINY) return 'sinks'
  if (Math.abs(yours.along - real.along) <= TINY) return 'match'
  if (s.theta === 0) return 'moves-on-flat'
  if (yours.along < -TINY) return 'uphill'
  if (s.theta === 90) {
    if (yours.along < TINY) return 'hangs'
    return yours.along > real.along ? 'outfalls' : 'floats-down'
  }
  if (real.along < TINY) return 'ignores-grip'
  if (yours.along < TINY) return 'stuck'
  return yours.along > real.along ? 'faster' : 'slower'
}

const TILTS = [30, 0, 60, 90]
const FRICTIONS = [0.2, 0, 1]
const MASSES = [4, 1, 10]

export function tellingScene(reading: Reading): Scene {
  const given = whatHappens(reading, GIVEN)
  if (reading.right || !reading.tiltable) return given

  let best = given
  let bestScore = score(given)
  for (const theta of TILTS) for (const mu of FRICTIONS) for (const m of MASSES) {
    const scene = whatHappens(reading, { ...GIVEN, theta, mu, m })
    if (score(scene) > bestScore) [best, bestScore] = [scene, score(scene)]
  }
  return best
}

function score({ event, yours, real, situation: s }: Scene): number {
  if (![yours.along, yours.away].every(Number.isFinite)) return -1
  const size = Math.hypot(yours.along - real.along, yours.away - real.away)
  const changes = Number(s.theta !== GIVEN.theta) + Number(s.mu !== GIVEN.mu) + Number(s.m !== GIVEN.m)
  // Bigger is clearer, up to a point. And the closer it stays to the homework problem, the better.
  return SHOCK[event] + Math.min(1, size / 2) - 0.3 * changes
}
