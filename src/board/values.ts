/** Numbers the student can change with a slider. A drawing uses them in square brackets, as in "[2*a]°". */
import { readFormula } from './formula.ts'
import type { Tag } from './markup.ts'

export type Values = Record<string, number>

const BRACKETS = /\[([^[\]]+)\]/g
/** The name on its own, so "a" isn't found inside "tan". */
const whole = (name: string) => new RegExp(`(?<![a-z])${name}(?![a-z])`, 'gi')

/** Works out what's in the brackets. Brackets without a slider in them are left alone. */
export function fill(text: string, values: Values, digits = 2): string {
  const names = Object.keys(values)
  if (!names.length || !text.includes('[')) return text
  return text.replace(BRACKETS, (all, inside: string) => {
    if (!names.some((name) => whole(name).test(inside))) return all
    const filled = names.reduce((sum, name) => sum.replace(whole(name), `(${values[name]})`), inside)
    if (/(?<![a-z])[xtθ](?![a-z])/i.test(filled)) return `(${filled})` // a curve or a movement, worked out later
    const n = readFormula(filled)?.(0)
    return n === undefined || !Number.isFinite(n) ? all : String(Number(n.toFixed(digits)))
  })
}

/** The same drawing with every number filled in. */
export const fillTag = (tag: Tag, values: Values): Tag => ({
  name: tag.name,
  has: Object.fromEntries(Object.entries(tag.has).map(([key, value]) => [key, fill(value, values, 5)])),
  inside: tag.inside.map((inner) => fillTag(inner, values)),
  text: fill(tag.text, values),
})

export const uses = (tag: Tag, name: string): boolean =>
  [tag.text, ...Object.values(tag.has)].some((text) => [...text.matchAll(BRACKETS)].some(([, inside]) => whole(name).test(inside!))) || tag.inside.some((inner) => uses(inner, name))
