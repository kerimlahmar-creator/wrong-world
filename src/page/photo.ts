/** Photos of the page: turned the right way up, straightened, and made smaller before anyone looks at them. */
import { areaOf, findPages } from './find.ts'
import { openHeic } from './heic.ts'
import { lift, type Lifted } from './lift.ts'
import { shapeOf, straighten, type Corners } from './straighten.ts'
import type { Scan } from './worker.ts'

export type Photo = {
  canvas: HTMLCanvasElement; width: number; height: number; file(): Promise<Blob>; readonly lifted: Lifted
  /** What's on the page, when the student typed it. */
  typed?: string
}

/** Claude looks at about this many pixels. With more, the photo is shrunk on the way and the boxes no longer fit. */
const MOST_PIXELS = 1_150_000
const LONGEST = 1568
/** Big enough to find the corners of the paper in. */
const SMALL = 640
/** A shape in a photo is only a page when it has this many points, and covers this much of the picture. Most photos show nothing but the page. */
const [SURE, SIZE] = [16, 0.06]

const canvasOf = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width), height: Math.round(height) })
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
}
const fits = (width: number, height: number, most: number, longest: number) => Math.min(1, longest / Math.max(width, height), Math.sqrt(most / (width * height)))

/** The source, turned by quarters and scaled down. */
function draw(source: CanvasImageSource, width: number, height: number, turns: number, scale: number) {
  const [w, h] = [width * scale, height * scale]
  const { canvas, ctx } = turns % 2 ? canvasOf(h, w) : canvasOf(w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#fff' // for pictures without a background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turns * Math.PI) / 2)
  ctx.drawImage(source, -w / 2, -h / 2, w, h)
  return { canvas, ctx }
}

/** Where the paper is, in pixels of the picture. Null when the picture shows only the page. */
export function cornersIn(source: CanvasImageSource, width: number, height: number): Corners | null {
  const scale = Math.min(1, SMALL / Math.max(width, height))
  const { canvas, ctx } = draw(source, width, height, 0, scale)
  const [best] = findPages(ctx.getImageData(0, 0, canvas.width, canvas.height))
  if (!best || best.score < SURE || areaOf(best.corners) < SIZE * canvas.width * canvas.height) return null
  // They go clockwise, and the first one should be at the top left.
  const first = best.corners.reduce((first, p, i, all) => (p.x + p.y < all[first]!.x + all[first]!.y ? i : first), 0)
  return best.corners.map((_, i, all) => ({ x: all[(first + i) % 4]!.x / scale, y: all[(first + i) % 4]!.y / scale })) as Corners
}

/** Without corners, all of the picture is the page. `turns` are quarters. */
export function takePhoto(source: CanvasImageSource, width: number, height: number, turns = 0, corners: Corners | null = null): Photo {
  if (!corners) return asPhoto(draw(source, width, height, turns, fits(width, height, MOST_PIXELS, LONGEST)).canvas)
  const scale = fits(width, height, 4 * MOST_PIXELS, 4 * LONGEST)
  const big = draw(source, width, height, 0, scale)
  const [a, b, c, d] = corners.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Corners
  const wide = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - d.x, c.y - d.y))
  const tall = wide / shapeOf([a, b, c, d], big.canvas.width, big.canvas.height)
  const smaller = fits(wide, tall, MOST_PIXELS, LONGEST)
  const page = canvasOf(wide * smaller, tall * smaller)
  const { data } = straighten(big.ctx.getImageData(0, 0, big.canvas.width, big.canvas.height), [a, b, c, d], page.canvas.width, page.canvas.height)
  page.ctx.putImageData(new ImageData(data, page.canvas.width, page.canvas.height), 0, 0)
  return asPhoto(page.canvas)
}

/** The page that a camera follows. It's straight and clean already. */
export function scanned({ pixels, width, height, lifted }: Scan): Photo {
  const { canvas, ctx } = canvasOf(width, height)
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
  return asPhoto(canvas, lifted)
}

/** Everything the board needs to know about a page. */
export function asPhoto(canvas: HTMLCanvasElement, lifted: Lifted | null = null): Photo {
  return {
    canvas, width: canvas.width, height: canvas.height,
    file: () => new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('No photo'))), 'image/jpeg', 0.88)),
    get lifted() { return lifted ??= lift(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)) },
  }
}

/** Opens a picture that a phone put on claude.ai for this page. */
export async function openSent(id: string): Promise<Photo> {
  const picture = new Image()
  picture.src = `/_blob/${id}`
  await picture.decode()
  return takePhoto(picture, picture.naturalWidth, picture.naturalHeight)
}

/** Opens a photo from a file. Throws words a student can read. */
export async function openPhoto(file: Blob): Promise<Photo> {
  const isHeic = /hei[cf]/i.test(file.type + ((file as File).name ?? ''))
  try {
    // Safari knows iPhone photos. Everywhere else, they need some help.
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((error) => { if (isHeic) return openHeic(file); throw error })
    const photo = takePhoto(picture, picture.width, picture.height, 0, cornersIn(picture, picture.width, picture.height))
    if ('close' in picture) picture.close()
    return photo
  } catch {
    throw new Error(isHeic
      ? 'This browser can’t open iPhone photos (HEIC). Take a screenshot of the photo and use that.'
      : 'That file isn’t a photo this browser can open. Use a JPG or PNG.')
  }
}
