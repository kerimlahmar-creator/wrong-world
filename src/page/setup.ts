/**
 * Shows how to set up the phone: a drawing of a desk from where the student sits, in three steps that repeat (setup.css).
 * Everything on the desk has its real size in centimeters. So the lines from the camera to the page are the real ones too:
 * a phone that stands this far away, and leans back this much, does see all four corners. A little closer, it sees only two.
 * That's also true for an iPhone that's the camera of a Mac, once it's zoomed out to 0.5x.
 */
import './setup.css'

type Spot = [x: number, y: number, z: number]
type Flat = [x: number, y: number]

/* ---------- From the desk to the drawing ---------- */

/** The student's eyes, right in front of the page, and the spot they look at. x goes to the right, y goes away from them, and z goes up. */
const EYES: Spot = [2, -66, 62]
const MIDDLE: Spot = [2, 14, 0]
/** How big the drawing is, where in it that spot is, and how many of its pixels are one unit at a distance of one unit. */
export const SIZE = { width: 560, height: 356 }
const [CENTER, ZOOM] = [{ x: 184, y: 180 }, 690]

const minus = (a: Spot, b: Spot): Spot => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Spot, b: Spot) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Spot, b: Spot): Spot => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Spot): Spot => { const long = Math.hypot(...a); return [a[0] / long, a[1] / long, a[2] / long] }

const AHEAD = unit(minus(MIDDLE, EYES))
const RIGHT = unit(cross(AHEAD, [0, 0, 1]))
const UP = cross(RIGHT, AHEAD)

/** Where a spot on the desk is in the drawing. */
function see(spot: Spot): Flat {
  const way = minus(spot, EYES), deep = dot(way, AHEAD)
  return [CENTER.x + (ZOOM * dot(way, RIGHT)) / deep, CENTER.y - (ZOOM * dot(way, UP)) / deep]
}
const round = (n: number) => Math.round(n * 10) / 10
const line = (spots: Spot[], end = '') => `M ${spots.map((spot) => see(spot).map(round).join(' ')).join(' L ')}${end}`
const shape = (spots: Spot[], look = '') => `<path d="${line(spots, ' Z')}" ${look}/>`

/** Puts something flat, like words, on a surface: `at` is its corner, and `right` and `down` are one centimeter on it. */
function lay(at: Spot, right: Spot, down: Spot, what: string): string {
  const o = see(at), step = (way: Spot): Flat => { const p = see([at[0] + way[0], at[1] + way[1], at[2] + way[2]]); return [p[0] - o[0], p[1] - o[1]] }
  return `<g transform="matrix(${[...step(right), ...step(down), ...o].map((n) => Math.round(n * 1000) / 1000).join(' ')})">${what}</g>`
}

/* ---------- What's on the desk ---------- */

const PAGE = { width: 21.6, height: 27.9 }
/** Clockwise from the top left corner. */
export const CORNERS: Spot[] = [[-PAGE.width / 2, PAGE.height / 2, 0], [PAGE.width / 2, PAGE.height / 2, 0], [PAGE.width / 2, -PAGE.height / 2, 0], [-PAGE.width / 2, -PAGE.height / 2, 0]]

/** In the end, the phone stands a pencil's length behind the page, and leans back on the books a little. First it's `closer` than that. */
export const PHONE = { x: -3.6, y: PAGE.height / 2 + 20, width: 7.2, height: 14.7, thick: 0.8, lean: (6 * Math.PI) / 180, closer: 12 }
/** A spot on the back of the phone, in centimeters from its bottom left corner. `deep` goes to the screen on the other side. */
const onPhone = (across: number, up: number, deep = 0): Spot =>
  [PHONE.x + across, PHONE.y + up * Math.sin(PHONE.lean) + deep * Math.cos(PHONE.lean), up * Math.cos(PHONE.lean) - deep * Math.sin(PHONE.lean) + PHONE.thick * Math.sin(PHONE.lean)]
