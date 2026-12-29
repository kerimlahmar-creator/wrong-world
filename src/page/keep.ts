/**
 * Remembers what the page looks like while somebody writes on it.
 *
 * There's nearly always a hand on the page, so no single picture shows all of it. That's why the page is cut into small squares,
 * and each one is looked at on its own. A square only gets a newer picture when nothing covers it, and when what's new there
 * looked just the same a few times while the hand moved. So a new letter shows up a second or two after the hand is off it, and
 * the hand itself never does. Microsoft Research did the same for
 * people in front of a whiteboard: https://www.microsoft.com/en-us/research/publication/note-taking-with-a-camera-whiteboard-scanning-and-image-enhancement/
 */
export const SIDE = 32
/** Each square is compared in blocks of this many pixels. */
const BLOCK = 4
const MANY = SIDE / BLOCK
const BLOCKS = MANY * MANY

/** How different two looks at the same square are when something moved there. */
const [MOVED, MOVED_MOST] = [0.012, 0.18]
/** How much ink has to be new, or gone, to make a square different. */
const INK = 0.35
/** Paper that's this much darker than it should be, or has another color, isn't paper: it's a hand, or something that lies on it. */
const [COVERED, TINT] = [0.7, 0.085]
/** Milliseconds. Ink that's gone may just be under a white sleeve, so that takes longer to believe. Even longer when it's next to a hand. */
const [GONE, NEAR_HAND] = [2500, 9000]
/** A pen and a sleeve move along with their hand, and ink doesn't. So something new next to a hand is ink if it stays put while the hand moves, in this many looks. Right next to it, or next to what may be a white sleeve, it's more. */
const [PUT, PUT_LONG] = [2, 4]
/** Something this wide, in blocks, isn't writing when it's darker than this part of the paper. Its blurry edge is `RIM_OF` blocks. */
const [WIDE, SOLID, RIM_OF] = [6, 0.78, 3]
/** A page that doesn't change gets better with every look, because the noise of the camera averages out. */
const LOOKS = 10

type Square = {
  /** How bright the paper is, its color, and how much darker than that every block is. */
  level: number; red: number; blue: number; dark: Float32Array
  /** True when it's outside of the picture. */
  blind: boolean
}

export type Kept = {
  /** Squares with new or different writing. */
  changed: number[]
  /** How much of the page is covered right now, and how much was never seen. Both from 0 to 1. */
  covered: number
  unknown: number
  /** How much of it doesn't look like paper, from 0 to 1. */
  odd: number
  /** True when nothing is covered, and nothing looks different from what we have. */
  calm: boolean
  /** True when the writing isn't where it was. Then this look isn't used. */
  strange: boolean
}

/** Pixels from each edge of the page. Right at the `EDGE`, nothing counts. Something dark that begins before `RIM` may be the desk, and that goes no further than `DEEP`. */
const [EDGE, RIM, DEEP] = [8, 20, 80]
/**
 * Or it's a word that somebody wrote right at the top. The desk is flat against the edge: it reaches less than `FLAT` pixels into the page, or `FRINGE`
 * when it begins right at the edge. Where most of the edge is dark, that's `BLUR`, because the far end of the page is blurry. A line that goes on for more
 * than `LONG` is the desk, too. No pen is `THICK` pixels wide, but the rings and the holes of a notebook are.
 */
const [FLAT, FRINGE, BLUR, LONG, THICK] = [12, 24, 48, 400, 12]
/** Writing is never all alone. When there are fewer dark blocks than this within a centimeter or two, it's a speck. Unless this many of the squares around it are nearly as dark: then it's blurry writing. */
const [SPECK, BLURRY] = [7, 6]
/** Something pale that ends in a straight line for this many pixels, right where two squares meet, is a piece of a sleeve. It gets this much brighter there, all at once. A line of a pen is darker, and fades out over a few pixels. */
const [STRAIGHT, JUMP, PALE] = [10, 12, 170]

