/**
 * Finds the page in a picture from a camera that stands at a low angle.
 *
 * A page on a desk isn't just "the biggest white thing": a white shirt is white too. What a shirt doesn't have is four
 * straight edges that together make a flat sheet of paper. So this looks for straight edges, tries which of them could be the
 * sides of one sheet, and then gives every try points for a handful of clues. The one with the most points wins.
 */
import type { Point } from '../board/path.ts'

export type Picture = { data: Uint8ClampedArray; width: number; height: number }

/** A straight edge. (nx, ny) points to its bright side, and `d` is how far it is from the corner of the picture. */
type Line = { nx: number; ny: number; d: number; angle: number; votes: number; edge: Float32Array; flat: Float32Array; step: Float32Array }
/** `high` says from where the camera would look at this sheet, in degrees: 90 is from right above it, and 0 is from the desk. */
export type Try = { sides: (Line | null)[]; corners: Point[]; clues: number[]; high: number; score: number }

const TURN = Math.PI * 2
const CELL = 4
/** How far two sides that are across from each other point away from each other, and what the corners between two sides can be (in radians, 3.14 is half a turn). */
const [CLOSE, LEAST, MOST] = [0.8, 0.24, 2.88]

/**
 * What each clue is worth. These numbers weren't guessed: a small program tried shapes on 884 pictures where the right
 * answer is known, and picked the numbers that choose the right shape most often. The last clue came later. It got the
 * number that made the fewest mistakes in 990 other pictures.
 */
const WORTH: [clue: string, points: number][] = [
  ['how much of the sides has an edge', 7.93], ['how strong the edges are', 3.65], ['how much of the sides is paper on both sides', -17.24],
  ['edges that go on past the corners', -3.42], ['one side is only a guess', -0.91], ['could be letter or A4 paper', 2.32],
  ['size', -0.67], ['how low it is in the picture', 0.59], ['sides that are outside of the picture', -5.74], ['how far the phone would lean to the side', -5.14],
  // The clues about the surface take longer, so only the best shapes get them.
  ['how much is outside of the picture', -11.9], ['how colorful it is', -10], ['the paper goes on behind a side', -2.6],
  ['how even the light on it is', 1.73], ['how much of all the writing is on it', 4.33], ['how much of the white area around it is on it', 4.1], ['how much writing is on it', 5],
]

