/** Turns what Claude wants on the board into marks: what to draw, exactly where, and in which order. */
import { dashes, shake, type Ink } from './ink.ts'
import { move, readPath, combine, evenly, undo, type Line, type Point, type Transform } from './path.ts'
import type { Side } from './script.ts'
import { oval, type Mover, type Sketch } from './sketch.ts'
import type { Measure, Piece, Writer } from './writing.ts'

export type Area = { x: number; y: number; width: number; height: number }
export type Mark = { color: Ink; mover: number | null } & (
  | { kind: 'stroke'; line: Line; width: number }
  /** Usually see-through, so what's behind it still shows. */
  | { kind: 'fill'; line: Line; solid?: boolean }
  /** `halo` keeps a label easy to read when there's a line behind it. */
  | { kind: 'words'; text: string; x: number; y: number; size: number; width: number; halo?: boolean })
/** Something that moves, and the part of the drawing it stays inside. */
export type Moving = { at: Mover; inside: Area }
export type Drawing = { width: number; height: number; marks: Mark[]; moving: Moving[]; seconds: number }

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n))
const covers = (a: Area, p: Point) => p.x > a.x + 1 && p.x < a.x + a.width - 1 && p.y > a.y + 2 && p.y < a.y + a.height - 2
const overlap = (a: Area, b: Area) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Letters and numbers only, so a comma or a capital letter doesn't matter. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Finds a few words in a piece of handwriting: one spot for each row they're on, and none when they aren't there. */
export function findWords(marks: Mark[], wanted: string, measure: Measure): Area[] {
  const written = marks.filter((mark) => mark.kind === 'words')
  const from = plain(wanted) ? written.map(({ text }) => plain(text)).join('').indexOf(plain(wanted)) : -1
  if (from < 0) return []
  const rows: Area[] = []
  let letter = 0
  for (const { text, x, y, size } of written) {
    // Where the wanted letters begin and end in this run.
    let [begin, end, at] = [-1, -1, 0]
    for (const char of text) {
      const isIn = letter >= from && letter < from + plain(wanted).length
      if (plain(char)) { if (isIn) { if (begin < 0) begin = at; end = at + char.length } letter++ }
      at += char.length
    }
    if (begin < 0) continue
    const [left, right] = [x + measure(text.slice(0, begin), size), x + measure(text.slice(0, end), size)]
    const row = rows.at(-1)
    if (!row || Math.abs(row.y + row.height - y) > size * 0.7) rows.push({ x: left, y: y - size, width: right - left, height: size })
    else row.width = right - row.x
  }
  return rows
}

/** Handwriting that starts at (x, y) on the writing line. */
export function write(piece: Piece, x: number, y: number, size: number, color: Ink, mover: number | null = null): Mark[] {
  return piece.parts.map((part, i) => part.kind === 'words'
    ? { ...part, x: part.x + x, y: part.y + y, color, mover }
    : { kind: 'stroke', line: shake(part.line.map((p) => ({ x: p.x + x, y: p.y + y })), i + Math.round(x + y), size / 60), width: Math.max(1.5, size * 0.08), color, mover })
}

