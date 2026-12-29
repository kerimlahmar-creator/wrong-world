import { describe, expect, it } from 'vitest'
import type { Of } from '../src/board/script.ts'
import { lineAt, mistakesLeft, sameMistake } from '../src/teacher/several.ts'

const line = (y: number, is: Of<'read'>['is'], text = `line at ${y}`): Of<'read'> => ({ kind: 'read', text, is, box: { x: 10, y, width: 300, height: 40 }, source: '' })

describe('which line a ring is about', () => {
  it('is the one it goes around', () => {
    expect(lineAt({ x: 40, y: 104, width: 30, height: 30 }, [line(0, 'right'), line(100, 'wrong'), line(200, 'wrong')])).toBe(1)
  })
  it('is a wrong line, when the ring sits a bit too high or too low', () => {
    expect(lineAt({ x: 40, y: 70, width: 30, height: 30 }, [line(50, 'right'), line(100, 'wrong')])).toBe(1)
  })
  it('is in the same column', () => {
    const next = { ...line(100, 'wrong'), box: { x: 500, y: 101, width: 300, height: 40 } }
    expect(lineAt({ x: 540, y: 104, width: 30, height: 30 }, [line(100, 'wrong'), next])).toBe(1)
    expect(lineAt({ x: 40, y: 104, width: 30, height: 30 }, [next, line(100, 'wrong')])).toBe(1)
  })
  it('is nothing on a page without lines', () => {
    expect(lineAt({ x: 40, y: 70, width: 30, height: 30 }, [])).toBe(-1)
    expect(lineAt({ x: 40, y: 70, width: 30, height: 30 }, [{ ...line(0, 'wrong'), box: null }])).toBe(-1)
  })
})

describe('the mistakes that are left', () => {
  const page = `<read box="10,0,310,40" is="right">a</read><read box="10,100,310,140" is="wrong">b</read><read box="10,200,310,240" is="wrong">c</read><read box="10,300,310,340" is="wrong">d</read>
<mark box="40,104,70,134"/><mark box="40,204,70,234"/><mark box="40,304,70,334"/><say>Hm.</say><world class="Math" idea="i">w</world>`
  const fix = '<fix box="40,104,70,134">B</fix>'

  it('come one after another, and keep what was fixed', () => {
    const [next, last] = mistakesLeft([page, `<say>So.</say>${fix}`])
    expect(next!.line).toBe('c')
    expect(last!.line).toBe('d')
    expect(next!.start).toContain('is="right">a</read>')
    expect(next!.start).toContain(fix)
    expect(next!.start).not.toMatch(/<say|<world/)

    // The next lesson starts from there, so it has one less to go.
    const rest = mistakesLeft([`${next!.start}\n<say>And this one.</say>`])
    expect(rest.map((one) => one.line)).toEqual(['d'])
    expect(rest[0]!.start).toContain(fix)
    expect(mistakesLeft([rest[0]!.start])).toEqual([])
  })
  it('can be done in another order', () => {
    const [, last] = mistakesLeft([page])
    expect(mistakesLeft([last!.start]).map((one) => one.line)).toEqual(['c'])
  })
  it('are none when there’s one mistake, or no check at all', () => {
    expect(mistakesLeft(['<read box="10,100,310,140" is="wrong">b</read><mark box="40,104,70,134"/>'])).toEqual([])
    expect(mistakesLeft(['<title>A new one</title>'])).toEqual([])
    expect(mistakesLeft([])).toEqual([])
  })
})

describe('starting the same lesson over', () => {
  const page = `<read box="10,0,310,40" is="right">a</read><read box="10,100,310,140" is="wrong">b</read>
<mark box="40,104,70,134"/><world class="Math" idea="i">w</world><say>Hm.</say><fix box="40,104,70,134">B</fix>`
  it('goes back to the page with its ring, before anything was said or fixed', () => {
    const again = sameMistake(page)!
    expect(again.line).toBe('b')
    expect(again.start).toContain('is="wrong">b</read>')
    expect(again.start).toContain('<mark')
    expect(again.start).not.toMatch(/<say|<world|<fix/)
  })
  it('keeps what an earlier lesson had fixed', () => expect(sameMistake(page.replace('<world', '<fix box="10,0,310,40">A</fix><world'))!.start).toContain('>A</fix>'))
  it('is nothing on a page without a mistake', () => expect(sameMistake('<read box="10,0,310,40" is="right">a</read><say>All good.</say>')).toBeNull())
})