/** Every shape that could be the page, best first. */
export function findPages(picture: Picture, keep = 260): Try[] {
  const { width: W, height: H } = picture
  const seen = look(picture)
  const lines = findLines(seen, outlines(seen))
  const size = W * H
  const list: Try[] = []

  const add = (sides: (Line | null)[], corners: Point[]) => {
    for (const p of corners) if (!(p.x > -W * 0.8 && p.x < W * 1.8 && p.y > -H * 0.8 && p.y < H * 1.8)) return
    for (let k = 0; k < 4; k++) if (turn(corners[k]!, corners[(k + 1) % 4]!, corners[(k + 2) % 4]!) <= 0) return
    const area = areaOf(corners)
    if (area < size * 0.025) return
    const mid = middle(corners)
    if (sides.some((l) => l && l.nx * mid.x + l.ny * mid.y < l.d)) return // the bright side has to be the inside
    let [sum, count, weakest, flat, mostFlat, inView, whole, on, ends, rim, step] = [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let k = 0; k < 4; k++) {
      const [a, b] = [corners[k]!, corners[(k + 1) % 4]!], line = sides[k] ?? null
      const s = line ? along(seen, line, a, b) : guess(seen, a, b)
      inView += s.seen; whole += s.length
      if (s.seen < 8) { rim++; continue }
      count++; sum += s.good / s.seen; weakest = Math.min(weakest, s.good / s.seen); flat += s.bad / s.seen; mostFlat = Math.max(mostFlat, s.bad / s.seen); step += Math.min(1, s.step / s.seen / 40)
      if (line) { on += s.on; ends += s.ends }
    }
    if (count < 2 || inView / whole < 0.3) return
    const edge = sum / count
    if (edge < 0.25 || mostFlat > 0.8) return
    const shape = sheet(corners, W, H)
    if (shape.square < 0.05) return
    list.push({ sides, corners, high: shape.high, score: 2 * edge + 0.5 * weakest - 1.5 * (flat / count) - (ends ? on / ends : 0) + shape.square + 0.7 * shape.ratio + 0.4 * Math.log(Math.min(0.3, area / size) / 0.3),
      clues: [edge, step / count, flat / count, ends ? on / ends : 0, sides.includes(null) ? 1 : 0, shape.ratio, Math.log(Math.min(0.5, area / size) / 0.5), Math.min(1, Math.max(0, mid.y / H)), rim / 4, shape.leans] })
  }

  // Four edges that could be the four sides of one sheet: two pairs that look at each other. From close to the desk, a page gets so
  // much wider toward the camera that its left and its right side nearly point the same way.
  const pairs: [Line, Line][] = [], order = [...lines].sort((a, b) => a.angle - b.angle)
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) if (Math.abs(between(order[i]!.angle, order[j]!.angle)) > CLOSE) pairs.push([order[i]!, order[j]!])
  for (const [a, c] of pairs) for (const [b, d] of pairs) {
    // Going around the page, the four sides take turns.
    if (!(a.angle < b.angle && b.angle < c.angle && c.angle < d.angle)) continue
    if (b.angle - a.angle < LEAST || c.angle - b.angle < LEAST || d.angle - c.angle < LEAST || a.angle + TURN - d.angle < LEAST) continue
    if (b.angle - a.angle > MOST || c.angle - b.angle > MOST || d.angle - c.angle > MOST || a.angle + TURN - d.angle > MOST) continue
    if (Math.abs(between(a.angle, c.angle)) < 1.65 && Math.abs(between(b.angle, d.angle)) < 1.65) continue
    const corners = [meet(d, a), meet(a, b), meet(b, c), meet(c, d)]
    if (corners.every(Boolean)) add([a, b, c, d], corners as Point[])
  }

  // Three edges are enough too, because everybody knows the shape of paper. The fourth one is often under an arm.
  const threes: { left: Line; top: Line; right: Line; worth: number }[] = []
  for (const top of lines) for (const [p, q] of pairs) {
    if (top === p || top === q) continue
    const [right, left] = positive(p.angle - top.angle) < positive(q.angle - top.angle) ? [p, q] : [q, p]
    const [r, l] = [positive(right.angle - top.angle), positive(top.angle - left.angle)]
    if (r < LEAST || r > MOST || l < LEAST || l > MOST) continue
    const [a, b] = [meet(left, top), meet(top, right)]
    if (!a || !b || [a, b].some((c) => c.x < -W * 0.8 || c.x > W * 1.8 || c.y < -H * 0.8 || c.y > H * 1.8) || Math.hypot(a.x - b.x, a.y - b.y) < 40) continue
    const s = along(seen, top, a, b)
    if (s.seen > 20 && (s.good - 0.9 * s.bad) / s.seen < 0.3) continue
    // Long lines have it easy, so more than 150 pixels don't count. The far side of a page can be short.
    threes.push({ left, top, right, worth: Math.min(150, s.good - 0.9 * s.bad) + 0.3 * Math.min(left.votes, 120) + 0.3 * Math.min(right.votes, 120) })
  }
  threes.sort((a, b) => b.worth - a.worth)
  for (const { left, top, right } of threes.slice(0, 1200)) for (const lens of [0.38, 0.72]) for (const ratio of [0.773, 1.294]) {
    const corners = finish(left, top, right, lens * Math.max(W, H), ratio, W, H)
    if (corners) add([top, right, null, left], corners)
  }

  // Look at the best ones more closely. First the ones that are white like paper, and then everything else.
  const most = list.sort((a, b) => b.score - a.score).slice(0, 2500)
  for (const t of most) t.score += PALE * whiteness(seen, t.corners)
  const close = most.sort((a, b) => b.score - a.score).slice(0, keep)
  for (const t of close) { t.clues.push(...surface(seen, t.corners)); t.score = t.clues.reduce((sum, clue, k) => sum + clue * WORTH[k]![1], 0) }
  return close.sort((a, b) => b.score - a.score)
}

// ---------------------------------------------------------------- looking at the picture

type Seen = ReturnType<typeof look>

