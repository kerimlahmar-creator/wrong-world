import { describe, expect, it } from 'vitest'
import { createDrawer, type Drawing } from '../src/board/drawing.ts'
import { move } from '../src/board/path.ts'
import { readPicture, readScript, type Of } from '../src/board/script.ts'
import type { Values } from '../src/board/values.ts'
import { writer } from './tools.ts'

const drawer = createDrawer(writer)
/** How big the teacher writes, unless a test is about that. */
const LETTER = 24
/** `others` are the other places the slider can go to. */
const picture = (script: string, width = 400, values: Values = {}, others: Values[] = []) => {
  const { tag } = readScript(script)[0] as Of<'picture'>
  return drawer.picture(readPicture(tag, values), width, 340, LETTER, others.map((v) => readPicture(tag, v).sketch))
}
const spots = (drawing: Drawing) => drawing.marks.flatMap((m) => (m.kind === 'words' ? [{ x: m.x, y: m.y }, { x: m.x + m.width, y: m.y }] : m.line))
const words = (drawing: Drawing) => drawing.marks.flatMap((m) => (m.kind === 'words' ? [m] : []))
const box = '<rect x="40" y="100" width="60" height="40"/>'

describe('pictures', () => {
  it('stays inside the board', () => {
    for (const width of [230, 300, 520, 800]) {
      const all = picture(`<sketch title="A title that is quite long for such a small board">${box}<text x="395" y="20">a label that is too long to fit</text></sketch>`, width)
      expect(Math.min(...spots(all).map((p) => p.x))).toBeGreaterThan(-3)
      expect(Math.max(...spots(all).map((p) => p.x))).toBeLessThan(width + 3)
      expect(Math.max(...spots(all).map((p) => p.y))).toBeLessThan(all.height + 3)
    }
  })

  it('knows where its paper starts, so two pictures can stand at the same height', () => {
    const tops = [picture(`<sketch title="Yours">${box}</sketch>`), picture(`<sketch title="A title over more than one line, which pushes the drawing down"><rect x="40" y="20" width="60" height="20"/>${box}</sketch>`)]
      .map((all) => Math.max(...all.marks.flatMap((m) => (m.kind === 'stroke' ? m.line.map((p) => p.y) : []))) - all.zero)
    expect(tops[0]).toBeCloseTo(tops[1]!, -1)
  })

  it('keeps its size while a slider is dragged', () => {
    const bar = '<sketch width="400" height="300"><rect x="40" y="[250 - tall]" width="60" height="[tall]"/></sketch>'
    const every = [{ tall: 20 }, { tall: 120 }, { tall: 240 }]
    const [first, ...rest] = every.map((now) => picture(bar, 400, now, every))
    for (const all of rest) {
      expect(Math.abs(all.height - first!.height)).toBeLessThan(2) // a hand never draws the same line twice
      expect(Math.abs(all.zero - first!.zero)).toBeLessThan(2)
    }
  })

  it('gets smaller when the board is low', () => {
    const [low, high] = [200, 340].map((tallest) => drawer.picture(readPicture((readScript('<sketch width="400" height="300"><rect x="0" y="0" width="400" height="300"/></sketch>')[0] as Of<'picture'>).tag, {}), 800, tallest, LETTER).height)
    expect(low).toBeLessThan(215)
    expect(high).toBeGreaterThan(330)
  })

  it('leaves out empty paper above and below', () => {
    expect(picture(`<sketch width="400" height="600">${box}</sketch>`, 400).height).toBeLessThan(80)
  })

  it('leaves room for something that falls', () => {
    const all = picture('<sketch width="400" height="300" seconds="2"><g move="0, min(100*t^2, 200)"><rect x="40" y="20" width="40" height="40"/></g></sketch>', 400)
    expect(all.height).toBeGreaterThan(230)
    expect(all.seconds).toBe(2)
  })

  it('moves things the right way, at any size', () => {
    const block = '<sketch width="400" height="200" seconds="3"><g move="50*t, 0"><rect x="20" y="50" width="40" height="40"/></g></sketch>'
    const slide = (width: number, t: number) => { const p = move(picture(block, width).moving[0]!.at(t), { x: 100, y: 60 }); return [Math.round(p.x - 100), Math.round(p.y - 60)] }
    expect(slide(400, 0)).toEqual([0, 0])
    expect(slide(400, 2)).toEqual([100, 0])
    expect(slide(200, 2)).toEqual([50, 0])
  })

  it('slides along a tilted ramp', () => {
    const all = picture('<sketch width="400" height="300"><g transform="rotate(30)"><g move="100*t, 0"><rect x="100" y="0" width="20" height="20"/></g></g></sketch>', 400)
    const p = move(all.moving[0]!.at(1), { x: 0, y: 0 })
    expect([p.x, p.y].map(Math.round)).toEqual([87, 50])
  })

  it('moves a label off a line, but leaves it alone when nothing is in the way', () => {
    const label = (line = '') => words(picture(`<sketch height="200"><rect x="0" y="0" width="400" height="200"/>${line}<text x="100" y="100">here</text></sketch>`, 400))[0]!
    const free = label()
    expect(label('<line x1="0" y1="30" x2="400" y2="30"/>')).toMatchObject({ x: free.x, y: free.y })
    expect(Math.abs(label('<line x1="0" y1="95" x2="400" y2="95"/>').y - free.y)).toBeGreaterThan(free.size * 0.3)
  })
  it('names two curves in different places', () => {
    const names = words(picture('<graph x="0,6.4" y="-1.4,1.4"><curve f="sin(x)" to="6.28">one</curve><curve f="sin(2*x)" to="6.28">two</curve></graph>', 400)).filter((w) => /one|two/.test(w.text))
    expect(names).toHaveLength(2)
    expect(Math.hypot(names[0]!.x - names[1]!.x, names[0]!.y - names[1]!.y)).toBeGreaterThan(15)
  })
  it('moves labels apart', () => {
    const [a, b] = words(picture('<sketch><text x="100" y="100">first</text><text x="100" y="104">second</text></sketch>', 400))
    expect(Math.abs(a!.y - b!.y) >= a!.size * 0.9 || Math.abs(a!.x - b!.x) >= a!.width).toBe(true)
  })
})

