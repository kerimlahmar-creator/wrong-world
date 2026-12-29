/**
 * Turns a typed line such as "a = gsinθ - μgcosθ" into a tree the computer can work out.
 *
 * It reads physics the way students write it: "mgcosθ" is m times g times cos θ, and
 * "sin30" is the sine of 30 degrees.
 */

export type Name = 'a' | 'N' | 'f' | 'F' | 'Fnet' | 'Fg' | 'm' | 'g' | 'theta' | 'mu' | 'pi'
export type Fn = 'sin' | 'cos' | 'tan' | 'sqrt'

export type Tree =
  | { kind: 'number'; value: number; text: string }
  | { kind: 'name'; name: Name }
  | { kind: 'fn'; fn: Fn; of: Tree }
  | { kind: 'neg'; of: Tree }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '^'; left: Tree; right: Tree }

/** Something in the line that can't be read. `at` is where it is in the tidied text. */
export class LineError extends Error {
  at: number
  constructor(message: string, at = 0) {
    super(message)
    this.name = 'LineError'
    this.at = at
  }
}

// Every way students write each letter. The longest match wins, so "mu" isn't read as m times u.
const NAMES: Record<string, Name> = {
  a: 'a', a_x: 'a', ax: 'a',
  N: 'N', n: 'N', F_N: 'N', FN: 'N', F_n: 'N', Fn: 'N',
  f: 'f', f_k: 'f', fk: 'f', F_f: 'f', Ff: 'f', F_k: 'f', Fk: 'f', F_fr: 'f', Ffr: 'f', Ffric: 'f', F_fric: 'f', f_s: 'f', fs: 'f',
  F_net: 'Fnet', Fnet: 'Fnet', F_NET: 'Fnet', FNET: 'Fnet', 'ΣF': 'Fnet', 'ΣF_x': 'Fnet', 'ΣFx': 'Fnet',
  F: 'F', F_x: 'F', Fx: 'F', Fgx: 'F', F_gx: 'F', Fg_x: 'F', 'F∥': 'F', 'F_∥': 'F', 'F||': 'F', Fpar: 'F', F_par: 'F',
  Fg: 'Fg', F_g: 'Fg', W: 'Fg', w: 'Fg',
  m: 'm', M: 'm', g: 'g',
  θ: 'theta', theta: 'theta',
  μ: 'mu', mu: 'mu', u: 'mu', μk: 'mu', μ_k: 'mu', mu_k: 'mu', muk: 'mu', uk: 'mu', u_k: 'mu',
  π: 'pi', pi: 'pi',
}
const FUNCTIONS: Record<string, Fn> = { sin: 'sin', cos: 'cos', tan: 'tan', sqrt: 'sqrt', '√': 'sqrt' }
const WORDS = [...Object.keys(NAMES), ...Object.keys(FUNCTIONS)].sort((x, y) => y.length - x.length)

/** Same line, with one way of writing each sign, and without units. */
export function tidy(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[−–—‒]/g, '-')
    .replace(/[×·∙⋅•]/g, '*')
    .replace(/[÷∕⁄]/g, '/')
    .replace(/[≈≅≃]/g, '=')
    .replace(/[[{]/g, '(').replace(/[\]}]/g, ')')
    .replace(/²/g, '^2').replace(/³/g, '^3')
    .replace(/∑/g, 'Σ').replace(/\bsum\s*(?=F)/gi, 'Σ')
    .replace(/µ/g, 'μ')
    .replace(/[ΘϴϑØø]/g, 'θ')
    .replace(/°|deg(?:rees)?(?![a-z])/gi, '')
    .replace(/theta/gi, 'θ')
    .replace(/(sin|cos|tan|sqrt)/gi, (word) => word.toLowerCase())
    .replace(/\*\*/g, '^')
    // "4 kg", "9.8 m/s^2": the unit after a number says nothing new here.
    .replace(/(\d)\s*(?:kg\b|m\s*\/\s*s\s*\^\s*2|m\s*\/\s*s\s*\/\s*s|newtons?\b)/gi, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()
}

