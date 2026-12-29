/** What Claude can say and draw, read from its answer while the answer is still arriving. */
import { readGraph } from './graph.ts'
import { readInk, type Ink } from './ink.ts'
import { readTag, type Tag } from './markup.ts'
import { readSketch, type Sketch } from './sketch.ts'
import { fillTag, type Values } from './values.ts'

/** A spot on the photo, in the photo's own pixels. */
export type Box = { x: number; y: number; width: number; height: number }
export type Verdict = 'right' | 'wrong' | 'carried' | 'unsure'
export type Side = { title: string; color: Ink; sketch: Sketch }
export type Slider = { name: string; label: string; unit: string; from: number; to: number; value: number; step: number }
export type Choice = { text: string; right: boolean; say: string }
/** What a script says when the student pressed "I'm not sure". */
export const NOT_SURE = '(not sure)'
/** False for an answer that isn't the student's own pick or words. */
export const isOwn = (answer: string) => !['(done)', '(skipped)', NOT_SURE].includes(answer)
/** Where a slider has to go. */
export type Goal = { slider: string; from: number; to: number }

type Kinds =
  // On the student's page
  | { kind: 'read'; text: string; box: Box | null; is: Verdict }
  | { kind: 'mark'; box: Box }
  | { kind: 'note' | 'fix'; text: string; box: Box; color: Ink }
  // Out loud. `at` is where the marker points while saying it.
  | { kind: 'say'; text: string; at: Box | null }
  // On the rest of the board
  | { kind: 'title' | 'write' | 'math'; text: string; color: Ink }
  | { kind: 'picture'; tag: Tag }
  | { kind: 'slider'; slider: Slider }
  // Between the two of them
  | { kind: 'ask'; text: string; choices: Choice[]; goal: Goal | null }
  | { kind: 'answer'; text: string }
  /** A few of the student's own words. */
  | { kind: 'underline'; text: string }
  // Not on the board at all: what the page remembers. `again` is the number of a world the student knows already.
  | { kind: 'world'; text: string; subject: string; idea: string; again: number }

/** `source` is how Claude wrote it, so it can be told later what's on the board. */
export type Block = Kinds & { source: string }
export type Of<K extends Block['kind']> = Extract<Block, { kind: K }>

const NAMES = ['read', 'mark', 'note', 'fix', 'say', 'title', 'write', 'math', 'sketch', 'graph', 'slider', 'ask', 'answer', 'underline', 'world']
const START = new RegExp(`<(${NAMES.join('|')})\\b`, 'gi')

const numbers = (text: string | undefined) => (text?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)

function readBox(text: string | undefined): Box | null {
  const [a, b, c, d] = numbers(text)
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null
  return { x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(c - a), height: Math.abs(d - b) }
}

/** A picture, with the numbers the sliders are at now. */
export function readPicture(tag: Tag, values: Values): Side {
  const now = fillTag(tag, values)
  return { title: now.has.title ?? now.has.caption ?? '', color: readInk(now.has.color, 'black'), sketch: now.name === 'graph' ? readGraph(now) : readSketch(now) }
}

function readSlider({ has, text }: Tag): Slider | null {
  const [from, to] = [numbers(has.from)[0] ?? 0, numbers(has.to)[0] ?? 10]
  if (!/^[a-z]{1,20}$/i.test(has.name ?? '') || to <= from) return null
  const step = numbers(has.step)[0] || 10 ** Math.floor(Math.log10((to - from) / 40))
  const value = Math.max(from, Math.min(to, numbers(has.value)[0] ?? (from + to) / 2))
  return { name: has.name!.toLowerCase(), label: text, unit: has.unit ?? '', from, to, value, step }
}

function readKind(tag: Tag): Kinds | null {
  const { has, text } = tag
  switch (tag.name) {
    case 'read': return { kind: 'read', text, box: readBox(has.box), is: (['right', 'wrong', 'carried', 'unsure'] as const).find((v) => v === has.is) ?? 'unsure' }
    case 'mark': { const box = readBox(has.box); return box && { kind: 'mark', box } }
    case 'note': case 'fix': { const box = readBox(has.box); return box && text ? { kind: tag.name, text, box, color: readInk(has.color, tag.name === 'fix' ? 'green' : 'blue') } : null }
    case 'say': return text ? { kind: 'say', text, at: readBox(has.at) } : null
    case 'title': case 'write': case 'math': return text ? { kind: tag.name, text, color: readInk(has.color, 'black') } : null
    case 'sketch': case 'graph': return { kind: 'picture', tag }
    case 'slider': { const slider = readSlider(tag); return slider && { kind: 'slider', slider } }
    case 'ask': {
      const choices = tag.inside.filter((t) => t.name === 'choice' && t.text).map((t): Choice => ({ text: t.text, right: /^(yes|true)$/i.test(t.has.right ?? ''), say: t.has.say ?? '' }))
      const [from, to] = [numbers(has.from)[0], numbers(has.to)[0]]
      const goal = has.slider && from !== undefined && to !== undefined ? { slider: has.slider.toLowerCase(), from: Math.min(from, to), to: Math.max(from, to) } : null
      return text || choices.length ? { kind: 'ask', text, choices, goal } : null
    }
    case 'answer': case 'underline': return text ? { kind: tag.name, text } : null
    case 'world': return text ? { kind: 'world', text: text.replace(/\.$/, ''), subject: has.class ?? '', idea: has.idea ?? '', again: numbers(has.again)[0] ?? 0 } : null
    default: return null
  }
}

/** Give it the whole answer so far, as often as you like. Each finished block comes out once, in order. */
export function createReader(onBlock: (block: Block) => void) {
  let seen = 0
  return (answer: string, finished = false) => {
    for (;;) {
      START.lastIndex = seen
      const start = START.exec(answer)
      if (!start) return
      const found = readTag(answer, start.index)
      if (!found && !finished) return // the rest of it is still on its way
      seen = found?.end ?? start.index + 1
      const kind = found && readKind(found.tag)
      if (kind) onBlock({ ...kind, source: answer.slice(start.index, seen) })
    }
  }
}

export function readScript(answer: string): Block[] {
  const blocks: Block[] = []
  createReader((block) => blocks.push(block))(answer, true)
  return blocks
}
