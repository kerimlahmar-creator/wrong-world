/** Draws a graph from formulas, so every curve is worked out and never guessed. */
import { readFormula, readNumbers, type Formula } from './formula.ts'
import { readInk, type Ink } from './ink.ts'
import type { Tag } from './markup.ts'
import { evenly, type Line, type Point } from './path.ts'
import { arrowHead, oval, type Item, type Sketch, type Spot } from './sketch.ts'

const [WIDTH, HEIGHT] = [400, 280]
const EDGE = { left: 46, right: 24, top: 26, bottom: 40 }
const SAMPLES = 180

/** A step of 1, 2 or 5 times a power of ten that gives about `count` numbers along an axis. */
export function niceStep(range: number, count = 5): number {
  const rough = range / count
  const ten = 10 ** Math.floor(Math.log10(rough))
  return ten * ([1, 2, 5, 10].find((m) => m * ten >= rough * 0.999) ?? 10)
}

const inPi = (n: number) => {
  const halves = Math.round((2 * n) / Math.PI)
  const top = halves % 2 ? halves : halves / 2
  return `${top === 1 ? '' : top === -1 ? '−' : String(top).replace('-', '−')}π${halves % 2 ? '/2' : ''}`
}

function range(text: string | undefined, otherwise: [number, number]): [number, number] {
  const [low, high] = readNumbers(text)
  return low !== undefined && high !== undefined && high > low ? [low, high] : otherwise
}

