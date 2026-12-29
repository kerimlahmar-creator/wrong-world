/**
 * The slow part of following a page. It runs next to the whiteboard, so the board never stutters.
 * It gets pictures from the camera, and answers with where the page is and what's written on it.
 */
import type { Point } from '../board/path.ts'
import type { Picture } from './find.ts'
import { createFollow, type Source, type Trouble } from './follow.ts'
import { lift, type Lifted, type Pixels } from './lift.ts'
import type { Lens } from './straighten.ts'

/** The page as a scan: straight, clean, and without the hand that's on it. */
export type Scan = {
  /** The same number means it's the same sheet of paper. With the same `view`, everything on it is still in the same place. */
  sheet: number
  view: number
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
  /** The squares that are different now (keep.ts). Null when all of it is new. */
  changed: number[] | null
  /** Its writing without the paper. Null if nobody asked for that. */
  lifted: Lifted | null
}

/** What the camera sees right now. `corners` are from 0 to 1, and only a guess until the page is `found`. Even then, something else can look a bit like a page, until it's `sure`. */
export type Look = {
  corners: Point[] | null
  found: boolean
  sure: boolean
  trouble: Trouble | null
  /** No hand is on the page, and everything on it has been sent. */
  calm: boolean
  page: Scan | null
}

/** What the whiteboard can ask for: put the corners here, look for the page again, go back to the page before, turn it, or use it the way it is now. */
export type Order = { do: 'set'; corners: Point[] } | { do: 'search' | 'back' | 'turn' | 'settle' }
export type Job = Order
  | { do: 'look'; picture: ImageBitmap; lens: Lens; time: number; lifts: boolean }
  /** Lifts the writing off a page that came from a phone. */
  | { do: 'lift'; page: Pixels & { data: Uint8ClampedArray<ArrayBuffer> } }

/** Milliseconds between two scans. Cleaning up a whole page takes a moment, so new letters wait for each other. */
const EVERY = 600

const main = self as unknown as Worker
const canvas = new OffscreenCanvas(1, 1)
const ctx = canvas.getContext('2d', { willReadFrequently: true })!

/** Reads the pixels of a picture in any size, and every size only once. */
function sourceOf(picture: ImageBitmap, lens: Lens): Source {
  const { width, height } = picture
  const known = new Map<number, Picture>()
  return {
    width, height, lens,
    read(longest) {
      const scale = Math.min(1, longest / Math.max(width, height))
      let pixels = known.get(scale)
      if (!pixels) {
        [canvas.width, canvas.height] = [Math.round(width * scale), Math.round(height * scale)]
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
        known.set(scale, pixels = ctx.getImageData(0, 0, canvas.width, canvas.height))
      }
      return pixels
    },
  }
}

let trouble: Trouble | null = null
/** Squares that are different since the last scan. */
let changed = new Set<number>()
/** What was sent last, and when. */
let sent = { sheet: 0, view: 0, time: -Infinity }
let last: ImageBitmap | null = null
let lens: Lens = null
/** Use the page even if some of it is outside of the picture, or too far away to read. */
let anyway = false

const follow = createFollow({
  onPage(_, squares) { for (const square of squares) changed.add(square) },
  onTrouble(now) { trouble = now },
})

/** The newest page, if there's something new on it. */
function scan(time: number, lifts: boolean): Scan | null {
  const { keep, sheet, view } = follow
  const all = view !== sent.view
  if (!keep || !(all ? keep.ink > 3 : changed.size) || time - sent.time < EVERY) return null
  // A new page has to be one for sure, all there, and readable. The student can still move the camera.
  if (sheet !== sent.sheet && !anyway && (!follow.sure || (trouble && trouble !== 'tiny' && trouble !== 'arm'))) return null
  const { width, height } = keep, pixels = keep.scan()
  const page = { sheet, view, width, height, pixels, changed: all ? null : [...changed], lifted: lifts ? lift({ data: pixels, width, height }) : null }
  sent = { sheet, view, time }
  changed = new Set()
  return page
}

const buffersOf = (lifted: Lifted | null) => (lifted ? [lifted.pixels.buffer, lifted.owner.buffer as ArrayBuffer] : [])

main.onmessage = ({ data: job }: MessageEvent<Job>) => {
  if (job.do === 'look') {
    last?.close()
    ;[last, lens] = [job.picture, job.lens]
    follow.look(sourceOf(last, lens), job.time)
    const page = scan(job.time, job.lifts)
    const dark = trouble === 'dark'
    const look: Look = { corners: dark ? null : follow.corners, found: follow.found && !dark, sure: follow.sure, trouble, calm: follow.calm && !changed.size && follow.view === sent.view, page }
    main.postMessage(look, page ? [page.pixels.buffer, ...buffersOf(page.lifted)] : [])
  } else if (job.do === 'lift') {
    const lifted = lift(job.page)
    main.postMessage(lifted, buffersOf(lifted))
  } else if (job.do === 'search') { follow.forget(); trouble = null; anyway = false }
  else if (job.do === 'back') { follow.back(); changed.clear() }
  else if (job.do === 'turn') follow.turn()
  else {
    // Somebody decided, so there's nothing left to complain about.
    anyway = true
    if (job.do === 'set') { if (last) follow.set(job.corners, sourceOf(last, lens)) } else follow.settle()
  }
}
