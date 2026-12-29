/** Plays a drawing: a block slides, a ball falls. Everything in it starts at the same moment. */
import type { Mover } from './sketch.ts'

const HOLD = 1.1 // seconds to look at the end before it goes back to the start

export function createMotion(groups: { node: SVGGElement; at: Mover }[], seconds: number) {
  let frame = 0
  function show(t: number) {
    for (const { node, at } of groups) {
      const matrix = at(t)
      if (matrix.every(Number.isFinite)) node.setAttribute('transform', `matrix(${matrix.map((n) => n.toFixed(3)).join(' ')})`)
    }
  }
  return {
    get playing() { return frame !== 0 },
    play(times = 1) {
      cancelAnimationFrame(frame)
      const start = performance.now()
      const next = (now: number) => {
        const round = seconds + HOLD
        const t = Math.max(0, (now - start) / 1000)
        if (t >= round * times) { show(0); frame = 0; return }
        show(Math.min(seconds, t % round))
        frame = requestAnimationFrame(next)
      }
      frame = requestAnimationFrame(next)
    },
    stop() { cancelAnimationFrame(frame); frame = 0; show(0) },
  }
}
