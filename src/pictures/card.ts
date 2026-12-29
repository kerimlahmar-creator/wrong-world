/** The picture for a friend: the student's own lines, and the world they lead to. Finding the mistake is up to the friend. */
import { measureIn } from '../board/board.ts'
import { createDrawer, type Drawing } from '../board/drawing.ts'
import type { Box, Side } from '../board/script.ts'
import type { Work } from '../board/work.ts'
import { createWriter } from '../board/writing.ts'
import { t } from '../language/language.ts'
import { drawLogo } from './logo.ts'
import { paint, words } from './paint.ts'

export type Riddle = {
  /** The student's world as it is on the board now. */
  side: Side
  /** A few of the student's lines, and which of them is the wrong one. */
  lines: Box[]
  wrong: number
  /** The part of it with the red ring, for a picture that may show it. */
  ring: Box | null
  /** What's true in that world, and what you need to know to get out of it. */
  then: string
  idea: string
}

/** In pixels. A phone shows it as wide as its screen. */
const WIDTH = 1080
const EDGE = 72
const ROOM = WIDTH - 2 * EDGE
/** The numbers in front of the lines. */
const COUNT = 60

export const headline = ({ then }: Riddle) => t('In my world, {then}.', { then })
/** With only one line, it's no question which one it is. */
export const question = ({ lines }: Riddle) => t(lines.length > 1 ? 'Which line got me here?' : 'What went wrong here?')
export function answer({ lines, wrong, idea }: Riddle) {
  const why = idea.replace(/[.。]$/, '')
  return lines.length > 1 ? t('Line {n}: {idea}.', { n: wrong + 1, idea: why }) : t('Answer: {idea}.', { idea: why })
}

/** `logo` is the one at the top of the page. */
export function drawCard(riddle: Riddle, work: Work, font: string, logo: Element): HTMLCanvasElement {
  const writer = createWriter(measureIn(font))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  /** What to paint, once it's clear how tall the card gets. */
  const jobs: (() => void)[] = []
  let y = 60

  function put(drawing: Drawing, x: number, space: number) {
    const top = y
    jobs.push(() => paint(ctx, drawing, x, top, font))
    y += drawing.height + space
  }

  put(words(writer, headline(riddle), 68, 'red', ROOM), EDGE, 36)
  const world = createDrawer(writer).picture({ ...riddle.side, title: '' }, ROOM, 520, 34)
  put(world, (WIDTH - world.width) / 2, 48)

  // The student's lines, all in the same size, and never so big that they fill the card.
  const { lines } = riddle
  const tall = lines.reduce((sum, line) => sum + line.height, 0)
  const size = Math.min(2, (ROOM - COUNT) / Math.max(...lines.map((line) => line.width)), 46 / work.letter, 440 / tall)
  lines.forEach((line, i) => {
    const [top, height] = [y, line.height * size]
    if (lines.length > 1) {
      const number = words(writer, String(i + 1), 34, 'gray', COUNT)
      jobs.push(() => paint(ctx, number, EDGE, top + (height - number.height) / 2, font))
    }
    jobs.push(() => work.paint(ctx, line, { x: EDGE + (lines.length > 1 ? COUNT : 0), y: top }, size))
    y += height + 26
  })
  y += 18
  put(words(writer, question(riddle), 50, 'blue', ROOM), EDGE, 56)

  // The ledge under the board. The answer is on it, upside down.
  const solution = words(writer, answer(riddle), 25, 'black', 540)
  const [ledge, deep] = [y, Math.max(124, solution.height + 48)]
  Object.assign(canvas, { width: WIDTH, height: Math.round(ledge + deep) })
  ctx.textRendering = 'geometricPrecision'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, WIDTH, canvas.height)
  ctx.fillStyle = '#e9eced'
  ctx.fillRect(0, ledge, WIDTH, deep)
  ctx.fillStyle = '#ccd3d5'
  ctx.fillRect(0, ledge, WIDTH, 2)
  jobs.forEach((job) => job())
  ctx.save()
  ctx.translate(WIDTH - EDGE, ledge + (deep + solution.height) / 2)
  ctx.rotate(Math.PI)
  paint(ctx, solution, 0, 0, font)
  ctx.restore()
  drawLogo(ctx, logo, EDGE, ledge + deep / 2 + 16, 46)
  return canvas
}