/** The picture as brightness, how fast that changes, and what the surfaces look like without the ink on them. */
function look({ data, width: W, height: H }: Picture) {
  const size = W * H, light = new Float32Array(size)
  for (let i = 0, p = 0; i < size; i++, p += 4) light[i] = 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!
  const soft = blur(blur(light, W, H), W, H)
  const gx = new Float32Array(size), gy = new Float32Array(size), steep = new Float32Array(size)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x
    gx[i] = ((soft[i + 1]! - soft[i - 1]!) * 2 + soft[i - W + 1]! - soft[i - W - 1]! + soft[i + W + 1]! - soft[i + W - 1]!) / 8
    gy[i] = ((soft[i + W]! - soft[i - W]!) * 2 + soft[i + W - 1]! - soft[i - W - 1]! + soft[i + W + 1]! - soft[i - W + 1]!) / 8
    steep[i] = Math.hypot(gx[i]!, gy[i]!)
  }
  // Small squares: the brightest spot is the surface, and how much darker the darkest one is tells about ink. Where somebody wrote, most of a square is still paper.
  const cw = Math.ceil(W / CELL), ch = Math.ceil(H / CELL)
  const plain = new Float32Array(cw * ch), red = new Float32Array(cw * ch), blue = new Float32Array(cw * ch), ink = new Float32Array(cw * ch), paper = new Float32Array(cw * ch)
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let [most, at, least, sum, n] = [-1, 0, 999, 0, 0]
    for (let y = Math.max(0, cy * CELL - 2); y < Math.min(H, cy * CELL + CELL + 2); y++) for (let x = Math.max(0, cx * CELL - 2); x < Math.min(W, cx * CELL + CELL + 2); x++) { const v = soft[y * W + x]!; least = Math.min(least, v); sum += v; n++; if (v > most) { most = v; at = y * W + x } }
    const c = cy * cw + cx, l = Math.max(12, light[at]!)
    plain[c] = most; red[c] = data[4 * at]! / l; blue[c] = data[4 * at + 2]! / l; ink[c] = most - least; paper[c] = (sum / n - least) / (most - least + 0.01)
  }
  const brightest = [...plain].sort((a, b) => a - b)[Math.floor(plain.length * 0.92)]!
  // What color is white here? The least colorful of the bright spots, because a wooden desk can be bright too.
  const bright = [...plain.keys()].filter((c) => plain[c]! > brightest * 0.7), lit = bright.sort((a, b) => red[a]! - blue[a]! - red[b]! + blue[b]!).slice(0, Math.ceil(bright.length * 0.12)), white = { red: median(lit.map((c) => red[c]!)), blue: median(lit.map((c) => blue[c]!)) }
  // Writing is dark on something bright. Wood can look like that too, but its lines all go the same way, and the strokes of letters go in all directions. The folds of a shirt do that as well, but half of each square is dark there.
  const inked = new Uint8Array(cw * ch), writing: number[] = [], across = new Float32Array(cw * ch), down = new Float32Array(cw * ch), both = new Float32Array(cw * ch)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = Math.floor(y / CELL) * cw + Math.floor(x / CELL)
    across[c]! += gx[i]! * gx[i]!; down[c]! += gy[i]! * gy[i]!; both[c]! += gx[i]! * gy[i]!
  }
  for (let y = 2; y < ch - 2; y++) for (let x = 2; x < cw - 2; x++) {
    const c = y * cw + x
    if (plain[c]! < brightest * 0.45 || Math.hypot(red[c]! - white.red, blue[c]! - white.blue) > 0.2 || ink[c]! < plain[c]! * 0.1 || paper[c]! < 0.55) continue
    let [a, b, d] = [0, 0, 0]
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = c + j * cw + i; a += across[k]!; b += down[k]!; d += both[k]! }
    // From 0, when it only changes in one direction, to 1, when it's the same in all of them.
    if (4 * (a * b - d * d) > 0.5 * (a + b) ** 2) inked[c] = 1
  }
  // There's always more of it right next to it. That leaves out the corners of a page, where two sides meet.
  for (let y = 2; y < ch - 2; y++) for (let x = 2; x < cw - 2; x++) {
    if (!inked[y * cw + x]) continue
    let n = 0
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) n += inked[(y + j) * cw + x + i]!
    if (n >= 10) writing.push(y * cw + x)
  }
  // White areas without an edge in between. The page is one of them, unless something lies across it.
  const pale = new Uint8Array(cw * ch), area = new Int32Array(cw * ch), areas: number[] = [0]
  for (let c = 0; c < pale.length; c++) if (plain[c]! > brightest * 0.5 && Math.hypot(red[c]! - white.red, blue[c]! - white.blue) < 0.16) pale[c] = 1
  for (let c = 0; c < pale.length; c++) {
    if (!pale[c] || area[c]) continue
    const id = areas.length, todo = [c]
    let n = 0
    area[c] = id
    while (todo.length) {
      const a = todo.pop()!, x = a % cw
      n++
      for (const b of [x > 0 ? a - 1 : a, x < cw - 1 ? a + 1 : a, a - cw, a + cw]) if (b >= 0 && b < pale.length && pale[b] && !area[b] && Math.abs(plain[b]! / plain[a]! - 1) < 0.04) { area[b] = id; todo.push(b) }
    }
    areas.push(n)
  }
  return { W, H, soft, gx, gy, steep, cw, ch, plain, red, blue, ink, brightest, white, writing, pale, area, areas }
}

/** What a page is worth because it's white, before anybody looks closely. */
const PALE = 3

/** How much of a shape is white, from a few spots. */
function whiteness({ W, H, cw, pale }: Seen, corners: Point[]): number {
  const place = onPage(corners)
  let [n, white] = [0, 0]
  for (let v = 0.1; v < 1; v += 0.2) for (let u = 0.125; u < 1; u += 0.25) { const p = place(u, v); if (p.x < 2 || p.y < 2 || p.x > W - 3 || p.y > H - 3) continue; n++; white += pale[Math.floor(p.y / CELL) * cw + Math.floor(p.x / CELL)]! }
  return n ? white / n : 0
}

/** The straight parts of the outline of every big white area. On a wooden desk there are edges everywhere, and this way the ones of the page can't get lost. */
function outlines({ W, H, cw, ch, area, areas }: Seen): { angle: number; d: number; votes: number }[] {
  const list: { angle: number; d: number; votes: number }[] = [], big = areas.map((n, id) => ({ n, id })).filter(({ n }) => n > cw * ch * 0.012).sort((a, b) => b.n - a.n).slice(0, 6)
  for (const { id } of big) {
    // The first and the last spot of every row, as one shape without dents (its convex hull).
    const rim: Point[] = []
    for (let y = 0; y < ch; y++) { let [first, last] = [-1, -1]; for (let x = 0; x < cw; x++) if (area[y * cw + x] === id) { if (first < 0) first = x; last = x } if (first >= 0) rim.push({ x: first, y }, { x: last + 1, y }, { x: first, y: y + 1 }, { x: last + 1, y: y + 1 }) }
    const hull = around(rim)
    // Small corners go, one after the other, until only long sides are left.
    const long = hull.reduce((sum, p, i) => sum + Math.hypot(p.x - hull[(i + 1) % hull.length]!.x, p.y - hull[(i + 1) % hull.length]!.y), 0)
    while (hull.length > 4) {
      const off = hull.map((p, i) => { const [a, b] = [hull[(i + hull.length - 1) % hull.length]!, hull[(i + 1) % hull.length]!]; return Math.abs(turn(a, p, b)) / Math.hypot(b.x - a.x, b.y - a.y) }), least = Math.min(...off)
      if (least > 1.6) break
      hull.splice(off.indexOf(least), 1)
    }
    hull.forEach((p, i) => {
      const q = hull[(i + 1) % hull.length]!, side = Math.hypot(q.x - p.x, q.y - p.y), [nx, ny] = [-(q.y - p.y) / side, (q.x - p.x) / side], mid = { x: ((p.x + q.x) / 2) * CELL, y: ((p.y + q.y) / 2) * CELL }
      if (side < long * 0.07 || mid.x < 9 || mid.y < 9 || mid.x > W - 10 || mid.y > H - 10) return
      list.push({ angle: Math.atan2(ny, nx), d: nx * mid.x + ny * mid.y, votes: side * CELL })
    })
  }
  return list
}