/** The picture without everything thin and dark, so only the paper and its shadows are left (a "closing"). */
function without(light: Float32Array, W: number, H: number): Float32Array {
  const paper = new Float32Array(light), size = W * H, steps = [1, 2, 4, 8, 8] // together 24 pixels
  // First every spot gets as bright as the brightest one next to it, so thin lines disappear. Then the same backwards, so wide things keep their size.
  for (const s of steps) for (let y = 0; y < size; y += W) for (let i = y; i < y + W - s; i++) if (paper[i + s]! > paper[i]!) paper[i] = paper[i + s]!
  for (const s of steps) for (let i = 0; i < size - s * W; i++) if (paper[i + s * W]! > paper[i]!) paper[i] = paper[i + s * W]!
  for (const s of steps) for (let y = 0; y < size; y += W) for (let i = y + W - 1; i >= y + s; i--) if (paper[i - s]! < paper[i]!) paper[i] = paper[i - s]!
  for (const s of steps) for (let i = size - 1; i >= s * W; i--) if (paper[i - s * W]! < paper[i]!) paper[i] = paper[i - s * W]!
  return paper
}

/** Every spot becomes the average of the five by five spots around it. */
function soften(map: Float32Array, W: number, H: number) {
  for (const [step, long, side, lines] of [[1, W, W, H], [W, H, 1, W]] as const) for (let line = 0; line < lines; line++) {
    const list = Float32Array.from({ length: long }, (_, i) => map[line * side + i * step]!)
    for (let i = 0; i < long; i++) map[line * side + i * step] = ((list[i - 2] ?? 0) + (list[i - 1] ?? 0) + list[i]! + (list[i + 1] ?? 0) + (list[i + 2] ?? 0)) / 5
  }
}

type Pixels = { data: Uint8ClampedArray; width: number; height: number }

const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1] ?? 0

