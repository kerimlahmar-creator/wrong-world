import { describe, expect, it } from 'vitest'
import type { Point } from '../src/board/path.ts'
import { createAim, levelOf, type About } from '../src/page/aim.ts'
import { isCut, type Trouble } from '../src/page/follow.ts'
import { CORNERS, LENS, PHONE, TOO_CLOSE } from '../src/page/setup.ts'

/** Where a page is in the picture, from 0 to 1. */
const PAGE = [{ x: 0.3, y: 0.4 }, { x: 0.7, y: 0.4 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.6 }]
const move = (corners: Point[], by: number) => corners.map(({ x, y }) => ({ x: x + by, y }))

describe('the sign', () => {
  /** A camera that looks a few times a second. */
  function watch() {
    const said: About[] = []
    const aim = createAim((about) => said.push(about))
    let time = 5000
    return {
      aim, said,
      see(seconds: number, corners: Point[] | null, found: boolean, trouble: Trouble | null, { sway = 0, sure = true } = {}) {
        for (const end = time + seconds * 1000; time < end; time += 330) aim.hear({ corners: corners && move(corners, sway * Math.sin(time)), found, sure, trouble }, time)
      },
      done: () => aim.done(time),
    }
  }

  it('is still looking at first. After a while, it says that it can’t find the page', () => {
    const { aim, see, done } = watch()
    see(4, null, false, 'lost')
    expect(aim.now).toBe('looking')
    see(3, null, false, 'lost')
    expect(aim.now).toBe('lost')
    expect(levelOf(aim.now)).toBe('wait')
    expect(done()).toBe(false)
  })
  it('turns green when it can read the page, and leaves time to see that', () => {
    const { said, see, done } = watch()
    see(1, PAGE, true, null)
    expect(said).toEqual(['fine'])
    expect(levelOf('fine')).toBe('good')
    expect(done()).toBe(false)
    see(1.4, PAGE, true, null)
    expect(done()).toBe(true)
  })
  it('doesn’t say what’s only true for a moment', () => {
    const { said, see } = watch()
    see(2, PAGE, true, null)
    see(0.6, PAGE, true, 'arm')
    see(2, PAGE, true, null)
    expect(said).toEqual(['fine'])
  })
  it('gives the student time to fix what’s blurry, but doesn’t wait forever', () => {
    const { aim, see, done } = watch()
    see(5, PAGE, true, 'tiny')
    expect(aim.now).toBe('tiny')
    expect(done()).toBe(false)
    see(3, PAGE, true, 'tiny')
    expect(done()).toBe(true)
  })
  it.each(['cut', 'far', 'dark', 'hands'] as const)('never goes on by itself when the page is %s', (trouble) => {
    const { aim, see, done } = watch()
    see(60, PAGE, true, trouble)
    expect(aim.now).toBe(trouble)
    expect(levelOf(aim.now)).toBe('fix')
    expect(done()).toBe(false)
  })
  it('asks about something that stays where it is, but not while it moves', () => {
    const [still, moving] = [watch(), watch()]
    still.see(4.5, PAGE, false, 'lost')
    expect(still.said).toEqual(['unsure'])
    moving.see(4.5, PAGE, false, 'lost', { sway: 0.1 })
    expect(moving.said).toEqual([])
  })
  it('never takes something by itself that’s only a bit like a page, such as a white shirt', () => {
    const { said, see, done } = watch()
    see(20, PAGE, true, null, { sure: false })
    expect(said).toEqual(['unsure'])
    expect(done()).toBe(false)
    see(2, PAGE, true, null)
    expect(said).toEqual(['unsure', 'fine'])
    expect(done()).toBe(true)
  })
  it('notices that the page doesn’t fit before it’s sure about it', () => {
    const { said, see } = watch()
    see(3, move(PAGE, 0.3), false, 'lost')
    expect(said).toEqual(['cut'])
  })
  it('looks again when the page is gone', () => {
    const { said, see } = watch()
    see(2, PAGE, true, null)
    see(8, null, false, 'lost')
    expect(said).toEqual(['fine', 'looking', 'lost'])
  })
})

describe('a page that doesn’t fit in the picture', () => {
  it('has a corner outside', () => {
    expect(isCut(PAGE, 1, 1)).toBe(false)
    expect(isCut(move(PAGE, 0.3), 1, 1)).toBe(true)
    expect(isCut(move(PAGE, -0.22), 1, 1)).toBe(false) // so little doesn't matter
  })
  it('or a side right on the rim, because it goes on behind it', () => {
    expect(isCut([{ x: 0.3, y: 0.7 }, { x: 0.7, y: 0.7 }, { x: 0.9, y: 0.99 }, { x: 0.1, y: 0.99 }], 1, 1)).toBe(true)
    expect(isCut([{ x: 0.3, y: 0.7 }, { x: 0.7, y: 0.7 }, { x: 0.9, y: 0.99 }, { x: 0.1, y: 0.9 }], 1, 1)).toBe(false) // only one corner is there
  })
})

describe('the drawing that shows where to put the phone', () => {
  /** The corners that the wide lens of a real phone sees, when it stands upright and leans back like the drawn one. The longer side of its picture is 1, and the lens is `far` away from it. */
  const seen = (lens: readonly number[], [width, height, far]: readonly [number, number, number]) => CORNERS.filter((corner) => {
    const [x, y, z] = corner.map((n, i) => n - lens[i]!) as [number, number, number], [sin, cos] = [Math.sin(PHONE.lean), Math.cos(PHONE.lean)]
    const [ahead, up] = [z * sin - y * cos, z * cos + y * sin]
    return ahead > 0 && Math.abs(x / ahead) * far < width / 2 && Math.abs(up / ahead) * far < height / 2
  })
  /** The browser of a phone gives a tall picture, and an iPhone that's the camera of a Mac gives a wide one, which starts with more zoom. */
  const [PHONE_VIEW, MAC_VIEW, ZOOMED_IN] = [[9 / 16, 1, 0.361], [1, 3 / 4, 0.49], [1, 3 / 4, 0.93]] as const
  it('shows a place where a real one sees the whole page', () => {
    expect(seen(LENS, PHONE_VIEW)).toHaveLength(4)
    expect(seen(LENS, MAC_VIEW)).toHaveLength(4)
  })
  it('starts too close, where the corners next to the phone are missing', () => {
    expect(seen(TOO_CLOSE, PHONE_VIEW)).toEqual(CORNERS.slice(2))
    expect(seen(TOO_CLOSE, MAC_VIEW)).toEqual(CORNERS.slice(2))
  })
  it('is too close for an iPhone that’s the camera of a Mac, until it’s zoomed out', () => expect(seen(LENS, ZOOMED_IN)).toEqual(CORNERS.slice(2)))
})
