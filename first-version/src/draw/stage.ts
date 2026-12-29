/** Where things go on the canvas. Both worlds use this, so their ramps always line up. */
import { BLOCK, PLANK } from './run.ts'
import type { Reading } from '../physics/line.ts'
import { GIVEN, textbook, type Situation } from '../physics/ramp.ts'

export type Stage = {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  /** Pixels per meter. */
  scale: number
  /** The low end of the ramp, which is also its hinge. */
  hinge: { x: number; y: number }
  floor: number
}

export const THICK = 0.13

export function setUpStage(canvas: HTMLCanvasElement): Stage {
  const { clientWidth: width, clientHeight: height } = canvas
  const sharp = Math.min(3, window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) {
    canvas.width = Math.round(width * sharp)
    canvas.height = Math.round(height * sharp)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(sharp, 0, 0, sharp, 0, 0)
  ctx.clearRect(0, 0, width, height)
  // Room for the ramp lying flat, standing up, and for a block and a ball beside it.
  const scale = Math.min(width / (PLANK + 1.75), height / (PLANK + 0.95))
  const floor = height - 0.3 * scale
  const x = (width - (PLANK + 1.75) * scale) / 2 + (PLANK + 0.38) * scale
  return { ctx, width, height, scale, floor, hinge: { x, y: floor - (THICK + 0.1) * scale } }
}

/** Draws with x running down the ramp from the hinge, and y running into it. */
export function onRamp(stage: Stage, theta: number, draw: (scale: number) => void) {
  const { ctx, hinge, scale } = stage
  ctx.save()
  ctx.translate(hinge.x, hinge.y)
  ctx.rotate((theta * Math.PI) / 180)
  draw(scale)
  ctx.restore()
}

/** A point on the ramp, in canvas pixels. */
export function pointOnRamp({ hinge, scale }: Stage, theta: number, along: number, away: number) {
  const angle = (theta * Math.PI) / 180
  const down = (along - PLANK) * scale
  const out = away * scale
  return {
    x: hinge.x + down * Math.cos(angle) + out * Math.sin(angle),
    y: hinge.y + down * Math.sin(angle) - out * Math.cos(angle),
  }
}

export type Arrow = {
  way: 'down' | 'up' | 'out' | 'in'
  length: number
  label: string
  /** Starts at the side of the block it points away from, so several arrows can share one block. */
  fromSide?: boolean
}

const PER_UNIT = 0.13 // meters of arrow for every m/s², or for every newton per kg
const LONGEST_ARROW = 1.75

function arrow(ways: [Arrow['way'], Arrow['way']], size: number, label: string): Arrow | null {
  const length = Math.min(LONGEST_ARROW, Math.abs(size) * PER_UNIT)
  return length < 0.05 ? null : { way: size > 0 ? ways[0] : ways[1], length, label }
}

/** Arrows for the quantity the line is about, as big as this world says it is. */
export function arrowsFor(reading: Reading, s: Situation, world: 'yours' | 'real'): Arrow[] {
  const { quantity } = reading
  const value = world === 'real' || reading.right ? Math.max(0, textbook(quantity, s)) : reading.claim(s)
  const perKg = value / s.m
  const arrows = (() => {
    switch (quantity) {
      case 'a': return [arrow(['down', 'up'], world === 'yours' && textbook('a', s) < 0 && value < 0 ? 0 : value, 'a')]
      case 'Fnet': return [arrow(['down', 'up'], perKg, 'F net')]
      case 'F': return [arrow(['down', 'up'], perKg, 'F')]
      case 'f': return [arrow(['up', 'down'], perKg, 'f')]
      case 'N': return [arrow(['out', 'in'], perKg, 'N'), arrow(['in', 'out'], textbook('N', s) / s.m, 'presses in')]
      case 'Fg': return []
    }
  })()
  return arrows.filter((x) => x !== null)
}

/** The three real forces, for once the answer is open. */
export function forceArrows(s: Situation): Arrow[] {
  const pull = textbook('F', s) / s.m
  const grip = Math.min(textbook('f', s) / s.m, pull)
  return [
    arrow(['down', 'up'], pull, 'mg sin θ'),
    arrow(['up', 'down'], grip, 'f'),
    arrow(['out', 'in'], textbook('N', s) / s.m, 'N'),
  ].filter((x) => x !== null).map((x) => ({ ...x, fromSide: true }))
}

/** The mass that the drawing of the block stands for. A heavier block is drawn a little bigger. */
export const blockSize = (m: number) => BLOCK * (0.86 + 0.14 * Math.sqrt(m / GIVEN.m))
