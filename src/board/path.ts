/** Points and lines. Everything the marker draws is a list of points it passes through. */

export type Point = { x: number; y: number }
export type Line = Point[]

/** Reads an SVG path, such as "M 0 0 L 10 5", into lines with points close enough together to look smooth. */
export function readPath(d: string): Line[] {
  const words = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []
  const lines: Line[] = []
  let line: Line = []
  let at = 0
  let command = ''
  let here: Point = { x: 0, y: 0 }
  let start: Point = here
  let handle: Point | null = null // the last curve's handle, which S and T carry on from

  const go = (...points: Line) => {
    if (points.length === 0) return
    if (line.length === 0) { line = [here]; lines.push(line) }
    line.push(...points)
    here = points.at(-1)!
  }

  while (at < words.length) {
    const word = words[at]!
    if (/[a-zA-Z]/.test(word)) { command = word; at++ }
    else if (command === 'M') command = 'L' // more points after a move are lines
    else if (command === 'm') command = 'l'

    const relative = command === command.toLowerCase()
    const from = here
    const number = () => Number(words[at++])
    const x = () => number() + (relative ? from.x : 0)
    const y = () => number() + (relative ? from.y : 0)
    const point = (): Point => ({ x: x(), y: y() })
    const mirrored = () => (handle ? { x: 2 * from.x - handle.x, y: 2 * from.y - handle.y } : from)
    let next: Point | null = null

    switch (command.toUpperCase()) {
      case 'M': line = []; here = start = point(); break
      case 'L': go(point()); break
      case 'H': go({ x: x(), y: from.y }); break
      case 'V': go({ x: from.x, y: y() }); break
      case 'C': { const a = point(); next = point(); go(...curve(from, a, next, point())); break }
      case 'S': { const a = mirrored(); next = point(); go(...curve(from, a, next, point())); break }
      case 'Q': { next = point(); go(...bend(from, next, point())); break }
      case 'T': { next = mirrored(); go(...bend(from, next, point())); break }
      case 'A': {
        const [rx, ry, tilt, large, sweep] = [number(), number(), number(), number(), number()]
        go(...arc(from, rx, ry, tilt, large !== 0, sweep !== 0, point()))
        break
      }
      case 'Z': if (line.length) go(start); line = []; here = start; command = ''; break
      default: at++ // not a path command
    }
    handle = next
  }
  return lines.map((l) => l.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).filter((l) => l.length > 1)
}

const STEPS = 18
const steps = Array.from({ length: STEPS }, (_, i) => (i + 1) / STEPS)

const curve = (a: Point, b: Point, c: Point, d: Point): Line =>
  steps.map((t) => {
    const u = 1 - t
    const mix = (p: number, q: number, r: number, s: number) => u ** 3 * p + 3 * u * u * t * q + 3 * u * t * t * r + t ** 3 * s
    return { x: mix(a.x, b.x, c.x, d.x), y: mix(a.y, b.y, c.y, d.y) }
  })

/** A curve with one handle is a curve with two, each two thirds of the way to it. */
const bend = (a: Point, b: Point, c: Point): Line =>
  curve(a, { x: a.x + (2 / 3) * (b.x - a.x), y: a.y + (2 / 3) * (b.y - a.y) }, { x: c.x + (2 / 3) * (b.x - c.x), y: c.y + (2 / 3) * (b.y - c.y) }, c)

/** Part of an ellipse between two points. The steps are the ones in the SVG standard, appendix B.2.4. */
function arc(from: Point, rx: number, ry: number, tiltDegrees: number, large: boolean, sweep: boolean, to: Point): Line {
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry || !Number.isFinite(to.x + to.y)) return [to]
  const [cos, sin] = [Math.cos((tiltDegrees * Math.PI) / 180), Math.sin((tiltDegrees * Math.PI) / 180)]
  const [hx, hy] = [(from.x - to.x) / 2, (from.y - to.y) / 2]
  const [px, py] = [cos * hx + sin * hy, cos * hy - sin * hx]
  const tooSmall = Math.hypot(px / rx, py / ry)
  if (tooSmall > 1) { rx *= tooSmall; ry *= tooSmall }

  const reach = (rx * py) ** 2 + (ry * px) ** 2
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - reach) / (reach || 1)))
  const [cx, cy] = [(k * rx * py) / ry, (-k * ry * px) / rx]
  const begin = Math.atan2((py - cy) / ry, (px - cx) / rx)
  let turn = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - begin
  if (sweep && turn < 0) turn += 2 * Math.PI
  if (!sweep && turn > 0) turn -= 2 * Math.PI

  const count = Math.max(4, Math.ceil(Math.abs(turn) / (Math.PI / 16)))
  return Array.from({ length: count }, (_, i) => {
    if (i === count - 1) return to
    const angle = begin + (turn * (i + 1)) / count
    const [ex, ey] = [rx * Math.cos(angle) + cx, ry * Math.sin(angle) + cy]
    return { x: cos * ex - sin * ey + (from.x + to.x) / 2, y: sin * ex + cos * ey + (from.y + to.y) / 2 }
  })
}

/** How far along the line each point is. */
export function distances(line: Line): number[] {
  let total = 0
  return line.map((p, i) => (total += i ? Math.hypot(p.x - line[i - 1]!.x, p.y - line[i - 1]!.y) : 0))
}

/** The same line with a point every `gap`, keeping its corners. */
export function evenly(line: Line, gap = 7): Line {
  return line.flatMap((p, i) => {
    const next = line[i + 1]
    if (!next) return [p]
    const count = Math.max(1, Math.min(500, Math.round(Math.hypot(next.x - p.x, next.y - p.y) / gap)))
    return Array.from({ length: count }, (_, k) => ({ x: p.x + ((next.x - p.x) * k) / count, y: p.y + ((next.y - p.y) * k) / count }))
  })
}

/** Turns, slides and stretches points, the way SVG's transform does. */
export type Transform = [number, number, number, number, number, number]
export const STILL: Transform = [1, 0, 0, 1, 0, 0]

export const move = ([a, b, c, d, e, f]: Transform, p: Point): Point => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f })

/** Does `n` first, then `m`. */
export const combine = (m: Transform, n: Transform): Transform => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

/** The transform that puts everything back. */
export function undo([a, b, c, d, e, f]: Transform): Transform {
  const size = a * d - b * c || 1
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size]
}

/** Slides by (x, y) after turning around a point. `size` makes it bigger or smaller around that same point. */
export function slideAndTurn(x: number, y: number, degrees: number, about: Point, size = 1): Transform {
  const [cos, sin] = [size * Math.cos((degrees * Math.PI) / 180), size * Math.sin((degrees * Math.PI) / 180)]
  return [cos, sin, -sin, cos, x + about.x - cos * about.x + sin * about.y, y + about.y - sin * about.x - cos * about.y]
}

/** Reads "translate(10 20) rotate(30 50 50)" on top of the transform it sits inside. */
export function readTransform(text: string, inside: Transform = STILL): Transform {
  let result = inside
  for (const [, name, list] of text.matchAll(/(translate|rotate|scale)\s*\(([^)]*)\)/g)) {
    const [a = 0, b, c] = (list!.match(/[-+]?[\d.]+/g) ?? []).map(Number)
    if (name === 'translate') result = combine(result, [1, 0, 0, 1, a, b ?? 0])
    if (name === 'scale') result = combine(result, [a, 0, 0, b ?? a, 0, 0])
    if (name === 'rotate') result = combine(result, slideAndTurn(0, 0, a, { x: b ?? 0, y: c ?? 0 }))
  }
  return result
}
