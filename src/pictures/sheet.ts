/**
 * A correction to hand in: what the student wrote, where it led, and in their own words, what went wrong.
 * Many teachers ask for this after a test. The explanation is never filled in for them.
 */
import { measureIn } from '../board/board.ts'
import { createDrawer, write, type Drawing } from '../board/drawing.ts'
import type { Ink } from '../board/ink.ts'
import { ring } from '../board/on-page.ts'
import type { Work } from '../board/work.ts'
import { createWriter } from '../board/writing.ts'
import { t } from '../language/language.ts'
import { headline, type Riddle } from './card.ts'
import { drawLogo } from './logo.ts'
import { paint, words } from './paint.ts'

/** What the student wrote about it. */
export type Own = { why: string; right: string }

/** US Letter, with 150 pixels per inch. */
const PAGE = { width: 1275, height: 1650 }
const EDGE = 105
const ROOM = PAGE.width - 2 * EDGE
/** How far apart the lines to write on are. A third of an inch is a little more than on lined paper. */
const RULE = 54

/** A line of math gets small raised numbers. Words stay words. */
export const isFormula = (line: string) => /[\\^_]/.test(line) && !/\p{L}{4,}/u.test(line.replace(/\\[a-z]+/g, ''))

export function drawSheet(riddle: Riddle, { why, right }: Own, work: Work, font: string, logo: Element): HTMLCanvasElement {
  const writer = createWriter(measureIn(font))
  const canvas = Object.assign(document.createElement('canvas'), PAGE)
  const ctx = canvas.getContext('2d')!
  ctx.textRendering = 'geometricPrecision'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, PAGE.width, PAGE.height)
  const put = (drawing: Drawing, x: number, y: number) => { paint(ctx, drawing, x, y, font); return y + drawing.height }
  const text = (what: string, size: number, color: Ink, x: number, y: number, width = ROOM) => put(words(writer, what, size, color, width), x, y)
  function rule(x: number, y: number) {
    ctx.fillStyle = '#aab3b5'
    ctx.fillRect(x, Math.round(y), PAGE.width - EDGE - x, 2)
  }

  /** What the student wrote, as big as it fits. Without anything, there are lines to write on. */
  function own(title: string, what: string, y: number, high: number) {
    const top = text(title, 34, 'gray', EDGE, y) + 12
    const end = y + high
    if (!what.trim()) { for (let line = top + RULE; line < end; line += RULE) rule(EDGE, line); return }
    const all = what.trim().split('\n')
    // Very many short lines go next to each other, or they'd run off the sheet.
    const lines = all.length > 9 ? [all.join('   ')] : all
    for (let size = 46; ; size -= 2) {
      const pieces = lines.map((line) => (isFormula(line) ? writer.formula(line, size, ROOM) : writer.paragraph(line, size, ROOM)))
      if (size > 20 && top + pieces.reduce((sum, { up, down }) => sum + up + down, 0) > end) continue
      let at = top
      for (const piece of pieces) {
        paint(ctx, { marks: write(piece, EDGE, at + piece.up, size, 'purple'), moving: [], seconds: 0 }, 0, 0, font)
        at += piece.up + piece.down
      }
      return
    }
  }

  text(t('My correction'), 70, 'black', EDGE, 84, 600)
  for (const [i, label] of [t('Name'), t('Date')].entries()) {
    const piece = words(writer, label, 34, 'gray', 200)
    const [x, y] = [760, 84 + i * 62]
    put(piece, x, y)
    rule(x + piece.width + 16, y + piece.height - 6)
  }

  let y = text(t('What I wrote'), 34, 'gray', EDGE, 250) + 22
  const line = riddle.lines[riddle.wrong]!
  const size = Math.min(2, (ROOM - 20) / line.width, 52 / work.letter, 150 / line.height)
  const onSheet = (box: typeof line) => ({ x: EDGE + 10 + (box.x - line.x) * size, y: y + (box.y - line.y) * size, width: box.width * size, height: box.height * size })
  work.paint(ctx, line, onSheet(line), size)
  if (riddle.ring) paint(ctx, { marks: [ring(onSheet(riddle.ring), 1.3)], moving: [], seconds: 0 }, 0, 0, font)
  y += line.height * size + 46

  y = text(headline(riddle), 46, 'red', EDGE, y) + 20
  const world = createDrawer(writer).picture({ ...riddle.side, title: '' }, ROOM, 420, 32)
  y = put(world, (PAGE.width - world.width) / 2, y) + 44

  // The rest of the sheet belongs to the student.
  const rest = PAGE.height - 150 - y
  own(t('What went wrong'), why, y, rest * 0.55)
  own(t('The right way'), right, y + rest * 0.58, rest * 0.42)
  drawLogo(ctx, logo, EDGE, PAGE.height - 72, 34)
  return canvas
}
