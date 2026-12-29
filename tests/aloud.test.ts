import { describe, expect, it } from 'vitest'
import { aloud, THIN } from '../src/teacher/aloud.ts'

/** What the voice says, with "·" between letters it spells out. */
const said = (text: string) => aloud(text).replaceAll(THIN, '·')

describe('reading math out loud', () => {
  it.each<[string, string]>([
    ['It’s $mg\\cos\\theta$.', 'It’s m·g cosine theta.'],
    ['$\\Sigma F = ma$', 'the sum of F equals m·a'],
    ['$F_{\\text{net}} = 0$', 'F net equals 0'],
    ['$\\frac{1}{2} + \\frac{1}{3}$', '1 over 2 plus 1 over 3'],
    ['$\\sqrt{x + 1}$', 'the square root of x plus 1'],
    ['$x^2 - 9 < 0$', 'x squared minus 9 is less than 0'],
    ['$e^{-x}$', 'e to the power minus x'],
    ["$f'(x)$", 'f prime (x)'],
    ['$velocity = 3$', 'velocity equals 3'],
    ['It falls at 9.8 m/s² down.', 'It falls at 9.8 meters per second squared down.'],
    ['Tilt it to 30°, or 20 °C.', 'Tilt it to 30 degrees, or 20 degrees Celsius.'],
    ['H₂O isn’t a formula you can say wrong.', 'H₂O isn’t a formula you can say wrong.'],
    ['The cat ____ on the mat. What\'s missing?', 'The cat … on the mat. What\'s missing?'],
    ['You pay $20 and get $5 back.', 'You pay $20 and get $5 back.'],
    ['It costs $5, so $5x$ is the total.', 'It costs $5, so 5x is the total.'],
    ["What's x^2 in this well-known rule?", "What's x squared in this well-known rule?"],
  ])('%s', (text, words) => expect(said(text)).toBe(words))

  it('leaves plain sentences alone, dashes and apostrophes too', () => {
    for (const text of ["You're putting something in, so how could it shrink?", 'A well-known rule, isn’t it?', 'Now cut both of them into sixths.']) expect(said(text)).toBe(text)
  })
})
