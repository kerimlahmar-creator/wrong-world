/**
 * Lifts the writing off a photo of a page, so it can stand on the whiteboard without its paper.
 *
 * 0. Light writing on a dark page, as in dark mode or on a blackboard, is turned into dark writing on a light one.
 * 1. Cut the photo into tiles and see how bright the paper is in each one, so a shadow isn't taken for ink.
 * 2. What's clearly darker than the paper around it is ink.
 * 3. Follow long, thin lines. Pale ones that come in rows were printed on the paper, so they go. Graph paper stays, because the squares count, and so does a table the student drew.
 * 4. Group the ink that touches. Dust goes, and every group gets the marker color closest to its own.
 */
import { INKS, type Ink } from '../board/ink.ts'

/** Ink that touches: a letter, a dot, a line. */
export type Bit = { left: number; top: number; right: number; bottom: number; size: number; color: Ink }
export type Lifted = {
  width: number
  height: number
  /** The writing as a picture. Everything else is see-through. */
  pixels: Uint8ClampedArray<ArrayBuffer>
  /** Which bit each pixel belongs to, counted from 1. */
  owner: Int32Array
  bits: Bit[]
  /** Where the paper can be seen. A desk or a hand on top of it isn't paper. */
  paper: Paper
}
export type Paper = { size: number; columns: number; rows: number; seen: Uint8Array }

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n))
const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1] ?? 0

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

/** Swaps light and dark when the page is dark, and keeps the colors. */
function asPaper(photo: Pixels): Pixels {
  const { data, width, height } = photo
  const lightAt = (p: number) => 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!

  // Writing is a little of something in a lot of something else. So in small squares, is it the light or the dark that stands out?
  // The dark also stands out in a photo from a dim room, and on a desk there's a big bright page.
  const SIDE = 24
  const usual: number[] = []
  let [lighter, darker] = [0, 0]
  for (let y = 0; y + SIDE <= height; y += SIDE) for (let x = 0; x + SIDE <= width; x += SIDE) {
    const here: number[] = []
    for (let i = 0; i < SIDE * SIDE; i += 17) here.push(lightAt(4 * ((y + Math.floor(i / SIDE)) * width + x + (i % SIDE))))
    const rest = middle([...here])
    usual.push(rest)
    lighter += here.filter((light) => light - rest > 45).length
    darker += here.filter((light) => rest - light > 45).length
  }
  const bright = usual.filter((light) => light > 125).length
  if (bright > usual.length * 0.15 || lighter < usual.length * 0.03 || lighter < darker * 3) return photo

  const swapped = new Uint8ClampedArray(data)
  for (let p = 0; p < data.length; p += 4) {
    const flip = 255 - 2 * lightAt(p)
    for (let c = 0; c < 3; c++) swapped[p + c] = data[p + c]! + flip
  }
  return { data: swapped, width, height }
}

export function lift(taken: Pixels): Lifted {
  const photo = asPaper(taken)
  const { data, width, height } = photo
  const { paper, light, level, tint } = findPaper(photo, 16)
  const shade = compare(light, level, paper, width, height)
  const { faint, clear } = inkLimits(shade)
  const ink = new Uint8Array(shade.length)
  for (let i = 0; i < ink.length; i++) if (shade[i]! < faint) ink[i] = 1

  const across = followLines(ink, shade, width, height, 1, width)
  const down = followLines(ink, shade, height, width, width, 1)
  const many = (lines: Followed[], length: number) => lines.filter((line) => line.length > length * 0.25).length >= 7
  const squares = many(across.lines, width) && many(down.lines, height)
  if (!squares) {
    const [flat, upright] = printed({ ...across, paper: (row) => paperAlong(paper, row, false) }, { ...down, paper: (column) => paperAlong(paper, column, true) })
    erase(flat, ink, shade, height, 1, width)
    erase(upright, ink, shade, width, width, 1)
  }
  const { bits, owner, darkness, leans } = group(ink, shade, clear, level, paper, data, tint, width, height)
  colorPale(bits, leans)
  colorThin(bits)
  const pixels = new Uint8ClampedArray(data.length)
  const colors = bits.map((bit) => { const hex = parseInt(INKS[bit.color].slice(1), 16); return [hex >> 16, (hex >> 8) & 255, hex & 255] as const })
  for (let i = 0, p = 0; i < owner.length; i++, p += 4) {
    const bit = owner[i]!
    if (bit) {
      const [r, g, b] = colors[bit - 1]!
      pixels[p] = r; pixels[p + 1] = g; pixels[p + 2] = b
      // Pencil gets as strong as a marker. On graph paper it doesn't, or the squares would be as dark as the writing.
      pixels[p + 3] = 255 * Math.min(1, squares ? ((faint - shade[i]!) / (faint - across.usual)) ** 1.5 : (faint - shade[i]!) / ((faint - darkness[bit - 1]!) || 1))
    }
  }
  return { width, height, pixels, owner, bits, paper }
}

