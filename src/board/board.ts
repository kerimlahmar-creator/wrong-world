/** The whiteboard: the student's page, the lesson that grows inside it, and the marker that draws both. */
import { t } from '../language/language.ts'
import { createDrawer, write } from './drawing.ts'
import { createMotion } from './motion.ts'
import { createOnPage } from './on-page.ts'
import { createPen, pointAlong, prepareAll, rest, sheet, showAll, type Step } from './pen.ts'
import { createQuestion, type Question } from './question.ts'
import { calm, narrow } from './screen.ts'
import { readPicture, type Block, type Box, type Of } from './script.ts'
import type { Sketch } from './sketch.ts'
import { createSlider, type Magnet } from './slider.ts'
import { uses, type Values } from './values.ts'
import { createWork } from './work.ts'
import { createWriter, type Measure } from './writing.ts'

type Parts = { surface: HTMLElement; above: HTMLElement; lesson: HTMLElement; below: HTMLElement; marker: HTMLElement }
type Placed = Of<'title' | 'write' | 'math' | 'picture' | 'ask'>
/** Two things next to each other: two worlds, or a picture and the words about it. A `whole` row holds only one, as wide as the board. */
type Row = { box: HTMLElement; cells: HTMLElement[]; last: 'title' | 'picture' | 'words'; whole: boolean }
type Entry = { block: Placed; row: Row; box: HTMLElement; question?: Question; motion?: ReturnType<typeof createMotion>; zero?: number; others?: Sketch[] }

/** The font the board is written in, measured by the browser. */
export function measureIn(font: string): Measure {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = `100px ${font}`
  ctx.textRendering = 'geometricPrecision' // or it skips the way letters join, and measures too short
  return (text, size) => (ctx.measureText(text).width * size) / 100
}

