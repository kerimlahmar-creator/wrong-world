/** The real world: a plywood ramp and a painted block against a wall. */
import { arrowsFor, blockSize, forceArrows, onRamp, THICK, type Arrow, type Stage } from './stage.ts'
import { arrowPoints, type Look } from './pencil.ts'
import { BUMPER, PLANK, type Place } from './run.ts'

const WALL = '#1f5568'
const FLOOR = '#173f4e'
const FLOOR_EDGE = '#2f6d82'
const PLY = '#cf9558'
const PLY_LIGHT = '#e6b77f'
const PLY_DARK = '#a36c35'
const STEEL = '#c3d2d6'
const PAINT = '#ffc933'
const PAINT_LIGHT = '#ffe08a'
const PAINT_DARK = '#d79a10'
const INK = '#3b2a00'
const RUBBER = '#e2543c'
const CHALK = '#ffffff'
export const PRINT = "'STIX Two Text Variable', 'STIX Two Text', 'Times New Roman', serif"

export function drawSolid(stage: Stage, look: Look, forces: boolean) {
  const { ctx, width, height, scale, floor, hinge } = stage
  const { theta, situation, place } = look
  const size = blockSize(situation.m) * scale

  ctx.fillStyle = WALL
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = FLOOR
  ctx.fillRect(0, floor, width, height - floor)
  ctx.fillStyle = FLOOR_EDGE
  ctx.fillRect(0, floor, width, 2)

  // Shadow of the ramp on the floor.
  const angle = (theta * Math.PI) / 180
  ctx.fillStyle = 'rgb(0 0 0 / 0.22)'
  ctx.beginPath()
  const shade = Math.max(0.5, PLANK * Math.cos(angle)) * scale
  ctx.ellipse(hinge.x - shade / 2 + 6, floor + 8, shade / 2 + 12, 6, 0, 0, Math.PI * 2)
  ctx.fill()

  // The base the ramp is hinged to.
  ctx.fillStyle = PLY_DARK
  ctx.fillRect(hinge.x - (PLANK - 0.2) * scale, floor - 0.1 * scale, (PLANK - 0.05) * scale, 0.1 * scale)

  // A steel prop that holds the ramp up.
  if (theta >= 4) {
    const reach = 2.7 * scale
    const under = THICK * scale
    ctx.strokeStyle = STEEL
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(3, 0.05 * scale)
    ctx.beginPath()
    ctx.moveTo(hinge.x - reach * Math.cos(angle) - under * Math.sin(angle), hinge.y - reach * Math.sin(angle) + under * Math.cos(angle))
    ctx.lineTo(hinge.x - reach, floor - 0.1 * scale)
    ctx.stroke()
  }

  onRamp(stage, theta, () => {
    const [l, t] = [PLANK * scale, THICK * scale]
    ctx.fillStyle = PLY
    ctx.fillRect(-l, 0, l, t)
    ctx.fillStyle = PLY_LIGHT
    ctx.fillRect(-l, 0, l, Math.max(2, t * 0.24))
    // Plywood is glued from layers, so its edge shows stripes.
    ctx.fillStyle = PLY_DARK
    ctx.fillRect(-l, t * 0.5, l, 1.2)
    ctx.fillRect(-l, t * 0.76, l, 1.2)
    // Grit on the surface: the more friction, the more of it.
    ctx.fillStyle = '#5b3a17'
    const grains = Math.round(situation.mu * 170)
    for (let i = 0; i < grains; i++) {
      const at = ((i * 0.618034) % 1) * l
      ctx.fillRect(-at, -1.4 - (i % 3) * 0.5, 2, 1.8)
    }
    ctx.fillStyle = PLY_DARK
    ctx.fillRect(-BUMPER * scale, -0.24 * scale, BUMPER * scale, 0.24 * scale)
    ctx.fillStyle = PLY
    ctx.fillRect(-BUMPER * scale, -0.24 * scale, BUMPER * scale * 0.4, 0.24 * scale)

    const x = (place.along - PLANK) * scale
    const y = -place.away * scale
    if (look.pin > 0) {
      ctx.fillStyle = STEEL
      ctx.fillRect(x + size / 2 + 2, -0.2 * scale * look.pin, 4, 0.2 * scale * look.pin)
    }
    ctx.fillStyle = PAINT
    ctx.fillRect(x - size / 2, y - size, size, size)
    ctx.fillStyle = PAINT_LIGHT
    ctx.fillRect(x - size / 2, y - size, size, Math.max(3, size * 0.09))
    ctx.fillStyle = PAINT_DARK
    ctx.fillRect(x + size / 2 - Math.max(3, size * 0.09), y - size, Math.max(3, size * 0.09), size)
    print(ctx, `${situation.m} kg`, x - size * 0.03, y - size * 0.46, Math.min(18, size * 0.34), 'center', INK, 650)
  })

  // The hinge.
  ctx.fillStyle = STEEL
  ctx.beginPath()
  ctx.arc(hinge.x, hinge.y + THICK * scale, Math.max(3, 0.055 * scale), 0, Math.PI * 2)
  ctx.fill()

  drawAngle(stage, theta)
  if (look.ball !== null) drawBall(stage, look.ballStart, look.ball)
  if (look.arrived) return
  const arrows = forces ? forceArrows(situation) : look.reading ? arrowsFor(look.reading, situation, 'real') : []
  drawArrows(stage, theta, place, size, arrows)
}

