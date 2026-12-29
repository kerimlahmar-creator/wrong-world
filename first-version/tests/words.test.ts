import { describe, expect, it } from 'vitest'
import { readLine } from '../src/physics/line.ts'
import { tellingScene } from '../src/physics/scene.ts'
import { slipsFor } from '../src/physics/slips.ts'
import { STEPS, whatYouSee, whereTheNumberCameFrom, why } from '../src/words.ts'

const show = (typed: string) => {
  const reading = readLine(typed)
  const scene = tellingScene(reading)
  return { reading, scene, ...whatYouSee(reading, scene), why: why(reading) }
}

describe('which ramp shows a mistake', () => {
  it.each([
    ['a = g cosθ - μ g sinθ', 'moves-on-flat', 0],
    ['a = g cosθ', 'moves-on-flat', 0],
    ['a = g sinθ + μ g cosθ', 'moves-on-flat', 0],
    ['a = g sinθ', 'ignores-grip', 30],
    ['a = g sinθ - μ g', 'hangs', 90],
    ['a = mg sinθ - μ mg cosθ', 'outfalls', 90],
    ['a = μ g cosθ - g sinθ', 'uphill', 30],
    ['a = (g sinθ - μ g cosθ)/m', 'floats-down', 90],
    ['N = mg', 'lifts-off', 60],
    ['N = mg sinθ', 'sinks', 30],
    ['a = 5.77', 'faster', 30],
    ['a = 2', 'slower', 30],
    ['a = 0', 'stuck', 30],
    ['a = g sinθ - μ g cosθ', 'match', 30],
  ])('%s: %s', (typed, event, theta) => {
    const { scene } = show(typed)
    expect(scene.event).toBe(event)
    expect(scene.situation.theta).toBe(theta)
  })
})

describe('what the page says', () => {
  it('has words for every slip', () => {
    for (const quantity of ['a', 'N', 'f', 'F', 'Fnet', 'Fg'] as const) {
      for (const { slips } of slipsFor(quantity)) {
        const reading = { typed: '', quantity, claim: () => 0, right: false, slips, number: null, tiltable: true }
        for (const line of why(reading)) expect(line).toMatch(/[.]$/)
      }
    }
  })

  it('never gives the answer away before a fix has been tried', () => {
    for (const typed of ['a = g cosθ', 'a = 7.51', 'a = g sinθ', 'N = mg', 'f = μ mg', 'a = 5.77', 'a = g sinθ - μ g cosθ = 9']) {
      const { seen, ask, reading } = show(typed)
      expect(`${seen} ${ask} ${whereTheNumberCameFrom(reading) ?? ''}`).not.toMatch(/3\.2|33\.9|6\.79|mg cos|g sin θ −/)
    }
  })

  it('says where a number probably came from', () => {
    expect(whereTheNumberCameFrom(readLine('a = 7.51'))).toContain('a = g cos θ − μg sin θ')
    expect(whereTheNumberCameFrom(readLine('a = -9.99'))).toContain('radian')
    expect(whereTheNumberCameFrom(readLine('a = 5.77'))).toBeNull()
    expect(whereTheNumberCameFrom(readLine('a = 3.2'))).toBeNull()
  })

  it('ends the steps at the right answer', () => {
    expect(STEPS.map((step) => step.math)).toEqual([
      'mg sin θ = 19.6 N', 'N = mg cos θ = 33.9 N', 'f = μN = 6.79 N', 'mg sin θ − μmg cos θ = ma', 'a = g sin θ − μg cos θ = 3.20 m/s²',
    ])
  })
})
