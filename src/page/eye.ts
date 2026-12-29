/**
 * Something that sees the student's page and follows it: a camera of this computer, or a phone (phone.ts).
 * The whiteboard treats both the same way.
 */
import type { Point } from '../board/path.ts'
import { levelOf, type About } from './aim.ts'
import type { Camera } from './camera.ts'
import { cut } from './find.ts'
import { scanned, type Photo } from './photo.ts'
import type { Lifted } from './lift.ts'
import type { Job, Look, Order } from './worker.ts'
import Follower from './worker.ts?worker&inline'

/** A page that's ready for the board. `sheet` and `view` say if it's the same one as before (worker.ts). */
export type Page = { photo: Photo; sheet: number; view: number }
export type Sees = { onLook(look: Look): void; onPage(page: Page): void }

/** What it sees right now, to show it to the student. */
export type View = { image: CanvasImageSource; width: number; height: number }
export type Eye = {
  readonly view: View | null
  tell(order: Order): void
  /** Done when the newest writing is here. A hand that stays on the page can't stop it. */
  rest(): Promise<void>
  stop(): void
}

/** Milliseconds between two looks, and how long to wait for a hand to go away. */
const [EVERY, WAIT] = [215, 1700]

/** Looks at the page through a camera of this device. `lifts` is false when nobody here needs the writing without its paper. */
export function watchCamera(camera: Camera, onLook: (look: Look) => void, lifts = true): Eye {
  const { video, lens } = camera
  const worker = new Follower()
  let [busy, stopped, calm] = [false, false, false]
  let waiting: (() => void)[] = []

  worker.onmessage = ({ data: look }: MessageEvent<Look>) => {
    if (stopped) return
    busy = false
    calm = look.calm
    onLook(look)
    if (calm) for (const done of waiting.splice(0)) done()
  }
  const send = (job: Job, moved: Transferable[] = []) => worker.postMessage(job, moved)

  async function look() {
    if (stopped) return
    if (camera.paused) onLook({ corners: null, found: false, sure: false, trouble: 'paused', calm: false, page: null })
    else if (!busy) {
      busy = true
      const picture = await createImageBitmap(video).catch(() => null)
      if (picture && !stopped) send({ do: 'look', picture, lens, time: performance.now(), lifts }, [picture])
      else { picture?.close(); busy = false }
    }
    setTimeout(look, EVERY)
  }
  setTimeout(look) // whoever asked for this eye doesn't have it yet

  return {
    get view() { return video.videoWidth ? { image: video, width: video.videoWidth, height: video.videoHeight } : null },
    tell(order) { calm = false; send(order) },
    rest: () => (calm ? Promise.resolve() : new Promise((done) => { waiting.push(done); setTimeout(done, WAIT) })),
    stop() { stopped = true; worker.terminate(); for (const done of waiting.splice(0)) done() },
  }
}

/** The same, for a camera of the computer that has the whiteboard. */
export const watchPage = (camera: Camera, { onLook, onPage }: Sees): Eye =>
  watchCamera(camera, (look) => {
    onLook(look)
    if (look.page) onPage({ photo: scanned(look.page), sheet: look.page.sheet, view: look.page.view })
  })

/** Lifts writing off its paper, without making the board stutter. */
export function createLifter() {
  const worker = new Follower()
  const waiting: ((lifted: Lifted) => void)[] = []
  worker.onmessage = ({ data }: MessageEvent<Lifted>) => waiting.shift()?.(data)
  return (page: ImageData) => new Promise<Lifted>((done) => {
    waiting.push(done)
    worker.postMessage({ do: 'lift', page: { data: page.data, width: page.width, height: page.height } } as Job, [page.data.buffer])
  })
}

/** Room around the picture for corners that are outside of it, as a part of its size. */
export const ROOM = 0.12
const [GREEN, YELLOW] = ['#22b06a', '#f4b400']
const FRAME = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]

/** Paints what the camera sees, with a line around the page: green when it can be read, and yellow until then. */
export function paintView(canvas: HTMLCanvasElement, view: View, corners: Point[] | null, about: About, longest: number, room = 0) {
  const scale = longest / Math.max(view.width, view.height), [w, h] = [Math.round(view.width * scale), Math.round(view.height * scale)]
  const [width, height] = [Math.round(w * (1 + 2 * room)), Math.round(h * (1 + 2 * room))]
  if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height]
  const ctx = canvas.getContext('2d')!
  const [left, top] = [(width - w) / 2, (height - h) / 2]
  if (room) { ctx.fillStyle = '#3a4245'; ctx.fillRect(0, 0, width, height) }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(view.image, left, top, w, h)
  if (!corners) return
  ctx.beginPath()
  for (const { x, y } of corners) ctx.lineTo(left + x * w, top + y * h)
  ctx.closePath()
  Object.assign(ctx, { strokeStyle: levelOf(about) === 'good' ? GREEN : YELLOW, lineWidth: longest * 0.007, lineJoin: 'round' })
  ctx.stroke()
  if (about !== 'cut') return
  // A thick line along the rim shows where the page goes on outside of the picture.
  const inside = cut(corners, FRAME)
  ctx.beginPath()
  inside.forEach((a, i) => {
    const b = inside[(i + 1) % inside.length]!
    if (FRAME.some((c, k) => { const d = FRAME[(k + 1) % 4]!, off = (p: Point) => Math.abs((d.x - c.x) * (p.y - c.y) - (d.y - c.y) * (p.x - c.x)); return off(a) < 0.004 && off(b) < 0.004 })) { ctx.moveTo(left + a.x * w, top + a.y * h); ctx.lineTo(left + b.x * w, top + b.y * h) }
  })
  ctx.lineWidth = longest * 0.05
  ctx.stroke()
}
