/**
 * Holds on to a page that was found. Students push their paper around while they write, so a few times a second this looks
 * where its edges went. A sheet on a desk can only slide and turn, so three numbers say it all: how far right, how far down,
 * and how far around. That's why it still works when an arm covers most of the edges.
 */
import type { Point } from '../board/path.ts'
import { onPage, type Picture } from './find.ts'

/** How far an edge can move from one look to the next, in pixels, and how much brighter paper is than the desk next to it. */
const [REACH, STEP] = [9, 5]
/** With fewer of its edges in sight than this, the page may be somewhere else. */
const ENOUGH = 0.42
/** Less than this many pixels isn't a move. */
const SHAKE = 1.6
/** Spots per side. */
const MANY = 26

type Spot = { x: number; y: number; side: number; /** How often there was an edge here, from 0 to 1. */ known: number }

/** `shape` is how wide the page is compared to its height. */
export function createHold(start: Point[], shape: number) {
  let corners = start
  const spots: Spot[] = []
  // Measured from the middle of the page, in page heights.
  for (let side = 0; side < 4; side++) for (let i = 0; i < MANY; i++) {
    const t = 0.03 + (0.94 * i) / (MANY - 1) - 0.5
    spots.push({ x: side === 1 ? shape / 2 : side === 3 ? -shape / 2 : t * shape, y: side === 0 ? -0.5 : side === 2 ? 0.5 : t, side, known: 0 })
  }
  let first = true
  /** Tiny moves are mostly noise. Only when many looks agree on one, the page moves a little. */
  let drift = { looks: 0, by: [0, 0, 0, 0, 0, 0, 0, 0] }

  return {
    get corners() { return corners },
    /**
     * The page isn't where it was. The camera leans on something, so it's the paper that slid. This tries every place on the
     * desk that isn't too far away, and hands back the ones where the edges fit best.
     */
    places({ width: W, height: H, data }: Picture): Point[][] {
      const [w, h] = [Math.floor(W / 4), Math.floor(H / 4)], light = new Float32Array(w * h), place = onPage(corners)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let sum = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const p = 4 * ((4 * y + j) * W + 4 * x + i); sum += data[p]! + 2 * data[p + 1]! + data[p + 2]! } light[y * w + x] = sum / 64 }
      const at = (x: number, y: number) => { const p = place(x / shape + 0.5, y + 0.5), [i, j] = [Math.floor(p.x / 4), Math.floor(p.y / 4)]; return i < 0 || j < 0 || i >= w || j >= h ? NaN : light[j * w + i]! }
      /** How well the edges fit when the page slid by (dx, dy) and turned. Paper is brighter than what's right next to it. */
      const score = (dx: number, dy: number, turn: number, near: number) => {
        const [c, s] = [Math.cos(turn), Math.sin(turn)]
        let [sum, n] = [0, 0]
        for (let i = 0; i < spots.length; i += 2) {
          const { x, y, side } = spots[i]!, ox = side === 1 ? near : side === 3 ? -near : 0, oy = side === 0 ? -near : side === 2 ? near : 0
          const go = (px: number, py: number) => at(px * c - py * s + dx, px * s + py * c + dy), inside = go(x - ox, y - oy), outside = go(x + ox, y + oy)
          if (Number.isNaN(inside) || Number.isNaN(outside)) continue
          n++; sum += Math.max(-0.5, Math.min(1, (inside - outside) / 18))
        }
        return n < 12 ? 0 : (sum / n) * Math.min(1, n / 26)
      }
      let list: { at: [number, number, number]; score: number }[] = []
      for (let dx = -8; dx <= 8; dx++) for (let dy = -8; dy <= 8; dy++) for (let turn = -6; turn <= 6; turn++) { const at: [number, number, number] = [dx * 0.036, dy * 0.036, turn * 0.07]; list.push({ at, score: score(...at, 0.022) }) }
      list = list.sort((a, b) => b.score - a.score).slice(0, 40)
      const best: typeof list = []
      for (const one of list) {
        one.score = score(...one.at, 0.013)
        // From there, small steps to a better place, until there's none.
        for (const step of [0.018, 0.009, 0.005]) for (let n = 0; n < 6; n++) {
          const next = [0, 1, 2].flatMap((k) => [-1, 1].map((way) => { const at: [number, number, number] = [...one.at]; at[k]! += way * step * (k === 2 ? 2 : 1); return { at, score: score(...at, 0.013) } })).sort((a, b) => b.score - a.score)[0]!
          if (next.score <= one.score) break
          Object.assign(one, next)
        }
        if (!best.some(({ at }) => Math.hypot(at[0] - one.at[0], at[1] - one.at[1]) + Math.abs(at[2] - one.at[2]) / 2 < 0.02)) best.push(one)
      }
      return best.sort((a, b) => b.score - a.score).slice(0, 10).map(({ at: [dx, dy, turn] }) => {
        const [c, s] = [Math.cos(turn), Math.sin(turn)]
        return [[-shape / 2, -0.5], [shape / 2, -0.5], [shape / 2, 0.5], [-shape / 2, 0.5]].map(([x, y]) => place((x! * c - y! * s + dx) / shape + 0.5, x! * s + y! * c + dy + 0.5))
      })
    },
    /** `there` is true when enough edges are where they should be. `moved` is how far the page went, in pixels. `check` has the last word about a move. */
    look(picture: Picture, check: (corners: Point[], moved: number) => boolean = () => true): { there: boolean; moved: number } {
      const { width: W, height: H, data } = picture
      const light = (x: number, y: number) => {
        const px = Math.floor(x), py = Math.floor(y), r = x - px, b = y - py, i = 4 * (py * W + px), k = 4 * W
        const one = (p: number) => 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!
        return (one(i) * (1 - r) + one(i + 4) * r) * (1 - b) + (one(i + k) * (1 - r) + one(i + k + 4) * r) * b
      }
      const place = onPage(corners), put = (x: number, y: number) => place(x / shape + 0.5, y + 0.5)
      const edge = REACH + 5, tiny = 1e-3
      const seen = spots.flatMap((spot) => {
        const p = put(spot.x, spot.y)
        if (p.x < edge || p.y < edge || p.x > W - edge - 1 || p.y > H - edge - 1) return []
        // Straight away from the side, towards the inside of the page.
        const [a, b] = [corners[spot.side]!, corners[(spot.side + 1) % 4]!], long = Math.hypot(b.x - a.x, b.y - a.y), nx = -(b.y - a.y) / long, ny = (b.x - a.x) / long
        const go = (x: number, y: number) => { const q = put(x, y); return ((q.x - p.x) * nx + (q.y - p.y) * ny) / tiny }
        const steps = Array.from({ length: 4 * REACH + 1 }, (_, i) => { const o = i / 2 - REACH; return (light(p.x + (o + 1.5) * nx, p.y + (o + 1.5) * ny) + light(p.x + (o + 3) * nx, p.y + (o + 3) * ny) - light(p.x + (o - 1.5) * nx, p.y + (o - 1.5) * ny) - light(p.x + (o - 3) * nx, p.y + (o - 3) * ny)) / 2 })
        return [{ spot, steps, right: go(spot.x + tiny, spot.y), down: go(spot.x, spot.y + tiny), around: go(spot.x - tiny * spot.y, spot.y + tiny * spot.x) }]
      })
      if (seen.length < 8) return { there: false, moved: 0 }

      // Every spot says where its edge might be. The move that most of them agree on is the right one.
      let move = [0, 0, 0]
      const off = (s: (typeof seen)[number], m = move) => s.right * m[0]! + s.down * m[1]! + s.around * m[2]!
      const weigh = (s: (typeof seen)[number]) => (first ? 1 : 0.05 + s.spot.known)
      /** The best edge near a place, and how far away it is. */
      const nearest = (s: (typeof seen)[number], at: number, far: number) => {
        let [best, where] = [STEP, NaN]
        for (let i = Math.max(1, Math.ceil(2 * (at - far + REACH))); i <= Math.min(s.steps.length - 2, 2 * (at + far + REACH)); i++) {
          const v = s.steps[i]! * (1 - 0.5 * Math.abs(i / 2 - REACH - at) / (far + 1))
          if (v > best && s.steps[i]! >= s.steps[i - 1]! && s.steps[i]! >= s.steps[i + 1]!) [best, where] = [v, i / 2 - REACH]
        }
        return where
      }
      for (const far of first ? [3, 2, 1.5, 1.5] : [REACH, 5, 3, 1.5, 1.5]) {
        const list = seen.map((s) => ({ s, o: nearest(s, off(s), far) })).filter(({ o }) => !Number.isNaN(o))
        if (list.length < 8) break
        for (let round = 0; round < 4; round++) {
          // Least squares. What doesn't fit the others counts less each time.
          const [m, r] = [[[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-6]], [0, 0, 0]]
          for (const { s, o } of list) {
            const row = [s.right, s.down, s.around], miss = o - off(s), w = weigh(s) / (1 + (miss / (far * 0.35)) ** 2) ** 2
            for (let i = 0; i < 3; i++) { r[i]! += w * row[i]! * o; for (let j = 0; j < 3; j++) m[i]![j]! += w * row[i]! * row[j]! }
          }
          move = solve(m, r)
        }
      }

      // How many of the edges that should be there are there?
      let [good, all] = [0, 0]
      const there = seen.map((s) => { const o = nearest(s, off(s), 1.5); const yes = !Number.isNaN(o); all += weigh(s); if (yes) good += weigh(s); return yes })
      if (good < all * ENOUGH) return { there: false, moved: 0 }
      const next = [[-shape / 2, -0.5], [shape / 2, -0.5], [shape / 2, 0.5], [-shape / 2, 0.5]].map(([x, y]) => put(x! + move[0]! - move[2]! * y!, y! + move[1]! + move[2]! * x!))
      // Only edges that are in the picture count. Corners outside of it are just worked out from them, so they always sway a little.
      const moved = Math.max(...seen.map((s) => Math.abs(off(s))))
      const by = next.flatMap((p, i) => [p.x - corners[i]!.x, p.y - corners[i]!.y])
      if (!first && moved > SHAKE && !check(next, moved)) return { there: false, moved: 0 }
      if (first || moved > SHAKE) { corners = next; drift = { looks: 0, by: by.map(() => 0) } }
      else {
        drift = { looks: drift.looks + 1, by: by.map((v, i) => drift.by[i]! + v) }
        if (drift.looks === 8) { corners = corners.map((p, i) => ({ x: p.x + drift.by[2 * i]! / 8, y: p.y + drift.by[2 * i + 1]! / 8 })); drift = { looks: 0, by: by.map(() => 0) } }
      }
      seen.forEach((s, i) => { s.spot.known += ((there[i] ? 1 : 0) - s.spot.known) * (first ? 1 : there[i] ? 0.3 : 0.04) })
      first = false
      return { there: true, moved: moved > SHAKE ? moved : 0 }
    },
  }
}

