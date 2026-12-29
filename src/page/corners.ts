/** Four dots on the camera's picture. The student drags them onto their page when the camera picked something else. */
import type { Point } from '../board/path.ts'
import { ROOM } from './eye.ts'

/** How far one press of an arrow key goes. */
const STEP = 0.01
const START = [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.75 }, { x: 0.25, y: 0.75 }]

/** `frame` has the same size as the picture with its `ROOM`. */
export function createCorners(frame: HTMLElement, name: (corner: number) => string) {
  let corners = START
  const place = () => dots.forEach((dot, i) => {
    const at = (v: number) => `${((v + ROOM) / (1 + 2 * ROOM)) * 100}%`
    Object.assign(dot.style, { left: at(corners[i]!.x), top: at(corners[i]!.y) })
  })
  const move = (i: number, x: number, y: number) => {
    const inside = (v: number) => Math.max(-ROOM, Math.min(1 + ROOM, v))
    corners = corners.map((p, j) => (j === i ? { x: inside(x), y: inside(y) } : p))
    place()
  }
  const dots = START.map((_, i) => {
    const dot = Object.assign(document.createElement('button'), { type: 'button', className: 'dot', hidden: true })
    dot.addEventListener('pointerdown', (event) => dot.setPointerCapture(event.pointerId))
    dot.addEventListener('pointermove', (event) => {
      if (!dot.hasPointerCapture(event.pointerId)) return
      const box = frame.getBoundingClientRect(), on = (v: number) => v * (1 + 2 * ROOM) - ROOM
      move(i, on((event.clientX - box.left) / box.width), on((event.clientY - box.top) / box.height))
    })
    dot.addEventListener('keydown', ({ key }) => {
      const { x, y } = corners[i]!, way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key]
      if (way) move(i, x + way[0]! * STEP, y + way[1]! * STEP)
    })
    frame.append(dot)
    return dot
  })

  return {
    get on() { return !dots[0]!.hidden },
    /** Clockwise, no matter which dot went where. Null when they aren't the corners of anything. */
    get corners(): Point[] | null {
      const middle = { x: corners.reduce((sum, p) => sum + p.x, 0) / 4, y: corners.reduce((sum, p) => sum + p.y, 0) / 4 }
      const around = [...corners].sort((a, b) => Math.atan2(a.y - middle.y, a.x - middle.x) - Math.atan2(b.y - middle.y, b.x - middle.x))
      const bends = around.map((a, i) => { const [b, c] = [around[(i + 1) % 4]!, around[(i + 2) % 4]!]; return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) })
      return bends.every((bend) => bend > 0.002) ? around : null
    },
    /** Where the dots are right now. */
    get now() { return corners },
    show(start: Point[] | null) {
      corners = START
      dots.forEach((dot, i) => { dot.hidden = false; dot.setAttribute('aria-label', name(i + 1)) })
      if (start) start.forEach((p, i) => move(i, p.x, p.y))
      place()
    },
    hide() { for (const dot of dots) dot.hidden = true },
  }
}
