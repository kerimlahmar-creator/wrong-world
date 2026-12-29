import { describe, expect, it } from 'vitest'
import type { Point } from '../src/board/path.ts'
import { findPages, onPage, toPage, type Picture } from '../src/page/find.ts'
import { createFollow, type Source, type Trouble } from '../src/page/follow.ts'
import { createHold } from '../src/page/hold.ts'
import { createKeep } from '../src/page/keep.ts'
import { upright } from '../src/page/upright.ts'
import { createVote } from '../src/page/vote.ts'

/** With fewer points than this, "there's no page" wins. */
const NOTHING = 12

type Color = [number, number, number]
const [PAPER, WOOD, INK, SKIN]: Color[] = [[238, 234, 226], [107, 74, 48], [40, 44, 70], [205, 150, 120]]

/** A made-up picture. `at` says what color each pixel has. */
function draw(width: number, height: number, at: (x: number, y: number) => Color): Picture {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data.set([...at(x, y), 255], i)
  return { data, width, height }
}
const isIn = (corners: Point[]) => (x: number, y: number) => corners.every((a, i) => { const b = corners[(i + 1) % 4]!; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0 })
/** How far the corners are off, when either one may be the first. */
const off = (found: Point[], corners: Point[]) => Math.min(...[0, 1, 2, 3].map((turn) => Math.max(...found.map((p, i) => Math.hypot(p.x - corners[(i + turn) % 4]!.x, p.y - corners[(i + turn) % 4]!.y)))))

describe('finding the page', () => {
  const corners = [{ x: 210, y: 262 }, { x: 420, y: 258 }, { x: 520, y: 420 }, { x: 130, y: 428 }], isPage = isIn(corners)
  /** A white shirt leans over the desk. It's round, and it has folds. */
  const shirt = (x: number, y: number): Color | null => { const fold = 25 * Math.abs(Math.sin(x / 23 + y / 41)); return ((x - 320) / 210) ** 2 + ((y - 20) / 190) ** 2 < 1 ? [236 - fold, 236 - fold, 238 - fold] : null }
  const room = (x: number, y: number): Color => shirt(x, y) ?? (y > 200 ? WOOD : [150, 160, 170])

  it('finds it from an angle', () => {
    const corners = [{ x: 90, y: 30 }, { x: 250, y: 36 }, { x: 300, y: 218 }, { x: 40, y: 210 }], inside = isIn(corners)
    const [best] = findPages(draw(340, 250, (x, y) => (inside(x, y) ? PAPER : WOOD)))
    expect(best!.score).toBeGreaterThan(NOTHING)
    expect(off(best!.corners, corners)).toBeLessThan(10)
  })

  it('finds one with narrow lines on it, even far away', () => {
    for (const size of [0.3, 0.5, 1]) {
      const [right, bottom] = [112 + 262 * size, 12 + 337 * size]
      const [best] = findPages(draw(480, 360, (x, y) => (x < 112 || y < 12 || x >= right || y >= bottom ? WOOD : Math.round((y - 12) / size) % 12 ? PAPER : [205, 215, 230])))
      expect(best!.score).toBeGreaterThan(NOTHING)
      expect(off(best!.corners, [{ x: 112, y: 12 }, { x: right, y: 12 }, { x: right, y: bottom }, { x: 112, y: bottom }])).toBeLessThan(10)
    }
  })

  it('takes the page, and not the white shirt behind it', () => {
    const [best] = findPages(draw(640, 480, (x, y) => (isPage(x, y) ? PAPER : room(x, y))))
    expect(best!.score).toBeGreaterThan(NOTHING)
    expect(off(best!.corners, corners)).toBeLessThan(14)
  })

  it('doesn’t take a white shirt for a page', () => {
    const [best] = findPages(draw(640, 480, room))
    expect(best?.score ?? 0).toBeLessThan(NOTHING)
  })

  it('takes the page when its near edge is at the very rim of the picture, and a big white shirt is in the middle', () => {
    const corners = [{ x: 118, y: 361 }, { x: 248, y: 367 }, { x: 403, y: 652 }, { x: -31, y: 638 }], isPage = isIn(corners)
    const [best] = findPages(draw(360, 640, (x, y) => (isPage(x, y) ? PAPER : (y < 315 && shirt(x + 115, y - 140)) || (y > 250 ? WOOD : [150, 150, 146]))))
    expect(best!.score).toBeGreaterThan(NOTHING)
    const far = corners.slice(0, 2).map((c) => Math.min(...best!.corners.map((p) => Math.hypot(p.x - c.x, p.y - c.y))))
    expect(Math.max(...far)).toBeLessThan(10)
  })

  it('sees no edges when the page fills the picture', () => expect(findPages(draw(340, 250, () => PAPER))).toEqual([]))
})