/** A rectangle with round corners on it. */
function rounded(left: number, bottom: number, width: number, height: number, r: number, deep = 0): Spot[] {
  const middles: [number, number, number][] = [[left + r, bottom + r, 180], [left + width - r, bottom + r, 270], [left + width - r, bottom + height - r, 0], [left + r, bottom + height - r, 90]]
  return middles.flatMap(([x, y, from]) => [0, 18, 36, 54, 72, 90].map((turn) => { const a = ((from + turn) * Math.PI) / 180; return onPhone(x + r * Math.cos(a), y + r * Math.sin(a), deep) }))
}
const circle = (x: number, y: number, r: number) => rounded(x - r, y - r, 2 * r, 2 * r, r)
/** This one sees the most, so that's the one the whiteboard uses (camera.ts). First from too close, and then where it ends up. */
export const LENS = onPhone(1.75, 11.35)
export const TOO_CLOSE: Spot = [LENS[0], LENS[1] - PHONE.closer, LENS[2]]

const phone = [
  shape(rounded(0, 0, PHONE.width, PHONE.height, 1.1, PHONE.thick), 'class="solid"'),
  shape(rounded(0, 0, PHONE.width, PHONE.height, 1.1), 'class="phone"'),
  shape(rounded(0.45, 10, 3.9, 4.2, 1), 'class="bump"'),
  ...[[1.75, 13.0], [1.75, 11.35], [3.25, 12.2]].map(([x, y]) => shape(circle(x!, y!, 0.62), 'class="lens"')),
].join('')

/** A box that lies on something: its front and its top. */
function book(left: number, front: number, bottom: number, width: number, deep: number, thick: number): string {
  const [right, back, top] = [left + width, front + deep, bottom + thick]
  const pages = [0.3, 0.5, 0.7].map((k) => `<path class="light" d="${line([[left + 1.2, front, bottom + thick * k], [right - 0.4, front, bottom + thick * k]])}"/>`).join('')
  return shape([[left, front, top], [right, front, top], [right, back, top], [left, back, top]], 'class="solid"') + shape([[left, front, bottom], [right, front, bottom], [right, front, top], [left, front, top]], 'class="solid"') + pages
}
const EDGE = onPhone(0, 11.6, PHONE.thick)[1]
const books = book(-13.5, EDGE + 0.3, 0, 27, 17, 3.8) + book(-11.8, EDGE, 3.8, 23, 16, 3.4) + book(-12.6, EDGE + 0.4, 7.2, 24.5, 16, 3.6)

const HOMEWORK = ['(x + 3)²', '= x² + 9']
/** The writing, `size` centimeters tall. */
const words = (size: number, look = '') => HOMEWORK.map((text, i) => `<text x="0" y="${size * (0.8 + 1.25 * i)}" font-size="${size}" ${look}>${text}</text>`).join('')

const page = shape(CORNERS, 'class="page"') + lay([-8.4, 11, 0], [1, 0, 0], [0, -1, 0], words(4.6))

/** It lies between the page and the phone, to show how far that is. */
const pencil = (() => {
  const [left, from, to, wide] = [7.4, PAGE.height / 2 + 0.6, PHONE.y - 0.2, 0.9], [right, middle] = [left + wide, left + wide / 2]
  return shape([[left, from, 0], [right, from, 0], [right, to - 2, 0], [middle, to, 0], [left, to - 2, 0]], 'class="solid"') +
    `<path class="light" d="${line([[left, to - 2, 0], [right, to - 2, 0]])} ${line([[left, from + 1.4, 0], [right, from + 1.4, 0]])} ${line([[middle, from + 1.4, 0], [middle, to - 2, 0]])}"/>`
})()

/** The computer stands next to the page, turned to the student. */
const TURN = (-15 * Math.PI) / 180
const onDesk = (x: number, y: number, z = 0): Spot => [17.5 + x * Math.cos(TURN) - y * Math.sin(TURN), 7 + x * Math.sin(TURN) + y * Math.cos(TURN), z]
/** A spot on its screen, from the bottom left corner. The screen leans back a little. */
const [WIDE, HIGH, OPEN] = [28, 18, (14 * Math.PI) / 180]
const onScreen = (across: number, up: number): Spot => onDesk(across, 20.5 + up * Math.sin(OPEN), 0.8 + up * Math.cos(OPEN))
const way = (from: Spot, to: Spot): Spot => minus(to, from)
const inScreen = (left: number, bottom: number, width: number, height: number): Spot[] => [onScreen(left, bottom), onScreen(left + width, bottom), onScreen(left + width, bottom + height), onScreen(left, bottom + height)]