/** The shape that a rubber band would have around these spots, clockwise. */
function around(spots: Point[]): Point[] {
  const list = [...spots].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Point[]) => { const out: Point[] = []; for (const p of list) { while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop(); out.push(p) } return out.slice(0, -1) }
  return [...half(list), ...half(list.reverse())]
}

/** A value between four pixels. */
function at(list: Float32Array, W: number, H: number, x: number, y: number) {
  const cx = Math.max(0, Math.min(W - 1.001, x)), cy = Math.max(0, Math.min(H - 1.001, y)), px = Math.floor(cx), py = Math.floor(cy), r = cx - px, b = cy - py, i = py * W + px
  return (list[i]! * (1 - r) + list[i + 1]! * r) * (1 - b) + (list[i + W]! * (1 - r) + list[i + W + 1]! * r) * b
}

// ---------------------------------------------------------------- straight edges

/** Every edge votes for the lines that it could be on. The lines with the most votes win (a Hough transform). */
function findLines(seen: Seen, first: { angle: number; d: number; votes: number }[], most = 56): Line[] {
  const { W, H, soft, gx, gy, steep, cw, plain, red, blue, brightest, white } = seen
  const BINS = 180, STEP = 2, reach = Math.ceil(Math.hypot(W, H)), wide = Math.ceil((2 * reach) / STEP)
  const votes = new Float32Array(BINS * wide)
  const cos = Float32Array.from({ length: BINS }, (_, b) => Math.cos((b * TURN) / BINS)), sin = Float32Array.from({ length: BINS }, (_, b) => Math.sin((b * TURN) / BINS))
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
    const i = y * W + x, m = steep[i]!
    if (m < 1.4) continue
    const ux = gx[i]! / m, uy = gy[i]! / m
    if (at(steep, W, H, x + ux, y + uy) > m || at(steep, W, H, x - ux, y - uy) >= m) continue
    // A thin line, like on lined paper, is just as bright on both of its sides. The edge of a page isn't.
    const step = (at(soft, W, H, x + 4 * ux, y + 4 * uy) + at(soft, W, H, x + 6 * ux, y + 6 * uy) - at(soft, W, H, x - 4 * ux, y - 4 * uy) - at(soft, W, H, x - 6 * ux, y - 6 * uy)) / 2
    if (step < 4) continue
    const weight = Math.min(1, step / 24) * 0.8 + 0.2, home = Math.round((Math.atan2(uy, ux) / TURN) * BINS)
    for (let off = -3; off <= 3; off++) { const b = (home + off + 2 * BINS) % BINS; votes[b * wide + Math.round((x * cos[b]! + y * sin[b]! + reach) / STEP)]! += weight * (1 - Math.abs(off) / 5) }
  }
  const peaks: { b: number; r: number; v: number }[] = []
  const vote = (b: number, r: number) => { const k = ((b + BINS) % BINS) * wide + r; return votes[k]! + 0.5 * (votes[k - 1]! + votes[k + 1]!) }
  for (let b = 0; b < BINS; b++) for (let r = 4; r < wide - 4; r++) {
    if (votes[b * wide + r]! < 6) continue
    const v = vote(b, r)
    if (v < 12) continue
    let top = true
    for (let db = -2; db <= 2 && top; db++) for (let dr = -2; dr <= 2; dr++) { const o = vote(b + db, r + dr); if (o > v || (o === v && (db > 0 || (!db && dr > 0)))) { top = false; break } }
    if (!top) continue
    // Edges of something bright without much color count more: that's what paper is.
    const nx = cos[b]!, ny = sin[b]!, d = r * STEP - reach, here: number[] = []
    for (let t = -reach; t < reach; t += 6) {
      const x = nx * d - ny * t, y = ny * d + nx * t
      if (x < 8 || y < 8 || x > W - 9 || y > H - 9 || at(gx, W, H, x, y) * nx + at(gy, W, H, x, y) * ny < 1.4) continue
      here.push(Math.floor((y + 7 * ny) / CELL) * cw + Math.floor((x + 7 * nx) / CELL))
    }
    const tint = Math.hypot(median(here.map((c) => red[c]!)) - white.red, median(here.map((c) => blue[c]!)) - white.blue)
    peaks.push({ b, r, v: v * Math.min(1, median(here.map((c) => plain[c]!)) / brightest / 0.6) * Math.max(0.15, 1 - Math.max(0, tint - 0.08) * 2.5) })
  }
  peaks.sort((a, b) => b.v - a.v)
  const lines: Line[] = []
  for (const { angle, d, votes } of [...first, ...peaks.map(({ b, r, v }) => ({ angle: (b * TURN) / BINS, d: r * STEP - reach, votes: v }))]) {
    if (lines.length >= most) break
    const line = fit(seen, angle, d, votes)
    if (!lines.some((o) => Math.abs(between(o.angle, line.angle)) < 0.06 && Math.abs(o.d - line.d) < 4)) lines.push(line)
  }
  return lines
}

