import { describe, expect, it } from 'vitest'
import { secondLook } from '../src/board/second-look.ts'
import type { Of } from '../src/board/script.ts'

/** Lines below each other, all called right. */
const page = (...texts: string[]): Of<'read'>[] => texts.map((text, i) => ({ kind: 'read', source: '', text, is: 'right', box: { x: 50, y: 100 + 60 * i, width: 300, height: 40 } }))
const look = (...texts: string[]) => secondLook(page(...texts))

describe('a second look at sums', () => {
  it.each([
    ['5 + 18 = 24', '23', '24'],
    ['v = 5 + 18 = 24', '23', '24'],
    ['v_0 = 5 \\cdot 3 = 16', '15', '16'],
    ['\\frac{1}{2} + \\frac{1}{3} = \\frac{2}{5}', '0.8333', '0.4'],
    ['3^2 + 4^{2} = 24', '25', '24'],
    ['\\sqrt{16} + 1 = 7', '5', '7'],
    ['123456 + 1 = 123456', '123457', '123456'],
    ['9.8 \\sin(30^\\circ) = 9.4', '4.9', '9.4'],
    ['f(2) = 2 \\cdot 2^3 = 64', '16', '64'],
  ])('finds that %s is off', (text, one, other) => {
    expect(look(text)).toMatchObject({ kind: 'sum', line: { text }, one, other })
  })

  it.each([
    '5 + 18 = 23', 'v = 5 + 2 \\cdot 6 = 17', '\\frac{3}{6} + \\frac{2}{6} = \\frac{5}{6}', '\\frac{20}{9.8} = 2.04', '10 \\div 3 \\approx 3.3',
    '20 \\cdot 0.87 = 17.3', '9.8 \\sin 30^\\circ = 4.9', '2\\left(3 + 4\\right) = 14', '-3 + 5 = 2', '\\frac12 \\cdot 8 = 4', '2\\pi \\cdot 3 = 18.85', '4(5) = 20', '(-2)^2 = 4',
  ])('has nothing to say about %s', (text) => {
    expect(look(text)).toBeNull()
  })

  it.each([
    ['a unit', '1 \\text{ km} = 1000 \\text{ m}'], ['a unit at the end', '2.5 \\cdot 1000 = 2.5 \\text{ km}'], ['percent', '\\frac{5}{20} \\cdot 100 = 0.25\\%'],
    ['a mixed number', '2\\frac{1}{2} = 2.5'], ['no solution', '5 = 12'], ['a comma', 'x = 2, 3'], ['a comma in a number', '25 \\div 8 = 3,125'], ['an estimate', '33 \\cdot 28 \\approx 900'], ['binary', '101 + 1 = 110'], ['what comes first', '6/2(1 + 2) = 1'], ['a very big number', '2 \\cdot 10^{9} = 10^{9}'], ['a program', 'average = total / 3 == 5'], ['radians or degrees', '\\sin(30) = 0.5'],
    ['a running equals sign', '5 + 3 = 8 + 2 = 10'], ['not equal', '10 + 3 \\neq 7'], ['words', 'Willy Loman = 5 + 5'], ['an identity', '(x + 3)^2 = x^2 + 9'], ['chemistry', '2H_2 + O_2 = 3H_2O'], ['plus or minus', 'x = 2 \\pm 3 = 5'],
  ])('keeps quiet about %s', (_, text) => {
    expect(look(text)).toBeNull()
  })

  it('leaves lines alone that already have a mistake', () => {
    const [line] = page('5 + 18 = 24')
    for (const is of ['wrong', 'carried', 'unsure'] as const) expect(secondLook([{ ...line!, is }])).toBeNull()
  })
})

describe('a second look at an answer', () => {
  it('puts it back into the first line of the problem', () => {
    expect(look('5x + 12 = 47', '5x = 35', 'x = 7')).toEqual({ kind: 'fits', letter: 'x', value: '7', both: '47' })
    expect(look('\\frac{n}{4} - 1 = 2', 'n = 12')).toEqual({ kind: 'fits', letter: 'n', value: '12', both: '2' })
  })
  it('sees when it doesn’t fit', () => {
    expect(look('5x + 12 = 47', '5x = 35', 'x = 8')).toMatchObject({ kind: 'answer', line: { text: 'x = 8' }, letter: 'x', value: '8', one: '40', other: '35' })
  })
  it('lets a rounded answer be', () => {
    expect(look('3x = 10', 'x = 3.33')).toBeNull()
    expect(look('x^2 - 5x = 3', 'x = 5.54')).toBeNull()
    expect(look('x^2 - 5x = 3', 'x = 5.8')).toMatchObject({ kind: 'answer', other: '3' })
  })
  it('mentions a line only once', () => {
    expect(secondLook(page('2x + 1 = 7', 'x = 5'), new Set(['x = 5']))).toBeNull()
  })
  it('knows that a program’s equals sign is something else', () => {
    expect(look('x = 5', 'x = x + 1', 'x = 10', 'print(x)')).toBeNull()
  })
  it('stays with one problem', () => {
    expect(look('2x + 1 = 7', '2x = 6', '3x = 12', 'x = 4')).toEqual({ kind: 'fits', letter: 'x', value: '4', both: '12' })
    expect(look('2x + 1 = 7', 'x = 3', '3y = 12', 'y = 4')).toEqual({ kind: 'fits', letter: 'y', value: '4', both: '12' })
    const [a, b, c, d] = page('2x + 1 = 7', '3x = 12', 'x = 3', 'x = 4')
    const right = (line: Of<'read'>) => ({ ...line, box: { ...line.box!, x: 600 } })
    expect(secondLook([a!, right(b!), c!, right(d!)])).toEqual({ kind: 'fits', letter: 'x', value: '4', both: '12' })
  })
  it('doesn’t mix up two problems', () => {
    // On a worksheet, the question is printed, so the first line can be the last step already.
    expect(look('2x = 8', 'x = 20', '3x = 9', 'x = 3')).toEqual({ kind: 'fits', letter: 'x', value: '3', both: '9' })
    const [first, second] = page('2x = 8', 'x = 20')
    expect(secondLook([first!, { ...second!, box: { ...second!.box!, y: 450 } }])).toBeNull()
  })
  it('needs an equation with only that letter', () => {
    expect(look('y = 2x + 3', 'x = 5')).toBeNull()
    expect(look('f(x) = 2x + 3', 'x = 5')).toBeNull()
    expect(look('Let x be the number of tickets', 'x = 5')).toBeNull()
  })
  it('only cheers when the whole page is right', () => {
    const lines = page('5x + 12 = 47', 'x = 7', '2 + 2 = 5')
    expect(secondLook([lines[0]!, lines[1]!, { ...lines[2]!, is: 'wrong' }])).toBeNull()
  })
})
