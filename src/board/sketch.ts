/** Reads a sketch: simple shapes, written almost the way SVG writes them, and what moves in it. */
import { readFormula } from './formula.ts'
import { readInk, type Ink } from './ink.ts'
import type { Tag } from './markup.ts'
import { move, readPath, readTransform, slideAndTurn, STILL, combine, undo, type Line, type Point, type Transform } from './path.ts'

/** Where something has moved to after `t` seconds. */
export type Mover = (t: number) => Transform
export type Anchor = 'start' | 'middle' | 'end'
/** Another place where a label would be just as good. */
export type Spot = { at: Point; anchor: Anchor }
export type Item =
  | { kind: 'stroke'; line: Line; color: Ink; width: number; dashed: boolean; fill: Ink | null; mover: number | null }
  | { kind: 'label'; text: string; at: Point; size: number; anchor: Anchor; color: Ink; mover: number | null; fixed: boolean; or?: Spot[] }
/** `x` and `y` are the top left corner of the part that shows. */
export type Sketch = { x: number; y: number; width: number; height: number; items: Item[]; movers: Mover[]; seconds: number }

type Style = { color: Ink; fill: Ink | null; dashed: boolean; width: number; size: number; anchor: Anchor; mover: number | null }

const number = (text: string | undefined, otherwise = 0) => { const n = parseFloat(text ?? ''); return Number.isFinite(n) ? n : otherwise }
const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n))
const points = (text = ''): Line => {
  const n = (text.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number)
  return Array.from({ length: Math.floor(n.length / 2) }, (_, i) => ({ x: n[2 * i]!, y: n[2 * i + 1]! }))
}

/** The two short strokes at the tip of an arrow. */
export function arrowHead(line: Line, size = 11): Line | null {
  const tip = line.at(-1)!
  const from = [...line].reverse().find((p) => Math.hypot(tip.x - p.x, tip.y - p.y) > size * 0.6) ?? line[0]!
  if (Math.hypot(tip.x - from.x, tip.y - from.y) < size * 0.4) return null // too short to point anywhere
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  const wing = (turn: number) => ({ x: tip.x - size * Math.cos(angle + turn), y: tip.y - size * Math.sin(angle + turn) })
  return [wing(0.5), tip, wing(-0.5)]
}

export const oval = (x: number, y: number, rx: number, ry: number): Line =>
  readPath(`M ${x + rx * 0.5} ${y - ry * 0.866} A ${rx} ${ry} 0 1 1 ${x - rx * 0.5} ${y - ry * 0.866} A ${rx} ${ry} 0 0 1 ${x + rx * 0.5} ${y - ry * 0.866}`)[0] ?? []

