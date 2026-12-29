/** Moves the marker. It draws marks one after another, the way a hand would. */
import type { Drawing, Mark } from './drawing.ts'
import { INKS, type Ink } from './ink.ts'
import { distances, type Line, type Point } from './path.ts'
import { calm } from './screen.ts'

/** How fast the marker goes, in pixels a second. Big letters don't take longer to write than small ones. */
const SPEED = { stroke: 1050, words: 540, air: 3200 }
const USUAL = 25
/** A marker's line is thicker than the font's, so letters get an outline in their own color. */
export const THICK = 0.045
/** The time it takes to lift the marker and put it down somewhere else. */
const LIFT = 0.045

export type Step = {
  color: Ink
  seconds: number
  /** What it's drawn on. That can change while it waits, because the student's page opens up. */
  on(): SVGSVGElement | null
  show(share: number): void
  tip(share: number): Point | null
}

/** An empty sheet the size of a drawing. */
export function sheet({ width, height, marks }: Drawing): SVGSVGElement {
  const [w, h] = [Math.ceil(width + 6), Math.ceil(height + 6)]
  return make('svg', { viewBox: `-3 -3 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': marks.flatMap((mark) => (mark.kind === 'words' ? [mark.text] : [])).join(' ') })
}

export function make<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>, parent?: Element) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith('xml:')) node.setAttributeNS('http://www.w3.org/XML/1998/namespace', key, String(value))
    else node.setAttribute(key, String(value))
  }
  parent?.append(node)
  return node
}

/** The spot that is `share` of the way along a line. */
function follow(line: Line) {
  const along = distances(line)
  const length = along.at(-1)!
  return {
    length,
    at(share: number): Point {
      const i = Math.max(1, along.findIndex((s) => s >= length * share))
      const [a, b] = [line[i - 1]!, line[i]!]
      const part = (length * share - along[i - 1]!) / (along[i]! - along[i - 1]! || 1)
      return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part }
    },
  }
}

let names = 0

/** Adds one mark to the page, still invisible. `unit` is how many pixels one step of the drawing is. */
function prepare(mark: Mark, parent: Element, unit: number): Step {
  const color = INKS[mark.color]
  if (mark.kind === 'words') {
    const { x, y, size, width } = mark
    const id = `reveal-${++names}`
    const clip = make('clipPath', { id }, parent)
    const window = make('rect', { x: x - size * 0.2, y: y - size * 1.2, width: 0, height: size * 1.9 }, clip)
    const node = make('text', { x, y, 'font-size': size.toFixed(1), fill: color, stroke: color, 'stroke-width': (size * THICK).toFixed(2), 'stroke-linejoin': 'round', 'clip-path': `url(#${id})`, 'xml:space': 'preserve' }, parent)
    node.textContent = mark.text
    const halo = mark.halo ? node.cloneNode(true) as SVGTextElement : null
    if (halo) { for (const [key, value] of Object.entries({ fill: 'none', stroke: '#fdfefd', 'stroke-width': '6', 'stroke-opacity': '0.75' })) halo.setAttribute(key, value); node.before(halo) }
    return {
      color: mark.color, on: () => node.ownerSVGElement, seconds: LIFT + (width * unit) / (SPEED.words * Math.max(1, (size * unit) / USUAL)),
      show(share) {
        if (share >= 1) { node.removeAttribute('clip-path'); halo?.removeAttribute('clip-path'); clip.remove() }
        else window.setAttribute('width', String(share * (width + size * 0.4)))
      },
      tip: (share) => ({ x: x + width * share, y: y - size * (0.26 + 0.2 * Math.sin(share * width * unit * 0.36)) }),
    }
  }

  const d = `M${mark.line.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`
  if (mark.kind === 'fill') {
    const node = make('path', { d, fill: color, opacity: 0 }, parent)
    const full = mark.solid || mark.color === 'highlighter' ? 1 : 0.17
    return { color: mark.color, on: () => node.ownerSVGElement, seconds: 0.12, show: (share) => node.setAttribute('opacity', String(full * share)), tip: () => null }
  }

  const { length, at } = follow(mark.line)
  const node = make('path', { d, fill: 'none', stroke: color, 'stroke-width': mark.width.toFixed(1), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', visibility: 'hidden' }, parent)
  return {
    color: mark.color, on: () => node.ownerSVGElement, seconds: LIFT + Math.min(1.1, (length * unit) / SPEED.stroke),
    show(share) {
      node.removeAttribute('visibility')
      if (share >= 1) node.removeAttribute('stroke-dasharray')
      else node.setAttribute('stroke-dasharray', `${length * share} ${length + 10}`)
    },
    tip: at,
  }
}

/** Adds a whole drawing to the page, still invisible, and hands back the steps that draw it. */
export function prepareAll(drawing: Pick<Drawing, 'marks' | 'moving'>, parent: SVGElement, unit = 1) {
  const groups = drawing.moving.map(({ at, inside }) => {
    const id = `inside-${++names}`
    make('rect', { ...inside }, make('clipPath', { id }, parent))
    const outer = make('g', { 'clip-path': `url(#${id})` })
    return { node: make('g', {}, outer), outer, at }
  })
  const steps = drawing.marks.map((mark) => {
    const group = mark.mover === null ? null : groups[mark.mover]!
    if (group && !group.outer.parentNode) parent.append(group.outer)
    return prepare(mark, group?.node ?? parent, unit)
  })
  return { steps, groups }
}

/** The marker goes along a line without drawing, to point at something. */
export function pointAlong(line: Line, svg: SVGSVGElement, seconds: number, color: Ink = 'black'): Step {
  const { at } = follow(line)
  return { color, seconds, on: () => svg, show() {}, tip: at }
}

/** The marker waits, for example until the board has scrolled. */
export const rest = (seconds: number): Step => ({ color: 'black', seconds, on: () => null, show() {}, tip: () => null })

export const showAll = (steps: Step[]) => steps.forEach((step) => step.show(1))

export function createPen(marker: HTMLElement, surface: HTMLElement) {
  /** Marks to draw, and other things to do when the marker gets there. */
  const queue: (Step | (() => void))[] = []
  let frame = 0
  let last = 0
  let spent = 0
  /** Where the marker is, on the whole board. */
  let here: Point | null = null
  /** The way through the air to the next mark. */
  let way: { from: Point; seconds: number; spent: number } | null = null

  function spotOn(step: Step, share: number): Point | null {
    const [tip, svg] = [step.tip(share), step.on()]
    if (!tip || !svg) return null
    const [box, home, view] = [svg.getBoundingClientRect(), surface.getBoundingClientRect(), svg.viewBox.baseVal]
    const unit = box.width / view.width || 1
    return { x: box.left - home.left + surface.scrollLeft + (tip.x - view.x) * unit, y: box.top - home.top + surface.scrollTop + (tip.y - view.y) * unit }
  }

  function hold(spot: Point, color: Ink) {
    here = spot
    marker.style.translate = `${spot.x}px ${spot.y}px`
    marker.style.color = INKS[color]
    marker.hidden = false
  }

  const timeLeft = () => queue.reduce((sum, step) => sum + (typeof step === 'function' ? 0 : step.seconds), 0)

  function tick(now: number) {
    // When a lot is waiting, the marker hurries.
    let left = Math.min(0.05, (now - last) / 1000) * Math.max(1, timeLeft() / 6)
    last = now
    while (queue.length && left > 0) {
      const step = queue[0]!
      if (typeof step === 'function') { queue.shift(); step(); continue }
      if (!spent && !way && here) {
        const to = spotOn(step, 0)
        const far = to ? Math.hypot(to.x - here.x, to.y - here.y) : 0
        if (far > 40) way = { from: here, seconds: Math.min(0.3, far / SPEED.air), spent: 0 }
      }
      if (way) {
        const use = Math.min(left, way.seconds - way.spent)
        left -= use
        way.spent += use
        const [share, to] = [way.spent / way.seconds, spotOn(step, 0)]
        const ease = share * share * (3 - 2 * share)
        if (to) hold({ x: way.from.x + (to.x - way.from.x) * ease, y: way.from.y + (to.y - way.from.y) * ease - 14 * Math.sin(Math.PI * share) }, step.color)
        if (share < 1) break
        way = null
      }
      const use = Math.min(left, step.seconds - spent)
      left -= use
      spent += use
      const share = Math.min(1, spent / step.seconds)
      step.show(share)
      if (left <= 0 || share >= 1) { const spot = spotOn(step, share); if (spot) hold(spot, step.color) }
      if (share >= 1) { queue.shift(); spent = 0 }
    }
    frame = queue.length ? requestAnimationFrame(tick) : 0
    marker.classList.toggle('drawing', frame !== 0)
  }

  const pen = {
    draw(...steps: (Step | (() => void))[]) {
      queue.push(...steps)
      if (calm()) return pen.finish()
      if (!frame && queue.length) { last = performance.now(); frame = requestAnimationFrame(tick) }
    },
    /** Draws these before everything else that waits. */
    next(...steps: Step[]) { queue.unshift(...steps) },
    /** Resolves when everything that waits now has been drawn. After `stop`, it never does. */
    done: () => new Promise<void>((done) => pen.draw(done)),
    /** Draws everything that's waiting, at once. */
    finish() {
      let spot: Point | null = null
      let color: Ink = 'black'
      while (queue.length) {
        const step = queue.shift()!
        if (typeof step === 'function') { step(); continue }
        step.show(1)
        ;[spot, color] = [spotOn(step, 1) ?? spot, step.color]
      }
      if (spot) hold(spot, color)
      cancelAnimationFrame(frame)
      frame = spent = 0
      way = null
      marker.classList.remove('drawing')
    },
    /** Forgets what's waiting. */
    clear() { queue.length = 0; pen.finish() },
    /** Puts the marker away. */
    stop() {
      pen.clear()
      here = null
      marker.hidden = true
    },
    get busy() { return queue.length > 0 },
    /** Seconds of drawing that wait, at the usual speed. */
    get left() { return timeLeft() },
  }
  return pen
}

export type Pen = ReturnType<typeof createPen>