/** Moves a line exactly onto its edge, and walks along it: where is there an edge, and where is it paper on both sides? */
function fit({ W, H, soft, gx, gy }: Seen, angle: number, d: number, votes: number): Line {
  const reach = Math.ceil(Math.hypot(W, H))
  const slopeAt = (x: number, y: number, nx: number, ny: number) => at(gx, W, H, x, y) * nx + at(gy, W, H, x, y) * ny
  for (let round = 0; round < 2; round++) {
    const nx = Math.cos(angle), ny = Math.sin(angle)
    let [n, st, so, stt, sto] = [0, 0, 0, 0, 0]
    for (let t = -reach; t < reach; t += 2) {
      const x = nx * d - ny * t, y = ny * d + nx * t
      if (x < 3 || y < 3 || x > W - 4 || y > H - 4) continue
      let [most, off] = [1.4, NaN]
      for (let o = -3; o <= 3; o += 0.5) { const m = slopeAt(x + o * nx, y + o * ny, nx, ny); if (m > most) [most, off] = [m, o] }
      if (Number.isNaN(off) || Math.abs(off) === 3) continue
      n++; st += t; so += off; stt += t * t; sto += t * off
    }
    if (n < 12) break
    const slope = (n * sto - st * so) / (n * stt - st * st || 1)
    if (Math.abs(slope) > 0.2) break
    angle -= Math.atan(slope); d += (so - slope * st) / n
  }
  const nx = Math.cos(angle), ny = Math.sin(angle), edge = new Float32Array(2 * reach + 1), flat = new Float32Array(2 * reach + 1), step = new Float32Array(2 * reach + 1)
  const inside: number[] = [], spots: [number, boolean, number, number][] = []
  for (let t = -reach; t < reach; t++) {
    const x = nx * d - ny * t, y = ny * d + nx * t
    if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue
    let most = 0
    for (let o = -1.5; o <= 1.5; o += 0.75) most = Math.max(most, slopeAt(x + o * nx, y + o * ny, nx, ny))
    const level = (o: number) => at(soft, W, H, x + o * nx, y + o * ny), [i4, i7, o4, o7] = [level(4), level(7), level(-4), level(-7)]
    const isEdge = most > 1.4 && Math.max(i4, i7) - Math.min(o4, o7) > 4 && i4 > o4
    if (isEdge) inside.push(Math.max(i4, i7))
    spots.push([t, isEdge, Math.max(i4, i7), Math.max(o4, o7)])
  }
  const paper = inside.sort((a, b) => a - b)[Math.floor(inside.length * 0.6)] ?? 255
  for (const [t, isEdge, i, o] of spots) { if (isEdge) { edge[t + reach] = 1; step[t + reach] = i - o } else if (i > paper * 0.86 && o > paper * 0.86) flat[t + reach] = 1 }
  for (let k = 1; k < edge.length; k++) { edge[k]! += edge[k - 1]!; flat[k]! += flat[k - 1]!; step[k]! += step[k - 1]! } // running totals, so any part can be read at once
  return { nx, ny, d, angle: positive(angle), votes, edge, flat, step }
}

/** What speaks for and against a side between two corners, and whether its edge goes on past them. */
function along({ W, H }: Seen, line: Line, a: Point, b: Point) {
  const reach = (line.edge.length - 1) / 2, place = (p: Point) => line.nx * p.y - line.ny * p.x
  const length = Math.hypot(a.x - b.x, a.y - b.y), part = clip(a, b, W, H)
  if (!part) return { good: 0, bad: 0, seen: 0, length, on: 0, ends: 0, step: 0 }
  const total = (from: number, to: number, list: Float32Array) => { const [i, j] = [from, to].map((t) => Math.max(0, Math.min(2 * reach, Math.round(t) + reach))) as [number, number]; return list[Math.max(i, j)]! - list[Math.min(i, j)]! }
  const [s, e] = [place(part[0]), place(part[1])]
  // Does the edge go on past the corners, just as strong? The edge of a real page stops there.
  let [on, ends] = [0, 0]
  const strong = Math.max(6, total(s, e, line.step) / Math.max(1, Math.abs(e - s)))
  const more = Math.max(14, length * 0.14), way = Math.sign(place(b) - place(a))
  for (const [p, dir] of [[a, -way], [b, way]] as const) {
    const [from, to] = [place(p) + dir * 5, place(p) + dir * (5 + more)], end = { x: line.nx * line.d - line.ny * to, y: line.ny * line.d + line.nx * to }
    if (p.x < 5 || p.y < 5 || p.x > W - 6 || p.y > H - 6 || end.x < 3 || end.y < 3 || end.x > W - 4 || end.y > H - 4) continue
    ends++; on += Math.max(0, Math.min(1, total(from, to, line.step) / more / strong))
  }
  return { good: total(s, e, line.edge), bad: total(s, e, line.flat), seen: Math.abs(e - s), length, on, ends, step: total(s, e, line.step) }
}