describe('two worlds', () => {
  const colors = (script: string) => new Set(picture(script).marks.map((m) => m.color))
  it('puts a little globe next to the names of the student’s world and the real one, in their own color', () => {
    const globe = (script: string) => picture(script).marks.filter((mark) => mark.kind === 'fill' && mark.solid).map((mark) => mark.color)
    expect(globe(`<sketch title="Your world" color="red">${box}</sketch>`)).toEqual(['red', 'red'])
    expect(globe(`<sketch title="The real world" color="green">${box}</sketch>`)).toEqual(['green', 'green'])
  })
  it('leaves any other picture alone', () => {
    expect(colors(`<sketch title="A box">${box}</sketch>`)).toEqual(new Set(['black']))
    expect(colors(`<sketch color="red">${box}</sketch>`)).toEqual(new Set(['black']))
  })
  it('writes a long name next to the little world, and not over it', () => {
    const name = '<sketch title="After the fire, in your world, with one atom left over" color="red">'
    for (const width of [230, 400]) for (const word of words(picture(`${name}${box}</sketch>`, width))) {
      expect(word.x).toBeGreaterThan(LETTER)
      expect(word.x + word.width).toBeLessThanOrEqual(width + 1)
    }
  })
})

describe('writing on the board', () => {
  it('writes everything bigger on a bigger board', () => {
    const sizes = [20, 33].map((letter) => [drawer.words('question', 'Why?', 'blue', 600, letter), drawer.choice('yes', 600, 1, letter)].map((all) => words(all)[0]!.size))
    for (const i of [0, 1]) expect(sizes[1]![i]! / sizes[0]![i]!).toBeCloseTo(1.65, 1)
  })
  it('breaks a long sentence into lines', () => {
    const long = drawer.words('write', 'This is a long sentence that needs more than one line on a small board.', 'black', 300, LETTER)
    expect(new Set(words(long).map((w) => w.y)).size).toBeGreaterThan(2)
    expect(Math.max(...words(long).map((w) => w.x + w.width))).toBeLessThanOrEqual(300)
  })
  it('finds a few of the student’s words, on every row they’re on', () => {
    const said = drawer.words('answer', 'No, look at flat ground. There cos is 1, so your block would slide away by itself.', 'purple', 300, LETTER)
    const rows = words(said)
    expect(rows.length).toBeGreaterThan(2)
    const [spot, ...more] = drawer.find(said, 'look at')
    expect(more).toEqual([])
    const wide = (text: string) => writer.measure(text, rows[0]!.size)
    expect(spot!.x).toBeCloseTo(wide('No, '))
    expect(spot!.width).toBeCloseTo(wide('look at'))
    // Commas and capital letters don't matter, and neither does where a row ends.
    expect(drawer.find(said, 'there cos is 1 so your block would slide away').length).toBeGreaterThan(1)
    expect(drawer.find(said, 'use sine')).toEqual([])
    expect(drawer.find(said, '...')).toEqual([])
  })
  it('draws a line under a title', () => expect(drawer.words('title', 'Look here', 'black', 600, LETTER).marks.filter((m) => m.kind === 'stroke')).toHaveLength(1))
  it('puts a box around an answer to choose, big enough for a finger', () => {
    for (const text of ['2', '$\\frac{1}{2}$', 'the size of the pieces', 'x^2 + 9']) {
      const all = drawer.choice(text, 300, 1, LETTER)
      const frame = all.marks.find((m) => m.kind === 'stroke')!
      const edges = (frame as { line: { x: number; y: number }[] }).line
      for (const word of words(all)) {
        expect(word.x, text).toBeGreaterThan(Math.min(...edges.map((p) => p.x)))
        expect(word.x + word.width, text).toBeLessThan(Math.max(...edges.map((p) => p.x)))
      }
      expect(all.width).toBeLessThanOrEqual(300)
      expect(Math.min(all.width, all.height)).toBeGreaterThanOrEqual(44)
    }
  })
  it('makes a long formula smaller instead of running off the board', () => {
    const [short, long] = ['x = 1', 'x = 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12'].map((text) => drawer.words('math', text, 'black', 400, LETTER))
    expect(words(long!)[0]!.size).toBeLessThan(words(short!)[0]!.size)
  })
})
