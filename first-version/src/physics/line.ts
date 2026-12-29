/**
 * Reads one line of work: which quantity it's about, whether it's right, and if not, which slip it is.
 */
import { evaluate, LineError, mapNumbers, mentions, parse, tidy, type Name, type Tree, type Values } from './parse.ts'
import { GIVEN, cos, sin, textbook, type Quantity, type Situation } from './ramp.ts'
import { slipsFor, type SlipId } from './slips.ts'

export type Reading = {
  /** What was typed. */
  typed: string
  quantity: Quantity
  /** The value this line gives the quantity, in any situation. */
  claim: (s: Situation) => number
  right: boolean
  /** Which classic slips the line makes. Empty if it's right, or wrong in a way that isn't in the list. */
  slips: SlipId[]
  /** Set when only a number was typed, or when the equation is right and the number after it isn't. */
  number: 'matched' | 'unknown' | 'slipped' | null
  /** For a wrong number: the formula that gives it, like "g cos θ". */
  guess?: string
  /** The formula behind a bare number can be unknown. Then the line says nothing about other ramps. */
  tiltable: boolean
}

const QUANTITIES: Name[] = ['a', 'Fnet', 'f', 'N', 'F', 'Fg']
const isQuantity = (name: Name): name is Quantity => QUANTITIES.includes(name)

export function readLine(typed: string): Reading {
  const sides = parse(withoutNewtons(typed))
  const { quantity, claims } = findQuantity(sides)

  let equationIsRight = false
  let last: Reading | null = null
  for (const side of claims) {
    last = judge(typed, quantity, side)
    if (!last.right) {
      // "a = (the right equation) = 2.9" is a calculator slip, not a physics one.
      if (equationIsRight && last.number) return { ...last, number: 'slipped' }
      return last
    }
    equationIsRight ||= last.number === null
  }
  return last!
}

/** In "N = 34 N" the last N means newtons. In "f = 0.2 N" it means the normal force, because 0.2 is μ. */
function withoutNewtons(typed: string): string {
  return tidy(typed).replace(/(\d+\.?\d*|\.\d+) ?N$/, (all, number: string) => (Number(number) === GIVEN.mu ? all : number))
}

type Side = { left: Tree; right: Tree }

/** Some students write F for the pull along the ramp, and some for the total force. Both are fine. */
const meanings = (quantity: Quantity): Quantity[] => (quantity === 'F' ? ['F', 'Fnet'] : [quantity])

/** Works out which quantity a line is about, and what each side of it says that quantity is. */
function findQuantity(sides: Tree[]): { quantity: Quantity; claims: Side[] } {
  const bare = (tree: Tree) => (tree.kind === 'name' && isQuantity(tree.name) ? tree.name : null)
  const first = sides[0]!
  const last = sides.at(-1)!

  // Just "g cosθ": the problem asks for a.
  if (sides.length === 1) {
    if (bare(first)) throw new LineError('Add what it equals, like a = g sin θ.')
    return { quantity: 'a', claims: [{ left: { kind: 'name', name: 'a' }, right: first }] }
  }
  const start = bare(first)
  if (start) return { quantity: start, claims: sides.slice(1).map((right) => ({ left: first, right })) }
  const end = bare(last)
  if (end) return { quantity: end, claims: sides.slice(0, -1).map((right) => ({ left: last, right })) }

  // Something like "mg sinθ - f = ma".
  const quantity = QUANTITIES.find((name) => sides.some((side) => mentions(side, name))) as Quantity | undefined
  if (!quantity) throw new LineError('Start with what you’re finding, like a = or N =.')
  return { quantity, claims: sides.slice(1).map((right) => ({ left: first, right })) }
}

/** Every letter's real value in a situation. F can mean the pull along the ramp or the total force. */
function valuesAt(s: Situation, F: 'F' | 'Fnet'): Values {
  return {
    m: s.m, g: s.g, theta: s.theta, mu: s.mu,
    a: textbook('a', s), N: textbook('N', s), f: textbook('f', s), Fnet: textbook('Fnet', s), Fg: textbook('Fg', s),
    F: textbook(F, s),
  }
}

