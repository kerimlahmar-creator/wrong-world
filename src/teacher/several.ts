/** Homework has more than one problem on a page. Every mistake gets a red ring, and the lesson is about the first one. */
import { readScript, type Box, type Of } from '../board/script.ts'

const middle = (box: Box) => box.y + box.height / 2
/** The line that a ring is around, or the one closest to it. Wrong lines come first, because that's what a ring is for. */
export function lineAt(ring: Box, lines: readonly Of<'read'>[]): number {
  let [best, least] = [-1, Infinity]
  lines.forEach(({ box, is }, i) => {
    if (!box) return
    const aside = Math.max(0, box.x - ring.x - ring.width, ring.x - box.x - box.width) // in another column
    const far = Math.abs(middle(box) - middle(ring)) + aside + (is === 'wrong' ? 0 : 0.8 * box.height)
    if (far < least) [best, least] = [i, far]
  })
  return best
}

export type Next = {
  /** What the line with the mistake says. */
  line: string
  /** What's on the page already: every line, the rings that are left with this one first, and what has been fixed. */
  start: string
}

/** What was on the page before the lesson of this check began, so the same lesson can start over. Null when nothing was wrong. */
export function sameMistake(check: string): Next | null {
  const blocks = readScript(check)
  const lines = blocks.filter((block) => block.kind === 'read')
  const rings = blocks.filter((block) => block.kind === 'mark')
  if (!rings.length) return null
  const fixes = blocks.slice(0, Math.max(0, blocks.findIndex(({ kind }) => kind === 'world'))).filter((block) => block.kind === 'fix')
  return { line: lines[lineAt(rings[0]!.box, lines)]?.text ?? '', start: [...lines, ...rings, ...fixes].map(({ source }) => source).join('\n') }
}

/** The mistakes on the page that no lesson was about yet. `scripts` has the check first, and then the rest of its lesson. */
export function mistakesLeft(scripts: readonly string[]): Next[] {
  const [check = [], ...rest] = scripts.map((script) => readScript(script))
  const lines = check.filter((block) => block.kind === 'read')
  const left = check.filter((block) => block.kind === 'mark').slice(1)
  const fixes = [check, ...rest].flat().filter((block) => block.kind === 'fix')
  return left.map((ring) => ({
    line: lines[lineAt(ring.box, lines)]?.text ?? '',
    start: [...lines, ring, ...left.filter((other) => other !== ring), ...fixes].map(({ source }) => source).join('\n'),
  }))
}