/** The letters that are closest to this one. */
function closest(bit: Bit, letters: Bit[], many: number): Bit[] {
  const far = (other: Bit) => Math.hypot(bit.left + bit.right - other.left - other.right, bit.top + bit.bottom - other.top - other.bottom)
  return letters.filter((letter) => letter !== bit).map((letter) => ({ letter, way: far(letter) })).sort((a, b) => a.way - b.way).slice(0, many).map(({ letter }) => letter)
}

/** What color a letter leans to, and how much, from 0 to 1. */
type Lean = { color: Ink; much: number }

/** From an angle, a dark blue letter can look nearly black. So a letter with only a little color still gets it, when the ones around it lean the same way. Black ink on yellow paper looks a little red, so that takes more. */
function colorPale(bits: Bit[], leans: Lean[]) {
  const how = new Map(bits.map((bit, i) => [bit, leans[i]!]))
  for (const bit of bits) {
    if (bit.color !== 'black') continue
    const { color, much } = how.get(bit)!, all = [bit, ...closest(bit, bits, 8)].map((letter) => how.get(letter)!)
    const same = all.filter((near) => near.color === color), sum = same.reduce((sum, near) => sum + near.much, 0)
    // Next to letters with a lot more color, it's from another pen.
    if (sum / all.length > (color === 'blue' ? 0.14 : 0.2) && much > (sum / same.length) * 0.4) bit.color = color
  }
}

/** A minus is so thin that its color gets lost in a photo. When the letters around it all have the same one, it's from the same pen. */
function colorThin(bits: Bit[]) {
  const tall = middle(bits.map((bit) => bit.bottom - bit.top))
  const isThin = ({ left, right, top, bottom, color }: Bit) => color === 'black' && Math.min(right - left, bottom - top) < tall / 3
  const letters = bits.filter((bit) => !isThin(bit))
  if (letters.every(({ color }) => color === 'black')) return
  for (const bit of bits.filter(isThin)) {
    const [first, ...others] = closest(bit, letters, 4).map(({ color }) => color)
    if (first && others.length === 3 && others.every((color) => color === first)) bit.color = first
  }
}