describe('holding on to the page', () => {
  const corners = [{ x: 300, y: 200 }, { x: 640, y: 210 }, { x: 760, y: 480 }, { x: 180, y: 470 }]
  /** Where the corners are after the page slid over the desk, by this part of its own size. */
  const place = onPage(corners), moved = (by: number) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => place(u! + by, v! + by / 2))

  it('follows it when it slides, also with an arm on two of its sides', () => {
    const hold = createHold(corners, 0.77)
    for (let k = 0; k <= 8; k++) {
      const inside = isIn(moved(0.008 * k)), isArm = (x: number, y: number) => Math.abs(y - 330 + (x - 560) * 0.5) < 60 && x > 500
      hold.look(draw(960, 540, (x, y) => (isArm(x, y) ? [90, 100, 140] : inside(x, y) ? PAPER : WOOD)), () => true)
    }
    expect(off(corners, moved(0.064))).toBeGreaterThan(20)
    expect(off(hold.corners, moved(0.064))).toBeLessThan(5)
  })

  it('doesn’t think the page moves when only a corner outside of the picture sways', () => {
    // The camera is so close that two corners are far outside, and its picture has some noise.
    const close = [{ x: 330, y: 120 }, { x: 660, y: 124 }, { x: 1080, y: 760 }, { x: -160, y: 750 }], inside = isIn(close), hold = createHold(close, 0.77)
    const moves = Array.from({ length: 12 }, (_, k) => hold.look(draw(960, 540, (x, y) => (inside(x, y) ? PAPER : WOOD).map((c) => c + (((x * 31 + y * 17 + k * 101) * 7919) % 23) - 11) as Color)).moved)
    expect(moves.slice(1)).toEqual(Array(11).fill(0))
  })
})