/** The same for a side where nobody saw a line. It could be at the very rim of the picture, where there's no way to see an edge. */
function guess({ W, H, soft, gx, gy, brightest }: Seen, a: Point, b: Point) {
  const length = Math.hypot(a.x - b.x, a.y - b.y), part = clip(a, b, W, H, 8)
  if (!part) return { good: 0, bad: 0, seen: 0, length, on: 0, ends: 0, step: 0 }
  const [p, q] = part, long = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(2, Math.round(long / 4)), nx = -(q.y - p.y) / long, ny = (q.x - p.x) / long
  let [good, bad, step] = [0, 0, 0]
  for (let k = 0; k <= n; k++) {
    const x = p.x + ((q.x - p.x) * k) / n, y = p.y + ((q.y - p.y) * k) / n
    let most = 0
    for (let o = -3; o <= 3; o++) most = Math.max(most, at(gx, W, H, x + o * nx, y + o * ny) * nx + at(gy, W, H, x + o * nx, y + o * ny) * ny)
    const [i, o] = [at(soft, W, H, x + 6 * nx, y + 6 * ny), at(soft, W, H, x - 6 * nx, y - 6 * ny)]
    if (most > 1.4 && i - o > 4) { good++; step += i - o }
    else if (o > i * 0.9 && i > brightest * 0.5) bad++
  }
  return { good: (good / (n + 1)) * long, bad: (bad / (n + 1)) * long, seen: long, length, on: 0, ends: 0, step: (step / (n + 1)) * long }
}

// ---------------------------------------------------------------- is it a sheet of paper?

/** The clues about the surface: from 'outside of the picture' to 'the white area around it'. */
function surface({ W, H, cw, plain, red, blue, white, writing, area, areas }: Seen, corners: Point[]): number[] {
  const place = onPage(corners), spots: number[] = [], where: [number, number][] = [], cell = (p: Point) => Math.floor(p.y / CELL) * cw + Math.floor(p.x / CELL)
  const outside = (p: Point) => p.x < 2 || p.y < 2 || p.x > W - 3 || p.y > H - 3
  for (let v = 0.5; v < 14; v++) for (let u = 0.5; u < 12; u++) { const p = place(u / 12, v / 14); if (!outside(p)) { spots.push(cell(p)); where.push([u / 12 - 0.5, v / 14 - 0.5]) } }
  const out = 1 - spots.length / 168
  if (spots.length < 20) return [out, 1, 1, 0, 0, 0, 0]
  // Which white area is on it, and how much of that area?
  const on = new Map<number, number>()
  for (const c of spots) if (area[c]) on.set(area[c]!, (on.get(area[c]!) ?? 0) + 1)
  const [id, many] = [...on].sort((a, b) => b[1] - a[1])[0] ?? [0, 0], frame = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], cells = areaOf(cut(corners, frame)) / CELL / CELL, both = Math.min(areas[id] ?? 0, inCells(area, cw, id, corners))
  const level = spots.map((c) => plain[c]!).sort((a, b) => a - b), usual = level[Math.floor(level.length * 0.7)]!
  const like = spots.filter((c) => Math.abs(plain[c]! / usual - 1) < 0.22), r = median(like.map((c) => red[c]!)), b = median(like.map((c) => blue[c]!))
  // Does the paper go on behind a side? Then that side is something else, like the edge of a hand.
  let most = 0
  for (let k = 0; k < 4; k++) {
    let [seen, same] = [0, 0]
    for (const far of [0.05, 0.09, 0.14]) for (let t = 0.06; t < 1; t += 0.08) {
      const next = (far: number) => (k === 0 ? place(t, -far) : k === 1 ? place(1 + far, t) : k === 2 ? place(t, 1 + far) : place(-far, t)), p = next(far), edge = next(0)
      // Too close to the side, it still sees the paper itself.
      if (outside(p) || Math.hypot(p.x - edge.x, p.y - edge.y) < 9) continue
      const c = cell(p)
      seen++; if (Math.abs(plain[c]! / usual - 1) < 0.1 && Math.abs(red[c]! - r) < 0.05 && Math.abs(blue[c]! - b) < 0.07) same++
    }
    if (seen > 8) most = Math.max(most, same / seen)
  }
  // How much of the writing is on it? Only what's written on the same kind of paper counts. With 300 small squares, that's a lot.
  let [has, all] = [0, 0]
  for (const c of writing) {
    if (plain[c]! < usual * 0.72 || Math.abs(red[c]! - r) > 0.09 || Math.abs(blue[c]! - b) > 0.12) continue
    all++; if (within(corners, ((c % cw) + 0.5) * CELL, (Math.floor(c / cw) + 0.5) * CELL)) has++
  }
  return [out, Math.min(0.25, Math.hypot(r - white.red, b - white.blue)), most, even(spots.map((c) => plain[c]!), where), all > 60 ? has / all : 0.5, many ? both / (cells + areas[id]! - both) : 0, Math.min(1, has / 300)]
}

