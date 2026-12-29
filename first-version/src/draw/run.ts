/**
 * One run of the experiment: where each block is at every moment, and how its run ends.
 * Both worlds use the same ramp, the same start and the same clock, so the only difference is the law they obey.
 */
import type { Motion } from '../physics/ramp.ts'
import type { Scene } from '../physics/scene.ts'

/** Sizes in meters. */
export const PLANK = 4
export const BLOCK = 0.56
export const BUMPER = 0.12

const TOP = 0.42
const END = PLANK - BUMPER - BLOCK / 2
/** Long enough to be sure that a block isn't going anywhere. */
export const LONGEST = 3

export type Place = { along: number; away: number }
export type Ending = { kind: 'arrives' | 'stays' | 'uphill' | 'lifts-off' | 'sinks'; time: number }

export type Run = {
  scene: Scene
  start: number
  yours: Ending
  real: Ending
  /** When the last thing worth watching has happened. */
  length: number
}

export function plan(scene: Scene): Run {
  // A block that goes uphill starts in the middle, so there's room to see it.
  const start = scene.yours.along < -0.01 ? PLANK / 2 : TOP
  const yours = ending(scene.yours, start)
  const real = ending(scene.real, start)
  const length = Math.max(yours.kind === 'stays' ? 1.6 : yours.time, real.kind === 'stays' ? 1.6 : real.time) + 0.25
  return { scene, start, yours, real, length: Math.min(length, LONGEST) }
}

/** Starting from rest, distance = ½ × acceleration × time². */
const distance = (acceleration: number, time: number) => (acceleration * time * time) / 2
const timeFor = (length: number, acceleration: number) => Math.sqrt((2 * length) / acceleration)

function ending({ along, away }: Motion, start: number): Ending {
  // These two would leave the picture, so they stop while you can still see what happened.
  if (Math.abs(away) > 0.01) return { kind: away > 0 ? 'lifts-off' : 'sinks', time: timeFor(1.15, Math.abs(away)) }
  if (along > 0.01) return { kind: 'arrives', time: timeFor(END - start, along) }
  if (along < -0.01) return { kind: 'uphill', time: timeFor(start + 0.1, -along) }
  return { kind: 'stays', time: Infinity }
}

export function placeAt(motion: Motion, end: Ending, start: number, time: number): Place {
  const t = Math.min(time, end.time)
  return { along: start + distance(motion.along, t), away: distance(motion.away, t) }
}

/** How far a dropped ball has fallen, down to the floor. */
export const ballDrop = (g: number, start: number, time: number) => Math.min(distance(g, time), PLANK - start - 0.05)

/** The ball only helps when the ramp is straight up, because then the block should fall just like it. */
export const showsBall = (scene: Scene) => scene.situation.theta >= 85

export function describeEnding(end: Ending, theta: number): string {
  switch (end.kind) {
    case 'arrives': return `${theta === 0 ? 'Reaches the end' : 'Hits the bottom'} in ${end.time.toFixed(2)} s`
    case 'stays': return 'Stays where it is'
    case 'uphill': return 'Slides up and off the top'
    case 'lifts-off': return 'Flies off the ramp'
    case 'sinks': return 'Sinks through the ramp'
  }
}