/** How bright the paper is in every tile, and which tiles show paper at all. */
export function findPaper({ data, width, height }: Pixels, TILE: number, share = 0.15) {
  const light = new Float32Array(width * height)
  for (let i = 0, p = 0; i < light.length; i++, p += 4) light[i] = 0.3 * data[p]! + 0.59 * data[p + 1]! + 0.11 * data[p + 2]!
  const [columns, rows] = [Math.ceil(width / TILE), Math.ceil(height / TILE)]
  const level = new Float32Array(columns * rows)
  const tints: [number, number, number][] = []
  const counts = new Uint16Array(64)
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const [x0, y0, x1, y1] = [column * TILE, row * TILE, Math.min(width, (column + 1) * TILE), Math.min(height, (row + 1) * TILE)]
    counts.fill(0)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) counts[light[y * width + x]! >> 2]!++
    // Ink covers little of a tile, so the brightest part of it is paper.
    let left = (x1 - x0) * (y1 - y0) * 0.15
    let bin = 63
    while (bin > 0 && (left -= counts[bin]!) > 0) bin--
    const bright = bin * 4 + 2
    level[row * columns + column] = bright
    let [r, g, b, n] = [0, 0, 0, 0]
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * width + x
      if (light[i]! >= bright - 10) { r += data[4 * i]!; g += data[4 * i + 1]!; b += data[4 * i + 2]!; n += light[i]! }
    }
    tints.push([r / n, g / n, b / n])
  }

  const brightest = [...level].sort((a, b) => a - b)[Math.floor(level.length * (1 - share))]!
  const best = tints.filter((_, i) => level[i]! > brightest * 0.8)
  const tint = [0, 1, 2].map((c) => middle(best.map((t) => t[c]!))) as [number, number, number]
  const seen = new Uint8Array(level.length)
  tints.forEach((t, i) => { if (level[i]! > brightest * 0.4 && Math.max(...t.map((v, c) => Math.abs(v - tint[c]!))) < 0.15) seen[i] = 1 })
  keepBig(seen, columns, rows)

  // Where there's no paper, carry on with the paper next to it.
  const known = Uint8Array.from(seen)
  for (let more = known.includes(1); more;) {
    more = false
    const before = Uint8Array.from(known)
    for (let i = 0; i < level.length; i++) {
      if (before[i]) continue
      let [sum, n] = [0, 0]
      forNeighbors(i, columns, rows, (j) => { if (before[j]) { sum += level[j]!; n++ } })
      if (n) { level[i] = sum / n; known[i] = 1; more = true }
    }
  }
  const smooth = level.map((_, i) => { const near = [level[i]!]; forNeighbors(i, columns, rows, (j) => near.push(level[j]!)); return middle(near) })
  return { paper: { size: TILE, columns, rows, seen }, light, level: smooth, tint }
}

function forNeighbors(i: number, columns: number, rows: number, visit: (j: number) => void) {
  const [x, y] = [i % columns, Math.floor(i / columns)]
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if ((dx || dy) && x + dx >= 0 && x + dx < columns && y + dy >= 0 && y + dy < rows) visit(i + dy * columns + dx)
  }
}

/** Keeps the page and drops bright spots elsewhere. Something dark in the middle of the page still counts as page. */
function keepBig(seen: Uint8Array, columns: number, rows: number) {
  const areas = (of: number) => {
    const area = new Int32Array(seen.length)
    const found: { size: number; edge: boolean }[] = []
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] !== of || area[i]) continue
      const here = { size: 0, edge: false }
      found.push(here)
      const todo = [i]
      area[i] = found.length
      while (todo.length) {
        const j = todo.pop()!
        const [x, y] = [j % columns, Math.floor(j / columns)]
        here.size++
        if (!x || !y || x === columns - 1 || y === rows - 1) here.edge = true
        for (const [k, inside] of [[j - 1, x > 0], [j + 1, x < columns - 1], [j - columns, y > 0], [j + columns, y < rows - 1]] as const) {
          if (inside && seen[k] === of && !area[k]) { area[k] = found.length; todo.push(k) }
        }
      }
    }
    return { area, found }
  }
  const bright = areas(1)
  const most = Math.max(0, ...bright.found.map((a) => a.size))
  bright.area.forEach((a, i) => { if (a && bright.found[a - 1]!.size < most * 0.1) seen[i] = 0 })
  const dark = areas(0)
  dark.area.forEach((a, i) => { if (a && !dark.found[a - 1]!.edge) seen[i] = 1 })
}

