/**
 * A second look by normal code, because an AI can be wrong and still sound sure.
 * It works out lines that are only numbers, and it puts an answer such as x = 7 back into the equation above it.
 * As soon as there's something that it can't read for certain, such as a unit or a comma, it says nothing.
 */
import { readFormula, type Formula } from './formula.ts'
import type { Of } from './script.ts'

type Line = Of<'read'>
/** One side of an equation. `letter` is the one that has to be solved for, and `exact` is false when something may have been rounded. */
type Side = { at: Formula; letter: string; plain: boolean; exact: boolean; text: string }

/** What the code found: a line whose sides aren't equal, or an answer that fits. */
export type SecondLook =
  | { kind: 'sum'; line: Line; one: string; other: string }
  | { kind: 'answer'; line: Line; letter: string; value: string; one: string; other: string }
  | { kind: 'fits'; letter: string; value: string; both: string }

const FUNCTIONS = /sqrt|sin|cos|tan/g
/** In a program, an equals sign means something else. */
const PROGRAM = /;\s*$|==|\+=|\b(?:for|while|if|def|return|print|int|let|var|const|public)\b/

/** LaTeX the way the formula reader knows it. */
function simple(latex: string): string {
  let text = latex
    .replace(/\\(?:left|right|[,;:! ])/g, ' ')
    .replace(/\\(sin|cos|tan)\s*(\()?\s*([\d.]+)\s*\^\s*(?:\{\\circ\}|\\circ)\s*(\))?/g, (all, name, open, angle, close) => (!open === !close ? `${name}(${angle}*π/180)` : all))
    .replace(/\\pi\b/g, 'π').replace(/\\cdot|\\times|[·×]/g, '*').replace(/\\div|÷/g, '/').replace(/[−–]/g, '-')
    .replace(/\\[dt]?frac\s*(\d)\s*(\d)/g, '\\frac{$1}{$2}')
  // From the inside out, because a fraction can have a root in it, and a root a fraction.
  for (let was = ''; was !== text;) {
    was = text
    text = text.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))').replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)').replace(/\^\s*\{([^{}]*)\}/g, '^($1)')
  }
  return text
}