/** How many spots of this white area are inside of a shape. */
function inCells(area: Int32Array, cw: number, id: number, corners: Point[]): number {
  const [top, bottom] = [Math.min(...corners.map((p) => p.y)), Math.max(...corners.map((p) => p.y))].map((y) => Math.max(0, Math.min(area.length / cw - 1, Math.floor(y / CELL)))) as [number, number]
  let n = 0
  for (let y = top; y <= bottom; y++) {
    const at = (y + 0.5) * CELL, cuts: number[] = []
    corners.forEach((p, i) => { const q = corners[(i + 1) % 4]!; if (p.y > at !== q.y > at) cuts.push(p.x + ((q.x - p.x) * (at - p.y)) / (q.y - p.y)) })
    if (cuts.length < 2) continue
    for (let x = Math.max(0, Math.round(Math.min(...cuts) / CELL)), end = Math.min(cw, Math.round(Math.max(...cuts) / CELL)); x < end; x++) if (area[y * cw + x] === id) n++
  }
  return n
}

/** The part of a shape that's inside of another one. Both go clockwise. */
export function cut(shape: Point[], other: Point[]): Point[] {
  other.forEach((a, i) => {
    // Cut off everything that's on the wrong side of this side.
    const b = other[(i + 1) % other.length]!, side = (p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
    shape = shape.flatMap((p, j) => {
      const q = shape[(j + 1) % shape.length]!, [s, t] = [side(p), side(q)], k = s / (s - t)
      return [...(s >= 0 ? [p] : []), ...(s * t < 0 ? [{ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }] : [])]
    })
  })
  return shape
}

/** How much of the surface fits together, from 0 to 1. A lamp makes one side of a page brighter, but it does that gradually. */
function even(level: number[], where: [number, number][]): number {
  let [base, right, down] = [[...level].sort((a, b) => a - b)[Math.floor(level.length * 0.65)]!, 0, 0]
  const off = (i: number) => level[i]! / Math.max(8, base + right * where[i]![0] + down * where[i]![1]) - 1
  for (let round = 0; round < 3; round++) {
    // The flat slope of light that fits the most spots best (least squares, without the spots that are far off).
    const near = level.map((_, i) => i).filter((i) => Math.abs(off(i)) < 0.22 / (round + 1))
    if (near.length < 12) return 0
    let [n, u, v, uu, vv, uv, l, lu, lv] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (const i of near) { const [a, b] = where[i]!, z = level[i]!; n++; u += a; v += b; uu += a * a; vv += b * b; uv += a * b; l += z; lu += z * a; lv += z * b }
    const [cuu, cvv, cuv, clu, clv] = [uu - (u * u) / n, vv - (v * v) / n, uv - (u * v) / n, lu - (l * u) / n, lv - (l * v) / n], det = cuu * cvv - cuv * cuv
    if (det < 1e-6) return 0
    right = (clu * cvv - clv * cuv) / det; down = (clv * cuu - clu * cuv) / det; base = (l - right * u - down * v) / n
  }
  return level.filter((_, i) => Math.abs(off(i)) < 0.07).length / level.length
}

/** The lenses of phones and webcams: how far the picture would be from the lens, compared to the picture's longer side. */
const LENSES = [0.36, 0.42, 0.68, 0.77, 0.95]

/** Could these be the corners of a flat sheet? Only some shapes can be: a rectangle that's seen at an angle, from where a phone could be. */
function sheet(corners: Point[], W: number, H: number) {
  let best = { square: 0, ratio: 0, leans: 1, high: 0, points: 0 }
  for (const lens of LENSES) {
    const f = Math.max(W, H) * lens, [a, b, c, d] = corners.map((p) => [(p.x - W / 2) / f, (p.y - H / 2) / f, 1]) as [number[], number[], number[], number[]]
    const kb = dot(cross(a, c), d) / dot(cross(b, c), d), kd = dot(cross(a, c), b) / dot(cross(d, c), b)
    if (!(kb > 0 && kd > 0)) continue
    const u = b.map((v, i) => v * kb - a[i]!), v = d.map((w, i) => w * kd - a[i]!), [lu, lv] = [Math.hypot(...u), Math.hypot(...v)], n = cross(u, v)
    const skew = Math.asin(Math.min(1, Math.abs(dot(u, v)) / (lu * lv))), ratio = Math.min(lu, lv) / Math.max(lu, lv), off = Math.min(Math.abs(Math.log(ratio / 0.773)), Math.abs(Math.log(ratio / 0.707)))
    const square = Math.exp(-((skew / 0.12) ** 2)), like = Math.exp(-((off / 0.1) ** 2))
    // Straight up from the desk, as the camera sees it. A phone that stands somewhere isn't tilted to the side much.
    const up = n.map((x) => (-x * Math.sign(dot(n, a))) / Math.hypot(...n)), leans = Math.min(1, Math.abs(Math.atan2(up[0]!, -up[1]!)) / 0.5)
    const points = square + 0.7 * like * square - 0.5 * leans
    if (points > best.points) best = { square, ratio: like * square, leans, high: (Math.asin(Math.max(-1, Math.min(1, -up[2]!))) * 180) / Math.PI, points }
  }
  return best
}

/** The whole sheet when three sides are known: `left` and `right` are across from each other, and `top` is between them. */
function finish(left: Line, top: Line, right: Line, f: number, ratio: number, W: number, H: number): Point[] | null {
  const plane = (l: Line) => [l.nx * f, l.ny * f, (l.nx * W) / 2 + (l.ny * H) / 2 - l.d], ray = (p: Point) => [(p.x - W / 2) / f, (p.y - H / 2) / f, 1]
  const down = cross(plane(right), plane(left)), long = Math.hypot(...down), u = cross(plane(top), down), [one, two] = [meet(left, top)!, meet(top, right)!]
  const [r1, r2] = [ray(one), ray(two)], [c1, c2] = [cross(r1, u), cross(r2, u)], k = dot(c1, c2) / dot(c2, c2)
  if (!(k > 0) || !(long > 0)) return null
  const p2 = r2.map((x) => x * k), wide = Math.hypot(...p2.map((x, i) => x - r1[i]!))
  const go = (from: number[], far: number): Point | null => { const p = from.map((x, i) => x + (down[i]! / long) * far); return p[2]! > 0.02 ? { x: (p[0]! / p[2]!) * f + W / 2, y: (p[1]! / p[2]!) * f + H / 2 } : null }
  for (const way of [wide, -wide]) {
    const near = go(r1, way * 0.01)
    if (!near || (near.x - one.x) * top.nx + (near.y - one.y) * top.ny <= 0) continue
    const [three, four] = [go(p2, way / ratio), go(r1, way / ratio)]
    return three && four ? [one, two, three, four] : null
  }
  return null
}

// ---------------------------------------------------------------- small tools

const positive = (a: number) => ((a % TURN) + TURN) % TURN
const between = (a: number, b: number) => { const d = positive(b - a); return d > Math.PI ? d - TURN : d }
const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
export const areaOf = (p: Point[]) => Math.abs(p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * a.y, 0)) / 2
const middle = (p: Point[]) => ({ x: p.reduce((s, a) => s + a.x, 0) / p.length, y: p.reduce((s, a) => s + a.y, 0) / p.length })
const within = (q: Point[], x: number, y: number) => q.every((a, i) => { const b = q[(i + 1) % 4]!; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0 })
const cross = (p: number[], q: number[]) => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!]
const dot = (p: number[], q: number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!
const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1] ?? 0
function meet(a: Line, b: Line): Point | null { const det = a.nx * b.ny - a.ny * b.nx; return Math.abs(det) < 1e-4 ? null : { x: (a.d * b.ny - b.d * a.ny) / det, y: (a.nx * b.d - b.nx * a.d) / det } }
/** The part of a side that's in the picture, without its outermost pixels. */
function clip(a: Point, b: Point, W: number, H: number, rim = 2): [Point, Point] | null {
  let [from, to] = [0, 1]
  for (const [p, q] of [[a.x - b.x, a.x - rim], [b.x - a.x, W - 1 - rim - a.x], [a.y - b.y, a.y - rim], [b.y - a.y, H - 1 - rim - a.y]] as const) {
    if (p === 0) { if (q < 0) return null; continue }
    if (p < 0) from = Math.max(from, q / p); else to = Math.min(to, q / p)
  }
  const go = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  return from < to ? [go(from), go(to)] : null
}
function blur(from: Float32Array, W: number, H: number) {
  const out = new Float32Array(from)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; out[i] = (4 * from[i]! + 2 * (from[i - 1]! + from[i + 1]! + from[i - W]! + from[i + W]!) + from[i - W - 1]! + from[i - W + 1]! + from[i + W - 1]! + from[i + W + 1]!) / 16 }
  return out
}
/** A page is flat, so three things say where everything on it is: which way is right, which way is down, and its first corner. */
function plane([a, b, c, d]: Point[]) {
  const [dx1, dx2, dx3] = [b!.x - c!.x, d!.x - c!.x, a!.x - b!.x + c!.x - d!.x], [dy1, dy2, dy3] = [b!.y - c!.y, d!.y - c!.y, a!.y - b!.y + c!.y - d!.y]
  const whole = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / whole, h = (dx1 * dy3 - dx3 * dy1) / whole
  return { right: [b!.x - a!.x + g * b!.x, b!.y - a!.y + g * b!.y, g], down: [d!.x - a!.x + h * d!.x, d!.y - a!.y + h * d!.y, h], start: [a!.x, a!.y, 1] }
}
/** Where a spot (u, v) of the page is in the picture, with u and v from 0 to 1. */
export function onPage(corners: Point[]) {
  const { right: r, down: d, start: s } = plane(corners)
  return (u: number, v: number): Point => { const w = r[2]! * u + d[2]! * v + 1; return { x: (r[0]! * u + d[0]! * v + s[0]!) / w, y: (r[1]! * u + d[1]! * v + s[1]!) / w } }
}
/** The other way around: which spot of the page is this in the picture? */
export function toPage(corners: Point[]) {
  const { right, down, start } = plane(corners), [x, y, w] = [cross(down, start), cross(start, right), cross(right, down)]
  return (p: Point): Point => { const spot = [p.x, p.y, 1], k = dot(w, spot); return { x: dot(x, spot) / k, y: dot(y, spot) / k } }
}