/**
 * The search works on a small picture, so its corners are a few pixels off. This moves every side exactly onto its edge in a
 * bigger picture. A side that's under an arm or outside of the picture stays where it is.
 */
export function sharpen({ width: W, height: H, data }: Picture, corners: Point[]): Point[] {
  const light = (x: number, y: number) => { const px = Math.floor(x), py = Math.floor(y), r = x - px, b = y - py, i = 4 * (py * W + px), k = 4 * W, one = (p: number) => 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!; return (one(i) * (1 - r) + one(i + 4) * r) * (1 - b) + (one(i + k) * (1 - r) + one(i + k + 4) * r) * b }
  for (const reach of [12, 5]) {
    const sides = corners.map((a, side) => {
      const b = corners[(side + 1) % 4]!, long = Math.hypot(b.x - a.x, b.y - a.y), [nx, ny] = [-(b.y - a.y) / long, (b.x - a.x) / long], rim = reach + 5
      // For each spot along the side: where, close by, does it get brighter towards the page?
      const spots: { t: number; edges: number[] }[] = []
      for (let i = 0; i < 48; i++) {
        const t = 0.02 + (0.96 * i) / 47, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t
        if (x < rim || y < rim || x > W - rim - 1 || y > H - rim - 1) continue
        const step = Array.from({ length: 4 * reach + 1 }, (_, i) => { const o = i / 2 - reach, at = (d: number) => light(x + (o + d) * nx, y + (o + d) * ny); return (at(1.5) + at(3) - at(-1.5) - at(-3)) / 2 })
        spots.push({ t, edges: step.flatMap((v, i) => (v > STEP && v >= (step[i - 1] ?? 0) && v > (step[i + 1] ?? 0) ? [i / 2 - reach] : [])) })
      }
      // The straight line through the most of them, by how far it's moved at both of its ends.
      let best = { from: 0, to: 0, points: 0 }
      const near = (from: number, to: number) => spots.flatMap(({ t, edges }) => { const o = from + (to - from) * t, edge = edges.find((e) => Math.abs(e - o) < 1.3); return edge === undefined ? [] : [{ t, edge }] })
      for (let from = -reach; from <= reach; from++) for (let to = -reach; to <= reach; to++) { const points = near(from, to).length - 0.15 * (Math.abs(from) + Math.abs(to)); if (points > best.points) best = { from, to, points } }
      let { from, to } = best
      const on = near(from, to)
      if (on.length < Math.max(8, spots.length * 0.3)) [from, to] = [0, 0]
      else {
        // Exactly through the middle of them (least squares).
        const n = on.length, mt = on.reduce((s, p) => s + p.t, 0) / n, me = on.reduce((s, p) => s + p.edge, 0) / n, slope = on.reduce((s, p) => s + (p.t - mt) * (p.edge - me), 0) / (on.reduce((s, p) => s + (p.t - mt) ** 2, 0) || 1)
        ;[from, to] = [me - slope * mt, me + slope * (1 - mt)]
      }
      return [{ x: a.x + from * nx, y: a.y + from * ny }, { x: b.x + to * nx, y: b.y + to * ny }] as const
    })
    corners = sides.map(([c, d], i) => {
      const [a, b] = sides[(i + 3) % 4]!, whole = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x), k = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / whole
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
    })
  }
  return corners
}

/** Three equations with three unknowns. */
function solve(m: number[][], r: number[]): number[] {
  const det = ([a, b, c]: number[][]) => a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) - a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!)
  const whole = det(m)
  return [0, 1, 2].map((k) => det(m.map((row, i) => row.map((v, j) => (j === k ? r[i]! : v)))) / whole)
}

export type Hold = ReturnType<typeof createHold>