type Token = { text: string; at: number }

function split(line: string): Token[] {
  const tokens: Token[] = []
  let at = 0
  while (at < line.length) {
    const rest = line.slice(at)
    if (rest[0] === ' ') { at++; continue }
    const number = /^(\d+\.?\d*|\.\d+)/.exec(rest)
    const word = WORDS.find((w) => rest.startsWith(w))
    const text = number?.[0] ?? word ?? (/^[-+*/^()=]/.test(rest) ? rest[0]! : null)
    if (text === null) {
      throw new LineError(`I can't read “${[...rest][0]}”. Use a, N, f, F, m, g, θ, μ and numbers.`, at)
    }
    tokens.push({ text, at })
    at += text.length
  }
  return tokens
}

/** Reads a line into its sides: "a = g sinθ = 4.9" has three. */
export function parse(text: string): Tree[] {
  const line = tidy(text)
  if (line === '') throw new LineError('Type a line first.')
  const tokens = split(line)
  let next = 0

  const peek = () => tokens[next]?.text
  const fail = (message: string): never => { throw new LineError(message, tokens[next]?.at ?? line.length) }
  const startsValue = (t: string | undefined) => t !== undefined && !/^[-+*/^)=]$/.test(t)

  function sum(): Tree {
    let left = product()
    while (peek() === '+' || peek() === '-') {
      const op = tokens[next++]!.text as '+' | '-'
      left = { kind: 'op', op, left, right: product() }
    }
    return left
  }

  function product(): Tree {
    let left = signed()
    for (;;) {
      const t = peek()
      if (t === '*' || t === '/') { next++; left = { kind: 'op', op: t, left, right: signed() } }
      else if (startsValue(t)) left = { kind: 'op', op: '*', left, right: power() } // "mg" means m times g
      else return left
    }
  }

  function signed(): Tree {
    if (peek() === '-') { next++; return { kind: 'neg', of: signed() } }
    if (peek() === '+') { next++; return signed() }
    return power()
  }

  function power(): Tree {
    const base = value()
    if (peek() !== '^') return base
    next++
    return { kind: 'op', op: '^', left: base, right: signed() }
  }

  function value(): Tree {
    const token = tokens[next]
    if (!token || !startsValue(token.text)) {
      const before = tokens[next - 1]?.text
      return fail(before ? `Something is missing after “${before}”.` : 'The line starts with something missing.')
    }
    next++
    if (token.text === '(') {
      const inside = sum()
      if (peek() !== ')') fail('A bracket is open and never closes.')
      next++
      return inside
    }
    if (/^[\d.]/.test(token.text)) return { kind: 'number', value: Number(token.text), text: token.text }
    const fn = FUNCTIONS[token.text]
    if (!fn) return { kind: 'name', name: NAMES[token.text]! }

    // "sin²θ" puts the power before the angle.
    let exponent: Tree | null = null
    if (peek() === '^') { next++; exponent = value() }
    if (!startsValue(peek())) fail(`${fn} needs an angle after it, like ${fn} θ.`)
    let of = value()
    // "sin 2θ": a number and then a letter belong to the same angle.
    if (of.kind === 'number' && NAMES[peek() ?? ''] === 'theta') of = { kind: 'op', op: '*', left: of, right: value() }
    const call: Tree = { kind: 'fn', fn, of }
    return exponent ? { kind: 'op', op: '^', left: call, right: exponent } : call
  }

  const sides = [sum()]
  while (peek() === '=') { next++; sides.push(sum()) }
  if (next < tokens.length) fail(peek() === ')' ? 'There’s a closing bracket that never opened.' : `I can't read the part from “${peek()}”.`)
  return sides
}

export type Values = Partial<Record<Name, number>>

