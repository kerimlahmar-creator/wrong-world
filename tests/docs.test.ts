/** Judges read the README. So what it claims has to be true. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LINK } from '../src/page/link.ts'

const read = (path: string) => readFileSync(path, 'utf8')
const README = read('README.md')

/**
 * Can everyone open the whiteboard on claude.ai? A test can't find out, because claude.ai shows a program the same page for every link.
 * So whoever shares that page changes this to true. Then the test below says what has to change with it.
 * On December 28, 2026, only Kerim could open it.
 */
const SHARED = false

describe('the whiteboard on claude.ai', () => {
  it('has a warning next to its link in the README until it’s shared', () => {
    const places = README.split('\n\n').filter((part) => part.includes(LINK))
    expect(places).not.toEqual([])
    for (const place of places) expect(place.includes('still private'), place).toBe(!SHARED)
  })
})

describe('what the README says about the pictures', () => {
  it('names both things that Claude writes for them', () => {
    const shown = read('src/examples/answers/ramp-check.txt')
    expect(shown).toMatch(/<line x1="\d+" y1="\d+"/) // a shape, right where Claude put it
    expect(shown).toMatch(/move="[^"]*t\^2/) // a formula, which the code works out
    const claim = README.match(/Claude only writes [^.]+/)?.[0] ?? ''
    expect(claim).toContain('simple shapes')
    expect(claim).toContain('formulas')
  })
  it('doesn’t say that the code works out every point, because that’s only true for a curve', () => {
    expect(README.match(/works out every point(?! of a curve)[^.]*/g) ?? []).toEqual([])
  })
})
