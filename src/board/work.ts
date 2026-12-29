/**
 * The student's own writing, standing on the board without its paper.
 * It opens up between two lines, so the lesson can go in there.
 *
 * Everything here is measured in pixels of the photo, because that's how Claude says where things are.
 */
import type { Lifted } from '../page/lift.ts'
import type { Photo } from '../page/photo.ts'
import { isProgram } from '../page/typed.ts'
import type { Area } from './drawing.ts'
import type { Point } from './path.ts'
import { make } from './pen.ts'
import { calm, narrow } from './screen.ts'
import type { Box } from './script.ts'

/** The part of the writing above the lesson, or the part below it. */
type Part = { box: HTMLElement; paper: HTMLCanvasElement; ink: HTMLCanvasElement; marks: SVGSVGElement; top: number; bottom: number }

/** How tall a letter should be next to the teacher's, and how small it may get, in pixels, to fit the whole page in view. */
const LETTER = { wide: 0.9, narrow: 0.85, least: 14 }
/** With less ink than this on a line, its writing got lost with the paper. */
const ENOUGH = 0.35

const center = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const around = (boxes: Box[]): Box | null => {
  if (!boxes.length) return null
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
}

/** Every letter and line on the page, as boxes. */
const boxesOf = ({ bits }: Lifted): Box[] => bits.map((b) => ({ x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top }))
const letterHeight = (boxes: Box[], page: number) => {
  const heights = boxes.map((b) => b.height).filter((h) => h > 5 && h < page * 0.1).sort((a, b) => a - b)
  return heights[heights.length >> 1] ?? 30
}

/** Lines of writing, from top to bottom, found by the empty space between them. */
function linesIn(boxes: Box[], letter: number): Box[] {
  const rows: Box[][] = []
  let bottom = -Infinity
  for (const box of boxes.filter((b) => b.height < letter * 4 && b.height > 4).sort((a, b) => center(a).y - center(b).y)) {
    if (center(box).y > bottom) rows.push([])
    rows.at(-1)!.push(box)
    bottom = Math.max(bottom, center(box).y + letter * 0.55)
  }
  // Small things that hang over the next line, such as a row of little twos, belong to it.
  const lines: Box[] = []
  for (const row of rows.map((boxes) => around(boxes)!)) {
    const last = lines.at(-1)
    if (last && last.y + last.height > row.y && Math.min(last.height, row.height) < letter * 1.2) lines[lines.length - 1] = around([last, row])!
    else lines.push(row)
  }
  return lines.filter((row) => row.width > letter)
}

const near = (a: Box, b: Box, far: number) => a.x < b.x + b.width + far && b.x < a.x + a.width + far && a.y < b.y + b.height + far && b.y < a.y + a.height + far

/** Sketches, tables and graphs, each with everything tall that's close to it. A line down the whole page is only a border. */
export function drawingsIn(boxes: Box[], letter: number, page: number): Box[] {
  const found: Box[] = []
  for (let next of boxes.filter((b) => b.height > letter * 1.8 && (b.height < page * 0.75 || b.width > letter * 3))) {
    for (let i: number; (i = found.findIndex((it) => near(it, next, letter * 0.5))) >= 0;) next = around([next, ...found.splice(i, 1)])!
    found.push(next)
  }
  return found.filter((it) => it.width > letter * 2)
}

/** The first lines of `below` that are in the same box, table or graph as a line above them. Opening the page there would tear it apart. */
export function sameDrawing(above: Box[], below: Box[], boxes: Box[], letter: number): Box[] {
  const drawings = boxes.filter((b) => b.height > letter * 1.8 && b.width > letter * 3)
  const isIn = (it: Box) => (line: Box) => near(it, line, 0) && center(line).y > it.y && center(line).y < it.y + it.height
  const last = below.findLastIndex((line) => drawings.some((it) => isIn(it)(line) && above.some(isIn(it))))
  return below.slice(0, last + 1)
}

