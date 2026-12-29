/** The student's own marker. A stroke belongs to the thing it was drawn on, so it moves along with it. */
import { INKS } from './ink.ts'
import { make } from './pen.ts'
import type { Point } from './path.ts'
import type { Work } from './work.ts'

const WIDTH = 3.6

export function createMyMarker(surface: HTMLElement, lesson: HTMLElement, work: Work, onDraw: () => void) {
  let on = false
  let strokes: SVGPathElement[] = []
  let drawing: { path: SVGPathElement; line: Point[]; at(event: PointerEvent): Point } | null = null

  /** Finds what the marker touches, and hands back a new line on it. */
  function begin(event: PointerEvent, target: Element) {
    const page = target.closest('.work')
    if (page) {
      // The student's page is measured in pixels of the photo.
      const home = page.getBoundingClientRect()
      const at = ({ clientX, clientY }: PointerEvent) => work.toPhoto(page, clientX - home.left, clientY - home.top)
      const path = make('path', { 'stroke-width': WIDTH / work.scale }, work.group(at(event).y))
      return { path, at }
    }
    const host = target.closest<HTMLElement>('.block') ?? lesson
    const layer = host.querySelector<SVGSVGElement>(':scope > .mine') ?? make('svg', { class: 'mine', 'aria-hidden': 'true' }, host)
    const home = () => layer.getBoundingClientRect()
    const at = ({ clientX, clientY }: PointerEvent) => { const { left, top } = home(); return { x: clientX - left, y: clientY - top } }
    return { path: make('path', { 'stroke-width': WIDTH }, layer), at }
  }

  function extend(event: PointerEvent) {
    if (!drawing) return
    drawing.line.push(drawing.at(event))
    // Halfway points make a smooth line out of the few spots the browser reports.
    const [first, ...rest] = drawing.line
    const curve = rest.map((p, i) => { const next = rest[i + 1]; return next ? `Q${p.x} ${p.y} ${(p.x + next.x) / 2} ${(p.y + next.y) / 2}` : `L${p.x} ${p.y}` })
    drawing.path.setAttribute('d', `M${first!.x} ${first!.y}${curve.join('')}`)
  }

  surface.addEventListener('pointerdown', (event) => {
    const target = event.target as Element
    if ((!on && event.pointerType !== 'pen') || event.button !== 0 || target.closest('button:not(.line), input, select, label, a, #start, #link, #aim')) return
    event.preventDefault()
    surface.setPointerCapture(event.pointerId)
    const { path, at } = begin(event, target)
    for (const [name, value] of Object.entries({ fill: 'none', stroke: INKS.purple, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(name, value)
    drawing = { path, at, line: [] }
    extend(event)
  })
  surface.addEventListener('pointermove', (event) => { if (drawing) for (const one of event.getCoalescedEvents?.() ?? [event]) extend(one) })
  const end = () => {
    if (!drawing) return
    if (drawing.line.length === 1) { const { x, y } = drawing.line[0]!; drawing.path.setAttribute('d', `M${x} ${y}h.01`) }
    strokes.push(drawing.path)
    drawing = null
    onDraw()
  }
  surface.addEventListener('pointerup', end)
  surface.addEventListener('pointercancel', end)
  // Undo takes back one stroke at a time.
  addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey) || (event.target as Element).closest?.('input') || !strokes.length) return
    event.preventDefault()
    strokes.pop()!.remove()
  })

  return {
    get on() { return on },
    set on(next: boolean) { on = next; surface.toggleAttribute('data-mine', next) },
    /** True when there's something on the board that the student drew. */
    get used() { strokes = strokes.filter((path) => path.isConnected); return strokes.length > 0 },
  }
}

export type MyMarker = ReturnType<typeof createMyMarker>