export function readSketch(tag: Tag): Sketch {
  const inner = tag.inside.length === 1 && tag.inside[0]!.name === 'svg' ? tag.inside[0]! : tag
  const view = (inner.has.viewbox ?? tag.has.viewbox ?? '').split(/[\s,]+/).map(Number)
  const sketch: Sketch = {
    x: view[0] || 0, y: view[1] || 0,
    width: between(80, number(tag.has.width, view[2] || 400), 1200),
    height: between(40, number(tag.has.height, view[3] || 260), 1200),
    items: [], movers: [], seconds: between(0.5, number(tag.has.seconds, 4), 12),
  }

  function draw(tag: Tag, outer: Style, around: Transform) {
    const { has } = tag
    const at = has.transform ? readTransform(has.transform, around) : around
    const empty = !has.fill || /^(none|transparent|white|#fff(fff)?)$/i.test(has.fill)
    const color = readInk(has.color ?? (has.stroke && has.stroke !== 'none' ? has.stroke : empty ? undefined : has.fill), outer.color)
    const style: Style = {
      color,
      fill: has.fill ? (empty ? null : readInk(has.fill, color)) : outer.fill,
      dashed: has.dashed ? has.dashed !== 'no' : has['stroke-dasharray'] ? has['stroke-dasharray'] !== 'none' : outer.dashed,
      width: between(1.5, number(has['stroke-width'], outer.width), 6),
      size: number(has['font-size'], outer.size),
      anchor: has['text-anchor'] === 'middle' || has['text-anchor'] === 'end' || has['text-anchor'] === 'start' ? has['text-anchor'] : outer.anchor,
      mover: outer.mover,
    }

    if (has.move || has.turn || has.size) {
      const [x, y] = splitPair(has.move ?? '0, 0').map((part) => readFormula(part))
      const [turn, size] = [readFormula(has.turn ?? '0'), readFormula(has.size ?? '1')]
      const about = points(has.about)[0] ?? { x: 0, y: 0 }
      const back = undo(at)
      const alone = (t: number) => combine(combine(at, slideAndTurn(x?.(t) || 0, y?.(t) || 0, turn?.(t) || 0, about, size?.(t) ?? 1)), back)
      // Something that moves inside something that moves does both.
      const whole = outer.mover === null ? null : sketch.movers[outer.mover]!
      style.mover = sketch.movers.length
      sketch.movers.push(whole ? (t) => combine(whole(t), alone(t)) : alone)
    }

    const stroke = (line: Line, closed = false) => {
      // A slider can make something as small as nothing.
      if (line.length < 2 || line.every((p) => Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y) < 1)) return
      sketch.items.push({
        kind: 'stroke', line: line.map((p) => move(at, p)), color: style.color, width: style.width,
        dashed: style.dashed, fill: closed ? style.fill : null, mover: style.mover,
      })
    }
    const head = (line: Line) => { const tip = arrowHead(line); if (tip) sketch.items.push({ kind: 'stroke', line: tip.map((p) => move(at, p)), color: style.color, width: style.width, dashed: false, fill: null, mover: style.mover }) }

    switch (tag.name) {
      case 'g': case 'svg':
        tag.inside.forEach((t) => draw(t, style, at))
        break
      case 'line': case 'arrow': {
        const line = [{ x: number(has.x1), y: number(has.y1) }, { x: number(has.x2), y: number(has.y2) }]
        stroke(line)
        if (tag.name === 'arrow' || has['marker-end']) head(line)
        if (has['marker-start'] || has.both) head([...line].reverse())
        break
      }
      case 'rect': {
        const [x, y, w, h] = [number(has.x), number(has.y), number(has.width), number(has.height)]
        const r = Math.min(number(has.rx, number(has.ry)), w / 2, h / 2)
        stroke(readPath(r
          ? `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y}`
          : `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`)[0] ?? [], true)
        break
      }
      case 'circle': stroke(oval(number(has.cx), number(has.cy), number(has.r), number(has.r)), true); break
      case 'ellipse': stroke(oval(number(has.cx), number(has.cy), number(has.rx), number(has.ry)), true); break
      case 'polyline': case 'polygon': {
        const line = points(has.points)
        if (tag.name === 'polygon' && line.length > 2) line.push(line[0]!)
        stroke(line, tag.name === 'polygon' || style.fill !== null)
        if (has['marker-end']) head(line)
        break
      }
      case 'path': {
        const lines = readPath(has.d ?? '')
        lines.forEach((line) => stroke(line, style.fill !== null))
        if (has['marker-end'] && lines.length) head(lines.at(-1)!)
        break
      }
      case 'text': {
        const middle = /middle|central/.test(has['dominant-baseline'] ?? has['alignment-baseline'] ?? '')
        const spot = { x: number(has.x) + number(has.dx), y: number(has.y) + number(has.dy) + (middle ? style.size * 0.34 : 0) }
        if (tag.text) sketch.items.push({ kind: 'label', text: tag.text, at: move(at, spot), size: style.size, anchor: style.anchor, color, mover: style.mover, fixed: false })
        break
      }
    }
  }

  const start: Style = { color: 'black', fill: null, dashed: false, width: 3, size: 18, anchor: 'start', mover: null }
  inner.inside.forEach((t) => draw(t, start, STILL))
  if (!sketch.movers.length) sketch.seconds = 0
  return showAll(sketch)
}

/** Makes the part that shows bigger if something was drawn past its edge. */
function showAll(sketch: Sketch): Sketch {
  const still = sketch.items.flatMap((item) => (item.kind === 'stroke' && item.mover === null ? item.line : []))
  if (!still.length) return sketch
  const edge = 4
  const left = Math.min(sketch.x, ...still.map((p) => p.x - edge))
  const top = Math.min(sketch.y, ...still.map((p) => p.y - edge))
  const right = Math.max(sketch.x + sketch.width, ...still.map((p) => p.x + edge))
  const bottom = Math.max(sketch.y + sketch.height, ...still.map((p) => p.y + edge))
  return { ...sketch, x: left, y: top, width: right - left, height: bottom - top }
}

/** Splits "min(3, t), 0" at the comma that isn't inside brackets. */
function splitPair(text: string): string[] {
  let depth = 0
  const cut = [...text].findIndex((c) => { depth += c === '(' ? 1 : c === ')' ? -1 : 0; return c === ',' && depth === 0 })
  return cut < 0 ? [text, '0'] : [text.slice(0, cut), text.slice(cut + 1)]
}
