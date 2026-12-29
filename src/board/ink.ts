/** The markers, and the small shake of the hand that holds them. */
import { distances, evenly, type Line } from './path.ts'

export const INKS = {
  black: '#22282a', blue: '#1c5fd4', red: '#d92f2b', green: '#14834a', orange: '#c8640a', purple: '#7a3cc2', gray: '#737e82',
  /** Only for filling in worlds. It's too pale to write with. */
  highlighter: '#ffcb2e',
} as const
export type Ink = keyof typeof INKS

const ALSO: Record<string, Ink> = {
  grey: 'gray', silver: 'gray', brown: 'orange', yellow: 'orange', gold: 'orange', pink: 'red', crimson: 'red', maroon: 'red',
  teal: 'green', lime: 'green', cyan: 'blue', navy: 'blue', skyblue: 'blue', violet: 'purple', indigo: 'purple', magenta: 'purple',
}

/** The marker closest to a color Claude asked for. */
export function readInk(text: string | undefined, otherwise: Ink): Ink {
  const name = (text ?? '').trim().toLowerCase().replace(/^(light|dark|medium|pale|deep)/, '')
  if (name in INKS) return name as Ink
  if (name in ALSO) return ALSO[name]!
  const short = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(name)?.[1]
  if (!short) return otherwise
  const hex = short.length === 3 ? [...short].map((c) => c + c).join('') : short
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  if (most - least < 0.09) return most > 0.35 ? 'gray' : 'black'
  const hue = 60 * (most === r ? ((g - b) / (most - least) + 6) % 6 : most === g ? (b - r) / (most - least) + 2 : (r - g) / (most - least) + 4)
  return hue < 14 || hue > 335 ? 'red' : hue < 66 ? 'orange' : hue < 172 ? 'green' : hue < 252 ? 'blue' : 'purple'
}

/** The same number always gives the same "random" one, so a drawing keeps its shape when it's drawn again. */
const random = (seed: number) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

/** Nobody draws a perfectly straight line, so every line bends a little. */
export function shake(line: Line, seed: number, amount = 0.8): Line {
  const points = evenly(line)
  const along = distances(points)
  const size = amount * Math.min(1, along.at(-1)! / 70)
  const [a, b, c, d] = [1, 2, 3, 4].map((k) => random(seed * 13 + k) * 2 * Math.PI) as [number, number, number, number]
  return points.map((p, i) => {
    const s = along[i]!
    return { x: p.x + size * (Math.sin(s / 34 + a) + 0.5 * Math.sin(s / 13 + b)), y: p.y + size * (Math.sin(s / 29 + c) + 0.5 * Math.sin(s / 15 + d)) }
  })
}

/** Cuts a line into dashes, each its own small stroke. */
export function dashes(line: Line, on = 9, off = 8): Line[] {
  const points = evenly(line, 3)
  const along = distances(points)
  const cut: Line[] = []
  points.forEach((p, i) => {
    const place = along[i]! % (on + off)
    if (place > on) return
    const count = Math.floor(along[i]! / (on + off))
    ;(cut[count] ??= []).push(p)
  })
  return cut.filter((dash) => dash?.length > 1)
}
