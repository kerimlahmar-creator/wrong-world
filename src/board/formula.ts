/** Reads "2sin(3x) + x^2" and hands back a way to work it out for any x. The text is never run as code. */
export type Formula = (x: number) => number

const CONSTANTS: Record<string, number> = { pi: Math.PI, π: Math.PI, e: Math.E }
const VARIABLES = new Set(['x', 't', 'θ'])
const FUNCTIONS: Record<string, (...x: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, '√': Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, ln: Math.log, log: Math.log10,
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max,
  base: (b, x) => Math.log(x!) / Math.log(b!), // log₂(x) is base(2, x)
}
// The longest name wins, so "tan" isn't read as t times a times n.
const NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), ...VARIABLES].sort((a, b) => b.length - a.length)

function split(text: string): string[] | null {
  const tokens: string[] = []
  for (let at = 0; at < text.length;) {
    const rest = text.slice(at)
    const token = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/.exec(rest)?.[0] ?? NAMES.find((name) => rest.startsWith(name)) ?? /^[-+*/^(),|]/.exec(rest)?.[0]
    if (!token) return null
    tokens.push(token)
    at += token.length
  }
  return tokens
}

/** `null` means it couldn't be read. */
export function readFormula(source: string): Formula | null {
  const text = source.toLowerCase()
    .replace(/^\s*(?:[a-z]\s*\(\s*[xt]\s*\)|[a-z]['′]?)\s*=/, '') // "y =" and "f(x) ="
    .replace(/theta/g, 'θ').replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/[[{]/g, '(').replace(/[\]}]/g, ')').replace(/[\s\\$]/g, '')
    .replace(/log(?:_\((\d+)\)|_?(\d+))\(/g, (_, a, b) => `base(${a ?? b},`)
  const tokens = split(text) ?? []
  if (!tokens.length) return null
  let next = 0
  let broken = false
  /** How many |…| are open. In there, the next "|" is the end of it. */
  let bars = 0
  const peek = () => tokens[next]
  const fail = (): Formula => { broken = true; return () => NaN }

  function sum(): Formula {
    let left = product()
    while (peek() === '+' || peek() === '-') {
      const [a, plus, b] = [left, tokens[next++] === '+', product()]
      left = plus ? (x) => a(x) + b(x) : (x) => a(x) - b(x)
    }
    return left
  }

  function product(): Formula {
    let left = signed()
    for (;;) {
      const token = peek()
      const a = left
      if (token === '*' || token === '/') {
        next++
        const b = signed()
        left = token === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x)
      } else if (token && (token === '|' ? !bars : !/^[-+^),]$/.test(token))) {
        const b = power() // "3x" means 3 times x
        left = (x) => a(x) * b(x)
      } else return left
    }
  }

  function signed(): Formula {
    if (peek() === '-') { next++; const a = signed(); return (x) => -a(x) }
    if (peek() === '+') { next++; return signed() }
    return power()
  }

  function power(): Formula {
    const base = value()
    if (peek() !== '^') return base
    next++
    const top = signed()
    return (x) => base(x) ** top(x)
  }

  function value(): Formula {
    const token = tokens[next++]
    if (token === undefined) return fail()
    if (/^[\d.]/.test(token)) { const n = Number(token); return () => n }
    if (VARIABLES.has(token)) return (x) => x
    if (token in CONSTANTS) { const n = CONSTANTS[token]!; return () => n }
    if (token === '(' || token === '|') {
      if (token === '|') bars++
      const inside = sum()
      if (token === '|') bars--
      if (tokens[next++] !== (token === '(' ? ')' : '|')) return fail()
      return token === '(' ? inside : (x) => Math.abs(inside(x))
    }
    const fn = FUNCTIONS[token]
    if (!fn) return fail()
    // "sin^2(x)" puts the power before the angle.
    let top: Formula | null = null
    if (peek() === '^') { next++; top = value() }
    const given: Formula[] = []
    if (peek() === '(') {
      do { next++; given.push(sum()) } while (peek() === ',')
      if (tokens[next++] !== ')') return fail()
    } else {
      given.push(power()) // "sin x", and "sin 2x" just below
      while (peek() !== undefined && !/^[-+*/^),|]$/.test(peek()!) && !(peek()! in FUNCTIONS)) { const [a, b] = [given[0]!, power()]; given[0] = (x) => a(x) * b(x) }
    }
    const result: Formula = (x) => fn(...given.map((g) => g(x)))
    return top ? (x) => result(x) ** top(x) : result
  }

  const formula = sum()
  return broken || next < tokens.length ? null : formula
}

/** Reads a list such as "0, 2pi" into plain numbers. */
export function readNumbers(text: string | undefined): number[] {
  return (text ?? '').split(/[,;]|\bto\b/).map((part) => readFormula(part)?.(0) ?? NaN).filter(Number.isFinite)
}