/** Solves left = right for the quantity. That works because no line here has it squared or under a root. */
function solve(side: Side, quantity: Quantity, F: 'F' | 'Fnet'): (s: Situation) => number {
  const gap = (s: Situation, x: number) => {
    const values = { ...valuesAt(s, F), [quantity]: x }
    return evaluate(side.left, values) - evaluate(side.right, values)
  }
  const [at0, at1, at2] = [0, 1, 2].map((x) => gap(GIVEN, x)) as [number, number, number]
  if (![at0, at1, at2].every(Number.isFinite)) throw new LineError('That line divides by zero.')
  if (Math.abs(at1 - at0) < 1e-12) throw new LineError(`That line doesn't say what ${quantity === 'Fnet' ? 'the total force' : quantity} is.`)
  if (Math.abs(at2 - 2 * at1 + at0) > 1e-9 * Math.max(1, Math.abs(at2))) throw new LineError('That line is too tangled for this version to read.')
  return (s) => {
    const zero = gap(s, 0)
    return -zero / (gap(s, 1) - zero)
  }
}

function judge(typed: string, quantity: Quantity, side: Side): Reading {
  const number = asNumber(side.right)
  if (number && side.left.kind === 'name') return judgeNumber(typed, quantity, number.value, number.text)

  const lifted: Side = { left: lift(side.left), right: lift(side.right) }
  const claim = solve(lifted, quantity, 'F')
  const base = { typed, quantity, number: null, tiltable: true }

  const readings = [claim, solve(lifted, quantity, 'Fnet')]
  const right = meanings(quantity).some((q) => readings.some((reading) => {
    const truth = (s: Situation) => textbook(q, s)
    // A leftover number, like 1.69 for 1.697, can only be checked on this one ramp.
    return hasLooseNumber(lifted) ? near(reading(GIVEN), truth(GIVEN), 0.02) : same(reading, truth)
  }))
  if (right) return { ...base, claim: (s) => textbook(quantity, s), right: true, slips: [] }

  const match = slipsFor(quantity).find((entry) => same(claim, entry.formula))
  return { ...base, claim, right: false, slips: match?.slips ?? [] }
}

/** Only a number was typed, so this looks for the formula that would give it. */
function judgeNumber(typed: string, quantity: Quantity, value: number, text: string): Reading {
  const base = { typed, quantity }
  const truths = meanings(quantity).flatMap((q) => GRAVITIES.map((g) => textbook(q, { ...GIVEN, g })))
  if (truths.some((truth) => near(value, truth, 0.02))) {
    return { ...base, claim: (s) => textbook(quantity, s), right: true, slips: [], number: 'matched', tiltable: true }
  }
  const wrong = { ...base, right: false, number: 'matched' as const, tiltable: true }

  for (const entry of slipsFor(quantity)) {
    if (!isCommon(entry.slips)) continue
    if (GRAVITIES.some((g) => couldBe(text, value, entry.formula({ ...GIVEN, g })))) {
      return { ...wrong, claim: entry.formula, slips: entry.slips, guess: entry.text }
    }
  }
  for (const radians of inRadians(quantity)) {
    if (GRAVITIES.some((g) => couldBe(text, value, radians({ ...GIVEN, g })))) {
      return { ...wrong, claim: radians, slips: ['radians'] }
    }
  }
  return { ...wrong, claim: () => value, slips: [], number: 'unknown', tiltable: false }
}

/** With enough slips at once you can explain any number. So a bare number only gets the likely ones. */
function isCommon(slips: SlipId[]): boolean {
  const pairs: SlipId[][] = [
    ['pull-cos', 'friction-sin'], ['pull-cos', 'friction-missing'], ['pull-all', 'friction-missing'], ['friction-missing', 'is-force'],
  ]
  return slips.length === 1 || pairs.some((pair) => pair.length === slips.length && pair.every((id) => slips.includes(id)))
}

/** The textbook answer from a calculator that takes 30 for 30 radians. */
function inRadians(quantity: Quantity): ((s: Situation) => number)[] {
  const pull = (s: Situation) => s.m * s.g * Math.sin(s.theta)
  const normal = (s: Situation) => s.m * s.g * Math.cos(s.theta)
  const net = (s: Situation) => pull(s) - s.mu * normal(s)
  switch (quantity) {
    case 'a': return [(s) => net(s) / s.m, (s) => pull(s) / s.m]
    case 'Fnet': return [net, pull]
    case 'F': return [pull]
    case 'N': return [normal]
    case 'f': return [(s) => s.mu * normal(s)]
    case 'Fg': return []
  }
}

/* ---------- Turning numbers back into letters ---------- */