/** `teacher` is how big the teacher writes. */
export function createWork(above: HTMLElement, below: HTMLElement, teacher: () => number) {
  const part = (box: HTMLElement): Part => {
    const paper = Object.assign(document.createElement('canvas'), { className: 'paper' })
    const ink = Object.assign(document.createElement('canvas'), { className: 'ink' })
    const marks = make('svg', { class: 'marks', 'aria-hidden': 'true' })
    box.append(paper, ink, marks)
    return { box, paper, ink, marks, top: 0, bottom: 0 }
  }
  const [upper, lower] = [part(above), part(below)]
  let photo: Photo | null = null
  let boxes: Box[] = []
  /** The part of the photo that has writing on it. */
  let area: Area = { x: 0, y: 0, width: 1, height: 1 }
  let scale = 1
  let cut: number | null = null
  /** Lines that stay above the lesson, and lines that go below it. */
  let sides: { above: Box[]; below: Box[] } = { above: [], below: [] }
  let withPaper = false
  /** The lines that Claude read. `lost` if there's hardly any ink where it saw one, and `matters` if the lesson is about it. */
  let found: { lost: boolean; matters: boolean }[] = []

  /** How wide the board is, without the empty space along its sides. */
  function boardWidth() {
    const board = above.parentElement!
    const { paddingLeft, paddingRight } = getComputedStyle(board)
    return board.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
  }

  /** How much bigger or smaller the page is on the board, so its letters are about as big as the teacher's. */
  function fit() {
    if (!photo) return
    const letter = letterHeight(boxes, photo.height)
    // Next to the page, there has to be room for notes, or at least for a tick.
    const [share, room] = narrow() ? [LETTER.narrow, boardWidth() - 30] : [LETTER.wide, boardWidth() * 0.6]
    const best = Math.min(2, (share * teacher()) / letter, room / area.width)
    const view = (above.parentElement!.clientHeight - 56) / area.height
    scale = Math.min(best, Math.max(view, Math.min(best, LETTER.least / letter)))
  }

  /** Cuts the photo off close to the writing and where the page opened up, so nothing from the desk shows. */
  function trim() {
    if (!photo) return
    const { width, height } = photo
    const more = withPaper ? 16 / scale : Infinity // all of it can be seen while the paper falls
    const cutOff = (part: number) => `${Math.max(0, part) * 100}%`
    const [left, right, top, bottom] = [area.x - more, area.x + area.width + more, area.y - more, area.y + area.height + more]
    for (const it of [upper, lower]) {
      const [from, to] = it === upper ? [top, Math.min(bottom, cut ?? height)] : [cut ?? height, bottom]
      it.paper.style.clipPath = `inset(${cutOff(from / height)} ${cutOff(1 - right / width)} ${cutOff(1 - to / height)} ${cutOff(left / width)})`
      it.box.classList.toggle('with-paper', withPaper)
    }
  }

  function place({ box, paper, ink, marks, top, bottom }: Part) {
    if (!photo) return
    const height = Math.max(0, bottom - top)
    box.style.width = `${area.width * scale}px`
    box.style.height = `${height * scale}px`
    for (const canvas of [paper, ink]) Object.assign(canvas.style, { width: `${photo.width * scale}px`, left: `${-area.x * scale}px`, top: `${-top * scale}px` })
    marks.setAttribute('viewBox', `${area.x} ${top} ${area.width} ${Math.max(1, height)}`)
  }

  /** Gives each part its own letters. A letter is never cut in two: it goes where its middle is. */
  function share() {
    if (!photo) return
    const { pixels, owner, width, height } = photo.lifted
    const lineAt = cut ?? Infinity
    // A line that goes uphill would be cut in two, so a letter stays with its own line.
    const holds = (box: Box) => { const { x, y } = center(box); return (line: Box) => x > line.x - 4 && x < line.x + line.width + 4 && y > line.y && y < line.y + line.height }
    // There can be something next to the student's work, such as a printed question. Its lines stay in one piece too.
    const work = around([...sides.above, ...sides.below])
    const isBeside = ({ x, width }: Box) => work !== null && (x + width < work.x || x > work.x + work.width)
    const letter = letterHeight(boxes, height)
    const beside = linesIn(boxes.filter(isBeside), letter)
    const drawings = drawingsIn(boxes, letter, area.height)
    const isLower = boxes.map((box) => {
      const [up, down] = [sides.above.some(holds(box)), sides.below.some(holds(box))]
      if (cut !== null && up !== down) return down
      // The words in a sketch move along with it.
      const drawing = drawings.find((it) => near(it, { ...center(box), width: 0, height: 0 }, letter))
      const line = isBeside(box) ? beside.find((line) => center(box).y >= line.y && center(box).y <= line.y + line.height) : null
      return center(drawing ?? line ?? box).y > lineAt
    })
    const end = area.y + area.height
    upper.top = area.y
    upper.bottom = cut === null ? end : Math.max(cut, ...boxes.filter((_, i) => !isLower[i]).map((b) => b.y + b.height))
    lower.top = cut === null ? end : Math.min(cut, ...boxes.filter((_, i) => isLower[i]).map((b) => b.y))
    lower.bottom = end
    for (const it of [upper, lower]) {
      const mine = new Uint8ClampedArray(pixels)
      if (cut !== null) for (let i = 0; i < owner.length; i++) if (owner[i] && isLower[owner[i]! - 1] !== (it === lower)) mine[4 * i + 3] = 0
      ;[it.ink.width, it.ink.height] = [width, height]
      if (it === upper || cut !== null) it.ink.getContext('2d')!.putImageData(new ImageData(mine, width, height), 0, 0)
      ;[it.paper.width, it.paper.height] = [width, height]
      it.paper.getContext('2d')!.drawImage(photo.canvas, 0, 0)
      place(it)
    }
    trim()
    // What was already written on the page moves along with its line.
    for (const mark of [...upper.marks.children, ...lower.marks.children]) (Number((mark as SVGElement).dataset.y) > lineAt ? lower : upper).marks.append(mark)
  }

  /** How much of a line's width has ink on it that's easy to see. */
  function inkOn(line: Box): number {
    const { pixels, width, height } = photo!.lifted
    let columns = 0
    for (let x = Math.max(0, Math.round(line.x)); x < Math.min(width, line.x + line.width); x++) {
      for (let y = Math.max(0, Math.round(line.y)); y < Math.min(height, line.y + line.height); y++) {
        if (pixels[4 * (y * width + x) + 3]! > 128) { columns++; break }
      }
    }
    return columns / line.width
  }

  const partAt = (y: number) => (cut !== null && y > cut ? lower : upper)

  const work = {
    /** Puts a page on the board. `fall` lets the paper drop, so only the writing stays. */
    show(next: Photo, how: 'fall' | 'swap' = 'swap') {
      const before = photo && how === 'swap' ? area : null
      photo = next
      found = []
      boxes = boxesOf(next.lifted)
      const letter = letterHeight(boxes, next.height)
      const writing = around(boxes.filter((b) => Math.max(b.width, b.height) > letter * 0.4))
      withPaper = boxes.length < 3 // nothing to read without the paper
      const whole = { x: 0, y: 0, width: next.width, height: next.height }
      const now = writing && !withPaper ? { x: writing.x - 6, y: writing.y - 6, width: writing.width + 12, height: writing.height + 12 } : whole
      // A live page stays where it is while the student writes the next line.
      const same = before && Math.abs(now.x - before.x) < before.width * 0.12 && Math.abs(now.y - before.y) < before.height * 0.12 && now.width < before.width * 1.15 && now.width > before.width * 0.6
      area = same ? { ...before, height: Math.max(before.height, now.y + now.height - before.y) } : now
      cut = null
      work.clean()
      if (!same) fit()
      share()
      if (how === 'fall' && !withPaper && !calm()) {
        upper.paper.animate([{ opacity: 1 }, { opacity: 1, offset: 0.3, transform: 'none' }, { opacity: 0, transform: 'translateY(70px) rotate(2deg)' }], { duration: 1300, easing: 'ease-in' })
      }
      if (how === 'swap' && !calm()) upper.ink.animate([{ opacity: 0.35 }, { opacity: 1 }], 350)
    },

    /** The same page with some more writing on it. The lesson stays where it is, and so does everything it's about. */
    renew(next: Photo) {
      photo = next
      boxes = boxesOf(next.lifted)
      const writing = around(boxes)
      if (writing && !withPaper) area = { ...area, width: Math.max(area.width, writing.x + writing.width + 6 - area.x), height: Math.max(area.height, writing.y + writing.height + 6 - area.y) }
      share()
    },

    /** Takes the page off the board. */
    clear() {
      photo = null
      boxes = []
      cut = null
      for (const { box, marks } of [upper, lower]) { box.style.height = '0'; marks.replaceChildren(); box.classList.remove('with-paper') }
      for (const { ink, paper } of [upper, lower]) ink.width = paper.width = 0
    },

    get empty() { return photo === null },
    /** True when a program was typed. */
    get isProgram() { return isProgram(photo?.typed ?? '') },
    get scale() { return scale },
    get isOpen() { return cut !== null },
    /** How tall a letter is. */
    get letter() { return letterHeight(boxes, photo?.height ?? 1) },
    /** Where the page starts, and where it opened up. */
    get top() { return area.y },
    get gap() { return lower.top },

    /** Makes room right below the last line of `above`, and above the first one of `below`. Lines go from top to bottom. */
    open(above: Box[], below: Box[]) {
      if (!photo || cut !== null) return
      const more = sameDrawing(above, below, boxes, work.letter)
      sides = { above: [...above, ...more], below: below.slice(more.length) }
      const [after, before] = [sides.above.at(-1)!, sides.below[0]]
      const [from, to] = [after.y + after.height * 0.6, before ? before.y + before.height * 0.4 : after.y + after.height * 1.8]
      const { owner, width, height } = photo.lifted
      // The row with the least ink on it is the one between the lines.
      let [best, least] = [Math.min(height, after.y + after.height), Infinity]
      for (let y = Math.max(0, Math.round(from)); y < Math.min(height, to); y++) {
        let ink = 0
        for (let x = 0; x < width; x++) if (owner[y * width + x]) ink++
        const cost = ink + Math.abs(y - (after.y + after.height + (before?.y ?? after.y + after.height)) / 2) * 0.02
        if (cost < least) [best, least] = [y, cost]
      }
      cut = best
      share()
    },
    /** Takes off everything the marker wrote on the page. */
    clean() { for (const { marks } of [upper, lower]) marks.replaceChildren() },
    /** Closes the page again, and cleans it. */
    close() {
      cut = null
      work.clean()
      share()
    },

    /** The ink a box from Claude is about. Claude is often a few pixels off, so the ink decides. */
    snap(box: Box): Box {
      if (box.width > box.height * 2.5 && inkOn(box) < ENOUGH) return box
      const edge = Math.min(14, box.height * 0.2)
      const inside = boxes.filter((b) => {
        const { x, y } = center(b)
        return x > box.x - edge && x < box.x + box.width + edge && y > box.y - edge && y < box.y + box.height + edge && b.width < box.width * 1.6 + 20 && b.height < box.height * 1.8 + 20
      })
      return around(inside) ?? box
    },
    /** Claude read a line here. */
    found(line: Box, matters: boolean) { found.push({ lost: inkOn(line) < ENOUGH, matters }) },
    /** When the line with the mistake was too pale to lift off the paper, or most lines were, the paper comes back. */
    trustInk(lines: Box[]) {
      const lost = found.filter((line) => line.lost)
      if (!photo || withPaper || !(lost.some((line) => line.matters) || lost.length * 2 > found.length)) return
      withPaper = true
      const all = around([area, ...lines])!
      const [x, y] = [Math.max(0, all.x - 10), Math.max(0, all.y - 10)]
      area = { x, y, width: Math.min(photo.width, all.x + all.width + 10) - x, height: Math.min(photo.height, all.y + all.height + 10) - y }
      fit()
      share()
    },
    /** True when nothing is written in this spot. */
    isFree: (spot: Box) => !boxes.some((b) => b.x < spot.x + spot.width && spot.x < b.x + b.width && b.y < spot.y + spot.height && spot.y < b.y + b.height),

    /** What the marker draws on at this height. */
    marksAt: (y: number) => partAt(y).marks,
    /** Something written at this height. It moves along when the page opens up. */
    group(y: number): SVGGElement {
      const group = make('g', {}, partAt(y).marks)
      group.dataset.y = String(y)
      return group
    },
    /** Where the board starts and ends, in pixels of the photo. */
    get left() { return area.x },
    get right() { return area.x + boardWidth() / scale },
    /** Where a spot on the page is on the board, in screen pixels from the top left corner of its part. */
    onBoard(box: Box) {
      const it = partAt(center(box).y)
      return { part: it.box, x: (box.x - area.x) * scale, y: (box.y - it.top) * scale, width: box.width * scale, height: box.height * scale }
    },

    /** The other way around: from a spot on one part of the page to the photo. */
    toPhoto(box: Element, x: number, y: number) {
      return { x: area.x + x / scale, y: (box === below ? lower : upper).top + y / scale }
    },

    /** The lines on the page, from top to bottom. */
    rows: () => linesIn(boxes, letterHeight(boxes, photo?.height ?? 1)),

    /** The student's page with its paper, for when the writing alone is hard to read. */
    get paper() { return withPaper },
    set paper(on: boolean) { withPaper = on; trim() },

    resize() { fit(); share() },
    /** Paints one line of the student's writing on another canvas, `size` times as big. */
    paint(ctx: CanvasRenderingContext2D, { x, y, width, height }: Box, at: Point, size: number) {
      for (const { ink, paper } of withPaper ? [upper] : [upper, lower]) {
        const from = withPaper ? paper : ink
        if (from.width) ctx.drawImage(from, x - 4, y - 4, width + 8, height + 8, at.x - 4 * size, at.y - 4 * size, (width + 8) * size, (height + 8) * size)
      }
    },
    /** Paints the page and what's on it, for a picture of the whole board. */
    parts: () => [upper, lower].filter(({ ink }) => ink.width > 0),
  }
  return work
}

export type Work = ReturnType<typeof createWork>