/** `width` and `height` are the size of the straight page in pixels. `start` is what's known about it already. */
export function createKeep(width: number, height: number, start?: Uint8ClampedArray) {
  const [columns, rows] = [Math.ceil(width / SIDE), Math.ceil(height / SIDE)], count = columns * rows
  const pixels = new Uint8ClampedArray(width * height * 4)
  const known: (Square | null)[] = Array.from({ length: count }, () => null)
  const looks = new Uint8Array(count)
  let before: Square[] | null = null
  /** What a square looked like when it wasn't what we remember, and since when. */
  const news: (Square | null)[] = Array.from({ length: count }, () => null), since = new Float64Array(count)
  /** In how many looks it was still like that, while something close to it moved. A hand may have been over it in between. */
  const put = new Uint8Array(count)

  function measure(page: Uint8ClampedArray, s: number): Square {
    const [x0, y0] = [(s % columns) * SIDE, Math.floor(s / columns) * SIDE], dark = new Float32Array(BLOCKS), color: { l: number; r: number; b: number }[] = []
    let missing = 0
    for (let b = 0; b < BLOCKS; b++) {
      const [bx, by] = [x0 + (b % MANY) * BLOCK, y0 + Math.floor(b / MANY) * BLOCK]
      let [r, g, blue, n] = [0, 0, 0, 0]
      for (let y = by; y < Math.min(height, by + BLOCK); y++) for (let x = bx, p = 4 * (y * width + bx); x < Math.min(width, bx + BLOCK); x++, p += 4) if (page[p + 3]) { r += page[p]!; g += page[p + 1]!; blue += page[p + 2]!; n++ }
      if (!n) { dark[b] = -1; missing++; continue }
      const l = (0.3 * r + 0.59 * g + 0.11 * blue) / n
      dark[b] = l
      color.push({ l, r: r / n, b: blue / n })
    }
    // Ink covers little of a square, so its brightest blocks are paper.
    const top = color.sort((a, b) => b.l - a.l).slice(0, Math.max(1, Math.ceil(color.length * 0.2))), of = (get: (c: { l: number; r: number; b: number }) => number) => top.reduce((sum, c) => sum + get(c), 0) / (top.length || 1)
    const level = Math.max(8, of((c) => c.l))
    for (let b = 0; b < BLOCKS; b++) dark[b] = dark[b]! < 0 ? 0 : Math.max(0, 1 - dark[b]! / level)
    return { level, red: of((c) => c.r) / level, blue: of((c) => c.b) / level, dark, blind: missing > BLOCKS / 4 }
  }

  const inked = (s: Square) => s.dark.some((d) => d > 0.16)
  /** The same, but it finds blurry writing, too. The lines on ruled paper are still paler than that. */
  const isWritten = (s: Square) => s.dark.filter((d) => d > 0.08).length > 2
  /** The place of a block on the page: its number when you count all blocks line by line. */
  const place = (i: number, b: number) => (Math.floor(i / columns) * MANY + Math.floor(b / MANY)) * columns * MANY + (i % columns) * MANY + (b % MANY)
  /**
   * Marks every block that's part of something wide and dark, or right next to it. Writing is thin, so that's a hand or a sleeve.
   * `should` is how bright the paper is in each square, and `odd` squares have another color.
   */
  function wide(now: Square[], should: number[], odd: boolean[]): Uint8Array {
    const [W, H] = [columns * MANY, rows * MANY], sums = new Uint32Array((W + 1) * (H + 1)), solid = new Uint8Array(W * H), marks = new Uint8Array(W * H), todo: number[] = []
    now.forEach((s, i) => { if (!s.blind) for (let b = 0; b < BLOCKS; b++) if (odd[i] || s.level * (1 - s.dark[b]!) < should[i]! * SOLID) solid[place(i, b)] = 1 })
    for (let y = 0; y < H; y++) for (let x = 0, line = 0; x < W; x++) { line += solid[y * W + x]!; sums[(y + 1) * (W + 1) + x + 1] = sums[y * (W + 1) + x + 1]! + line }
    for (let y = 0; y <= H - WIDE; y++) for (let x = 0; x <= W - WIDE; x++) {
      const a = y * (W + 1) + x, b = a + WIDE * (W + 1)
      if (sums[b + WIDE]! - sums[b]! - sums[a + WIDE]! + sums[a]! < WIDE * WIDE - 1) continue
      for (let j = y; j < y + WIDE; j++) for (let i = x; i < x + WIDE; i++) todo.push(j * W + i)
    }
    // From there, everything dark that's connected to it belongs to it, too.
    const arm = new Uint8Array(W * H)
    while (todo.length) {
      const at = todo.pop()!, [x, y] = [at % W, Math.floor(at / W)]
      if (arm[at] || !solid[at]) continue
      arm[at] = 1
      for (let j = Math.max(0, y - RIM_OF); j <= Math.min(H - 1, y + RIM_OF); j++) marks.fill(1, j * W + Math.max(0, x - RIM_OF), j * W + Math.min(W, x + RIM_OF + 1))
      if (x) todo.push(at - 1)
      if (x < W - 1) todo.push(at + 1)
      if (y) todo.push(at - W)
      if (y < H - 1) todo.push(at + W)
    }
    return marks
  }
  if (start) {
    pixels.set(start)
    for (let s = 0; s < count; s++) { const square = measure(pixels, s); if (!square.blind) { known[s] = square; looks[s] = 1 } }
  }

  /** The darkest block here or right next to it. A camera on a desk shakes a little, so ink may look a block away from where it was. */
  function near(dark: Float32Array, b: number) {
    let most = 0
    const [x, y] = [b % MANY, Math.floor(b / MANY)]
    for (let j = Math.max(0, y - 1); j <= Math.min(MANY - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(MANY - 1, x + 1); i++) most = Math.max(most, dark[j * MANY + i]!)
    return most
  }
  /** Ink that's new and ink that's gone. */
  function compare(now: Square, then: Square) {
    let [more, less] = [0, 0]
    for (let b = 0; b < BLOCKS; b++) {
      const [a, z] = [now.dark[b]!, then.dark[b]!]
      if (a > z + 0.07) more += Math.max(0, a - near(then.dark, b) - 0.05)
      if (z > a + 0.07) less += Math.max(0, z - near(now.dark, b) - 0.05)
    }
    return { more, less }
  }

  const isSame = (a: Square, b: Square) => { const { more, less } = compare(a, b); return more <= INK && less <= INK }

  /** Mixes a new look at a square into what we have. */
  function copy(page: Uint8ClampedArray, s: number, share: number, gain: number) {
    const [x0, y0] = [(s % columns) * SIDE, Math.floor(s / columns) * SIDE]
    for (let y = y0; y < Math.min(height, y0 + SIDE); y++) for (let p = 4 * (y * width + x0), end = 4 * (y * width + Math.min(width, x0 + SIDE)); p < end; p += 4) {
      if (!page[p + 3]) continue
      const part = pixels[p + 3] ? share : 1
      for (let i = p; i < p + 3; i++) pixels[i] = pixels[i]! + (page[i]! * gain - pixels[i]!) * part
      pixels[p + 3] = 255
    }
  }
  const around = (s: number, far: number) => {
    const list: number[] = [], [x, y] = [s % columns, Math.floor(s / columns)]
    for (let j = Math.max(0, y - far); j <= Math.min(rows - 1, y + far); j++) for (let i = Math.max(0, x - far); i <= Math.min(columns - 1, x + far); i++) list.push(j * columns + i)
    return list
  }

  return {
    width, height, columns, rows, pixels,
    /** A new look at the page, straightened. `time` is in milliseconds. */
    add(page: Uint8ClampedArray, time: number): Kept {
      const now = Array.from({ length: count }, (_, s) => measure(page, s))
      // What the paper looks like: most of the bright squares are paper.
      const inView = now.filter((s) => !s.blind)
      if (!inView.length) return { changed: [], covered: 0, unknown: 1, odd: 1, calm: false, strange: false }
      const bright = inView.map((s) => s.level).sort((a, b) => a - b)[Math.floor(inView.length * 0.8)]!, lit = inView.filter((s) => s.level > bright * 0.75)
      const old = known.filter((s) => s !== null), seen = old.length > inView.length * 0.25
      // The color of paper: what we know, or else the least colorful of the bright squares, because skin is bright too.
      const plain = seen ? old : lit.sort((a, b) => a.red - a.blue - b.red + b.blue).slice(0, Math.ceil(lit.length * 0.3))
      const [red, blue] = [middle(plain.map((s) => s.red)), middle(plain.map((s) => s.blue))]
      // When a cloud passes or the camera adapts, everything gets darker at once. That's not a hand.
      const light = seen ? middle(now.flatMap((s, i) => (known[i] ? [s.level / known[i]!.level] : []))) : 1

      const moving = now.map((s, i) => {
        const then = before?.[i]
        if (!then || s.blind) return false
        if (Math.abs(s.level / then.level - 1) > 0.07) return true
        let [sum, most] = [0, 0]
        for (let b = 0; b < BLOCKS; b++) { const [a, z] = [s.dark[b]!, then.dark[b]!], d = Math.max(0, a > z ? a - near(then.dark, b) : z - near(s.dark, b)); sum += d; most = Math.max(most, d) }
        return sum / BLOCKS > MOVED || most > MOVED_MOST
      })
      const should = now.map((_, i) => (known[i] ? known[i]!.level * light : seen ? middle(around(i, 3).flatMap((n) => (known[n] ? [known[n]!.level * light] : []))) || bright * 0.8 : bright * 0.8))
      const tinted = now.map((s) => !s.blind && Math.hypot(s.red - red, s.blue - blue) > TINT)
      const hand = now.map((s, i) => !s.blind && (moving[i]! || s.level < should[i]! * COVERED || tinted[i]!))
      const covered = hand.map((_, i) => around(i, 1).some((n) => hand[n]))

      // Which squares look different, and is that because of the hand? A pen and a sleeve are always attached to one.
      const different = now.map((s, i) => { if (!known[i]) return null; const { more, less } = compare(s, known[i]!); return more > INK || less > INK ? { more, less } : null })
      // A white sleeve looks like paper, only a little brighter or darker.
      const off = now.map((s, i) => known[i] !== null && Math.abs(s.level / (known[i]!.level * light) - 1) > 0.06)
      const attached = [...covered], queue = [...attached.keys()].filter((i) => attached[i])
      while (queue.length) for (const n of around(queue.pop()!, 1)) if (!attached[n] && (different[n] || off[n])) { attached[n] = true; queue.push(n) }

      // Writing doesn't disappear in many places at once, unless the page moved.
      const written = now.flatMap((_, i) => (!covered[i] && !now[i]!.blind && known[i] && inked(known[i]!) ? [i] : [])), gone = written.filter((i) => different[i] && different[i]!.less > INK)
      if (written.length > 5 && gone.length > written.length * 0.5) { before = now; return { changed: [], covered: 0, unknown: 0, odd: 0, calm: false, strange: true } }

      const changed: number[] = [], arm = wide(now, should, tinted)
      /** Where a square is next to one that's covered, a piece of a sleeve looks cut off. A line of a pen is thinner than that. */
      const isCut = (i: number, isNew: (b: number) => boolean) => {
        const [x, y] = [i % columns, Math.floor(i / columns)], many = [0, 0, 0, 0], next = [x ? i - 1 : -1, x < columns - 1 ? i + 1 : -1, i - columns, y < rows - 1 ? i + columns : -1]
        for (let k = 0; k < MANY; k++) [k * MANY, k * MANY + MANY - 1, k, (MANY - 1) * MANY + k].forEach((b, side) => { if (isNew(b)) many[side]!++ })
        return next.some((n, side) => many[side]! > 3 && n >= 0 && (tinted[n] || now[n]!.level < should[n]! * 0.85))
      }
      for (let i = 0; i < count; i++) {
        const then = known[i], here = now[i]!, last = news[i]
        if (!before || here.blind) continue
        // This is a hand for sure.
        if (tinted[i] || here.level < should[i]! * COVERED) continue
        if (then && !different[i]) {
          // New writing may be under a white sleeve, but writing that's still there isn't gone.
          if (last && covered[i] && compare(last, then).less <= INK) continue
          news[i] = null
          since[i] = put[i] = 0
          if (covered[i]) continue
          looks[i] = Math.min(LOOKS, looks[i]! + 1)
          copy(page, i, 1 / looks[i]!, Math.max(0.7, Math.min(1.4, then.level / here.level)))
          continue
        }
        // The same thing in the same place as before, even if a hand was there in between?
        const isFirst = !last || !isSame(here, last)
        if (isFirst) { news[i] = here; since[i] = time; put[i] = 0 }
        if (around(i, 3).some((n) => moving[n])) put[i]!++
        // Is it the edge of a hand or a sleeve? That goes away again.
        const isNew = (b: number) => here.dark[b]! > 0.12 && !(then && then.dark[b]! > 0.12)
        if (attached[i] && (here.dark.filter((_, b) => isNew(b) && arm[place(i, b)]).length > 1 || isCut(i, isNew))) continue
        const gone = then && different[i]!.less > INK, enough = covered[i] || around(i, 1).some((n) => off[n]) ? PUT_LONG : PUT
        const wait = gone ? (attached[i] ? NEAR_HAND : GONE) : (then || covered[i]) && attached[i] && put[i]! < enough ? NEAR_HAND : 0
        // One look isn't enough to change what we have: it may be the last bit of a hand on its way out.
        if (time - since[i]! < wait || (then && isFirst)) continue
        const ink = inked(here)
        known[i] = { ...here, level: here.level / light }
        looks[i] = 1
        news[i] = null
        since[i] = put[i] = 0
        copy(page, i, 1, 1 / light)
        if (then || ink) changed.push(i)
      }
      before = now
      return { changed, covered: covered.filter(Boolean).length / inView.length, unknown: known.filter((s, i) => !s && !now[i]!.blind).length / inView.length, odd: hand.filter(Boolean).length / inView.length, calm: !covered.includes(true) && since.every((time) => !time), strange: false }
    },
    /** How many squares have writing on them. */
    get ink() { return known.reduce((sum, s) => sum + (s && inked(s) ? 1 : 0), 0) },
    /** Where the writing is: the middle of each of those squares, from 0 to 1. Close to the edges of the page, dark things are mostly shadows. */
    get written() {
      return known.flatMap((s, i) => {
        const [x, y] = [i % columns, Math.floor(i / columns)]
        return s && isWritten(s) && Math.min(x, y, columns - 1 - x, rows - 1 - y) > 1 ? [{ u: (x + 0.5) / columns, v: (y + 0.5) / rows }] : []
      })
    },
    /**
     * How well the writing fits, from 0 to 1, if this was our page. Null when a hand is on nearly all of it.
     * `page` is straight, and has one pixel for each block.
     */
    fits({ data, width: w, height: h }: Pixels): number | null {
      const squares = known.map((then, i) => {
        if (!then) return null
        const spots: { c: number; k: number; l: number; r: number; b: number }[] = []
        for (let k = 0; k < BLOCKS; k++) {
          const [x, y] = [(i % columns) * MANY + (k % MANY), Math.floor(i / columns) * MANY + Math.floor(k / MANY)], p = 4 * (y * w + x)
          if (x < w && y < h && data[p + 3]) spots.push({ c: y * columns * MANY + x, k, l: 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!, r: data[p]!, b: data[p + 2]! })
        }
        if (spots.length < BLOCKS * 0.75) return null
        const top = [...spots].sort((a, b) => b.l - a.l).slice(0, 13), of = (get: (s: (typeof spots)[number]) => number) => top.reduce((sum, s) => sum + get(s), 0) / top.length, level = of((s) => s.l)
        return { then, spots, level, red: of((s) => s.r) / level, blue: of((s) => s.b) / level }
      })
      const light = middle(squares.flatMap((s) => (s ? [s.level / s.then.level] : [])))
      const hand = squares.map((s) => s !== null && (s.level < s.then.level * light * 0.85 || Math.hypot(s.red - s.then.red, s.blue - s.then.blue) > TINT))
      const [W, H] = [columns * MANY, rows * MANY], [then, here, seen] = [0, 0, 0].map(() => new Float32Array(W * H)) as [Float32Array, Float32Array, Float32Array]
      let written = 0
      squares.forEach((s, i) => {
        if (!s || around(i, 1).some((n) => hand[n])) return
        if (inked(s.then)) written++
        for (const { c, k, l } of s.spots) { then[c] = Math.min(0.4, s.then.dark[k]!); here[c] = Math.max(0, Math.min(0.4, 1 - l / s.level)); seen[c] = 1 }
      })
      if (written < 4) return null
      // A bit blurry, because a place that's a millimeter off is right too.
      for (const map of [then, here, seen]) soften(map, W, H)
      let [n, a, b, aa, bb, ab] = [0, 0, 0, 0, 0, 0]
      for (let c = 0; c < seen.length; c++) if (seen[c]! > 0.5) { const [p, q] = [then[c]! / seen[c]!, here[c]! / seen[c]!]; n++; a += p; b += q; aa += p * p; bb += q * q; ab += p * q }
      // The correlation: 1 when dark is where it was dark, and 0 when that's a coincidence.
      const both = Math.sqrt((n * aa - a * a) * (n * bb - b * b))
      return both > 0 ? Math.max(0, (n * ab - a * b) / both) : 0
    },
    /** Pixels per block. */
    block: BLOCK,
    /** The page or the camera moved, so the last look can't be compared with the next one. */
    moved() { before = null },
    /** The page as a scan: white paper without shadows. What nobody saw without a hand on it stays empty. */
    scan(): Uint8ClampedArray<ArrayBuffer> {
      const size = width * height, out = new Uint8ClampedArray(size * 4).fill(255), light = new Float32Array(size), WHITE = 250
      for (let i = 0, p = 0; i < size; i++, p += 4) light[i] = 0.3 * pixels[p]! + 0.59 * pixels[p + 1]! + 0.11 * pixels[p + 2]!
      const paper = without(light, width, height)
      const inks = known.map((s) => s?.dark.reduce((sum, d) => sum + (d > 0.16 ? 1 : 0), 0) ?? 0), most = known.map((s) => (s ? Math.max(...s.dark) : 0))
      const isSpeck = (s: number) => inks[s]! > 0 && around(s, 2).reduce((sum, n) => sum + inks[n]!, 0) < SPECK && around(s, 2).filter((n) => most[n]! > most[s]! * 0.6).length <= BLURRY
      for (let s = 0; s < count; s++) {
        const { level, red, blue } = known[s] ?? { level: 0, red: 1, blue: 1 }, [x0, y0] = [(s % columns) * SIDE, Math.floor(s / columns) * SIDE]
        if (!level || isSpeck(s)) continue
        const green = (1 - 0.3 * red - 0.11 * blue) / 0.59
        // Right at the edge there's only desk, or the shadow of the page itself.
        for (let y = Math.max(EDGE, y0); y < Math.min(height - EDGE, y0 + SIDE); y++) for (let x = Math.max(EDGE, x0); x < Math.min(width - EDGE, x0 + SIDE); x++) {
          const i = y * width + x, p = 4 * i
          if (!pixels[p + 3]) continue
          // No shadow is this dark, so it's something that was filled in.
          const white = WHITE / (paper[i]! > level * 0.5 ? paper[i]! : level)
          out[p] = (pixels[p]! / red) * white; out[p + 1] = (pixels[p + 1]! / green) * white; out[p + 2] = (pixels[p + 2]! / blue) * white
        }
      }
      // The corners are never perfect, and paper bends. So a bit of the desk may show along the edges.
      const done = new Uint8Array(size), squareAt = (x: number, y: number) => known[Math.floor(y / SIDE) * columns + Math.floor(x / SIDE)]
      const deepOf = (x: number, y: number) => Math.min(x, y, width - 1 - x, height - 1 - y), at = (i: number) => out[4 * i + 1]!
      /** A square along the edge that never looked like paper is only desk, so what touches that is probably desk, too. */
      const isNextToDesk = (x: number, y: number) => deepOf(x, y) === EDGE || !squareAt(x - 1, y) || !squareAt(x + 1, y) || !squareAt(x, y - 1) || !squareAt(x, y + 1)
      /** What's dark along the edges, before anything is taken away. */
      const edges = new Uint8Array(size), note = (i: number) => { edges[i] = at(i) > 236 ? 0 : 1 }
      for (let x = EDGE; x < width - EDGE; x++) { note(EDGE * width + x); note((height - 1 - EDGE) * width + x) }
      for (let y = EDGE; y < height - EDGE; y++) { note(y * width + EDGE); note(y * width + width - 1 - EDGE) }
      /** Is most of the page's edge dark, close to this stretch of it? `edge` and `one` say where the edge begins, and how to go along it. */
      const isEdgeDark = (edge: number, one: number, from: number, to: number) => {
        let [dark, n] = [0, 0]
        for (let i = from - 60; i <= to + 60; i += 2) { n++; dark += edges[edge + i * one] ?? 0 }
        return dark > n / 2
      }
      /** Is this the middle of something thick and dark? */
      const ring = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => (y * width + x) * (THICK / 2 - (x && y ? 1 : 0))))
      const isThick = (i: number) => at(i) < 150 && ring.every((step) => at(i + step) < 150)
      /** Goes from this spot to everything dark that's connected to it, and takes it away if that's desk. */
      const check = (from: number) => {
        const part: number[] = [], todo = [from]
        let [left, right, top, bottom, touching, thick] = [width, 0, height, 0, 0, 0]
        while (todo.length) {
          const i = todo.pop()!, x = i % width, y = Math.floor(i / width), deep = deepOf(x, y)
          if (deep < EDGE || deep > DEEP || done[i] || at(i) > 236) continue
          done[i] = 1
          part.push(i)
          ;[left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)]
          if (isNextToDesk(x, y)) touching++
          if (isThick(i)) thick++
          todo.push(i - 1, i + 1, i - width, i + width)
        }
        const [across, down] = [right - left + 1, bottom - top + 1], lies = Math.min(top, height - 1 - bottom) < Math.min(left, width - 1 - right), [long, reach] = lies ? [across, down] : [down, across]
        const blurry = touching && (lies ? isEdgeDark((top < height / 2 ? EDGE : height - 1 - EDGE) * width, 1, left, right) : isEdgeDark(left < width / 2 ? EDGE : width - 1 - EDGE, width, top, bottom))
        if (reach < (blurry ? BLUR : touching ? FRINGE : FLAT) || (long > LONG && part.length < long * FLAT) || (long > SIDE && touching > long * 0.6) || thick > THICK) for (const i of part) out.fill(255, 4 * i, 4 * i + 3)
      }
      for (let y = EDGE; y < height - EDGE; y++) for (let x = EDGE; x < width - EDGE; x++) {
        if (deepOf(x, y) > DEEP) x = width - 1 - DEEP // the middle of the page
        if (deepOf(x, y) < RIM || isNextToDesk(x, y) || isThick(y * width + x)) check(y * width + x)
      }

      // One square may be newer than the one next to it, so a bit of a sleeve can be left in only one of them.
      const bits: number[] = [], last = SIDE - 1
      for (let s = 0; s < count; s++) {
        if (!inks[s]) continue
        const [x0, y0] = [(s % columns) * SIDE, Math.floor(s / columns) * SIDE]
        // Along each side: the first pixel in here, the way to the next one, and the way across.
        for (const [x, y, right, down, a, b] of [[x0, y0, 1, 0, 0, -1], [x0, y0 + last, 1, 0, 0, 1], [x0, y0, 0, 1, -1, 0], [x0 + last, y0, 0, 1, 1, 0]] as const) {
          if (x + a < 0 || x + a >= width || y + b < 0 || y + b >= height) continue
          const across = b * width + a
          let run: number[] = []
          for (let k = 0; k <= SIDE; k++) {
            const i = (y + k * down) * width + x + k * right, jump = at(i + across) - at(i)
            if (k < SIDE && at(i + across) > 230 && at(i) > PALE && jump > JUMP && at(i) - at(i - 2 * across) < jump * 0.7) { run.push(i); continue }
            if (run.length >= STRAIGHT) bits.push(...run)
            run = []
          }
        }
      }
      // It's gone up to where the paper is white, but only in its own square.
      while (bits.length) {
        const i = bits.pop()!, [x, y] = [i % width, Math.floor(i / width)]
        if (at(i) > 236) continue
        out.fill(255, 4 * i, 4 * i + 3)
        if (x % SIDE) bits.push(i - 1)
        if (x % SIDE < last) bits.push(i + 1)
        if (y % SIDE) bits.push(i - width)
        if (y % SIDE < last) bits.push(i + width)
      }
      return out
    },
  }
}

export type Keep = ReturnType<typeof createKeep>