/** Works out a tree. Angles are in degrees, unless they're written with π. */
export function evaluate(tree: Tree, values: Values): number {
  switch (tree.kind) {
    case 'number': return tree.value
    case 'name': return tree.name === 'pi' ? Math.PI : values[tree.name] ?? NaN
    case 'neg': return -evaluate(tree.of, values)
    case 'fn': {
      const x = evaluate(tree.of, values)
      if (tree.fn === 'sqrt') return Math.sqrt(x)
      return Math[tree.fn](mentions(tree.of, 'pi') ? x : (x * Math.PI) / 180)
    }
    case 'op': {
      const l = evaluate(tree.left, values)
      const r = evaluate(tree.right, values)
      switch (tree.op) {
        case '+': return l + r
        case '-': return l - r
        case '*': return l * r
        case '/': return l / r
        case '^': return l ** r
      }
    }
  }
}

export function mentions(tree: Tree, name: Name): boolean {
  switch (tree.kind) {
    case 'number': return false
    case 'name': return tree.name === name
    case 'neg': case 'fn': return mentions(tree.of, name)
    case 'op': return mentions(tree.left, name) || mentions(tree.right, name)
  }
}

/** The same tree with every number passed through `change`, which also hears if the number is an angle. */
export function mapNumbers(tree: Tree, change: (value: number, text: string, isAngle: boolean) => Tree | null, isAngle = false): Tree {
  switch (tree.kind) {
    case 'number': return change(tree.value, tree.text, isAngle) ?? tree
    case 'name': return tree
    case 'neg': return { ...tree, of: mapNumbers(tree.of, change, isAngle) }
    case 'fn': return { ...tree, of: mapNumbers(tree.of, change, tree.fn !== 'sqrt') }
    case 'op': return {
      ...tree,
      left: mapNumbers(tree.left, change, isAngle),
      // The 2 in "sin²θ" is never a mass or an angle.
      right: tree.op === '^' ? tree.right : mapNumbers(tree.right, change, isAngle),
    }
  }
}

const SYMBOLS: Record<Name, string> = { a: 'a', N: 'N', f: 'f', F: 'F', Fnet: 'Fnet', Fg: 'Fg', m: 'm', g: 'g', theta: 'θ', mu: 'μ', pi: 'π' }

/** Writes a line back out neatly, which also shows how it was read. */
export function neat(typed: string): string {
  const sides = parse(typed).map((side) => write(side))
  return (sides.length === 1 ? ['a', ...sides] : sides).join(' = ')
}

/** `bind` is how tightly the surroundings hold on: 1 for a term, 2 for a factor, 3 for a power or an angle. */
function write(tree: Tree, bind = 0): string {
  const wrap = (text: string, own: number) => (own < bind ? `(${text})` : text)
  switch (tree.kind) {
    case 'number': return tree.text
    case 'name': return SYMBOLS[tree.name]
    case 'neg': return wrap(`−${write(tree.of, 2)}`, 1)
    case 'fn': return tree.fn === 'sqrt' ? `√${write(tree.of, 3)}` : `${tree.fn} ${write(tree.of, isAngle(tree.of) ? 0 : 3)}`
    case 'op': {
      const { op, left, right } = tree
      if (op === '+' || op === '-') return wrap(`${write(left, 1)} ${op === '-' ? '−' : '+'} ${write(right, op === '-' ? 2 : 1)}`, 1)
      if (op === '/') return wrap(`${write(left, 2)}/${write(right, 3)}`, 2)
      if (op === '^') return wrap(write(left, 3) + raise(write(right, 3)), 3)
      const [l, r] = [write(left, 2), write(right, 2)]
      if (/^[\d.]/.test(r)) return wrap(`${l} · ${r}`, 2)
      // "mg", but "g cos θ" and "sin θ cos θ".
      return wrap(l + (/^(sin|cos|tan)/.test(r) || / θ$/.test(l) ? ' ' : '') + r, 2)
    }
  }
}

/** "sin 2θ" reads fine without brackets. */
const isAngle = (tree: Tree) => tree.kind === 'op' && tree.op === '*' && tree.left.kind === 'number' && tree.right.kind === 'name'

const raise = (power: string) => (/^[23]$/.test(power) ? { 2: '²', 3: '³' }[power as '2' | '3'] : `^${power}`)
