import { describe, expect, it } from 'vitest'
import type { Point } from '../src/board/path.ts'
import { drawingsIn, sameDrawing } from '../src/board/work.ts'
import { lift, type Pixels } from '../src/page/lift.ts'
import { shapeOf, straighten, type Corners } from '../src/page/straighten.ts'

type Color = [number, number, number]

/** A made-up photo. `at` says what color each pixel has. */
function photo(width: number, height: number, at: (x: number, y: number) => Color): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data.set([...at(x, y), 255], i)
  return { data, width, height }
}

const PAPER: Color = [238, 234, 226]
const PENCIL: Color = [70, 68, 66]
/** An "L", 26 pixels tall. */
const isL = (x: number, y: number) => x >= 0 && y >= 0 && x < 18 && y < 26 && (x < 4 || y >= 22)
/** Three rows of six letters. */
const isLetter = (x: number, y: number) => {
  const [column, row] = [Math.floor((x - 40) / 50), Math.floor((y - 60) / 80)]
  return column >= 0 && column < 6 && row >= 0 && row < 3 && isL(x - 40 - column * 50, y - 60 - row * 80)
}
const dim = (color: Color, light: number) => color.map((c) => c * light) as Color

describe('lifting the writing off a photo', () => {
  it('finds every letter, also in the shadow', () => {
    const { bits } = lift(photo(400, 340, (x, y) => dim(isLetter(x, y) ? PENCIL : PAPER, 1 - 0.55 * (x / 400))))
    expect(bits).toHaveLength(18)
    expect(bits.every((bit) => bit.color === 'black' && bit.bottom - bit.top > 22 && bit.right - bit.left > 14)).toBe(true)
  })

  it('leaves the lines of the paper behind, but not the letters on them', () => {
    const { bits } = lift(photo(400, 340, (x, y) => (isLetter(x, y) ? PENCIL : y % 34 < 2 ? [176, 200, 222] : x > 24 && x < 27 ? [226, 160, 160] : PAPER)))
    expect(bits).toHaveLength(18)
  })

  it('keeps a table the student drew, from one side of the photo to the other', () => {
    const isTable = (x: number, y: number) => x > 14 && x < 386 && y > 40 && y < 298 && ((y - 42) % 84 < 4 || (x - 15) % 92 < 4)
    for (const paper of [false, true]) { // plain paper, and lined paper
      const { bits } = lift(photo(400, 340, (x, y) => (isTable(x, y) || isLetter(x, y) ? PENCIL : paper && y % 34 < 2 ? [176, 200, 222] : PAPER)))
      const [table] = bits.sort((a, b) => b.size - a.size)
      expect([table!.left, table!.right, table!.top, table!.bottom]).toEqual([expect.closeTo(15, -1), expect.closeTo(386, -1), expect.closeTo(42, -1), expect.closeTo(298, -1)])
      // Four lines across and five down.
      expect(table!.size).toBeGreaterThan(9000)
    }
  })

  it('keeps a box, a fraction and an equals sign, even when they’re as pale as printed lines', () => {
    const pale: Color = [176, 182, 200]
    const lines = [[60, 60, 200, 'x'], [60, 150, 200, 'x'], [60, 60, 90, 'y'], [260, 60, 92, 'y'], [90, 104, 70, 'x'], [180, 96, 40, 'x'], [180, 108, 40, 'x']] as const
    const isMine = (x: number, y: number) => lines.some(([left, top, long, way]) => (way === 'x' ? x >= left && x < left + long && y >= top && y < top + 3 : x >= left && x < left + 3 && y >= top && y < top + long))
    const { owner } = lift(photo(320, 260, (x, y) => (isMine(x, y) ? pale : isL(x - 100, y - 72) || isL(x - 100, y - 114) || isL(x - 60, y - 190) || isL(x - 100, y - 190) ? PENCIL : PAPER)))
    let [have, all] = [0, 0]
    for (let y = 0; y < 260; y++) for (let x = 0; x < 320; x++) if (isMine(x, y)) { all++; if (owner[y * 320 + x]) have++ }
    expect(have / all).toBeGreaterThan(0.9)
  })

  it('keeps the squares of graph paper, because they count', () => {
    const { bits } = lift(photo(400, 340, (x, y) => (isLetter(x, y) ? PENCIL : x % 20 < 2 || y % 20 < 2 ? [170, 190, 205] : PAPER)))
    expect(Math.max(...bits.map((bit) => bit.right - bit.left))).toBeGreaterThan(300)
  })

  it('picks the marker that looks like the pen', () => {
    const pens: Color[] = [[60, 60, 64], [40, 70, 190], [200, 40, 45], [30, 130, 70], [120, 50, 170], [215, 120, 30]]
    const { bits } = lift(photo(400, 200, (x, y) => (isLetter(x, y) ? pens[Math.floor((x - 40) / 50)]! : PAPER)))
    expect(bits.filter((bit) => bit.top < 100).sort((a, b) => a.left - b.left).map((bit) => bit.color)).toEqual(['black', 'blue', 'red', 'green', 'purple', 'orange'])
  })

  it('gives a whole line of dark blue writing one color, the way it looks from an angle', () => {
    // Every other letter looks nearly black, and next to them there's a black pen.
    const pen = (x: number, y: number): Color => (y > 210 ? [60, 60, 62] : Math.floor((x - 40) / 50) % 2 ? [62, 68, 80] : [48, 60, 92])
    const { bits } = lift(photo(400, 340, (x, y) => (isLetter(x, y) ? pen(x, y) : PAPER)))
    expect(bits.sort((a, b) => a.top - b.top).map((bit) => bit.color)).toEqual([...Array(12).fill('blue'), ...Array(6).fill('black')])
  })

  it('gives a minus the color of the letters around it, but only when they agree', () => {
    const isMinus = (x: number, y: number) => x >= 114 && x < 132 && y % 80 >= 72 && y % 80 < 75 && y > 60 && y < 300
    // The second row was written with two pens.
    const pen = (x: number, y: number): Color => (y > 130 && y < 210 && x > 135 ? [200, 40, 45] : [40, 70, 190])
    const { bits } = lift(photo(400, 340, (x, y) => (isLetter(x, y) ? pen(x, y) : isMinus(x, y) ? [84, 88, 96] : PAPER)))
    const thin = bits.filter((bit) => bit.bottom - bit.top < 8).sort((a, b) => a.top - b.top)
    expect(thin.map((bit) => bit.color)).toEqual(['blue', 'black', 'blue'])
  })

  it('turns light writing on a dark screen around, and keeps its colors', () => {
    const [SCREEN, CHALK, RED]: Color[] = [[24, 26, 30], [232, 232, 236], [255, 120, 110]]
    // Most of a page is empty, so there's a lot of screen and little writing.
    const { bits } = lift(photo(1200, 900, (x, y) => (isLetter(x, y) ? (y < 100 ? RED : CHALK) : SCREEN)))
    expect(bits).toHaveLength(18)
    expect(bits.map((bit) => bit.color).sort()).toEqual([...Array(12).fill('black'), ...Array(6).fill('red')])
  })
  it('still reads a page in a dim room, or on a dark desk', () => {
    expect(lift(photo(400, 340, (x, y) => dim(isLetter(x, y) ? PENCIL : PAPER, 0.4))).bits).toHaveLength(18)
    const onDesk = lift(photo(900, 700, (x, y) => (x > 250 && x < 650 && y > 180 && y < 520 ? (isLetter(x - 250, y - 180) ? PENCIL : PAPER) : [60, 44, 34])))
    expect(onDesk.bits.filter((bit) => bit.right - bit.left < 24 && bit.bottom - bit.top < 32 && bit.color === 'black').length).toBeGreaterThanOrEqual(18)
  })

  it('finds nothing on an empty page', () => expect(lift(photo(200, 200, () => PAPER)).bits).toEqual([]))
})

