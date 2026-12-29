import { describe, expect, it } from 'vitest'
import type { Mover } from '../src/board/sketch.ts'
import { answer, headline, question, type Riddle } from '../src/pictures/card.ts'
import { halfway } from '../src/pictures/paint.ts'
import { isFormula } from '../src/pictures/sheet.ts'

const line = { x: 0, y: 0, width: 100, height: 20 }
const riddle = (more: Partial<Riddle> = {}): Riddle => ({
  side: { title: 'Your world', color: 'red', sketch: { x: 0, y: 0, width: 10, height: 10, items: [], movers: [], seconds: 0 } },
  lines: [line, line, line], wrong: 1, ring: null, then: 'things slide on flat ground', idea: 'only the part along the ramp counts.', ...more,
})

describe('the words on a card for a friend', () => {
  it('say what’s true in that world', () => expect(headline(riddle())).toBe('In my world, things slide on flat ground.'))
  it('ask which line it was, and the answer counts from the top of the card', () => {
    expect(question(riddle())).toBe('Which line got me here?')
    expect(answer(riddle())).toBe('Line 2: only the part along the ramp counts.')
  })
  it('don’t ask which line when there’s only one', () => {
    const one = riddle({ lines: [line], wrong: 0, idea: '逗号后面的第一个词。' })
    expect(question(one)).toBe('What went wrong here?')
    expect(answer(one)).toBe('Answer: 逗号后面的第一个词.')
  })
})

describe('what the student writes on a correction', () => {
  it('gets small raised numbers when it’s math', () => { for (const line of ['(x + 3)^2 = x^2 + 6x + 9', 'a = 4.9 m/s^2', '2H_2 + O_2 \\rightarrow 2H_2O']) expect(isFormula(line), line).toBe(true) })
  it('stays as it is when it’s words', () => { for (const line of ['I forgot that x^2 has two roots.', 'mg sin θ = ma', 'Me faltaron las dos franjas.']) expect(isFormula(line), line).toBe(false) })
})

describe('something that moves, on a picture that doesn’t', () => {
  const slide = (x: (t: number) => number): Mover => (t) => [1, 0, 0, 1, x(t), 0]
  it('is halfway in the middle of the way, and not of the time', () => {
    expect(halfway(slide((t) => 50 * t), 4, { x: 0, y: 0 })).toBeCloseTo(2, 1)
    expect(halfway(slide((t) => t * t), 4, { x: 0, y: 0 })).toBeCloseTo(Math.sqrt(8), 0) // it starts slowly
    expect(halfway(slide((t) => Math.min(100 * t, 100)), 4, { x: 0, y: 0 })).toBeCloseTo(0.5, 1) // it stops early
  })
  it('can also stay where it is', () => expect(halfway(slide(() => 0), 4, { x: 3, y: 3 })).toBe(0))
})
