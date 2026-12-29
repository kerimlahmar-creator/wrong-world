import { describe, expect, it } from 'vitest'
import { evaluate, LineError, parse } from '../src/physics/parse.ts'
import { readLine } from '../src/physics/line.ts'
import { GIVEN, textbook, type Quantity } from '../src/physics/ramp.ts'
import type { SlipId } from '../src/physics/slips.ts'

const values = { m: 4, g: 9.8, theta: 30, mu: 0.2 }
const worth = (text: string) => evaluate(parse(text).at(-1)!, values)

describe('reading a typed line', () => {
  it.each([
    ['a = gsinθ - μgcosθ', 3.2026],
    ['a=g sin(theta) - mu g cos(theta)', 3.2026],
    ['a = g(sinθ − μcosθ)', 3.2026],
    ['a = 9.8 sin 30° − 0.2·9.8·cos 30°', 3.2026],
    ['a = 9.8*sin30 - 0.2*9.8*cos30', 3.2026],
    ['mgcostheta', 33.948],
    ['N = (4)(9.8)cos(30)', 33.948],
    ['N = 4 kg × 9.8 m/s² × cos 30', 33.948],
    ['sin²θ', 0.25],
    ['sin(θ)^2', 0.25],
    ['mg/2', 19.6],
    ['1/2 mg', 19.6],
    ['√3/2', 0.8660],
    ['cos(π/6)', 0.8660],
    ['-g sinθ', -4.9],
    ['sin 2θ', 0.8660],
    ['2^-1', 0.5],
  ])('%s', (text, expected) => {
    expect(worth(text)).toBeCloseTo(expected, 3)
  })

  it.each([
    ['', 'Type a line first'],
    ['a = ', 'Something is missing after “=”'],
    ['a = g sin', 'sin needs an angle'],
    ['a = g sin θ +', 'missing after “+”'],
    ['a = g (sinθ - μcosθ', 'never closes'],
    ['a = g sinθ)', 'never opened'],
    ['a = q sinθ', 'I can\'t read “q”'],
    ['a', 'Add what it equals'],
    ['5 = 3', 'Start with what you’re finding'],
    ['a = g / 0', 'divides by zero'],
  ])('explains what is wrong with "%s"', (text, message) => {
    expect(() => readLine(text)).toThrow(LineError)
    expect(() => readLine(text)).toThrow(message)
  })
})

describe('right answers', () => {
  it.each([
    'a = g sinθ - μ g cosθ', 'a = g(sinθ - μcosθ)', 'g sinθ - μ g cosθ', 'g sinθ - μ g cosθ = a',
    'a = (mg sinθ - μ mg cosθ)/m', 'a = (mgsinθ - f)/m', 'a = Fnet/m', 'a = g sinθ - μN/m', 'a = g cos(90 - θ) - μ g sin(90 - θ)',
    'mg sinθ - μ mg cosθ = ma', 'ma = mg sinθ - μN', 'mg sinθ - f = ma',
    'a = 9.8 sin30 - 0.2(9.8)cos30', 'a = 9.81 sin30 - 0.2*9.81*cos30', 'a = 10 sin 30 - 0.2*10 cos 30',
    'a = 9.8(1/2) - 0.2(9.8)(√3/2)', 'a = 9.8(0.5) - 0.2(9.8)(0.866)', 'a = 4.9 - 1.7', 'a = 4.9 - 1.697', 'a = (19.6 - 6.79)/4', 'a = (19.6 - 6.8)/4', 'a = 12.8/4',
    'a = 3.2', 'a = 3.20 m/s²', 'a = 3.2 m/s^2', 'a ≈ 3.2', 'a = g sinθ - μ g cosθ = 3.2',
    'N = mg cosθ', 'N = mgcosθ = 33.9', 'N = 33.9 N', 'N = 34', 'N = 4(9.8)cos30', 'n = mg cos theta', 'F_N = W cosθ', 'N - mg cosθ = 0',
    'f = μN', 'f = μ mg cosθ', 'f = 0.2 N', 'f = 6.79 N', 'f = 0.2(33.9)', 'fk = μk N', 'f = 6.8',
    'F = mg sinθ', 'F = mg sinθ - f', 'F = ma', 'F = 19.6', 'F = 12.8 N', 'Fnet = ma', 'Fnet = mg sinθ - μ mg cosθ', 'ΣF = 12.8', 'Fnet = 12.81',
    'Fg = mg', 'W = 39.2 N',
  ])('%s', (text) => {
    const reading = readLine(text)
    expect(reading).toMatchObject({ right: true, slips: [] })
    expect(reading.claim(GIVEN)).toBeCloseTo(textbook(reading.quantity, GIVEN), 6)
  })
})