const computer = [
  shape([onDesk(0, 0), onDesk(WIDE, 0), onDesk(WIDE, 0, 0.9), onDesk(0, 0, 0.9)], 'class="solid"'),
  shape([onDesk(0, 0, 0.9), onDesk(WIDE, 0, 0.9), onDesk(WIDE, 20.5, 0.9), onDesk(0, 20.5, 0.9)], 'class="solid"'),
  ...[7.5, 10.5, 13.5, 16.5].map((y) => `<path class="keys" pathLength="11.8" d="${line([onDesk(2.6, y, 0.9), onDesk(WIDE - 2.6, y, 0.9)])}"/>`),
  shape([onDesk(10, 1.2, 0.9), onDesk(18, 1.2, 0.9), onDesk(18, 5.2, 0.9), onDesk(10, 5.2, 0.9)], 'class="light"'),
  shape(inScreen(0, 0, WIDE, HIGH), 'class="case"'),
  shape(inScreen(0.9, 1, WIDE - 1.8, HIGH - 1.9), 'class="screen"'),
].join('')
/** What the camera sees, on the computer: the same page, with a line around it. From too close, its top doesn't fit. */
const seen = shape(inScreen(8, 2, 12, 13.8), 'class="page"') + lay(onScreen(9.2, 14.6), way(onScreen(9.2, 14.6), onScreen(10.2, 14.6)), way(onScreen(9.2, 14.6), onScreen(9.2, 13.6)), words(2.7))
const check = `<path class="check" pathLength="1" d="${line([onScreen(11.2, 5.2), onScreen(13.3, 3.3), onScreen(17.2, 7.6)])}"/>`

/* ---------- The three steps ---------- */

/** From the camera to the corners that it sees. */
const rays = (lens: Spot, corners: Spot[]) => corners.map((corner) => `<path class="ray" d="${line([lens, corner])}"/>`).join('')
/** The books and the phone, and how to move them in the drawing so they stand closer to the page. */
const stand = (() => {
  const [here, closer]: [Spot, Spot] = [[0, PHONE.y, 0], [0, PHONE.y - PHONE.closer, 0]], [a, b] = [see(here), see(closer)], bigger = dot(minus(here, EYES), AHEAD) / dot(minus(closer, EYES), AHEAD)
  return `<g class="stand" style="transform-origin: ${a.map((n) => `${round(n)}px`).join(' ')}; --closer: translate(${round(b[0] - a[0])}px, ${round(b[1] - a[1])}px) scale(${bigger.toFixed(3)})">${books}<g class="put">${phone}</g></g>`
})()
/** A bracket around each corner of the page, like in a camera. */
const brackets = CORNERS.map(([x, y], i) => {
  const [out, long] = [1.1, 4], [sx, sy] = [Math.sign(x), Math.sign(y)]
  return `<path class="bracket" style="--n: ${i}" d="${line([[x + out * sx - long * sx, y + out * sy, 0], [x + out * sx, y + out * sy, 0], [x + out * sx, y + out * sy - long * sy, 0]])}"/>`
}).join('')

const SHOWS = 'A phone leans on a few books behind a page. Its back camera sees all four corners, and the page shows up on the computer.'
let figures = 0
/** The drawing. Its steps start by themselves, and repeat. */
export function setupFigure(): string {
  const id = `setup-screen-${++figures}`
  return `<svg class="setup" viewBox="0 0 ${SIZE.width} ${SIZE.height}" role="img" aria-label="${SHOWS}">
    <clipPath id="${id}">${shape(inScreen(0.9, 1, WIDE - 1.8, HIGH - 1.9))}</clipPath>
    ${computer}<g clip-path="url(#${id})"><g class="seen">${seen}</g></g>${check}<g class="measure">${pencil}</g>${stand}${page}
    <g class="rays first">${rays(TOO_CLOSE, CORNERS.slice(2))}</g><g class="rays">${rays(LENS, CORNERS)}</g>${brackets}</svg>`
}