/** Every pixel compared with the paper around it: 1 is as bright as the paper, 0 is black. */
function compare(light: Float32Array, level: Float32Array, { size: TILE, columns, rows }: Paper, width: number, height: number): Float32Array {
  const shade = new Float32Array(light.length)
  for (let y = 0; y < height; y++) {
    const v = between(0, (y + 0.5) / TILE - 0.5, rows - 1)
    const [top, down] = [Math.floor(v) * columns, v % 1]
    const below = Math.min(rows - 1, Math.floor(v) + 1) * columns
    for (let x = 0; x < width; x++) {
      const u = between(0, (x + 0.5) / TILE - 0.5, columns - 1)
      const [a, along] = [Math.floor(u), u % 1]
      const b = Math.min(columns - 1, a + 1)
      const here = (level[top + a]! * (1 - along) + level[top + b]! * along) * (1 - down) + (level[below + a]! * (1 - along) + level[below + b]! * along) * down
      shade[y * width + x] = light[y * width + x]! / here
    }
  }
  return shade
}

/** From where on something is ink, and how dark it has to be somewhere to be sure. A grainy photo needs more. */
function inkLimits(shade: Float32Array) {
  const counts = new Uint32Array(140)
  for (let i = 0; i < shade.length; i += 3) counts[Math.min(139, Math.floor(shade[i]! * 100))]!++
  let paper = 80
  for (let i = 80; i < 125; i++) if (counts[i]! > counts[paper]!) paper = i
  // Nothing on a page is brighter than the paper, so whatever is brighter shows how grainy the photo is.
  let [sum, n] = [0, 0]
  for (let i = paper + 1; i < 140; i++) { sum += counts[i]! * (i - paper) ** 2; n += counts[i]! }
  const grain = Math.min(0.06, Math.sqrt(sum / (n || 1)) / 100)
  const white = paper / 100
  return { faint: white - Math.max(0.075, 2.8 * grain), clear: white - Math.max(0.13, 4.4 * grain) }
}

type Spot = { along: number; at: number; thick: number; dark: number }
type Followed = { spots: Spot[]; thick: number; dark: number; length: number }
/** The lines in one direction, how dark ink usually is there, and how much paper there is along each row. */
type Seen = { lines: Followed[]; usual: number; paper: (at: number) => number }
type Rated = { line: Followed; at: number; isLong: boolean; isPart: boolean; strength: number }

/**
 * Finds long, thin lines, even if the photo is a little crooked. `one` is the step along the line and `next` the step across,
 * so the same code finds lines that lie down and lines that stand up.
 */
function followLines(ink: Uint8Array, shade: Float32Array, length: number, height: number, one: number, next: number): { lines: Followed[]; usual: number } {
  const STEP = 3
  const thickest = Math.max(4, Math.round(Math.min(length, height) / 55))
  type Open = { spots: Spot[]; at: number; slope: number; last: number }
  const counts = new Uint32Array(101)
  let runs = 0
  let open: Open[] = []
  const done: Open[] = []
  for (let along = 0; along < length; along += STEP) {
    const used = new Set<Open>()
    for (let at = 0; at < height; at++) {
      if (!ink[along * one + at * next]) continue
      const start = at
      let dark = 1
      for (; at < height && ink[along * one + at * next]; at++) dark = Math.min(dark, shade[along * one + at * next]!)
      counts[Math.floor(dark * 100)]!++
      runs++
      const thick = at - start
      if (thick > thickest) continue
      const here = start + (thick - 1) / 2
      let [best, off]: [Open | null, number] = [null, 1.8]
      for (const line of open) {
        const away = Math.abs(line.at + line.slope * (along - line.last) - here)
        if (away < off && !used.has(line)) [best, off] = [line, away]
      }
      if (!best) open.push(best = { spots: [], at: here, slope: 0, last: along })
      const step = along - best.last
      if (step) best.slope = between(-0.25, best.slope * 0.94 + ((here - best.at) / step) * 0.06, 0.25)
      best.at = step ? best.at + (here - best.at) * 0.6 : here
      best.last = along
      best.spots.push({ along, at: here, thick, dark })
      used.add(best)
    }
    open = open.filter((line) => { const over = along - line.last > 45; if (over) done.push(line); return !over })
  }
  // Writing cuts a printed line into pieces. Pieces that carry on where another one stopped are put back together.
  const whole: Open[] = []
  for (const piece of [...done, ...open].filter((line) => line.spots.length > 12).sort((a, b) => a.spots[0]!.along - b.spots[0]!.along)) {
    const start = piece.spots[0]!
    const from = whole.find((line) => {
      const gap = start.along - line.last
      // Below zero, the first piece followed a letter for a bit, while the line itself went on.
      return gap > -45 && gap < length * 0.4 && Math.abs(line.at + line.slope * gap - start.at) < 4 + Math.abs(gap) * 0.04
    })
    if (from) { from.spots = [...from.spots.filter((spot) => spot.along < start.along), ...piece.spots]; from.at = piece.at; from.slope = piece.slope; from.last = piece.last }
    else whole.push(piece)
  }
  const lines = whole.map(({ spots, last }) => ({ spots, length: last - spots[0]!.along, thick: middle(spots.map((s) => s.thick)), dark: middle(spots.map((s) => s.dark)) }))
  let usual = 0
  for (let left = runs * 0.15; usual < 100 && (left -= counts[usual]!) > 0;) usual++
  // A row of small letters goes straight on too, but a line has the same thickness everywhere.
  const steady = ({ spots, thick }: Followed) => spots.filter((spot) => Math.abs(spot.thick - thick) <= Math.max(1, thick * 0.35)).length > spots.length * 0.7
  return { lines: lines.filter((line) => line.length > length * 0.12 && line.spots.length * STEP > line.length * 0.4 && steady(line)), usual: usual / 100 }
}