describe('making a page straight', () => {
  /** A page that a phone sees from an angle, on a dark desk. */
  const corners: Corners = [{ x: 90, y: 30 }, { x: 250, y: 36 }, { x: 300, y: 218 }, { x: 40, y: 210 }]

  it('puts the corners in the corners', () => {
    // Every pixel says where it came from: red is how far right, and green is how far down.
    const straight = straighten(photo(340, 250, (x, y) => [x * 0.7, y, 0]), corners, 170, 220)
    const from = (x: number, y: number) => { const i = 4 * (y * 170 + x); return { x: straight.data[i]! / 0.7, y: straight.data[i + 1]! } }
    ;[from(0, 0), from(169, 0), from(169, 219), from(0, 219)].forEach((p, i) => expect(Math.hypot(p.x - corners[i]!.x, p.y - corners[i]!.y)).toBeLessThan(4))
    // The middle of a page is where its diagonals cross, from any angle.
    const middle = from(85, 110)
    const crooked = ([a, b]: [Point, Point]) => Math.abs((b.x - a.x) * (middle.y - a.y) - (b.y - a.y) * (middle.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)
    expect(crooked([corners[0], corners[2]])).toBeLessThan(3)
    expect(crooked([corners[1], corners[3]])).toBeLessThan(3)
  })

  it('knows the shape of letter paper, both ways up', () => {
    const sheet = (w: number, h: number): Corners => [{ x: 500 - w / 2, y: 400 - h / 2 }, { x: 500 + w / 2, y: 400 - h / 2 }, { x: 500 + w / 2, y: 400 + h / 2 }, { x: 500 - w / 2, y: 400 + h / 2 }]
    expect(shapeOf(sheet(425, 550), 1000, 800)).toBeCloseTo(8.5 / 11)
    expect(shapeOf(sheet(550, 425), 1000, 800)).toBeCloseTo(11 / 8.5)
    expect(shapeOf(sheet(400, 400), 1000, 800)).toBeCloseTo(1)
  })

  it('doesn’t take a tall page for a wide one when it knows the lens', () => {
    // A page across from a phone that's 14 centimeters high. Its corners are a few pixels off, like always.
    const corners: Corners = [{ x: 643, y: 359 }, { x: 1253, y: 350 }, { x: 1602, y: 806 }, { x: 346, y: 819 }]
    expect(shapeOf(corners, 1920, 1080)).toBeCloseTo(11 / 8.5)
    expect(shapeOf(corners, 1920, 1080, 'main')).toBeCloseTo(8.5 / 11)
  })
})

describe('opening the page', () => {
  const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
  const LETTER = 20
  /** Two rows of a table, its lines, and the sum below it. */
  const [first, second, sum] = [box(10, 100, 300, 24), box(10, 140, 280, 24), box(60, 200, 100, 24)]
  const table = box(40, 94, 200, 76)

  it('keeps the rows of a table together', () => {
    expect(sameDrawing([first], [second, sum], [table, first], LETTER)).toEqual([second])
    // Above or below the table, it opens right there.
    expect(sameDrawing([first, second], [sum], [table], LETTER)).toEqual([])
    expect(sameDrawing([box(10, 60, 100, 24)], [first, second, sum], [table], LETTER)).toEqual([])
  })
  it('isn’t held back by a border, a letter that hangs down, or a sketch next to the lines', () => {
    for (const thin of [box(150, 0, 3, 600), box(80, 104, 14, 70), box(320, 90, 120, 120)]) expect(sameDrawing([first], [second, sum], [thin], LETTER)).toEqual([])
  })
  it('sees arrows and boxes that are close together as one sketch', () => {
    const [block, up, side] = [box(100, 100, 60, 60), box(126, 42, 10, 56), box(164, 126, 50, 10)]
    const far = box(400, 100, 70, 70)
    expect(drawingsIn([block, up, side, far, box(300, 20, 12, 20)], LETTER, 600)).toEqual([box(100, 42, 60, 118), far])
    expect(drawingsIn([box(300, 0, 3, 590)], LETTER, 600)).toEqual([])
  })
})
