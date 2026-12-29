/** Your world: pencil on the page. The lines wobble a little, the way a hand draws them. */
import { arrowsFor, blockSize, onRamp, pointOnRamp, THICK, type Arrow, type Stage } from './stage.ts'
import { BUMPER, PLANK, type Place } from './run.ts'
import type { Reading } from '../physics/line.ts'
import type { Situation } from '../physics/ramp.ts'

const GRAPHITE = '#2b3230'
const HIGHLIGHTER = '#ffd84d'
export const HAND = "'Mynerve', 'Segoe Print', 'Bradley Hand', cursive"

/** The same seed always gives the same wobble, so a drawing holds still until it's redrawn on purpose. */
function wobbler(seed: number) {
  let state = (seed * 7919 + 104729) % 2147483647
  return (size: number) => {
    state = (state * 48271) % 2147483647
    return (state / 2147483647 - 0.5) * 2 * size
  }
}

type Wobble = ReturnType<typeof wobbler>
type Point = [number, number]

/** A pencil line is two light strokes that don't quite agree. */
function stroke(ctx: CanvasRenderingContext2D, wobble: Wobble, [x1, y1]: Point, [x2, y2]: Point, weight = 1.7) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  const loose = Math.min(1.5, 0.5 + length / 260)
  ctx.lineCap = 'round'
  ctx.strokeStyle = GRAPHITE
  for (const [width, alpha] of [[weight, 0.88], [weight * 0.6, 0.45]] as const) {
    ctx.lineWidth = width
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.moveTo(x1 + wobble(loose), y1 + wobble(loose))
    ctx.quadraticCurveTo(
      (x1 + x2) / 2 + wobble(loose * 1.7), (y1 + y2) / 2 + wobble(loose * 1.7),
      x2 + wobble(loose), y2 + wobble(loose),
    )
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function shape(ctx: CanvasRenderingContext2D, wobble: Wobble, points: Point[], weight?: number) {
  points.forEach((point, i) => stroke(ctx, wobble, point, points[(i + 1) % points.length]!, weight))
}

export type Look = { theta: number; situation: Situation; place: Place; pin: number; ball: number | null; ballStart: number; reading: Reading | null; arrived: boolean; sketch: number }

export function drawPencil(stage: Stage, look: Look) {
  const { ctx, scale, floor, width, hinge } = stage
  const { theta, situation, place } = look
  const wobble = wobbler(look.sketch + 1)
  const size = blockSize(situation.m) * scale

  // The floor, with a few hatch marks under it.
  const left = Math.max(10, hinge.x - (PLANK + 0.3) * scale)
  const right = Math.min(width - 10, hinge.x + 1.2 * scale)
  stroke(ctx, wobble, [left, floor], [right, floor])
  for (let x = left + 14; x < right; x += 26) stroke(ctx, wobble, [x, floor + 3], [x - 8, floor + 12], 0.9)

  drawProp(stage, wobble, theta)

  onRamp(stage, theta, () => {
    const x = (place.along - PLANK) * scale
    const y = -place.away * scale

    // A sinking block goes behind the ramp's lines, so you can see it pass through.
    const block = () => {
      ctx.save()
      ctx.globalAlpha = 0.8
      ctx.fillStyle = HIGHLIGHTER
      ctx.fillRect(x - size / 2 + 2, y - size + 2.5, size - 2, size - 3)
      ctx.restore()
      shape(ctx, wobble, [[x - size / 2, y - size], [x + size / 2, y - size], [x + size / 2, y], [x - size / 2, y]], 2)
      write(ctx, `${situation.m} kg`, x, y - size / 2, Math.min(19, size * 0.36), 'center')
    }
    if (place.away < 0) block()

    const [l, t] = [PLANK * scale, THICK * scale]
    shape(ctx, wobble, [[-l, 0], [0, 0], [0, t], [-l, t]])
    // Rough surfaces get more pencil marks.
    const marks = Math.round(6 + situation.mu * 46)
    for (let i = 0; i < marks; i++) {
      const at = -l + ((i + 0.5) / marks) * l
      stroke(ctx, wobble, [at + 2, 1.5], [at - 3, t * 0.62], 0.8)
    }
    shape(ctx, wobble, [[-BUMPER * scale, -0.24 * scale], [0, -0.24 * scale], [0, 0], [-BUMPER * scale, 0]])

    if (look.pin > 0) {
      const pinX = x + size / 2 + 4
      stroke(ctx, wobble, [pinX, 0], [pinX, -0.2 * scale * look.pin], 2.6)
    }
    if (place.away >= 0) block()
  })

  // A block that has sunk through the ramp ends up where the angle is written.
  if (place.away > -0.3) drawAngle(stage, wobble, theta)
  if (look.ball !== null) drawBall(stage, wobble, look.ballStart, look.ball)
  if (look.reading && !look.arrived) drawArrows(stage, wobble, theta, place, size, arrowsFor(look.reading, situation, 'yours'))
}

function drawProp({ ctx, hinge, scale, floor }: Stage, wobble: Wobble, theta: number) {
  if (theta < 4) return
  const angle = (theta * Math.PI) / 180
  const reach = 2.7 * scale
  const under = THICK * scale
  const top: Point = [hinge.x - reach * Math.cos(angle) - under * Math.sin(angle), hinge.y - reach * Math.sin(angle) + under * Math.cos(angle)]
  stroke(ctx, wobble, top, [hinge.x - reach, floor], 1.4)
}

function drawAngle({ ctx, hinge, scale }: Stage, wobble: Wobble, theta: number) {
  if (theta < 8) return
  const radius = 1.02 * scale
  const angle = (theta * Math.PI) / 180
  const y = hinge.y + (THICK + 0.04) * scale
  ctx.strokeStyle = GRAPHITE
  ctx.lineWidth = 1.3
  ctx.globalAlpha = 0.8
  ctx.beginPath()
  ctx.arc(hinge.x + wobble(1), y + wobble(1), radius, Math.PI, Math.PI + angle)
  ctx.stroke()
  ctx.globalAlpha = 1
  // The label sits just outside the arc, near the floor, where nothing else is.
  const label = Math.min(angle / 2, 0.32)
  write(ctx, `${Math.round(theta)}°`, hinge.x - (radius + 0.08 * scale) * Math.cos(label), y - radius * Math.sin(label) + 1, 19, 'right')
}

function drawBall({ ctx, hinge, scale }: Stage, wobble: Wobble, start: number, drop: number) {
  const r = 0.15 * scale
  const x = hinge.x + 1.02 * scale
  const y = hinge.y - (PLANK - start - drop) * scale
  ctx.strokeStyle = GRAPHITE
  ctx.lineWidth = 1.7
  ctx.beginPath()
  ctx.ellipse(x + wobble(0.6), y + wobble(0.6), r, r * 0.97, 0.3, 0, Math.PI * 2)
  ctx.stroke()
  stroke(ctx, wobble, [x - r * 0.5, y + r * 0.3], [x + r * 0.2, y + r * 0.72], 0.9)
  if (drop === 0) write(ctx, 'ball', x, y - r - 11, 17, 'center')
}

function drawArrows(stage: Stage, wobble: Wobble, theta: number, place: Place, size: number, arrows: Arrow[]) {
  const { ctx } = stage
  for (const arrow of arrows) {
    const { from, to, label } = arrowPoints(stage, theta, place, size, arrow)
    stroke(ctx, wobble, from, to, 2.8)
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
    const head = Math.min(13, Math.hypot(to[1] - from[1], to[0] - from[0]) * 0.6)
    for (const side of [2.62, -2.62]) {
      stroke(ctx, wobble, to, [to[0] + head * Math.cos(angle + side), to[1] + head * Math.sin(angle + side)], 2.6)
    }
    write(ctx, arrow.label, label[0], label[1], 21, 'center')
  }
}

/** Arrows along the ramp run just above the block, unless they start from its side. The others go through its middle. */
export function arrowPoints(stage: Stage, theta: number, place: Place, size: number, { way, length, label, fromSide }: Arrow) {
  const { scale } = stage
  const at = (along: number, away: number): Point => {
    const { x, y } = pointOnRamp(stage, theta, along, away)
    return [x, y]
  }
  const tall = size / scale
  const { along, away } = place
  const wide = 0.13 + label.length * 0.05
  if (fromSide && (way === 'down' || way === 'up')) {
    const side = way === 'down' ? 1 : -1
    const from = along + (side * tall) / 2
    const to = from + side * length
    return { from: at(from, away + tall * 0.6), to: at(to, away + tall * 0.6), label: at(to + side * (0.12 + label.length * 0.055), away + tall * 0.6 + 0.1) }
  }
  switch (way) {
    case 'down': return { from: at(along, away + tall + 0.16), to: at(along + length, away + tall + 0.16), label: at(along + length / 2, away + tall + 0.36) }
    case 'up': return { from: at(along, away + tall + 0.16), to: at(along - length, away + tall + 0.16), label: at(along - length / 2, away + tall + 0.36) }
    case 'out': return { from: at(along, away + tall), to: at(along, away + tall + length), label: at(along + wide, away + tall + length * 0.45) }
    case 'in': return { from: at(along + tall / 2 + 0.1, away + tall), to: at(along + tall / 2 + 0.1, away + tall - length), label: at(along + tall / 2 + 0.12 + wide, away + tall * 0.8) }
  }
}

function write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, align: CanvasTextAlign) {
  ctx.font = `${size}px ${HAND}`
  ctx.fillStyle = GRAPHITE
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}