/** How far the paper goes in one row of the photo, or in one column. */
function paperAlong({ size, columns, rows, seen }: Paper, at: number, upright: boolean): number {
  const line = Math.floor(at / size)
  let count = 0
  if (upright) for (let row = 0; row < rows; row++) count += seen[row * columns + line]!
  else for (let column = 0; column < columns; column++) count += seen[line * columns + column]!
  return count * size
}

/**
 * Which lines came with the paper. On lined paper, there are a few long ones that are paler than the writing, and all of them are
 * equally far apart. The lines of a table, a box or a fraction that the student drew aren't, or they're about as dark as the letters, so they stay.
 * `flat` are the lines that go across, and `upright` the ones that go down.
 */
function printed(flat: Seen, upright: Seen): [Followed[], Followed[]] {
  // When there's little writing on lined paper, most of the ink in one direction is the lines themselves.
  const usual = Math.min(flat.usual, upright.usual)
  const [across, down] = [flat, upright].map(({ lines, paper }) => lines.map((line) => {
    const { at } = line.spots[line.spots.length >> 1]!, share = line.length / (paper(at) || 1)
    return { line, at, isLong: share > 0.6, isPart: share > 0.3, strength: (1 - line.dark) / (1 - usual || 1) }
  })) as [Rated[], Rated[]]
  /** Finds rows: how dark a line may be to be one of the paper's, because they all look about the same, and if one is where a row should be. */
  const rowsOf = (rated: Rated[]) => {
    const pale = rated.filter(({ isPart, strength }) => isPart && strength < 0.5), at = pale.map((line) => line.at).sort((a, b) => a - b)
    const gaps = at.slice(1).map((y, i) => y - at[i]!).filter((gap) => gap > 8), step = middle([...gaps])
    // A row that nobody can see makes a gap twice as big.
    const isStep = (gap: number, off: number) => Math.abs(gap / step - Math.max(1, Math.round(gap / step))) < off
    // A box with a fraction in the middle has three lines like that, too, so it takes four.
    if (gaps.length < 3 || gaps.filter((gap) => isStep(gap, 0.12)).length < gaps.length * 0.7) return null
    return { most: 1.5 * middle(pale.map(({ strength }) => strength)), has: (y: number) => at.some((row) => Math.abs(row - y) < step * 0.2 || (Math.abs(row - y) < step * 3.5 && isStep(Math.abs(row - y), 0.2))) }
  }
  const [ofFlat, ofUpright] = [rowsOf(across), rowsOf(down)]
  const pick = (rated: Rated[], own: typeof ofFlat, other: typeof ofFlat) =>
    rated.filter(({ at, isLong, strength }) => (isLong && strength < (own ?? other)!.most) || (own?.has(at) && strength < 0.55)).map(({ line }) => line)
  return ofFlat || ofUpright ? [pick(across, ofFlat, ofUpright), pick(down, ofUpright, ofFlat)] : [[], []]
}