export function createBoard({ surface, above, lesson, below, marker }: Parts, measure: Measure) {
  const writer = createWriter(measure)
  const drawer = createDrawer(writer)
  const pen = createPen(marker, surface)
  const work = createWork(above, below, () => letter)
  const page = createOnPage(work, pen, writer)

  const rows: Row[] = []
  const shown: Entry[] = []
  const magnets: Magnet[] = []
  const values: Values = {}
  let width = 0
  /** How big the teacher writes. On a big screen that's bigger, so people can read it from the back of a room. */
  let letter = 24
  let following = true
  /** What the marker drew last between the student's lines. It stays in view when the board gets lower. */
  let latest: { box: HTMLElement; end: boolean } | null = null
  let reading = false
  /** Hears where the student let go of a magnet. */
  let onRest: (name: string, value: number) => void = () => {}

  /* ---------- Where things go ---------- */

  /** The question next to the last picture, when there's nothing else there. */
  function besidePicture(): Entry[] {
    const row = rows.at(-1)
    if (row?.last !== 'words' || row.cells.length !== 2) return []
    const inside = shown.filter(({ box }) => box.parentElement === row.cells[1])
    return inside.every(({ question }) => question) ? inside : []
  }

  /** Wipes off a question that's been answered. So the second world goes right next to the first, and they're easy to compare. */
  function eraseQuestion() {
    const done = besidePicture()
    if (!done.length) return
    const row = rows.at(-1)!
    const cell = row.cells.pop()!
    row.last = 'picture'
    for (const entry of done) shown.splice(shown.indexOf(entry), 1)
    if (calm()) return cell.remove()
    Object.assign(cell.style, { position: 'absolute', left: `${cell.offsetLeft}px`, top: `${cell.offsetTop}px`, width: `${cell.offsetWidth}px` })
    cell.animate([{ clipPath: 'inset(-10px)' }, { clipPath: 'inset(-10px -10px -10px 100%)' }], { duration: 380, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => cell.remove()
  }

  /** Words go under other words. A picture goes beside the last one, and what's about both goes under both. */
  function cellFor(kind: Row['last']): [Row, HTMLElement] {
    if (kind === 'picture') eraseQuestion()
    let row = rows.at(-1)
    if (row && kind === 'words' && row.last === 'words') return [row, row.cells.at(-1)!]
    if (!row || kind === 'title' || row.whole || row.cells.length === 2) {
      const whole = kind === 'title' || (kind === 'words' && row?.cells.length === 2)
      row = { box: Object.assign(document.createElement('div'), { className: `row${whole ? ' whole' : ''}` }), cells: [], last: kind, whole }
      rows.push(row)
      lesson.append(row.box)
    }
    const cell = Object.assign(document.createElement('div'), { className: 'cell' })
    if (row.cells.length) row.cells.at(-1)!.after(cell)
    else row.box.prepend(cell)
    row.cells.push(cell)
    row.last = kind
    return [row, cell]
  }

  /** Lets the lines below the lesson slide out of its way. */
  function glide(change: () => void, from = below.offsetTop) {
    change()
    const way = from - below.offsetTop
    if (way && !calm()) below.animate([{ transform: `translateY(${way}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.7,.3,1)' })
  }

  /** Scrolls down with the marker, unless the student scrolled somewhere else. When it's all too tall for a phone, `end` keeps the last part in view. */
  function follow(box: HTMLElement, end: boolean) {
    latest = { box, end }
    if (!following) return
    const [home, here] = [surface.getBoundingClientRect(), box.getBoundingClientRect()]
    const down = here.bottom + 20 - home.bottom
    const up = here.top - 16 - home.top
    const way = down > 0 ? (end ? down : Math.min(down, up)) : Math.min(0, end ? Math.max(down, up) : up)
    if (way) surface.scrollBy({ top: way, behavior: calm() ? 'auto' : 'smooth' })
  }

  /** How far the board has to scroll to show a spot on the student's page. Zero when it's in view already. */
  function wayTo(box: Box): number {
    const { part, y, height } = work.onBoard(box)
    const [spot, now, view] = [part.offsetTop + y, surface.scrollTop, surface.clientHeight]
    // The right version of something goes right above it, so there has to be room for that too.
    if (spot - 60 >= now && spot + height + 30 <= now + view) return 0
    // Above the lesson, it stays close to the top. Then the student sees the lesson and their line at the same time.
    const over = spot < lesson.offsetTop && !lesson.matches(':empty') ? 4 * letter : view / 3
    return Math.max(0, Math.min(surface.scrollHeight - view, spot - over)) - now
  }

  /** Goes back to the student's page, so nothing gets written there out of sight. */
  function goTo(box: Box) {
    pen.draw(() => {
      latest = null
      work.onBoard(box).part.classList.add('in-use')
      const way = following ? wayTo(box) : 0
      if (!way) return
      surface.scrollBy({ top: way, behavior: calm() ? 'auto' : 'smooth' })
      pen.next(rest(Math.sqrt(Math.abs(way)) / 60)) // about as long as the browser takes
    })
  }

  /** Opens the student's page right below the line the lesson is about. */
  function makeRoom() {
    if (work.empty || work.isOpen) return
    const about = page.lines[page.about]?.box
    if (!about) return
    const others = page.lines.flatMap(({ box }) => (box && box !== about ? [box] : [])).sort((a, b) => a.y - b.y)
    // A line in the next column, at the same height, stays up there too.
    const isAbove = (box: Box) => box.y + box.height / 2 <= about.y + about.height
    const { part, y } = work.onBoard(about)
    work.open([...others.filter(isAbove), about], others.filter((box) => !isAbove(box)))
    const lower = part.offsetTop + (work.gap - work.top) * work.scale
    glide(() => {}, lower)
    labelLines()
    if (following) surface.scrollTo({ top: Math.max(0, part.offsetTop + y - 4 * letter), behavior: calm() ? 'auto' : 'smooth' })
  }

  /* ---------- Drawing ---------- */

  /** Fills a block's box. Hands back what the marker needs to draw it. */
  function build(entry: Entry): Step[] {
    const { block, box, row } = entry
    const room = box.parentElement!.clientWidth
    if (entry.question) return entry.question.build(room, letter)
    if (block.kind === 'ask') return []
    if (block.kind !== 'picture') {
      const drawing = drawer.words(block.kind, block.text, block.color, room, letter)
      const svg = sheet(drawing)
      box.replaceChildren(svg)
      return prepareAll(drawing, svg).steps
    }
    // On a low screen, pictures are smaller, so the student's line stays in view above them and the question below them.
    const high = surface.clientHeight
    const tallest = narrow() ? Math.max(190, high * 0.45) : Math.max(150, Math.min(460, high * 0.45, high - 265))
    // "Play again" goes beside a picture, but not when that would make the picture small.
    const widest = Math.max(Math.min(room, 420), room - 130)
    const drawing = drawer.picture(readPicture(block.tag, values), widest, tallest, letter, entry.others ??= elsewhere(block))
    const svg = sheet(drawing)
    const { steps, groups } = prepareAll(drawing, svg)
    entry.motion?.stop()
    entry.motion = groups.length ? createMotion(groups, drawing.seconds) : undefined
    entry.zero = drawing.zero
    box.replaceChildren(svg, ...[...box.children].filter((child) => child.matches('.again, .mine')))
    // Pictures next to each other are lined up, so they're easy to compare.
    const beside = shown.filter((other) => other.row === row && other.zero !== undefined)
    const lowest = Math.max(...beside.map((other) => other.zero!))
    beside.forEach((other) => { other.box.style.paddingTop = narrow() ? '' : `${lowest - other.zero!}px` })
    return steps
  }

  /** The same picture at the ends of its sliders, and in between. */
  function elsewhere({ tag }: Of<'picture'>): Sketch[] {
    return magnets.filter(({ name }) => uses(tag, name)).flatMap(({ name, from, to }) =>
      [0, 0.25, 0.5, 0.75, 1].map((share) => readPicture(tag, { ...values, [name]: from + (to - from) * share }).sketch))
  }

  /** Plays everything that moves in a row, all at the same time. With less motion, only when someone `asked` for it. */
  function play(row: Row, times: number, asked = false) {
    const moving = shown.filter((entry) => entry.row === row && entry.motion)
    if (!moving.length) return
    row.box.querySelector<HTMLElement>('.again')!.style.visibility = ''
    if (asked || !calm()) moving.forEach((entry) => entry.motion!.play(times))
  }

  /** A button to see it once more. It has its place from the start, so nothing jumps when it shows up. */
  function addReplay({ row, box, motion }: Entry) {
    if (!motion || row.box.querySelector('.again')) return
    const again = Object.assign(document.createElement('button'), { type: 'button', className: 'again', textContent: t('Play again') })
    again.style.visibility = 'hidden'
    again.addEventListener('click', () => play(row, 1, true))
    ;((!narrow() && row.box.querySelector('.slider')) || box).append(again)
  }

  function place(block: Placed): Entry {
    pen.draw(makeRoom)
    const kind = block.kind === 'title' ? 'title' : block.kind === 'picture' ? 'picture' : 'words'
    const entry = {} as Entry
    glide(() => {
      const [row, cell] = cellFor(kind)
      const box = Object.assign(document.createElement('div'), { className: `block ${block.kind}` })
      cell.append(box)
      Object.assign(entry, { block, row, box })
      shown.push(entry)
      if (block.kind === 'ask') entry.question = createQuestion(block, box, { drawer, pen })
      const steps = build(entry)
      // A magnet goes under the first row with a picture that uses it.
      if (block.kind === 'picture') for (const magnet of magnets) if (!magnet.box.isConnected && uses(block.tag, magnet.name)) row.box.append(magnet.box)
      addReplay(entry)
      pen.draw(() => follow(row.box, block.kind === 'ask'), ...steps, () => { if (block.kind === 'picture') play(row, 2) })
    })
    return entry
  }

  function addMagnet({ slider }: Of<'slider'>) {
    values[slider.name] = slider.value
    const using = () => shown.filter((entry) => entry.block.kind === 'picture' && uses(entry.block.tag, slider.name))
    const isNew = !magnets.some(({ name }) => name === slider.name)
    const redraw = () => { pen.finish(); using().forEach((entry) => showAll(build(entry))) }
    const label = /[$\\]/.test(slider.label) ? still(slider.label.replace(/^\$|\$$/g, ''), 200) : slider.label
    const magnet = createSlider(slider, label, (value) => { values[slider.name] = value; redraw() }, (value) => {
      new Set(using().map((entry) => entry.row)).forEach((row) => play(row, 2))
      onRest(slider.name, value)
    })
    magnets.push(magnet)
    // Claude sometimes writes the slider after the picture it's for.
    const picture = shown.findLast(({ block }) => block.kind === 'picture')
    if (isNew && picture && using().includes(picture)) { picture.others = undefined; picture.row.box.append(magnet.box); redraw() }
  }

  /** One line of handwriting as a picture, already drawn. */
  function still(text: string, room: number, size = 19): SVGSVGElement {
    const piece = page.isMath(text) ? writer.formula(text, size, room) : writer.paragraph(text, size, room)
    const drawing = { width: piece.width, height: piece.up + piece.down, marks: write(piece, 0, piece.up, size, 'black'), moving: [], seconds: 0 }
    const svg = sheet(drawing)
    svg.setAttribute('aria-label', text)
    showAll(prepareAll(drawing, svg).steps)
    return svg
  }

  /* ---------- The student's lines, to click on ---------- */

  let onLine: (line: Of<'read'>, index: number, at: ReturnType<typeof work.onBoard>) => void = () => {}
  function labelLines() {
    const before = [...surface.querySelectorAll('.line')]
    const focused = before.indexOf(document.activeElement!)
    before.forEach((button) => button.remove())
    page.lines.forEach((line, i) => {
      if (!line.box) return
      const at = work.onBoard(line.box)
      const { part, x, y, width: w, height: h } = at
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'line', title: t('See how I read this') })
      const wrote = page.wroteAt(line.box)
      button.setAttribute('aria-label', [t('Line {n}: see how I read it', { n: i + 1 }), ...(wrote.length ? [t('The teacher wrote: {text}', { text: wrote.join(', ') })] : [])].join('. '))
      Object.assign(button.style, { left: `${x - 6}px`, top: `${y - 4}px`, width: `${w + 12}px`, height: `${h + 8}px` })
      button.addEventListener('click', () => onLine(line, i, at))
      part.append(button)
    })
    surface.querySelectorAll<HTMLElement>('.line')[focused]?.focus({ preventScroll: true })
  }

  surface.addEventListener('wheel', (event) => { if (event.deltaY < 0) following = false }, { passive: true })
  // Dragging a magnet isn't scrolling.
  surface.addEventListener('touchmove', (event) => { if (!(event.target as Element).closest('input')) following = false }, { passive: true })
  // The board only goes up and down. When something wide gets the focus, the browser would push it sideways.
  surface.addEventListener('scroll', () => { if (surface.scrollLeft) surface.scrollLeft = 0 }, { passive: true })

  const board = {
    work, still,
    /** Draws something that isn't part of a lesson. */
    draw: (...steps: Step[]) => pen.draw(...steps),
    get lines() { return page.lines },
    /** Which of them the lesson is about. */
    get about() { return page.about },
    /** Set this when the lines come from a real photo. */
    set quotes(on: boolean) { page.quotes = on },
    /** The student's own world as it's drawn now, with a few of their lines, and which one led there. Null without both. */
    get riddle() {
      const { about, lines } = page
      const pictures = shown.flatMap(({ block }) => (block.kind === 'picture' ? [readPicture(block.tag, values)] : []))
      // Sometimes both worlds are in one picture, and only a line of it is red.
      const side = pictures.find(({ color }) => color === 'red') ?? pictures.findLast(({ color, sketch }) => color !== 'green' && sketch.items.some((item) => item.color === 'red'))
      const near = lines.slice(Math.max(0, about - 2), about + 3).filter(({ box }) => box)
      const wrong = near.indexOf(lines[about]!)
      return side && wrong >= 0 ? { side, wrong, lines: near.map(({ box }) => box!), ring: page.ringed } : null
    },
    /** What the teacher sees while the student is still writing. Nothing scrolls and nothing opens up. */
    glance(seen: Parameters<typeof page.glance>[0]) {
      if (work.empty) return
      pen.finish()
      page.glance(seen)
      labelLines()
    },
    /** Draws a block after what's already waiting. A question comes back, so someone can wait for the answer. */
    add(block: Block): Question | null {
      board.scan(false)
      if (block.kind !== 'read' && !work.empty) work.trustInk(page.lines.flatMap((line) => line.box ?? []))
      switch (block.kind) {
        case 'read':
          if (work.empty) return null
          if (block.box) work.found(block.box, block.is === 'wrong' || block.is === 'unsure')
          if (block.box && (block.is === 'right' || block.is === 'unsure')) goTo(block.box)
          page.read(block)
          pen.draw(labelLines)
          return null
        case 'mark': if (!work.empty) { goTo(block.box); page.circle(block.box) } return null
        case 'say': if (block.at && !work.empty) { goTo(block.at); page.point(block.at) } return null
        case 'note': case 'fix': {
          if (!work.empty) goTo(block.box)
          const done = !work.empty && page[block.kind](block)
          if (done) pen.draw(labelLines)
          // Without room on the page, it goes with the rest of the lesson.
          if (!done) place({ kind: block.kind === 'fix' && page.isMath(block.text) ? 'math' : 'write', text: block.text, color: block.color, source: block.source })
          return null
        }
        case 'slider': addMagnet(block); return null
        case 'underline': {
          const entry = shown.findLast(({ question }) => question?.inOwnWords)
          if (entry) { pen.draw(() => follow(entry.row.box, true)); entry.question!.underline(block.text) }
          return null
        }
        case 'answer': case 'world': return null
        default: return place(block).question ?? null
      }
    },
    /** The room there is for the student's own words under a question. */
    roomFor: (question: Question) => shown.find((entry) => entry.question === question)?.box.parentElement!.clientWidth ?? 300,
    /** The newest one with this name. */
    magnet: (name: string) => magnets.findLast((magnet) => magnet.name === name),
    set onRest(hear: typeof onRest) { onRest = hear },
    set onLine(hear: typeof onLine) { onLine = hear },

    /** The marker goes along the student's lines, as if someone reads them. */
    scan(on: boolean) {
      if (on === reading || calm()) return
      reading = on
      if (!on) return pen.clear()
      const lines = work.rows()
      let next = 0
      const go = () => {
        const line = lines[next++ % lines.length]
        if (!reading || !line) return
        const y = line.y + line.height + 3 / work.scale
        const seconds = Math.max(0.5, Math.min(2.2, (line.width * work.scale) / 420))
        pen.draw(pointAlong([{ x: line.x, y }, { x: line.x + line.width, y }], work.marksAt(y), seconds), go)
      }
      go()
    },
    follow() { following = true },
    /** True when the student doesn't see this spot on their page right now. */
    isAway: (box: Box) => following && !work.empty && wayTo(box) !== 0,
    /** True when a question has to go before the next picture has room. */
    get isFull() { return besidePicture().length > 0 },
    done: () => pen.done(),
    finish() { board.scan(false); pen.finish() },
    get drawing() { return pen.busy },
    /** How much there still is to draw, in seconds. */
    get left() { return pen.left },
    get empty() { return shown.length === 0 },

    /** Clears the lesson. The student's page stays, and closes again. */
    wipe() {
      reading = false
      pen.stop()
      shown.forEach((entry) => entry.motion?.stop())
      shown.length = rows.length = magnets.length = 0
      for (const name of Object.keys(values)) delete values[name]
      lesson.replaceChildren()
      page.forget()
      labelLines()
      for (const part of [above, below]) part.classList.remove('in-use')
      if (!work.empty) work.close()
      surface.scrollTo({ top: 0 })
      following = true
      latest = null
    },
    /** Lays everything out again for a board that got wider or narrower. */
    resize() {
      const now = lesson.clientWidth
      const size = Math.max(20, Math.min(33, surface.clientWidth / 57, surface.clientHeight / 23))
      if (!now || (Math.abs(now - width) < 8 && Math.abs(size - letter) < 1.5)) return
      const first = width === 0
      ;[width, letter] = [now, size]
      surface.style.setProperty('--letter', `${size.toFixed(1)}px`)
      if (first) return
      board.finish()
      if (!work.empty) { work.resize(); labelLines() }
      for (const entry of shown) showAll(build(entry))
      rows.forEach((row) => play(row, 1))
    },
  }
  board.resize() // the size of the letters has to be right before anything is drawn
  const watch = new ResizeObserver(() => { board.resize(); if (latest?.box.isConnected) follow(latest.box, latest.end) })
  for (const it of [lesson, surface]) watch.observe(it)
  return board
}

export type Board = ReturnType<typeof createBoard>