export function readGraph(tag: Tag): Sketch {
  const items: Item[] = []
  const [x0, x1] = range(tag.has.x, [-5, 5])
  const [y0, y1] = range(tag.has.y, [-5, 5])
  const right = WIDTH - EDGE.right
  const bottom = HEIGHT - EDGE.bottom
  const at = (x: number, y: number): Point => ({
    x: EDGE.left + ((x - x0) / (x1 - x0)) * (right - EDGE.left),
    y: bottom - ((y - y0) / (y1 - y0)) * (bottom - EDGE.top),
  })
  const stroke = (line: Line, color: Ink, width = 3, dashed = false, fill: Ink | null = null) => { if (line.length > 1) items.push({ kind: 'stroke', line, color, width, dashed, fill, mover: null }) }
  /** Numbers and names on the axes stay where they are. */
  const onAxis = (text: string, x: number, y: number, anchor: Spot['anchor'], color: Ink = 'gray', size = 14) => items.push({ kind: 'label', text, at: { x, y }, size, anchor, color, mover: null, fixed: true })
  /** Other labels take the best of a few spots. */
  const label = (text: string, [first, ...or]: Spot[], color: Ink) => { if (text && first) items.push({ kind: 'label', text, ...first, or, size: 17, color, mover: null, fixed: false }) }
  /** Next to the end of a line, or else above or below another part of it. */
  const along = (line: Line): Spot[] => {
    const end = line.at(-1)!
    const nearRight = end.x > right - 70
    const first: Spot = { at: { x: nearRight ? right + 6 : end.x + 8, y: end.y < EDGE.top + 16 ? end.y + 14 : end.y - 10 }, anchor: nearRight ? 'end' : 'start' }
    const spots = [0.92, 0.8, 0.65, 0.5, 0.35, 0.2].flatMap((share) => {
      const { x, y } = line[Math.round(share * (line.length - 1))]!
      return [-10, 22].map((dy): Spot => ({ at: { x, y: y + dy }, anchor: 'middle' }))
    })
    return [first, ...spots.filter(({ at }) => at.y > EDGE.top && at.y < bottom + 4)]
  }
  /** Around a dot, the side toward the middle of the graph first. */
  const around = ({ x, y }: Point): Spot[] => {
    const sides: Spot[] = [{ at: { x: x + 9, y: y - 9 }, anchor: 'start' }, { at: { x: x - 9, y: y - 9 }, anchor: 'end' }, { at: { x: x + 9, y: y + 20 }, anchor: 'start' }, { at: { x: x - 9, y: y + 20 }, anchor: 'end' }]
    return x > right - 60 ? [sides[1]!, sides[0]!, sides[3]!, sides[2]!] : sides
  }

  // The axes cross at zero when zero is in view, and sit on the edge when it isn't.
  const across = at(0, Math.max(y0, Math.min(y1, 0))).y
  const down = at(Math.max(x0, Math.min(x1, 0)), 0).x
  const axes: Line[] = [
    [{ x: EDGE.left - 6, y: across }, { x: right + 12, y: across }],
    [{ x: down, y: bottom + 6 }, { x: down, y: EDGE.top - 10 }],
  ]
  for (const axis of axes) { stroke(axis, 'black', 2.2); stroke(arrowHead(axis, 9)!, 'black', 2.2) }

  const pi = /pi|π/i.test(tag.has.x ?? '')
  const stepX = pi ? (Math.PI / 2) * Math.max(1, Math.ceil((x1 - x0) / Math.PI / 4)) : niceStep(x1 - x0)
  const stepY = niceStep(y1 - y0)
  const digits = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  for (let i = Math.ceil(x0 / stepX - 1e-9); i * stepX <= x1 + 1e-9; i++) {
    const { x } = at(i * stepX, 0)
    if (i === 0 && Math.abs(x - down) < 1 && y0 < 0) continue
    stroke([{ x, y: across - 4 }, { x, y: across + 4 }], 'black', 2)
    onAxis(i === 0 ? '0' : pi ? inPi(i * stepX) : (i * stepX).toFixed(digits(stepX)).replace('-', '−'), x, across + 20, 'middle')
  }
  for (let i = Math.ceil(y0 / stepY - 1e-9); i * stepY <= y1 + 1e-9; i++) {
    if (i === 0) continue
    const { y } = at(0, i * stepY)
    stroke([{ x: down - 4, y }, { x: down + 4, y }], 'black', 2)
    onAxis((i * stepY).toFixed(digits(stepY)).replace('-', '−'), down - 9, y + 5, 'end')
  }
  onAxis(tag.has.xlabel ?? 'x', right + 14, across + (tag.has.xlabel && tag.has.xlabel.length > 2 ? 34 : -10), 'end', 'black', 16)
  onAxis(tag.has.ylabel ?? 'y', down + 11, EDGE.top - 8, 'start', 'black', 16)

  /** The parts of a curve that are in view. A jump, such as in 1/x, starts a new part. */
  function trace(f: Formula, from: number, to: number): Line[] {
    const parts: Line[] = [[]]
    let last: { x: number; y: number } | null = null
    const inside = (y: number) => y >= y0 && y <= y1
    for (let i = 0; i <= SAMPLES; i++) {
      const x = from + ((to - from) * i) / SAMPLES
      const y = f(x)
      const now = Number.isFinite(y) ? { x, y } : null
      if (now && last && inside(now.y) !== inside(last.y) && Math.abs(now.y - last.y) < (y1 - y0) * 3) {
        // It crosses the top or bottom edge here, so it ends right on the edge.
        const edge = Math.max(now.y, last.y) > y1 ? y1 : y0
        const share = (edge - last.y) / (now.y - last.y)
        parts.at(-1)!.push(at(last.x + share * (now.x - last.x), edge))
      }
      if (now && inside(now.y)) parts.at(-1)!.push(at(now.x, now.y))
      else if (parts.at(-1)!.length) parts.push([])
      last = now
    }
    return parts.filter((part) => part.length > 1)
  }

  /** The part of a straight line that's inside the graph, as two shares of the way from `a` to `b`. */
  function shares(a: Point, b: Point): [number, number] | null {
    let [start, end] = [0, 1]
    for (const [from, way, low, high] of [[a.x, b.x - a.x, x0, x1], [a.y, b.y - a.y, y0, y1]] as const) {
      if (!way) { if (from < low || from > high) return null; continue }
      const [one, two] = [(low - from) / way, (high - from) / way]
      start = Math.max(start, Math.min(one, two))
      end = Math.min(end, Math.max(one, two))
    }
    return start < end ? [start, end] : null
  }

  for (const inner of tag.inside) {
    const { has } = inner
    const n = (name: string, otherwise = 0) => readNumbers(has[name])[0] ?? otherwise
    const color = readInk(has.color, inner.name === 'note' ? 'black' : 'blue')
    const dashed = Boolean(has.dashed) && has.dashed !== 'no'
    const f = has.f ? readFormula(has.f) : null
    const [from, to] = [Math.max(x0, n('from', x0)), Math.min(x1, n('to', x1))]
    switch (inner.name) {
      case 'curve': {
        if (!f) break
        const parts = trace(f, from, to)
        parts.forEach((part) => stroke(part, color, 3.2, dashed))
        if (parts.length) label(inner.text, along(parts.at(-1)!), color)
        break
      }
      case 'area': {
        const g = readFormula(has.g ?? '0')
        if (!f || !g) break
        const clip = (y: number) => Math.max(y0, Math.min(y1, y))
        const steps = Array.from({ length: 61 }, (_, i) => from + ((to - from) * i) / 60)
        const edge = (h: Formula) => steps.filter((x) => Number.isFinite(h(x))).map((x) => at(x, clip(h(x))))
        const line = [...edge(f), ...edge(g).reverse()]
        if (line.length > 2) stroke([...line, line[0]!], color, 1.6, false, color)
        break
      }
      case 'point': case 'note': {
        const [x, y] = [n('x'), n('y')]
        const near = (value: number, low: number, high: number) => value > low - (high - low) * 0.08 && value < high + (high - low) * 0.08
        if (!near(x, x0, x1) || !near(y, y0, y1)) break
        const spot = at(x, y)
        if (inner.name === 'point') stroke(oval(spot.x, spot.y, 4, 4), color, 3, false, color)
        label(inner.text, around(spot), color)
        break
      }
      case 'line': case 'arrow': {
        const [a, b] = [{ x: n('x1'), y: n('y1') }, { x: n('x2'), y: n('y2') }]
        const seen = shares(a, b)
        if (!seen) break
        const line = seen.map((share) => at(a.x + share * (b.x - a.x), a.y + share * (b.y - a.y)))
        stroke(line, color, 3, dashed)
        const head = inner.name === 'arrow' && seen[1] === 1 && arrowHead(line)
        if (head) stroke(head, color)
        label(inner.text, along(evenly(line, 10)), color)
        break
      }
    }
  }
  return { x: 0, y: 0, width: WIDTH, height: HEIGHT, items, movers: [], seconds: 0 }
}
