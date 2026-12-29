import { describe, expect, it } from 'vitest'
import { describeEnding, LONGEST, placeAt, plan } from '../src/draw/run.ts'
import { readLine } from '../src/physics/line.ts'
import { GIVEN, realMotion, textbook } from '../src/physics/ramp.ts'
import { tellingScene, whatHappens } from '../src/physics/scene.ts'

const run = (line: string) => plan(tellingScene(readLine(line)))

describe('a run', () => {
  it('follows distance = ½at²', () => {
    const { scene, start, real } = run('a = g sinθ - μ g cosθ')
    const half = placeAt(scene.real, real, start, 0.5)
    expect(half.along - start).toBeCloseTo((3.2026 * 0.25) / 2, 3)
  })

  it('stops at the bumper, at the same moment in both worlds if the line is right', () => {
    const { yours, real, scene, start } = run('a = g sinθ - μ g cosθ')
    expect(yours).toEqual(real)
    expect(placeAt(scene.real, real, start, 99)).toEqual(placeAt(scene.real, real, start, real.time))
  })

  it.each([
    ['a = g cosθ', 'arrives', 'stays'],
    ['a = μ g cosθ - g sinθ', 'uphill', 'arrives'],
    ['N = mg', 'lifts-off', 'arrives'],
    ['N = mg sinθ', 'sinks', 'arrives'],
    ['a = g sinθ - μ g', 'stays', 'arrives'],
  ])('%s: yours %s, real %s', (line, yours, real) => {
    const result = run(line)
    expect([result.yours.kind, result.real.kind]).toEqual([yours, real])
    expect(result.length).toBeLessThanOrEqual(LONGEST)
    expect(describeEnding(result.yours, 30)).not.toContain('Infinity')
  })
})

describe('the real world', () => {
  it('holds the block still when the ramp isn’t steep enough', () => {
    expect(realMotion({ ...GIVEN, theta: 10 }).along).toBe(0)
    expect(realMotion({ ...GIVEN, theta: 0 }).along).toBe(0)
    expect(realMotion({ ...GIVEN, theta: 12 }).along).toBeGreaterThan(0) // tan 12° is just over 0.2
  })

  it('drops the block like a ball when the ramp is straight up, whatever its mass', () => {
    for (const m of [1, 4, 10]) expect(realMotion({ ...GIVEN, theta: 90, m }).along).toBeCloseTo(9.8)
  })

  it('gives the homework answer', () => {
    expect(textbook('a', GIVEN)).toBeCloseTo(3.2026, 3)
  })
})

describe('right lines', () => {
  it('never come apart from the real world, on any ramp', () => {
    for (const line of ['a = g sinθ - μ g cosθ', 'N = mg cosθ', 'f = μN', 'F = mg sinθ', 'Fnet = ma']) {
      const reading = readLine(line)
      for (let theta = 0; theta <= 90; theta += 5) for (const mu of [0, 0.35, 1]) for (const m of [1, 7]) {
        expect(whatHappens(reading, { ...GIVEN, theta, mu, m }).event).toBe('match')
      }
    }
  })
})