describe('remembering the page', () => {
  const [WIDTH, HEIGHT, LOOK] = [640, 832, 430]
  /** An "L", 26 pixels tall. Every letter has its own place on the line. */
  const isLetter = (n: number, x: number, y: number) => { const [dx, dy] = [x - 60 - n * 40, y - 100]; return dx >= 0 && dy >= 0 && dx < 18 && dy < 26 && (dx < 4 || dy >= 22) }
  type Look = { letters: number; hand?: [x: number, y: number]; light?: number }
  /** The page as the camera sees it. A hand is round, its arm goes down to the edge, and it casts a soft shadow. */
  const see = ({ letters, hand, light = 1 }: Look) => draw(WIDTH, HEIGHT, (x, y) => {
    const far = hand ? Math.hypot(x - hand[0], y - hand[1]) : 1e9, arm = hand !== undefined && y > hand[1] && Math.abs(x - hand[0] - (y - hand[1]) * 0.3) < 50
    if (far < 46 || arm) return SKIN.map((c) => c * light) as Color
    let color = PAPER
    if (y > 98 && y < 128) for (let n = 0; n < letters; n++) if (isLetter(n, x, y)) color = INK
    const shade = light * (far < 80 ? 0.86 + (0.14 * (far - 46)) / 34 : 1)
    return color.map((c) => c * shade) as Color
  }).data
  /** Which letters are on the page we have, and how much there is that nobody wrote. */
  const read = (scan: Uint8ClampedArray) => {
    const [have, all] = [new Array(12).fill(0), new Array(12).fill(0)]
    let junk = 0
    for (let y = 24; y < HEIGHT - 24; y++) for (let x = 24; x < WIDTH - 24; x++) {
      const dark = scan[4 * (y * WIDTH + x) + 1]! < 150, n = Math.floor((x - 60) / 40)
      if (n >= 0 && n < 12 && isLetter(n, x, y)) { all[n]++; if (dark) have[n]++ } else if (dark && !(n >= 0 && n < 12 && y > 96 && y < 130)) junk++
    }
    return { letters: have.map((h, n) => h / all[n] > 0.8), junk }
  }
  const count = (list: boolean[]) => list.filter(Boolean).length

  it('adds letters while somebody is still writing, and never the hand', () => {
    const keep = createKeep(WIDTH, HEIGHT)
    keep.add(see({ letters: 3 }), 0)
    const seen: number[] = []
    for (let k = 1; k <= 24; k++) {
      const letters = 3 + Math.floor(k / 3)
      // The hand goes along with the pen, and it's never quite still.
      keep.add(see({ letters, hand: [60 + letters * 40 + 34 + 5 * Math.sin(k * 2.1), 150 + 5 * Math.cos(k * 1.7)] }), k * LOOK)
      const { letters: have, junk } = read(keep.scan())
      expect(junk).toBe(0)
      seen.push(count(have))
    }
    // Some of the last ones are still under the hand.
    expect(seen.at(-1)).toBeGreaterThanOrEqual(7)
    expect(seen[14]).toBeGreaterThan(3)
  }, 20_000)

  it('isn’t fooled when it gets darker, and lets go of what was erased', () => {
    const keep = createKeep(WIDTH, HEIGHT)
    for (let k = 0; k < 3; k++) keep.add(see({ letters: 6 }), k * LOOK)
    expect(keep.add(see({ letters: 6, light: 0.6 }), 3 * LOOK).changed).toEqual([])
    for (let k = 4; k < 14; k++) keep.add(see({ letters: 4 }), k * LOOK)
    expect(read(keep.scan())).toEqual({ letters: [...Array(4).fill(true), ...Array(8).fill(false)], junk: 0 })
  }, 20_000)

  it('keeps a word at the very top, but not the desk along the edge, or the holes of a notebook', () => {
    const keep = createKeep(WIDTH, HEIGHT), isHole = (x: number, y: number) => Math.hypot(x - 34, (y % 48) - 24) < 9
    const isWord = (x: number, y: number) => y < 60 && isLetter(Math.floor((x - 60) / 40), x, y + 86) // It begins 14 pixels from the edge.
    const page = draw(WIDTH, HEIGHT, (x, y) => (x > WIDTH - 15 + 2 * Math.sin(y / 90) || isHole(x, y) ? WOOD : x < 540 && isWord(x, y) ? INK : PAPER)).data
    for (let k = 0; k < 3; k++) keep.add(page, k * LOOK)
    const scan = keep.scan()
    let [word, all, rest] = [0, 0, 0]
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
      const dark = scan[4 * (y * WIDTH + x) + 1]! < 200
      if (x < 540 && isWord(x, y)) { all++; if (dark) word++ } else if (dark) rest++
    }
    expect(word / all).toBeGreaterThan(0.9)
    expect(rest).toBeLessThan(all * 0.05)
  })

  it('keeps writing that’s too blurry to read, but not a lonely speck', () => {
    const keep = createKeep(WIDTH, HEIGHT), isBlurry = (x: number, y: number) => x > 96 && x < 544 && y > 192 && y < 320
    // Only here and there it's a bit darker than the rest.
    const page = draw(WIDTH, HEIGHT, (x, y) => (Math.hypot(x - 300, y - 600) < 5 ? INK : PAPER.map((c) => c * (isBlurry(x, y) ? 0.89 - 0.04 * Math.sin(x / 7) * Math.sin(y / 9) - (x % 90 < 4 && y % 70 < 6 ? 0.06 : 0) : 1)) as Color)).data
    for (let k = 0; k < 3; k++) keep.add(page, k * LOOK)
    const scan = keep.scan(), white = (x0: number, y0: number) => { for (let y = y0; y < y0 + 32; y++) for (let x = x0; x < x0 + 32; x++) if (scan[4 * (y * WIDTH + x) + 1]! < 254) return false; return true }
    const holes = []
    for (let y = 192; y < 320; y += 32) for (let x = 96; x < 544; x += 32) if (white(x, y)) holes.push([x, y])
    expect(holes).toEqual([])
    expect(white(288, 576)).toBe(true)
  })

  it('notices when it’s another page', () => {
    const keep = createKeep(WIDTH, HEIGHT)
    for (let k = 0; k < 3; k++) keep.add(see({ letters: 9 }), k * LOOK)
    const other = draw(WIDTH, HEIGHT, (x, y) => (y > 400 && y < 426 && isLetter(Math.floor((x - 60) / 40), x, y - 300) ? INK : PAPER)).data
    keep.add(other, 3 * LOOK) // Now it's just something that moves.
    expect(keep.add(other, 4 * LOOK).strange).toBe(true)
  })
})