describe('classic slips', () => {
  const cases: [string, Quantity, SlipId[]][] = [
    ['a = g cosθ - μ g sinθ', 'a', ['pull-cos', 'friction-sin']],
    ['a = 9.8 cos30 - 0.2(9.8) sin30', 'a', ['pull-cos', 'friction-sin']],
    ['a = g cosθ', 'a', ['pull-cos', 'friction-missing']],
    ['a = g cosθ - μ g cosθ', 'a', ['pull-cos']],
    ['a = g sinθ', 'a', ['friction-missing']],
    ['a = g sinθ + μ g cosθ', 'a', ['friction-sign']],
    ['a = g sinθ - μ g', 'a', ['friction-flat']],
    ['a = g sinθ - μ g sinθ', 'a', ['friction-sin']],
    ['a = g', 'a', ['pull-all', 'friction-missing']],
    ['a = g sinθ - μ m g cosθ', 'a', ['friction-heavy']],
    ['a = g sinθ - f', 'a', ['friction-heavy']],
    ['a = mg sinθ - μ mg cosθ', 'a', ['is-force']],
    ['a = mg sinθ', 'a', ['friction-missing', 'is-force']],
    ['a = μ g cosθ - g sinθ', 'a', ['backwards']],
    ['a = g sinθ - μ', 'a', ['friction-bare']],
    ['N = mg', 'N', ['normal-flat']],
    ['N = mg sinθ', 'N', ['normal-sin']],
    ['N = g cosθ', 'N', ['no-mass']],
    ['N = mg/cosθ', 'N', ['normal-over']],
    ['f = μ mg', 'f', ['friction-flat']],
    ['f = μ mg sinθ', 'f', ['friction-sin']],
    ['f = μ', 'f', ['friction-bare']],
    ['f = N', 'f', ['friction-no-mu']],
    ['F = mg cosθ', 'F', ['pull-cos']],
    ['F = mg', 'F', ['pull-all']],
    ['Fnet = mg sinθ + f', 'Fnet', ['friction-sign']],
    ['Fnet = mg cosθ - μ mg sinθ', 'Fnet', ['pull-cos', 'friction-sin']],
    ['ma = mg cosθ - μ mg sinθ', 'a', ['pull-cos', 'friction-sin']],
  ]
  it.each(cases)('%s', (text, quantity, slips) => {
    const reading = readLine(text)
    expect(reading).toMatchObject({ quantity, right: false, number: null })
    expect([...reading.slips].sort()).toEqual([...slips].sort())
  })

  const numbers: [string, SlipId[]][] = [
    ['a = 6.6', ['friction-sign']],
    ['a = 7.51', ['pull-cos', 'friction-sin']],
    ['a = 8.49', ['pull-cos', 'friction-missing']],
    ['a = 4.9', ['friction-missing']],
    ['a = 2.94', ['friction-flat']],
    ['a = 12.8', ['is-force']],
    ['a = 3.92', ['friction-sin']],
    ['a = -3.2', ['backwards']],
    ['a = 9.8', ['pull-all', 'friction-missing']],
    ['a = -9.99', ['radians']],
    ['N = 39.2', ['normal-flat']],
    ['N = 19.6 N', ['normal-sin']],
    ['N = 6.05', ['radians']],
    ['f = 7.84', ['friction-flat']],
  ]
  it.each(numbers)('works out where the number in "%s" came from', (text, slips) => {
    const reading = readLine(text)
    expect(reading).toMatchObject({ right: false, number: 'matched', tiltable: true })
    expect([...reading.slips].sort()).toEqual([...slips].sort())
  })

  it('says so when it has no idea where a number came from', () => {
    expect(readLine('a = 5.77')).toMatchObject({ right: false, number: 'unknown', tiltable: false, slips: [] })
  })

  it('spots a right equation with a wrong number after it', () => {
    expect(readLine('a = g sinθ - μ g cosθ = 5.1')).toMatchObject({ right: false, number: 'slipped' })
  })

  it('finds the first wrong part of a long line', () => {
    expect(readLine('a = g cosθ = 8.49')).toMatchObject({ right: false, slips: expect.arrayContaining(['pull-cos']) })
  })

  it('still reads a wrong formula that is not on the list', () => {
    const reading = readLine('a = g sin²θ')
    expect(reading).toMatchObject({ right: false, slips: [], tiltable: true })
    expect(reading.claim({ ...GIVEN, theta: 90 })).toBeCloseTo(9.8)
  })
})