function readSide(latex: string): Side | null {
  if (/\d\s*\\[dt]?frac/.test(latex)) return null // 2½ or 2 times ½?
  const text = simple(latex).trim()
  if (/\d\s+\d/.test(text) || /\/\s*[\d.]+\s*[a-z(]/i.test(text)) return null // 1/2x can be half of x, or 1 over 2x
  const words = text.replace(FUNCTIONS, '')
  const letters = [...new Set(words.match(/[a-z]/gi))]
  if (!text || letters.length > 1 || /[^\w\s.+*/^()π-]|_/.test(text)) return null
  const at = readFormula(letters[0] ? text.replace(FUNCTIONS, (name) => name.toUpperCase()).replaceAll(letters[0], 'x').toLowerCase() : text)
  return at && { at, letter: letters[0] ?? '', plain: /^-?[\d.]+$/.test(text), exact: !/[./π]|[a-z]{3}/.test(text), text }
}

/** "a = b = c" in parts. Null when one of them can't be read. */
function readLine(latex: string): Side[] | null {
  const sides = latex.split('=').map(readSide)
  return sides.length > 1 && sides.every((side) => side !== null) ? sides : null
}

/** Half a step in the last digit: 3.3 can stand for anything from 3.25 to 3.35. */
const rounding = ({ plain, text }: Side) => (plain ? 0.5 * 10 ** -(text.split('.')[1]?.length ?? 0) : 0)

function same(one: Side, other: Side, x = 0, exact = one.exact && other.exact): boolean {
  const [a, b] = [one.at(x), other.at(x)]
  const off = Math.abs(a - b)
  return exact ? off < 1e-9 * Math.max(1, Math.abs(a)) : off <= Math.max(0.02 * Math.max(Math.abs(a), Math.abs(b)), rounding(one), rounding(other)) + 1e-9
}

const show = (n: number) => String(Number.isInteger(n) ? n : Number(n.toPrecision(4)))
/** Two numbers that a student can read and tell apart. */
const clear = (a: number, b: number) => [a, b].every((n) => n === 0 || (Math.abs(n) < 1e6 && Math.abs(n) > 1e-3)) && show(a) !== show(b)

/** Two parts of a line of numbers that aren't equal. */
function unequal(latex: string): [Side, Side] | null {
  // In "v = 5 + 18 = 24", only what comes after the name can be worked out.
  const parts = readLine(latex.replace(/^\s*[a-z](?:_\{?\w+\}?|\(\w+\))?\s*=/i, ''))
  if (!parts || parts.some(({ letter, at }) => letter || !Number.isFinite(at(0)))) return null
  if (!/[2-9]/.test(latex)) return null // 1 + 1 = 10 is right in binary
  for (const [i, other] of parts.entries()) {
    const one = parts[i - 1]
    // Two plain numbers are often a point someone wants to make, as in "5 = 12, so there's no solution".
    if (!one || (one.plain && other.plain) || same(one, other)) continue
    // "5 + 3 = 8 + 2 = 10" isn't how an equals sign works, but the sums are right.
    if (!other.plain && other.text.startsWith(show(one.at(0)))) return null
    return clear(one.at(0), other.at(0)) ? [one, other] : null
  }
  return null
}

/** "x = 7" */
function solved(latex: string): { letter: string; value: number; exact: boolean; off: number } | null {
  const sides = readLine(latex)
  const [name, answer] = [sides?.[0], sides?.at(-1)]
  if (!name || !answer || !/^[a-z]$/i.test(name.text) || sides!.slice(1).some(({ letter }) => letter) || !Number.isFinite(answer.at(0))) return null
  return { letter: name.letter, value: answer.at(0), exact: answer.exact, off: rounding(answer) }
}

/** The line right above this one, in the same column. When there's a big gap, that's another problem. */
function above({ box }: Line, lines: readonly Line[]): Line | undefined {
  if (!box) return undefined
  const line = lines.filter(({ box: b }) => b && b.y + b.height / 2 < box.y && b.x < box.x + box.width && box.x < b.x + b.width).sort((a, b) => b.box!.y - a.box!.y)[0]
  return line && box.y - line.box!.y - line.box!.height < 2.5 * Math.max(box.height, line.box!.height) ? line : undefined
}

/** Looks at the lines that the teacher called right. A line that doesn't add up comes first, unless it's `known` already. */
export function secondLook(lines: readonly Line[], known: ReadonlySet<string> = new Set()): SecondLook | null {
  if (lines.some(({ text }) => PROGRAM.test(text))) return null
  let fits: SecondLook | null = null
  // With more than one problem on the page, "2x = 8" and the "x = 20" below it may not belong together.
  const answers = new Set(lines.flatMap(({ text }) => { const it = solved(text); return it ? [`${it.letter} = ${it.value}`] : [] }))
  for (const line of lines) {
    if (line.is !== 'right' || known.has(line.text)) continue
    const pair = unequal(line.text)
    if (pair) return { kind: 'sum', line, one: show(pair[0].at(0)), other: show(pair[1].at(0)) }

    const answer = solved(line.text)
    if (!answer) continue
    // Up from the answer, as far as the lines are about the same letter.
    for (let at = above(line, lines); at?.is === 'right'; at = above(at, lines)) {
      const sides = readLine(at.text)
      if (sides?.length !== 2 || solved(at.text) || !sides.some(({ letter }) => letter) || sides.some(({ letter }) => letter && letter !== answer.letter)) break
      const [one, other] = sides as [Side, Side]
      const [a, b] = [one.at(answer.value), other.at(answer.value)]
      if (!Number.isFinite(a) || !Number.isFinite(b)) break
      const [letter, value] = [answer.letter, show(answer.value)]
      const gap = (x: number) => one.at(x) - other.at(x)
      // A rounded answer is fine when the exact one is that close.
      const close = !answer.exact && gap(answer.value - answer.off) * gap(answer.value + answer.off) <= 0
      if (!close && !same(one, other, answer.value, answer.exact && one.exact && other.exact)) {
        // Further up, it can be another problem too.
        if (answers.size === 1 && at === above(line, lines) && clear(a, b)) return { kind: 'answer', line, letter, value, one: show(a), other: show(b) }
        break
      }
      if (Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a))) fits = { kind: 'fits', letter, value, both: show(a) }
    }
  }
  return lines.every(({ is }) => is === 'right') ? fits : null
}