/** Takes printed lines away, but not the strokes that cross them. */
function erase(lines: Followed[], ink: Uint8Array, shade: Float32Array, height: number, one: number, next: number) {
  for (const { spots, thick, dark } of lines) {
    /** Darker than the line itself is anywhere else, so someone wrote on top of it. */
    const written = dark - Math.max(0.1, 0.45 * (1 - dark))
    spots.forEach((spot, i) => {
      const after = spots[i + 1] ?? spot
      for (let along = spot.along; along <= after.along; along++) {
        const at = spot.at + (after.at - spot.at) * ((along - spot.along) / (after.along - spot.along || 1))
        let [from, to] = [Math.round(at - thick / 2), Math.round(at + thick / 2)]
        const has = (a: number) => a >= 0 && a < height && ink[along * one + a * next] === 1
        while (has(from - 1) && from > at - thick * 1.5 - 1) from--
        while (has(to + 1) && to < at + thick * 1.5 + 1) to++
        if (to - from > thick * 1.8 + 2) continue // something crosses it here
        for (let a = Math.max(0, from); a <= Math.min(height - 1, to); a++) if (shade[along * one + a * next]! >= written) ink[along * one + a * next] = 0
      }
    })
  }
}

/** Finds the ink that belongs together, row by row, and drops what isn't writing. */
function group(ink: Uint8Array, shade: Float32Array, clear: number, level: Float32Array, paper: Paper, data: Uint8ClampedArray, tint: [number, number, number], width: number, height: number) {
  const TILE = paper.size
  // Runs of ink pixels. Two runs that touch belong to the same bit, and so do runs that touch those.
  const [rowOf, from, to, parent]: number[][] = [[], [], [], []]
  const top = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i }
  const OUTSIDE = 0
  rowOf.push(-9); from.push(0); to.push(0); parent.push(OUTSIDE)
  const seen = (x: number, y: number) => paper.seen[Math.floor(y / TILE) * paper.columns + Math.floor(x / TILE)] === 1
  let [before, start] = [1, 1]
  for (let y = 0; y < height; y++) {
    const first = rowOf.length
    for (let x = 0; x < width; x++) {
      const out = !seen(x, y)
      if (!out && !ink[y * width + x]) continue
      const x0 = x
      if (out) while (x < width && !seen(x, y)) x++
      else while (x < width && ink[y * width + x] && seen(x, y)) x++
      const me = rowOf.push(y) - 1
      from.push(x0); to.push(x); parent.push(out ? OUTSIDE : me)
      if (me > first && to[me - 1] === x0) parent[Math.max(top(me), top(me - 1))] = Math.min(top(me), top(me - 1))
      for (let i = before; i < start && from[i]! <= x; i++) {
        if (to[i]! < x0) { before = i + 1; continue }
        const [a, b] = [top(i), top(me)]
        parent[Math.max(a, b)] = Math.min(a, b)
      }
      x--
    }
    before = start = first
    if (rowOf.length === first) continue
    start = rowOf.length
  }

  type Sum = Omit<Bit, 'color'> & { dark: number; clear: number; r: number; g: number; b: number; weight: number }
  const sums = new Map<number, Sum>()
  for (let i = 1; i < rowOf.length; i++) {
    const id = top(i)
    if (id === OUTSIDE) continue
    let s = sums.get(id)
    if (!s) sums.set(id, s = { left: width, top: height, right: 0, bottom: 0, size: 0, dark: 0, clear: 0, r: 0, g: 0, b: 0, weight: 0 })
    const y = rowOf[i]!
    s.left = Math.min(s.left, from[i]!); s.right = Math.max(s.right, to[i]!); s.top = Math.min(s.top, y); s.bottom = Math.max(s.bottom, y + 1)
    for (let x = from[i]!; x < to[i]!; x++) {
      const p = y * width + x
      const dark = 1 - shade[p]!
      s.size++; s.dark += shade[p]!; s.weight += dark
      if (shade[p]! < clear) s.clear++
      s.r += dark * data[4 * p]! / tint[0]; s.g += dark * data[4 * p + 1]! / tint[1]; s.b += dark * data[4 * p + 2]! / tint[2]
    }
  }

  // Writing has a usual darkness on every page. Small things much paler than that are dust.
  const all = [...sums.values()]
  const weight = all.reduce((sum, s) => sum + s.size, 0)
  const usual = 1 - all.reduce((sum, s) => sum + s.dark, 0) / (weight || 1)
  const keep = (s: Sum) => {
    const contrast = 1 - s.dark / s.size
    // A dark strip along the side of the photo.
    if ((s.left === 0 || s.right === width) && s.right - s.left < width * 0.06 && s.bottom - s.top > height * 0.2) return false
    if ((s.top === 0 || s.bottom === height) && s.bottom - s.top < height * 0.06 && s.right - s.left > width * 0.2) return false
    if (s.size < 5 || s.clear < 2) return false
    return contrast > usual * (s.size < 40 ? 0.62 : 0.4)
  }
  // The edge of the paper on a pale desk is long and thin too, but the paper on one side of it is brighter than the desk on the other.
  const long = new Map<number, number[]>()
  for (const [id, s] of sums) {
    const [w, h] = [s.right - s.left, s.bottom - s.top]
    const thin = s.size < (w + h) * Math.max(6, Math.min(width, height) / 60)
    if (thin && (Math.max(w, h) > 5 * Math.min(w, h) || w + h > Math.min(width, height) * 0.5) && w + h > 40) long.set(id, [])
  }
  const bright = (x: number, y: number) => level[between(0, Math.floor(y / TILE), paper.rows - 1) * paper.columns + between(0, Math.floor(x / TILE), paper.columns - 1)]!
  for (let i = 1; i < rowOf.length; i++) {
    const [x, y] = [(from[i]! + to[i]!) / 2, rowOf[i]!]
    const step = (a: number, b: number) => Math.abs(a - b) / (a + b)
    long.get(top(i))?.push(Math.max(step(bright(x - 28, y), bright(x + 28, y)), step(bright(x, y - 28), bright(x, y + 28))))
  }
  const edges = new Set([...long].filter(([, steps]) => middle(steps) > 0.035).map(([id]) => id))
  const ids = new Map<number, number>()
  const bits: Bit[] = []
  const leans: Lean[] = []
  const darkness: number[] = []
  for (const [id, s] of sums) {
    if (!keep(s) || edges.has(id)) continue
    const color = [s.r / s.weight, s.g / s.weight, s.b / s.weight] as const
    ids.set(id, bits.push({ left: s.left, top: s.top, right: s.right, bottom: s.bottom, size: s.size, color: marker(...color) }))
    leans.push({ color: marker(...color, 0), much: 1 - Math.min(...color) / (Math.max(...color) || 1) })
    darkness.push(s.dark / s.size)
  }
  const owner = new Int32Array(ink.length)
  for (let i = 1; i < rowOf.length; i++) { const bit = ids.get(top(i)); if (bit) owner.fill(bit, rowOf[i]! * width + from[i]!, rowOf[i]! * width + to[i]!) }
  return { bits, owner, darkness, leans }
}

/** The marker for ink of this color. Pencil and black pen are black: they have less than this much color. */
function marker(r: number, g: number, b: number, few = 0.24): Ink {
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  if ((most - least) / (most || 1) < few) return 'black'
  if (b === most) return r > g * 1.18 ? 'purple' : 'blue'
  if (r === most) return g > b * 1.7 ? 'orange' : 'red'
  return 'green'
}
