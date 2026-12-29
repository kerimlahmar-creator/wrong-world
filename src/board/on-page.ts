/** What the marker writes on the student's own page: ticks, circles, notes, and the right version of something wrong. */
import { t } from '../language/language.ts'
import { aloud } from '../teacher/aloud.ts'
import { write, type Area, type Drawing, type Mark } from './drawing.ts'
import { shake, type Ink } from './ink.ts'
import type { Line, Point } from './path.ts'
import { pointAlong, prepareAll, showAll, type Pen, type Step } from './pen.ts'
import type { Box, Of } from './script.ts'
import { lineAt } from '../teacher/several.ts'
import type { Work } from './work.ts'
import type { Piece, Writer } from './writing.ts'

const stroke = (line: Line, color: Ink, width: number): Mark => ({ kind: 'stroke', line, color, width, mover: null })
/** A red ring around something. A hand goes a little past where it started. `px` is how big one pixel of the screen is. */
export function ring({ x, y, width, height }: Area, px = 1): Mark {
  const [across, down] = [width / 2 + 9 * px + Math.min(width * 0.08, 6 * px), height / 2 + 7 * px + height * 0.12]
  // The longer the words, the squarer the ring. A long oval would run into the words on both sides.
  const bend = Math.max(0.7, Math.min(1, (height / width) * 2.2))
  const curve = (n: number) => Math.sign(n) * Math.abs(n) ** bend
  const line = Array.from({ length: 65 }, (_, i): Point => {
    const angle = (i / 60) * 2 * Math.PI - Math.PI / 3
    const past = i > 60 ? 1 : 0
    return { x: x + width / 2 + across * curve(Math.cos(angle)) + past * 4 * px, y: y + height / 2 + down * curve(Math.sin(angle)) - past * 3 * px }
  })
  return stroke(shake(line, 5, 2.5 * px), 'red', 3.6 * px)
}
export function createOnPage(work: Work, pen: Pen, writer: Writer) {
  /** The student's lines, as Claude read them. */
  let lines: Of<'read'>[] = []
  /** Where the marker already wrote something. */
  let taken: Area[] = []
  /** What has a red circle around it. */
  let circled: Box[] = []
  /** What's crossed out already, and what it says instead. */
  let fixed: { spot: Box; text: string }[] = []
  /** Everything the teacher wrote here, for people who can't see it. */
  let wrote: { spot: Box; text: string }[] = []
  /** True while something is put back that was drawn before. */
  let atOnce = false
  /** True while the student is still writing, so a line that isn't clear yet may just not be done. */
  let early = false

  /** Draws on the page. One screen pixel is `px` pixels of the photo. */
  function draw(y: number, marks: (px: number) => Mark[]) {
    const px = 1 / work.scale
    const drawing: Pick<Drawing, 'marks' | 'moving'> = { marks: marks(px), moving: [] }
    if (atOnce) return showAll(prepareAll(drawing, work.group(y), work.scale).steps)
    let steps: Step[] | null = null
    // The page may open up before the marker gets here, so it looks for the right spot at the last moment.
    pen.draw(() => { steps = prepareAll(drawing, work.group(y), work.scale).steps; pen.next(...steps) })
  }

  /** Math gets fractions and small raised numbers. In a program, a "_" is just a "_". */
  const isMath = (text: string) => !work.isProgram && /[\\^_=]/.test(text) && !/\$/.test(text)
  const middle = (box: Box) => box.y + box.height / 2
  const lineOf = (box: Box) => lines.find((line) => line.box && Math.abs(middle(line.box) - middle(box)) < line.box.height * 0.7)?.box ?? box

  /** Room for something to the right of a line. Null when the board ends first. */
  const beside = (box: Box, width: number, height: number, px: number) =>
    after(Math.max(box.x + box.width, lineOf(box).x + lineOf(box).width) + 44 * px, middle(box) - height / 2, width, height, px)
  const isEmpty = (spot: Area) => work.isFree(spot) && clear(spot)
  /** The first spot from x to the right that has nothing on it. */
  function after(x: number, y: number, width: number, height: number, px: number): Point | null {
    for (let i = 0; i < 30 && !(work.isFree({ x: x - 8 * px, y, width: width + 8 * px, height }) && clear({ x, y, width, height })); i++) x += 24 * px
    return x + width < work.right ? { x, y } : null
  }
  const clear = (spot: Area) => !taken.some((t) => t.x < spot.x + spot.width && spot.x < t.x + t.width && t.y < spot.y + spot.height && spot.y < t.y + t.height)

  function put(piece: Piece, { x, y }: Point, size: number, color: Ink): Mark[] {
    taken.push({ x, y, width: piece.width, height: piece.up + piece.down })
    return write(piece, x, y + piece.up, size, color)
  }

  /** How a line was read, small and gray next to it. If that's wrong, so is everything that comes after. */
  function quote(text: string, box: Box) {
    if (text.length > 60) return
    const px = 1 / work.scale
    const size = 18 * px
    const label = writer.label(t('I read:'), size)
    const copy = isMath(text) ? writer.formula(text, size, 360 * px) : writer.label(text, size)
    const [up, gap] = [Math.max(label.up, copy.up), 8 * px]
    const at = beside(box, label.width + gap + copy.width, up + copy.down, px)
    if (!at) return
    draw(middle(box), () => [
      ...put(label, { x: at.x, y: at.y + up - label.up }, size, 'gray'),
      ...put(copy, { x: at.x + label.width + gap, y: at.y + up - copy.up }, size, 'gray'),
    ])
  }

  const page = {
    isMath,
    /** True when the lines come from a real photo, so they could have been misread. */
    quotes: false,
    get lines() { return lines },
    /** Which line the lesson is about: the one with the first red ring, or else the first that's wrong or can't be read. */
    get about(): number {
      const ringed = circled[0] ? lineAt(circled[0], lines) : -1
      if (lines[ringed]?.is === 'wrong') return ringed
      const wrong = lines.findIndex(({ is }) => is === 'wrong')
      return wrong >= 0 ? wrong : lines.findIndex(({ is }) => is === 'unsure')
    },
    /** What has the red ring around it in that line. */
    get ringed(): Box | null { return circled.find((box) => lineAt(box, lines) === page.about) ?? null },
    forget() { lines = []; taken = []; circled = []; fixed = []; wrote = [] },
    /** What the teacher wrote next to a line. */
    wroteAt: (line: Box) => wrote.filter(({ spot }) => Math.abs(middle(spot) - middle(line)) < line.height * 0.7).map(({ text }) => aloud(isMath(text) ? `$${text}$` : text)),

    /** A tick next to a line that's right, and a question mark where Claude isn't sure what it says. */
    read(line: Of<'read'>) {
      const box = line.box && work.snap(line.box)
      lines.push({ ...line, box })
      if (box && line.is === 'wrong' && page.quotes) quote(line.text, box)
      if (!box || (line.is !== 'right' && (line.is !== 'unsure' || early))) return
      draw(middle(box), (px) => {
        const size = Math.max(16 * px, Math.min(28 * px, box.height * 0.7))
        const [end, y] = [Math.min(work.right - size * 1.15, box.x + box.width + size * 0.4), middle(box) - size / 2]
        // In an essay, the next sentence starts right there. Then the tick goes to the end of the row.
        const x = isEmpty({ x: end, y, width: size, height: size }) ? end : after(end, y, size, size, px)?.x ?? end
        taken.push({ x, y, width: size, height: size })
        if (line.is === 'unsure') return [{ kind: 'words', text: '?', x, y: y + size, size: size * 1.35, width: size * 0.6, color: 'orange', mover: null }]
        return [stroke(shake([{ x, y: y + size * 0.55 }, { x: x + size * 0.32, y: y + size }, { x: x + size, y: y + size * 0.08 }], box.y, px), 'green', 3.6 * px)]
      })
    },

    circle(box: Box) {
      const spot = work.snap(box)
      circled.push(spot)
      draw(middle(spot), (px) => [ring(spot, px)])
    },

    /** Ticks, and a ring around a mistake, while the student is still writing. What was there already isn't drawn again. */
    glance({ lines: next, marks }: { lines: Of<'read'>[]; marks: Box[] }) {
      const before = lines
      const ringed = circled.map((box) => lines[lineAt(box, lines)]?.text)
      page.forget()
      work.clean()
      early = true
      for (const line of next) {
        atOnce = before.some(({ text, is }) => text === line.text && is === line.is)
        page.read(line)
      }
      for (const mark of marks) {
        atOnce = ringed.includes(next[lineAt(mark, next)]?.text)
        page.circle(mark)
      }
      atOnce = early = false
    },

    /** Words next to a line, with the spot they're about underlined in the same color. False when there's no room. */
    note({ box, text, color }: Of<'note' | 'fix'>): boolean {
      const spot = work.snap(box)
      const px = 1 / work.scale
      const size = 22 * px
      const room = work.right - (lineOf(spot).x + lineOf(spot).width) - 60 * px
      if (room < 120 * px) return false
      const piece = writer.paragraph(text, size, Math.min(room, 330 * px))
      const at = beside(spot, piece.width, piece.up + piece.down, px)
      if (!at) return false
      wrote.push({ spot, text })
      const under = spot.y + spot.height + 4 * px
      draw(middle(spot), () => [
        stroke(shake([{ x: spot.x, y: under }, { x: spot.x + spot.width, y: under - px }], 3, px), color, 3 * px),
        ...put(piece, at, size, color),
      ])
      return true
    },

    /** Crosses something out and writes the right version close to it. False when there's no room for that. */
    fix({ box, text, color }: Of<'note' | 'fix'>): boolean {
      const spot = work.snap(box)
      const px = 1 / work.scale
      const most = work.right - spot.x
      const inSize = (size: number) => isMath(text) ? writer.formula(text, size, most) : writer.paragraph(text, size, Math.min(most, 420 * px))
      const meets = (it: Box) => it.x < spot.x + spot.width && spot.x < it.x + it.width && Math.abs(middle(it) - middle(spot)) < it.height * 0.6
      const before = fixed.filter((it) => meets(it.spot))
      if (before.some((it) => it.text === text)) return true
      fixed.push({ spot, text })
      wrote.push({ spot, text })
      const ring = circled.some(meets) ? 8 * px + spot.height * 0.12 : 4 * px
      /** Right above or below a word, as big as there's room for. */
      function near(size: number) {
        const piece = inSize(size)
        const [w, h] = [piece.width, piece.up + piece.down]
        const x = Math.max(work.left, Math.min(work.right - w, spot.x + spot.width / 2 - w / 2))
        // Where the page opened up, the lesson starts.
        const floor = work.isOpen && middle(spot) < work.gap ? work.gap + 8 * px : Infinity
        // Letters don't fill their line up to the top, so they can come a little closer than that. A fraction does, twice over.
        const slack = 0.19 * size
        const at = [spot.y - h - ring, spot.y + spot.height + ring].map((y) => ({ x, y })).find(({ y }) => {
          const ink = { x, y: y + slack, width: w, height: h - 2 * slack }
          return y > 0 && y + h < floor && work.isFree(ink) && clear(ink)
        })
        return at && w < Math.max(260 * px, spot.width * 1.5) ? { piece, at, size } : null
      }
      function next(size: number) {
        const piece = inSize(size)
        const at = beside(spot, piece.width, piece.up + piece.down, px)
        return at && { piece, at, size }
      }
      const found = before.length ? next(28 * px) : near(32 * px) ?? near(28 * px) ?? next(28 * px) ?? near(25 * px) ?? near(22 * px)
      draw(middle(spot), () => [
        ...(before.length ? [] : [stroke(shake([{ x: spot.x - 3 * px, y: spot.y + spot.height * 0.64 }, { x: spot.x + spot.width + 3 * px, y: spot.y + spot.height * 0.42 }], 9, 1.4 * px), 'red', 3.4 * px)]),
        ...(found ? put(found.piece, found.at, found.size, color) : []),
      ])
      return Boolean(found)
    },

    /** The marker taps along under a spot, without writing. */
    point(box: Box) {
      const spot = work.snap(box)
      const y = spot.y + spot.height + 5 / work.scale
      const [a, b] = [{ x: spot.x, y }, { x: spot.x + spot.width, y }]
      pen.draw(() => pen.next(pointAlong([a, b, a, b], work.marksAt(middle(spot)), 1.1)))
    },
  }
  return page
}

export type OnPage = ReturnType<typeof createOnPage>
