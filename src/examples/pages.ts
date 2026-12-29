/** Pages of made-up homework, for people who have none with them. The handwriting is a font, drawn on lined paper. */
import type { Writer } from '../board/writing.ts'
import type { WORLDS } from './worlds.ts'

export type Example = {
  id: keyof typeof WORLDS
  subject: string
  /** For the front page: the line with the mistake in it, and what the world would be like if it were right. */
  line: [before: string, wrong: string, after: string]
  then: string
  printed: string[]
  /** The student's own lines. Each has a mistake in it somewhere, on purpose. */
  work: ({ math: string } | { text: string })[]
  figure?: (draw: (points: [number, number][]) => void, write: (text: string, x: number, y: number) => void) => void
}

export const EXAMPLES: Example[] = [
  {
    id: 'ramp', subject: 'Physics',
    line: ['mg', '\\cos', '\\theta = ma'], then: 'things would slide on flat ground.',
    printed: ['A 2 kg block slides down a smooth ramp', 'that is tilted 30°. Find its acceleration.'],
    work: [{ math: '\\Sigma F = ma' }, { math: 'mg \\cos\\theta = ma' }, { math: 'a = g \\cos\\theta' }, { math: 'a = 9.8 \\cos 30^\\circ = 8.5 \\text{ m/s}^2' }],
    figure(draw, write) {
      draw([[500, 455], [830, 455], [500, 265], [500, 455]])
      draw([[585, 314], [638, 344], [662, 303], [609, 273], [585, 314]])
      write('30°', 712, 448)
    },
  },
  {
    id: 'square', subject: 'Algebra',
    line: ['(x+3)^2 =', 'x^2 + 9', ''], then: 'every square would have two holes in it.',
    printed: ['Expand and simplify.', '(x + 3)²'],
    work: [{ math: '(x+3)^2 = x^2 + 3^2' }, { math: '(x+3)^2 = x^2 + 9' }],
  },
  {
    id: 'water', subject: 'Chemistry',
    line: ['H_2 + O_2 \\to', 'H_2O', ''], then: 'atoms would just vanish.',
    printed: ['Hydrogen burns and makes water.', 'Write a balanced equation.'],
    work: [{ math: 'H_2 + O_2 \\to H_2O' }, { text: 'H:  2 before, 2 after' }, { text: 'so it is balanced' }],
  },
  {
    id: 'slope', subject: 'Calculus',
    line: ["y = \\sin 2x, \\quad y' =", '\\cos 2x', ''], then: 'every hill would be half as steep as it looks.',
    printed: ['Find the derivative of y = sin(2x),', 'then the slope at x = 0.'],
    work: [{ math: 'y = \\sin(2x)' }, { math: "y' = \\cos(2x)" }, { math: "y'(0) = \\cos 0 = 1" }],
  },
  {
    id: 'backpack', subject: 'English',
    line: ['Running down the hallway, ', 'my backpack', ' fell off…'], then: 'the backpack would be the one running.',
    printed: ['Write one sentence that starts with', 'an -ing phrase.'],
    work: [{ text: 'Running down the hallway,' }, { text: 'my backpack fell off' }, { text: 'my shoulder.' }],
  },
]

export const PAGE = { width: 900, height: 1160 }
const PENCIL = '#33393c'
const RULE = 44
const LEFT = 130
/** The first line on the paper. */
const TOP = 248

/** Nobody writes the same letter twice, so every one leans a little, by this many degrees. */
export const lean = (letter: number) => Math.round(35 * Math.sin(letter * 12.9898)) / 10

/** Draws the whole page. `hand` measures the student's handwriting. */
export function drawPage(example: Example, hand: Writer, fonts: { hand: string; print: string }): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), PAGE)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fbfaf6'
  ctx.fillRect(0, 0, PAGE.width, PAGE.height)
  ctx.lineWidth = 1.5
  const line = (color: string, x1: number, y1: number, x2: number, y2: number) => { ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke() }
  for (let y = TOP; y < PAGE.height; y += RULE) line('#bfd3e6', 0, y, PAGE.width, y)
  line('#e7a3a3', LEFT - 26, 0, LEFT - 26, PAGE.height)
  ctx.fillStyle = '#dcdedc'
  for (const y of [170, 580, 990]) { ctx.beginPath(); ctx.arc(46, y, 15, 0, 7); ctx.fill() }

  ctx.fillStyle = '#1f2426'
  ctx.font = `600 30px ${fonts.print}`
  ctx.fillText(example.subject, LEFT, 74)
  ctx.font = `400 29px ${fonts.print}`
  example.printed.forEach((text, i) => ctx.fillText(text, LEFT, 132 + i * 42))

  ctx.strokeStyle = ctx.fillStyle = PENCIL
  ctx.lineCap = ctx.lineJoin = 'round'
  const pencil = (points: { x: number; y: number }[], width = 3) => {
    ctx.strokeStyle = PENCIL
    ctx.lineWidth = width
    ctx.beginPath()
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
    ctx.stroke()
  }
  let letters = 0
  const write = (text: string, x: number, y: number, size: number) => {
    ctx.font = `${size}px ${fonts.hand}`
    for (const letter of text) {
      const turn = lean(letters++)
      const bigger = 1 + turn / 90
      ctx.save()
      ctx.translate(x, y + turn / 3)
      ctx.rotate((turn * Math.PI) / 180)
      ctx.scale(bigger, bigger)
      ctx.fillText(letter, 0, 0)
      ctx.restore()
      x += ctx.measureText(letter).width
    }
  }
  example.figure?.((points) => pencil(points.map(([x, y]) => ({ x, y }))), (text, x, y) => write(text, x, y, 44))

  // Sentences go on every line of the paper. Math is bigger, and gets two lines each.
  const [size, lines] = example.work.every((item) => 'text' in item) ? [48, 1] : [66, 2]
  const first = TOP + (example.figure ? 7 : 2) * RULE
  example.work.forEach((item, i) => {
    const piece = 'math' in item ? hand.math(item.math, size) : hand.label(item.text, size)
    ctx.save()
    // Nobody writes perfectly level.
    ctx.translate(LEFT + 14 + (i % 2) * 7, first + i * RULE * lines - 5)
    ctx.rotate([-0.008, 0.004, -0.004, 0.006][i % 4]!)
    for (const part of piece.parts) part.kind === 'words' ? write(part.text, part.x, part.y, part.size) : pencil(part.line)
    ctx.restore()
  })
  return canvas
}
