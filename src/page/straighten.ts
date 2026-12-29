/**
 * Turns a photo taken from an angle into a straight page, the way a scanner app does: for every spot of the straight page,
 * it looks up where that spot is in the photo.
 */
import type { Point } from '../board/path.ts'
import type { Pixels } from './lift.ts'

/** Top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point]

const LETTER = 8.5 / 11
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** The lens of a camera: the one that phones always use, or the one that sees a lot more. Null when nobody knows. */
export type Lens = 'main' | 'wide' | null
/** How long each of those is, compared to the longer side of its picture. */
const LONG = { wide: [0.36, 0.42], main: [0.68, 0.77], other: [0.95] }

/** How wide the real page is compared to its height. Seen from an angle, a page looks shorter than it is. How much shorter depends on the lens. */
export function shapeOf([a, b, c, d]: Corners, width: number, height: number, lens: Lens = null): number {
  type V = [number, number, number]
  const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
  const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  // If nobody says which lens this is, try the usual ones. The right one makes the corners square.
  const tries = (lens ? LONG[lens] : Object.values(LONG).flat()).flatMap((long) => {
    const f = Math.max(width, height) * long
    const ray = (p: Point): V => [(p.x - width / 2) / f, (p.y - height / 2) / f, 1]
    const [tl, tr, br, bl] = [ray(a), ray(b), ray(c), ray(d)]
    // How far each corner is away, compared to the top left one. This only works out one way, because the page is flat.
    const [right, left] = [dot(cross(tl, br), bl) / dot(cross(tr, br), bl), dot(cross(tl, br), tr) / dot(cross(bl, br), tr)]
    const [across, down] = [tr.map((n, i) => n * right - tl[i]!) as V, bl.map((n, i) => n * left - tl[i]!) as V]
    const [wide, tall] = [Math.hypot(...across), Math.hypot(...down)], shape = wide / tall
    if (!(right > 0 && left > 0 && shape > 0.3 && shape < 3.3)) return []
    const known = [LETTER, 1 / LETTER].find((known) => Math.abs(shape / known - 1) < 0.14)
    return [{ shape: known ?? shape, off: Math.abs(dot(across, down)) / (wide * tall) + (known ? Math.abs(shape / known - 1) : 0.2) }]
  }).sort((p, q) => p.off - q.off)
  // Close to a sheet of letter paper, it is one.
  return tries[0]?.shape ?? (far(a, b) + far(d, c)) / (far(a, d) + far(b, c))
}

/** The straight page, `width` by `height` pixels. What the photo doesn't show is see-through. */
export function straighten(photo: Pixels, [a, b, c, d]: Corners, width: number, height: number) {
  // Eight numbers say where a spot (u, v) on the page is in the photo, with u and v from 0 to 1.
  const [dx1, dx2, dx3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x]
  const [dy1, dy2, dy3] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y]
  const whole = dx1 * dy2 - dx2 * dy1
  const [g, h] = [(dx3 * dy2 - dx2 * dy3) / whole, (dx1 * dy3 - dx3 * dy1) / whole]
  const [xu, xv, yu, yv] = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y]
  const { data, width: W, height: H } = photo
  const page = new Uint8ClampedArray(width * height * 4)

  const PIECE = 32
  for (let row = 0; row < height; row++) for (let start = 0; start < width; start += PIECE) {
    // Close to the camera, a spot of the page covers a few pixels of the photo. Then it's the average of those.
    const [mu, mv] = [(start + PIECE / 2) / width, (row + 0.5) / height], away = g * mu + h * mv + 1, [mx, my] = [(xu * mu + xv * mv + a.x) / away, (yu * mu + yv * mv + a.y) / away]
    const across = Math.max(1, Math.min(4, Math.round(Math.hypot(xu - g * mx, yu - g * my) / away / width)))
    const down = Math.max(1, Math.min(4, Math.round(Math.hypot(xv - h * mx, yv - h * my) / away / height)))
    for (let column = start, to = 4 * (row * width + start); column < Math.min(width, start + PIECE); column++, to += 4) {
      let [red, green, blue, n] = [0, 0, 0, 0]
      for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
        const u = (column + (i + 0.5) / across) / width, v = (row + (j + 0.5) / down) / height, away = g * u + h * v + 1
        const x = (xu * u + xv * v + a.x) / away - 0.5, y = (yu * u + yv * v + a.y) / away - 0.5
        if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) continue
        // The spot is between four pixels, so it's a mix of them.
        const px = Math.floor(x), py = Math.floor(y), r = x - px, s = y - py, p = (py * W + px) * 4, q = p + W * 4
        const [one, two, three, four] = [(1 - r) * (1 - s), r * (1 - s), (1 - r) * s, r * s]
        red += data[p]! * one + data[p + 4]! * two + data[q]! * three + data[q + 4]! * four
        green += data[p + 1]! * one + data[p + 5]! * two + data[q + 1]! * three + data[q + 5]! * four
        blue += data[p + 2]! * one + data[p + 6]! * two + data[q + 2]! * three + data[q + 6]! * four
        n++
      }
      if (!n) continue
      page[to] = red / n; page[to + 1] = green / n; page[to + 2] = blue / n; page[to + 3] = 255
    }
  }
  return { data: page, width, height }
}
