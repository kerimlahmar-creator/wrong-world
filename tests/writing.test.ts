import { describe, expect, it } from 'vitest'
import { strokesIn, wordsIn, writer } from './tools.ts'

const math = (text: string) => wordsIn(writer.math(text, 20)).join('|')

describe('writing math', () => {
  it.each([
    ['F = ma', 'F = ma'],
    ['F=ma', 'F = ma'],
    ['a = g\\sin\\theta', 'a = g sin θ'],
    ['a=g \\sin \\theta - \\mu g \\cos \\theta', 'a = g sin θ − μg cos θ'],
    ['x = -3', 'x = −3'],
    ['(-3) - 2', '(−3) − 2'],
    ['3 \\times 4', '3 × 4'],
    ['\\text{net force} = 0', 'net force = 0'],
    ['2x + 5y', '2x + 5y'],
    ['\\ln x', 'ln x'],
    ['\\Delta t = 4\\,\\text{s}', 'Δt = 4 s'],
    ['30^\\circ', '30|°'],
    ['30^{\\circ}', '30|°'],
    ['x^2', 'x|2'],
    ['x^{10}y', 'x|10|y'],
    ['x²', 'x|2'],
    ['H_2O', 'H|2|O'],
    ['H₂O', 'H|2|O'],
    ['v_0^2', 'v|0|2'],
    ['50\\%', '50%'],
    ['\\$5', '$5'],
    ['\\left(x+1\\right)', '(|x + 1|)'],
    ['f(x) = 2', 'f(x) = 2'],
  ])('%s', (typed, written) => expect(math(typed)).toBe(written))

  it('stacks a fraction around its bar', () => {
    const piece = writer.math('\\frac{1}{2}mv^2', 20)
    expect(wordsIn(piece)).toEqual(['1', '2', 'mv', '2'])
    expect(strokesIn(piece)).toBe(1)
    const [top, bottom] = piece.parts.filter((p) => p.kind === 'words')
    expect(top!.y).toBeLessThan(bottom!.y)
    expect(piece.up).toBeGreaterThan(20)
  })

  it('draws the signs the font has no letters for', () => {
    expect(strokesIn(writer.math('a \\to b', 20))).toBeGreaterThan(0)
    expect(strokesIn(writer.math('\\int_0^2 x^2 dx', 20))).toBeGreaterThan(0)
    expect(strokesIn(writer.math('\\sqrt{x+1}', 20))).toBe(1)
    expect(wordsIn(writer.math('x \\le 4', 20))).toEqual(['x', '4'])
  })

  it('puts limits under a limit, and beside anything else', () => {
    const limit = writer.math('\\lim_{x \\to 0} x', 20)
    const [lim, below] = limit.parts.filter((p) => p.kind === 'words')
    expect(lim!.text).toBe('lim')
    expect(below!.y).toBeGreaterThan(12)
  })

  it.each(['\\frac{1}{', '\\sqrt', '^2', '_', '{{{', '\\left(', '}', '\\', '\\unknown{x}', '$$', '\\frac', 'x^', '\\begin{cases} a & b \\\\ c & d \\end{cases}', '\\right)', ''])(
    'survives %s', (typed) => { const piece = writer.math(typed, 20); expect(Number.isFinite(piece.width + piece.up + piece.down)).toBe(true) })

  it('never writes past the edge of the board', () => {
    expect(writer.formula('a + b + c + d + e + f + g + h', 30, 300).width).toBeLessThanOrEqual(301)
  })
})

describe('writing sentences', () => {
  it('fills lines and starts a new one before the edge', () => {
    const piece = writer.paragraph('one two three four five six', 20, 100)
    expect(piece.width).toBeLessThanOrEqual(100)
    expect(new Set(piece.parts.map((p) => (p.kind === 'words' ? p.y : 0))).size).toBeGreaterThan(2)
    expect(wordsIn(piece).join(' ')).toBe('one two three four five six')
  })

  it('doesn’t leave one little word alone on the last line', () => {
    const text = 'When it goes up by one, what does the other do?'
    const whole = writer.label(text, 20).width
    const lines = wordsIn(writer.paragraph(text, 20, whole * 0.97))
    expect(lines).toHaveLength(2)
    expect(lines[1]!.split(' ').length).toBeGreaterThan(2)
    expect(lines.join(' ')).toBe(text)
  })

  it('writes each line in one go', () => expect(wordsIn(writer.label('The block slides down.', 20))).toEqual(['The block slides down.']))
  it('reads math between dollar signs', () => expect(wordsIn(writer.label('So $v^2 = 2gh$, not $gh$.', 20)).join('|')).toBe('So v|2|= 2gh, not gh.'))
  it('reads math that forgot its dollar signs', () => {
    expect(wordsIn(writer.label('It is x^2 here', 20)).join('|')).toBe('It is x|2|here')
    expect(wordsIn(writer.label('Two H₂O and one CO_2', 20)).join('|')).toBe('Two H|2|O and one CO|2')
  })
  it('leaves blanks and money alone', () => {
    expect(wordsIn(writer.label('The ____ costs $5 today.', 20))).toEqual(['The ____ costs $5 today.'])
    expect(wordsIn(writer.label('From $5 to $6 or \\$7.', 20))).toEqual(['From $5 to $6 or $7.'])
  })
  it('reads a root sign and a triangle typed as themselves', () => {
    expect(strokesIn(writer.label('It is √2 long', 20))).toBe(1)
    expect(wordsIn(writer.math('∆x', 20))).toEqual(['Δx'])
  })
  it('reads a command inside \\text', () => {
    const piece = writer.math('\\text{Then \\boxed{\\text{I felt}} it}', 20)
    expect(wordsIn(piece)).toEqual(['Then', 'I felt', 'it'])
    expect(strokesIn(piece)).toBe(1)
  })
  it('leaves no gap around a sign that stands alone', () => expect(wordsIn(writer.math('\\div', 20))).toEqual(['÷']))
  it('curls quotes', () => expect(wordsIn(writer.label('It\'s "here" ("yes")', 20))).toEqual(['It’s “here” (“yes”)']))
  it('keeps going when a dollar sign never closes', () => expect(wordsIn(writer.label('Only $x here', 20)).join(' ')).toContain('here'))
})

describe('a language without spaces', () => {
  const lines = (text: string, width: number) => {
    const rows = new Map<number, string>()
    for (const part of writer.paragraph(text, 20, width).parts) if (part.kind === 'words') rows.set(part.y, (rows.get(part.y) ?? '') + part.text)
    return [...rows.values()]
  }
  const sentence = '真实的木块一动不动。那什么在平地上是零，在悬崖上最大？'
  it('still fits on the board', () => {
    expect(lines(sentence, 100).length).toBeGreaterThan(2)
    expect(lines(sentence, 100).join('')).toBe(sentence)
    expect(writer.paragraph(sentence, 20, 100).width).toBeLessThanOrEqual(100)
  })
  it('never starts a line with a comma or a full stop', () => {
    for (let width = 60; width < 260; width += 10) for (const line of lines(sentence, width)) expect(line).not.toMatch(/^[，。？]/)
  })
  it('keeps an English word in one piece', () => expect(lines('正弦 (sine) 就是这样：从零变到一。', 60).join('|')).toMatch(/\(sine\)/))
})