function shift(mark: Mark, dx: number, dy: number): Mark {
  return mark.kind === 'words' ? { ...mark, x: mark.x + dx, y: mark.y + dy } : { ...mark, line: mark.line.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
}

/** The highest and lowest spot a drawing uses, with everywhere its parts move to. Empty paper around it isn't worth the room. */
function reach(marks: Mark[], movers: Mover[], seconds: number, height: number): [number, number] {
  let [top, bottom] = [Infinity, -Infinity]
  const see = (y: number) => { top = Math.min(top, y); bottom = Math.max(bottom, y) }
  for (const mark of marks) {
    const line = mark.kind === 'words' ? [{ x: mark.x, y: mark.y - mark.size * 0.85 }, { x: mark.x + mark.width, y: mark.y + mark.size * 0.35 }] : mark.line
    if (mark.mover === null) line.forEach((p) => see(p.y))
    else for (let i = 0; i <= 12; i++) { const at = movers[mark.mover]!((seconds * i) / 12); line.forEach((p) => see(between(0, move(at, p).y, height))) }
  }
  return top < bottom ? [top - 4, bottom + 4] : [0, height]
}

/** Where a label can move to when its own spot is taken, in label heights. */
const NEARBY = [[0, 0], [0, -0.4], [0, 0.4], [0.4, 0], [-0.4, 0], [0, -0.8], [0, 0.8], [0.8, 0], [-0.8, 0], [0, -1.2], [0, 1.2], [1.6, 0], [-1.6, 0], [0, -1.7], [0, 1.7], [0, -2.2], [0, 2.2]] as const

/** How high and low a sketch goes, without writing its labels first. */
function reachOf(sketch: Sketch, place: Transform, height: number): [number, number] {
  const marks = sketch.items.map((item): Mark => item.kind === 'stroke'
    ? { kind: 'stroke', line: item.line.map((p) => move(place, p)), width: 1, color: 'black', mover: null }
    : { kind: 'words', text: '', ...move(place, item.at), size: item.size * place[0], width: 0, color: 'black', mover: null })
  return reach(marks, [], 0, height)
}

/** `others` is the same sketch at other places of a slider. There's room for all of them, so nothing jumps while it's dragged. */
function drawSketch(sketch: Sketch, scale: number, writer: Writer, others: Sketch[]): Drawing & { top: number } {
  const place: Transform = [scale, 0, 0, scale, -sketch.x * scale, -sketch.y * scale]
  const back = undo(place)
  const [width, height] = [sketch.width * scale, sketch.height * scale]
  const marks: Mark[] = []
  const taken: Area[] = []
  const lines = sketch.items.flatMap((item) => (item.kind === 'stroke' && item.mover === null ? evenly(item.line.map((p) => move(place, p)), 4) : []))

  /** How bad a spot for a label is. On another label is worst, then on a line, then far from where it should be. */
  const cost = (spot: Area, away: number) =>
    1000 * taken.filter((other) => overlap(spot, other)).length + 3 * lines.filter((p) => covers(spot, p)).length + away * (away > 0.8 ? 25 : 4)

  // Labels that can't move get their places first, so the others can stay clear of them.
  const labels = new Map(sketch.items.filter((item) => item.kind === 'label').sort((a, b) => Number(b.fixed) - Number(a.fixed)).map((label) => {
    let size = between(label.fixed ? 13 : 17, label.size * scale * 1.12, 34)
    let piece = writer.label(label.text, size)
    if (piece.width > width) { size = Math.max(12, (size * width) / piece.width); piece = writer.label(label.text, size) }
    const tall = piece.up + piece.down
    const starts = [label, ...(label.or ?? [])].map((spot): Area => {
      const at = move(place, spot.at)
      const left = at.x - (spot.anchor === 'middle' ? piece.width / 2 : spot.anchor === 'end' ? piece.width : 0)
      return { x: between(0, left, Math.max(0, width - piece.width)), y: at.y - piece.up, width: piece.width, height: tall }
    })
    let area = starts[0]!
    if (!label.fixed && label.mover === null) {
      let best = cost(area, 0)
      starts.forEach((start, i) => {
        for (const [x, y] of NEARBY) {
          const spot = { ...start, x: start.x + x * tall, y: start.y + y * tall }
          if (best === 0 || spot.x < 0 || spot.x + spot.width > width + 1) continue
          const now = cost(spot, Math.hypot(x, y)) + (i && 1 + i * 0.2)
          if (now < best) [area, best] = [spot, now]
        }
      })
    }
    taken.push({ ...area, x: area.x - 6, width: area.width + 12 })
    const marks = write(piece, area.x, area.y + piece.up, size, label.color, label.mover)
    return [label, marks.map((mark) => (mark.kind === 'words' ? { ...mark, halo: true } : mark))] as const
  }))

  sketch.items.forEach((item, i) => {
    if (item.kind === 'label') { marks.push(...labels.get(item)!); return }
    const line = item.line.map((p) => move(place, p))
    const { color, mover } = item
    const pen = item.width * between(0.9, scale, 1.6)
    if (item.fill) marks.push({ kind: 'fill', line, color: item.fill, mover })
    if (item.dashed) for (const dash of dashes(shake(line, i))) marks.push({ kind: 'stroke', line: dash, width: pen, color, mover })
    else marks.push({ kind: 'stroke', line: shake(line, i), width: pen, color, mover })
  })

  const movers = sketch.movers.map((at): Mover => (t) => combine(combine(place, at(t)), back))
  const spans = [reach(marks, movers, sketch.seconds, height), ...others.map((other) => reachOf(other, place, height))]
  const [top, bottom] = [Math.min(...spans.map(([a]) => a)), Math.max(...spans.map(([, b]) => b))]
  return { width, top, height: bottom, marks, seconds: sketch.seconds, moving: movers.map((at) => ({ at, inside: { x: 0, y: 0, width, height } })) }
}

/** Puts one drawing inside another. */
function add(to: Drawing, part: Drawing, dx: number, dy: number) {
  const first = to.moving.length
  to.marks.push(...part.marks.map((mark) => ({ ...shift(mark, dx, dy), mover: mark.mover === null ? null : mark.mover + first })))
  to.moving.push(...part.moving.map(({ at, inside }): Moving => ({
    at: (t) => combine(combine([1, 0, 0, 1, dx, dy], at(t)), [1, 0, 0, 1, -dx, -dy]),
    inside: { ...inside, x: inside.x + dx, y: inside.y + dy },
  })))
  to.seconds = Math.max(to.seconds, part.seconds)
  to.width = Math.max(to.width, dx + part.width)
  to.height = Math.max(to.height, dy + part.height)
}

const nothing = (): Drawing => ({ width: 0, height: 0, marks: [], moving: [], seconds: 0 })

/** A box with round corners, drawn in one go. */
function frame(width: number, height: number, color: Ink, seed = 11): Mark {
  const [r, w, h] = [13, width - 2, height - 2]
  const line = readPath(`M ${r + 2} 2 H ${w - r} Q ${w} 2 ${w} ${r + 2} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r + 2} Q 2 ${h} 2 ${h - r} V ${r + 2} Q 2 2 ${r + 6} 1`)[0]!
  return { kind: 'stroke', line: shake(line, seed, 1.1), width: 2.4, color, mover: null }
}

/** The land on a globe that's 100 wide. It's the one in the logo. */
const LAND = readPath('M 33 17 C 27 20 20 28 17 35 C 20 40 26 40 29 45 C 31 49 36 49 38 53 C 39 57 36 60 38 66 C 41 74 44 82 48 84 C 52 79 54 74 59 69 C 63 64 63 58 57 55 C 52 52 48 51 45 48 C 42 45 46 41 50 39 C 55 36 59 31 56 26 C 53 21 47 23 44 19 C 42 15 37 15 33 17 Z M 72 21 C 69 26 71 31 76 33 C 80 36 77 41 79 46 C 81 51 86 53 89 50 C 90 40 84 28 72 21 Z')

/** A little globe next to a title, to tell two worlds apart at a glance. The student's is red, and the real one is green. */
function globe(x: number, y: number, r: number, color: 'red' | 'green'): Mark[] {
  const land = LAND.map((line) => line.map((p) => ({ x: x + ((p.x - 50) * r) / 40, y: y + ((p.y - 50) * r) / 40 })))
  return [
    ...land.map((line): Mark => ({ kind: 'fill', line, color, mover: null, solid: true })),
    { kind: 'stroke', line: oval(x, y, r, r), color, width: 2.6, mover: null },
  ]
}

export function createDrawer(writer: Writer) {
  /** Writing on its own. `width` is how much room there is, and `letter` how big the teacher writes. */
  function words(kind: 'title' | 'write' | 'math' | 'question' | 'answer', text: string, color: Ink, width: number, letter: number): Drawing {
    const size = letter * { title: 1.45, write: 1, math: 1.15, question: 1.06, answer: 1.1 }[kind]
    const piece = kind === 'math' ? writer.formula(text, size, width) : writer.paragraph(text, size, Math.min(width, (kind === 'question' ? 34 : 25) * size))
    const marks = write(piece, 0, piece.up, size, color)
    let height = piece.up + piece.down
    if (kind === 'title') {
      const y = height + 3
      marks.push({ kind: 'stroke', line: shake([{ x: 0, y }, { x: Math.min(piece.width, 560), y: y - 2 }], 7, 1.4), width: 3, color, mover: null })
      height = y + 5
    }
    return { ...nothing(), width: piece.width, height, marks }
  }

  /** An answer to choose, in a box. */
  function choice(text: string, width: number, seed: number, letter: number): Drawing {
    const size = letter * 0.94
    const [side, over] = [size * 0.8, size * 0.5]
    const room = width - 2 * side
    const piece = /[\\^_=]/.test(text) && !/\$/.test(text) ? writer.formula(text, size, room) : writer.paragraph(text, size, room)
    const [w, h] = [Math.max(64, piece.width + 2 * side), Math.max(48, piece.up + piece.down + 2 * over)]
    const top = (h - piece.up - piece.down) / 2
    return { ...nothing(), width: w, height: h, marks: [frame(w, h, 'black', seed), ...write(piece, (w - piece.width) / 2, top + piece.up, size, 'black')] }
  }

  /**
   * A sketch with its title above it. `zero` is how far down the top of the sketch's own paper is, so two of them can be lined up.
   * `others` is the same sketch at other places of a slider.
   */
  function picture({ title, color, sketch: now }: Side, width: number, tallest: number, letter: number, others: Sketch[] = []): Drawing & { zero: number } {
    const all = nothing()
    const every = [now, ...others]
    const [x, y] = [Math.min(...every.map((s) => s.x)), Math.min(...every.map((s) => s.y))]
    const paper = { x, y, width: Math.max(...every.map((s) => s.x + s.width)) - x, height: Math.max(...every.map((s) => s.y + s.height)) - y }
    const sketch = { ...now, ...paper }
    const scale = Math.min(2, width / sketch.width, tallest / sketch.height)
    // Red and green are the two worlds: the student's, and the real one.
    const world = title && (color === 'red' || color === 'green') ? color : null
    const [r, side] = [letter * 0.52, world ? letter * 1.5 : 0]
    const name = writer.paragraph(title, letter, width - side)
    const up = Math.max(name.up, world ? r * 1.8 : 0)
    const used = name.parts.length ? up + name.down + 10 : 0
    add(all, { ...nothing(), width: side + name.width, height: used, marks: [...(world ? globe(r + 2, up - r * 0.62, r, world) : []), ...write(name, side, up, letter, color)] }, 0, 0)
    const drawn = drawSketch(sketch, scale, writer, others)
    add(all, drawn, 0, used - drawn.top)
    return { ...all, zero: used - drawn.top }
  }

  /** Where some of the words in a drawing are. */
  const find = ({ marks }: Drawing, wanted: string) => findWords(marks, wanted, writer.measure)

  return { words, choice, picture, find }
}

export type Drawer = ReturnType<typeof createDrawer>