const GRAVITIES = [9.8, 9.81, 10]
const letters = (text: string): Tree => parse(text)[0]!

/** Numbers a student could have worked out on the way, and the formula behind each. */
const STEPS: { tree: Tree; values: number[] }[] = [
  'g', 'sinθ', 'cosθ', 'tanθ', 'mg', 'mgsinθ', 'mgcosθ', 'μmgcosθ', 'gsinθ', 'gcosθ', 'μgcosθ',
  'mgsinθ-μmgcosθ', 'gsinθ-μgcosθ', 'μmg', 'μmgsinθ', 'μg', 'μgsinθ',
].map((text) => {
  const tree = letters(text)
  return { tree, values: GRAVITIES.map((g) => evaluate(tree, valuesAt({ ...GIVEN, g }, 'F'))) }
})

/**
 * "9.8 cos 30" only says something about this ramp. Put back into letters it's "g cos θ", which says
 * something about every ramp, so the ramp can be tilted to see what the line really means.
 */
function lift(tree: Tree): Tree {
  const half = fractionOf(tree)
  if (half !== null) {
    if (near(half, sin(GIVEN.theta), 1e-6)) return letters('sinθ')
    if (near(half, cos(GIVEN.theta), 1e-6)) return letters('cosθ')
  }
  if (tree.kind === 'op') return { ...tree, left: lift(tree.left), right: tree.op === '^' ? tree.right : lift(tree.right) }
  if (tree.kind === 'neg') return { ...tree, of: lift(tree.of) }
  return mapNumbers(tree, (value, text, isAngle) => {
    if (isAngle) {
      if (value === GIVEN.theta) return letters('θ')
      if (value === 90 - GIVEN.theta) return letters('90-θ')
      return null
    }
    if (value === GIVEN.m) return letters('m')
    if (value === GIVEN.mu) return letters('μ')
    return STEPS.find((step) => step.values.some((v) => couldBe(text, value, v)))?.tree ?? null
  })
}

/** 1/2 and √3/2 are how sin 30° and cos 30° look on a unit circle. */
function fractionOf(tree: Tree): number | null {
  if (tree.kind !== 'op' || tree.op !== '/' || tree.right.kind !== 'number' || tree.right.value !== 2) return null
  const top = tree.left
  const plain = (top.kind === 'number' && top.value === 1) || (top.kind === 'fn' && top.fn === 'sqrt')
  return plain ? evaluate(tree, {}) : null
}

/** Could `text` be `exact`, written with this many digits? One digit isn't enough to tell, unless it's exact. */
function couldBe(text: string, value: number, exact: number): boolean {
  if (Math.abs(value - exact) < 1e-9) return true
  const digits = text.replace('.', '').replace(/^0+/, '').length
  if (digits < 2) return false
  const lastPlace = 10 ** -(text.split('.')[1]?.length ?? 0)
  return Math.abs(value - exact) <= lastPlace * (digits >= 3 ? 1.001 : 0.5001)
}

function asNumber(tree: Tree): { value: number; text: string } | null {
  if (tree.kind === 'number') return { value: tree.value, text: tree.text }
  if (tree.kind === 'neg' && tree.of.kind === 'number') return { value: -tree.of.value, text: tree.of.text }
  return null
}

function hasLooseNumber({ left, right }: Side): boolean {
  let loose = false
  const look = (value: number) => {
    if (![0, 1, 2, 90].includes(value)) loose = true
    return null
  }
  mapNumbers(left, look)
  mapNumbers(right, look)
  return loose
}

/* ---------- Comparing formulas ---------- */

/** Forty ramps that a block really slides down. If two formulas agree on all of them, they're the same formula. */
const RAMPS: Situation[] = (() => {
  let seed = 20261224
  const random = (from: number, to: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    return from + (seed / 2 ** 31) * (to - from)
  }
  return Array.from({ length: 40 }, () => {
    const theta = random(8, 82)
    return { theta, mu: random(0.05, 0.9) * Math.min(1.2, Math.tan((theta * Math.PI) / 180)), m: random(0.5, 9), g: random(2, 20) }
  })
})()

const near = (x: number, y: number, part: number) => Math.abs(x - y) <= part * Math.abs(y)

export function same(f: (s: Situation) => number, g: (s: Situation) => number): boolean {
  return RAMPS.every((s) => {
    const [x, y] = [f(s), g(s)]
    return Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(x), Math.abs(y))
  })
}
