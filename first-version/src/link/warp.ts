/** Turns a slanted photo of a page into a straight one, the way a scanning app does. */

export type Point = { x: number; y: number }
/** Top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point]

type Matrix = [number, number, number, number, number, number, number, number, number]

const times = (a: Matrix, b: Matrix) =>
  [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => a[row * 3]! * b[col]! + a[row * 3 + 1]! * b[col + 3]! + a[row * 3 + 2]! * b[col + 6]!)) as Matrix

/** The matrix that undoes `m`, up to a scale that doesn't matter here. */
const undo = ([a, b, c, d, e, f, g, h, i]: Matrix): Matrix => [
  e * i - f * h, c * h - b * i, b * f - c * e,
  f * g - d * i, a * i - c * g, c * d - a * f,
  d * h - e * g, b * g - a * h, a * e - b * d,
]

/** Sends three simple points and their sum to the four corners. */
function toCorners([p, q, r, s]: Corners): Matrix {
  const m: Matrix = [p.x, q.x, r.x, p.y, q.y, r.y, 1, 1, 1]
  const u = undo(m)
  const weight = (row: number) => u[row * 3]! * s.x + u[row * 3 + 1]! * s.y + u[row * 3 + 2]!
  return times(m, [weight(0), 0, 0, 0, weight(1), 0, 0, 0, weight(2)])
}

/** The matrix that moves each corner of `from` onto the same corner of `to`, and everything between with them. */
export function warp(from: Corners, to: Corners): Matrix {
  const m = times(toCorners(to), undo(toCorners(from)))
  return m.map((x) => x / m[8]) as Matrix
}

export function apply(m: Matrix, { x, y }: Point): Point {
  const w = m[6] * x + m[7] * y + m[8]
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w }
}

/** The same matrix for CSS, which counts in 3D and goes down the columns. */
export const cssMatrix = (m: Matrix) =>
  `matrix3d(${[m[0], m[3], 0, m[6], m[1], m[4], 0, m[7], 0, 0, 1, 0, m[2], m[5], 0, m[8]].join(',')})`

/** Corners only make a page if you go around them without ever turning back. */
export function makesAPage(corners: Corners): boolean {
  return corners.every((b, i) => {
    const a = corners[(i + 3) % 4]!
    const c = corners[(i + 1) % 4]!
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 1e-4
  })
}