describe('knowing which way is up', () => {
  /** Lines of words. They all start at the left, end anywhere, and the last part of the page is empty. */
  const [W, H] = [220, 280], ends = [190, 150, 200, 120, 170, 90]
  const isWord = (x: number, y: number) => { const line = Math.floor((y - 24) / 18); return line >= 0 && line < 6 && (y - 24) % 18 < 7 && x > 22 && x < ends[line]! && (x * 7 + line * 13) % 41 > 7 && (x + y) % 3 > 0 }
  it('turns lines of words around, from every side', () => {
    for (const turns of [0, 1, 2, 3]) {
      const [width, height] = turns % 2 ? [H, W] : [W, H], light = new Float32Array(width * height)
      // The page was turned the other way first.
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [u, v] = [[x, y], [W - 1 - y, x], [W - 1 - x, H - 1 - y], [y, H - 1 - x]][turns]!; light[y * width + x] = isWord(u!, v!) ? 60 : 235 }
      expect(upright({ light, width, height }).turns).toBe(turns)
    }
  })
})

describe('all of it together', () => {
  const [W, H] = [640, 480], corners = [{ x: 210, y: 200 }, { x: 420, y: 196 }, { x: 540, y: 420 }, { x: 110, y: 428 }]
  /** The page on a desk, with five lines on it. Every letter is a small block. */
  const scene = (at: Point[] | null, desk: Color = WOOD) => {
    const inside = at && isIn(at), flat = at && toPage(at)
    return draw(W, H, (x, y) => {
      if (!inside?.(x, y)) return desk
      const { x: u, y: v } = flat!({ x, y }), line = (v - 0.12) / 0.09
      return line > 0 && line < 5 && line % 1 < 0.4 && u > 0.14 && u < 0.8 - 0.1 * (Math.floor(line) % 3) && (u * 25) % 1 < 0.6 ? INK : PAPER
    })
  }
  const watch = () => {
    const [heard, news]: [(Trouble | null)[], number[]] = [[], []]
    let time = 0
    const follow = createFollow({ onPage: (_, changed) => news.push(changed.length), onTrouble: (trouble) => heard.push(trouble) })
    const source = (picture: Picture): Source => ({ width: W, height: H, read: () => picture })
    return { follow, heard, news, source, look(picture: Picture, looks: number) { for (let k = 0; k < looks; k++, time += 215) follow.look(source(picture), time) } }
  }
  const error = (found: Point[] | null) => off(found!.map((p) => ({ x: p.x * W, y: p.y * H })), corners)
  const part = (points: Point[]) => points.map((p) => ({ x: p.x / W, y: p.y / H }))

  /** The same picture, and a yellow folder lies there, too. */
  function withFolder({ data }: Picture, dx = 0): Picture {
    const folder = isIn([{ x: 60, y: 90 }, { x: 200, y: 92 }, { x: 180, y: 190 }, { x: 20, y: 186 }])
    return draw(W, H, (x, y) => (folder(x - dx, y) ? [205, 185, 120] : [data[4 * (y * W + x)]!, data[4 * (y * W + x) + 1]!, data[4 * (y * W + x) + 2]!]))
  }

  it('waits for a page, and follows it to another place', () => {
    const { follow, heard, news, look } = watch()
    look(scene(null), 10)
    expect([follow.found, heard.at(-1), news.length]).toEqual([false, 'lost', 0])
    look(scene(corners), 14)
    // In a picture this small, nobody could read it.
    expect([follow.found, heard.at(-1), news.length > 0]).toEqual([true, 'far', true])
    expect(follow.sure).toBe(true)
    expect(error(follow.corners)).toBeLessThan(5)
    // Somebody picks it up and puts it down over there. It's still the same page.
    const there = corners.map((p) => ({ x: p.x + 70, y: p.y - 40 }))
    look(scene(there), 24)
    expect(follow.sheet).toBe(1)
    expect(off(follow.corners!.map((p) => ({ x: p.x * W, y: p.y * H })), there)).toBeLessThan(5)
  }, 60_000)

  it('changes its mind when something else is a lot more like a page', () => {
    // First there's only a yellow folder. Then somebody puts their page next to it.
    const { follow, look } = watch()
    look(withFolder(scene(null)), 14)
    expect([follow.found, error(follow.corners) > 100]).toEqual([true, true])
    expect(follow.sure).toBe(false) // so the student has to say if that's it
    look(withFolder(scene(corners)), 8) // less than two seconds
    expect(error(follow.corners)).toBeLessThan(5)
    expect(follow.sure).toBe(true)
    // It was never sure about the folder, so this isn't a new page.
    expect(follow.sheet).toBe(1)
  }, 60_000)

  it('takes one of two sheets that look the same, but not at once', () => {
    const left = [{ x: 120, y: 200 }, { x: 290, y: 200 }, { x: 290, y: 400 }, { x: 60, y: 400 }], right = left.map((p) => ({ x: W - 1 - p.x, y: p.y })).reverse()
    const [a, b] = [isIn(left), isIn(right)], picture = draw(W, H, (x, y) => (a(x, y) || b(x, y) ? PAPER : WOOD)), vote = createVote()
    const won = [0, 400, 800, 1200, 1600, 2000, 2400, 2800].map((time) => vote.add(picture, time).won)
    expect(won).toEqual([false, false, false, false, false, false, true, true])
  }, 60_000)

  it('takes a shape it isn’t sure about only when that stays where it is', () => {
    const desk = scene(null), won = (dx: (k: number) => number) => { const vote = createVote(); return Array.from({ length: 14 }, (_, k) => vote.add(withFolder(desk, dx(k)), k * 215).won).indexOf(true) }
    expect(won(() => 0)).toBeGreaterThan(6)
    expect(won((k) => 20 + 14 * Math.sin(k))).toBe(-1)
  }, 60_000)

  it('puts the side where somebody sits at the bottom, when the phone stands next to the page', () => {
    // The phone stands 16 centimeters to the right of the page. From there, the bottom of the page is on the left.
    const eye = [37.6, 15, 17], ahead = [-26.8, -1, -17].map((n) => n / Math.hypot(26.8, 1, 17)), [a, b, c] = ahead as [number, number, number], level = Math.hypot(a, b), right = [b / level, -a / level, 0].map((n) => -n), down = [(a * c) / level, (b * c) / level, -level]
    const seen = (x: number, y: number) => { const d = [x - eye[0]!, y - eye[1]!, -eye[2]!], along = (v: number[]) => v.reduce((sum, n, i) => sum + n * d[i]!, 0); return { x: W / 2 + (500 * along(right)) / along(ahead), y: H / 2 + (500 * along(down)) / along(ahead) } }
    const page = [seen(0, 0), seen(21.6, 0), seen(21.6, 27.9), seen(0, 27.9)], [inside, flat] = [isIn(page), toPage(page)]
    // The writing looks the same upside down, so only the student can tell.
    const desk = (arm: number) => draw(W, H, (x, y) => {
      if (Math.hypot(x - arm, y - 90) < 45) return SKIN
      if (!inside(x, y)) return WOOD
      const { x: u, y: v } = flat({ x, y }), line = (v - 0.2) / 0.09
      return line > 0 && line < 6.5 && line % 1 < 0.5 && u > 0.14 && u < 0.86 && (u * 25) % 1 < 0.6 ? INK : PAPER
    })
    for (const [arm, top] of [[40, 0], [600, 2]] as const) {
      const { follow, look } = watch()
      for (let i = 0; i < 24; i++) look(desk(arm + 12 * (i % 2)), 1)
      const first = follow.corners![0]!
      expect(Math.hypot(first.x * W - page[top]!.x, first.y * H - page[top]!.y)).toBeLessThan(8)
    }
  }, 60_000)
  it('says when it’s too dark', () => {
    const { heard, look } = watch(), { data } = scene(corners)
    look({ width: W, height: H, data: data.map((v, i) => (i % 4 === 3 ? 255 : v * 0.1)) }, 3)
    expect(heard).toEqual(['dark', 'dark', 'dark'])
  })

  it('moves corners that somebody put by hand exactly onto the page', () => {
    const { follow, source, look } = watch(), picture = scene(corners)
    follow.set(part(corners.map((p, i) => ({ x: p.x + [12, -9, 10, -13][i]!, y: p.y + [-8, 11, 9, -10][i]! }))), source(picture))
    look(picture, 6)
    expect(error(follow.corners)).toBeLessThan(4)
  }, 60_000)

  it('believes corners that somebody put by hand, even if there’s no edge to see', () => {
    const { follow, news, source, look } = watch(), picture = scene(corners, PAPER)
    look(picture, 6)
    expect(follow.found).toBe(false)
    follow.set(part(corners), source(picture))
    look(picture, 6)
    expect(news.length).toBeGreaterThan(0)
    expect(error(follow.corners)).toBeLessThan(1)
  }, 60_000)
})