function drawAngle({ ctx, hinge, scale }: Stage, theta: number) {
  if (theta < 8) return
  const radius = 1.02 * scale
  const angle = (theta * Math.PI) / 180
  const y = hinge.y + (THICK + 0.04) * scale
  ctx.strokeStyle = 'rgb(255 255 255 / 0.75)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(hinge.x, y, radius, Math.PI, Math.PI + angle)
  ctx.stroke()
  const label = Math.min(angle / 2, 0.32)
  print(ctx, `${Math.round(theta)}°`, hinge.x - (radius + 0.08 * scale) * Math.cos(label), y - radius * Math.sin(label) + 1, 19, 'right', CHALK)
}

function drawBall({ ctx, hinge, scale }: Stage, start: number, drop: number) {
  const r = 0.15 * scale
  const x = hinge.x + 1.02 * scale
  const y = hinge.y - (PLANK - start - drop) * scale
  ctx.fillStyle = RUBBER
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgb(255 255 255 / 0.55)'
  ctx.beginPath()
  ctx.ellipse(x - r * 0.35, y - r * 0.4, r * 0.28, r * 0.18, -0.6, 0, Math.PI * 2)
  ctx.fill()
  if (drop === 0) print(ctx, 'ball', x, y - r - 12, 17, 'center', CHALK)
}

function drawArrows(stage: Stage, theta: number, place: Place, size: number, arrows: Arrow[]) {
  const { ctx } = stage
  for (const arrow of arrows) {
    const { from, to, label } = arrowPoints(stage, theta, place, size, arrow)
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
    ctx.strokeStyle = CHALK
    ctx.fillStyle = CHALK
    ctx.lineCap = 'butt'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(...from)
    const head = Math.min(14, Math.hypot(to[1] - from[1], to[0] - from[0]) * 0.7)
    ctx.lineTo(to[0] - head * 0.7 * Math.cos(angle), to[1] - head * 0.7 * Math.sin(angle))
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(...to)
    for (const side of [2.72, -2.72]) ctx.lineTo(to[0] + head * Math.cos(angle + side), to[1] + head * Math.sin(angle + side))
    ctx.fill()
    print(ctx, arrow.label, label[0], label[1], 20, 'center', CHALK, 500, /^[a-zA-Z]$/.test(arrow.label))
  }
}

function print(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, align: CanvasTextAlign, color: string, weight = 500, italic = false) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${PRINT}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}
