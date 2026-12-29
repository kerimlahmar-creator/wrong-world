/**
 * Handwriting, math included. Reads the notation math is typed in ("\frac{1}{2}mv^2")
 * and works out where a hand would put each word and each stroke.
 */
import { readPath, type Line } from './path.ts'

/** How wide some writing is. The browser measures its own font; tests bring a simpler rule. */
export type Measure = (text: string, size: number) => number

export type Part =
  | { kind: 'words'; text: string; x: number; y: number; size: number; width: number }
  | { kind: 'stroke'; line: Line }

/** Something written, starting at 0, 0 on the writing line. It reaches `up` above the line and `down` below it. */
export type Piece = { parts: Part[]; width: number; up: number; down: number }

const NOTHING: Piece = { parts: [], width: 0, up: 0, down: 0 }
/** Places where a line may end: at a space, or between two Chinese characters. */
const SPACE: Piece = { ...NOTHING }
const BREAK: Piece = { ...NOTHING }
/** Chinese has no spaces. A line can end next to any character, but it never starts with a comma or ends with an opening bracket. */
const MAY_END = /(?<=[^\s（「『“‘(])(?=[^\s，。！？：；、）」』”’….,!?:;)])(?:(?<=[\p{Script=Han}，。！？：；、）」』])|(?=\p{Script=Han}))/gu
/** `space` is how much room there is before it. */
type Word = Piece & { space: number }

/** Signs the handwriting font doesn't have, as strokes in a box one letter tall: [width, path]. */
const SIGNS: Record<string, [number, string]> = {
  '→': [0.86, 'M .04 -.28 L .76 -.29 M .57 -.43 L .78 -.29 L .57 -.14'],
  '←': [0.86, 'M .8 -.28 L .08 -.29 M .27 -.43 L .06 -.29 L .27 -.14'],
  '⇒': [0.88, 'M .04 -.36 L .64 -.36 M .04 -.2 L .64 -.2 M .54 -.5 L .8 -.28 L .54 -.06'],
  '⇌': [0.86, 'M .04 -.36 L .78 -.36 L .6 -.49 M .78 -.2 L .04 -.2 L .22 -.07'],
  '≤': [0.6, 'M .5 -.58 L .08 -.37 L .5 -.17 M .08 -.03 L .5 -.03'],
  '≥': [0.6, 'M .08 -.58 L .5 -.37 L .08 -.17 M .08 -.03 L .5 -.03'],
  '≠': [0.6, 'M .06 -.38 L .52 -.39 M .06 -.2 L .52 -.2 M .42 -.54 L .16 -.04'],
  '≈': [0.62, 'M .06 -.34 C .16 -.5 .28 -.24 .38 -.34 C .44 -.4 .48 -.42 .54 -.42 M .06 -.15 C .16 -.31 .28 -.05 .38 -.15 C .44 -.21 .48 -.23 .54 -.23'],
  '≡': [0.6, 'M .06 -.45 L .52 -.45 M .06 -.29 L .52 -.29 M .06 -.13 L .52 -.13'],
  '∝': [0.72, 'M .64 -.42 C .5 -.4 .42 -.1 .22 -.1 C .04 -.1 .04 -.42 .22 -.42 C .42 -.42 .5 -.12 .64 -.1'],
  '∓': [0.54, 'M .06 -.52 L .48 -.52 M .27 -.4 L .27 -.04 M .08 -.22 L .46 -.22'],
  '∞': [0.86, 'M .4 -.26 C .3 -.46 .06 -.46 .06 -.26 C .06 -.06 .3 -.06 .4 -.26 C .5 -.46 .76 -.46 .76 -.26 C .76 -.06 .5 -.06 .4 -.26'],
  '∫': [0.5, 'M .46 -.96 C .38 -1.12 .27 -1.02 .27 -.82 L .22 .12 C .21 .36 .1 .42 .02 .26'],
  '∑': [0.7, 'M .6 -.72 L .06 -.78 L .34 -.34 L .04 .1 L .62 .06'],
  '∏': [0.74, 'M .04 -.72 L .68 -.74 M .16 -.72 L .13 .08 M .54 -.73 L .56 .08'],
  '∂': [0.52, 'M .14 -.6 C .3 -.78 .46 -.6 .44 -.3 C .42 -.04 .2 .04 .1 -.08 C .02 -.22 .14 -.4 .28 -.4 C .36 -.4 .42 -.34 .44 -.28'],
  '∇': [0.64, 'M .04 -.62 L .58 -.64 L .3 0 L .04 -.62'],
  '∠': [0.64, 'M .5 -.5 L .06 0 L .58 0'],
  '⊥': [0.62, 'M .3 -.6 L .3 0 M .04 0 L .56 0'],
  '∥': [0.42, 'M .14 -.68 L .1 .06 M .32 -.68 L .28 .06'],
  '∈': [0.54, 'M .46 -.54 C .04 -.56 .04 0 .46 -.02 M .1 -.28 L .42 -.28'],
  '∴': [0.5, 'M .24 -.5 L .25 -.48 M .08 -.12 L .09 -.1 M .4 -.12 L .41 -.1'],
  '✓': [0.64, 'M .06 -.28 L .22 -.04 L .56 -.66'],
}
/** Signs that go between two things, so they get room on both sides. */
const BETWEEN = new Set([...'=<>+−×÷·±∓→←⇒⇌≤≥≠≈≡∝∈⊥∥∴'])

const GREEK = 'alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω'
const OTHERS = 'cdot · times × div ÷ pm ± mp ∓ ast · le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ approx ≈ sim ≈ equiv ≡ propto ∝ in ∈ perp ⊥ parallel ∥ angle ∠ to → rightarrow → longrightarrow → leftarrow ← Rightarrow ⇒ implies ⇒ rightleftharpoons ⇌ infty ∞ partial ∂ nabla ∇ int ∫ oint ∫ sum ∑ prod ∏ therefore ∴ checkmark ✓ degree ° circ ° ldots … dots … cdots … uparrow ↑ downarrow ↓ prime ′ lt < gt > lbrace { rbrace } mid | vert | ell l'
const list = (pairs: string) => { const w = pairs.split(' '); return w.flatMap((name, i) => (i % 2 ? [] : [[name, w[i + 1]!] as const])) }
const COMMANDS = new Map<string, string>([...list(GREEK), ...list(OTHERS)])
const FUNCTIONS = new Set('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh ln log exp lim max min det gcd'.split(' '))

const RAISED: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '−', 'ⁿ': 'n' }
const LOWERED: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '−' }

const shift = (piece: Piece, dx: number, dy: number): Part[] =>
  piece.parts.map((part) => part.kind === 'words'
    ? { ...part, x: part.x + dx, y: part.y + dy }
    : { ...part, line: part.line.map((p) => ({ x: p.x + dx, y: p.y + dy })) })

const strokes = (d: string, scale: number): Part[] =>
  readPath(d).map((line) => ({ kind: 'stroke', line: line.map((p) => ({ x: p.x * scale, y: p.y * scale })) }))

export function createWriter(measure: Measure) {
  function words(text: string, size: number): Piece {
    const trimmed = text.trimStart()
    const x = measure(text.slice(0, text.length - trimmed.length), size)
    const own = trimmed.trimEnd()
    const width = measure(own, size)
    return {
      parts: own ? [{ kind: 'words', text: own, x, y: 0, size, width }] : [],
      width: x + measure(trimmed, size), up: 0.74 * size, down: 0.2 * size,
    }
  }

  function sign(char: string, size: number): Piece {
    const [width, d] = SIGNS[char]!
    const tall = '∫∑∏'.includes(char)
    return { parts: strokes(d, size), width: width * size, up: (tall ? 1.05 : 0.68) * size, down: (tall ? 0.36 : 0.08) * size }
  }

  /** Pieces one after another on the same writing line. */
  function row(pieces: Piece[]): Piece {
    const all: Piece = { ...NOTHING, parts: [] }
    for (const piece of pieces) {
      all.parts.push(...shift(piece, all.width, 0))
      all.width += piece.width
      all.up = Math.max(all.up, piece.up)
      all.down = Math.max(all.down, piece.down)
    }
    return all
  }

  function fraction(top: Piece, bottom: Piece, size: number): Piece {
    const width = Math.max(top.width, bottom.width) + 0.3 * size
    const middle = -0.27 * size
    const gap = 0.13 * size
    const topAt = middle - gap - top.down
    const bottomAt = middle + gap + bottom.up
    const margin = 0.08 * size
    return {
      parts: [
        ...shift(top, margin + (width - top.width) / 2, topAt),
        { kind: 'stroke', line: [{ x: margin, y: middle }, { x: margin + width, y: middle }] },
        ...shift(bottom, margin + (width - bottom.width) / 2, bottomAt),
      ],
      width: width + 2 * margin, up: top.up - topAt, down: bottomAt + bottom.down,
    }
  }

  function root(inside: Piece, index: Piece | null, size: number): Piece {
    const start = index ? Math.max(0, index.width - 0.2 * size) : 0
    const x = start + 0.52 * size
    const roof = -(inside.up + 0.1 * size)
    const line: Line = [
      { x: start, y: -0.24 * size }, { x: start + 0.13 * size, y: -0.32 * size }, { x: start + 0.27 * size, y: inside.down * 0.7 },
      { x: start + 0.45 * size, y: roof }, { x: x + inside.width + 0.08 * size, y: roof },
    ]
    return {
      parts: [...(index ? shift(index, 0, -0.42 * size) : []), { kind: 'stroke', line }, ...shift(inside, x, 0)],
      width: x + inside.width + 0.16 * size, up: -roof + 0.06 * size, down: inside.down,
    }
  }

  /** Brackets as tall as what they hold. */
  function hold(open: string, inside: Piece, close: string, size: number): Piece {
    if (inside.up + inside.down < 1.35 * size) return row([words(open, size), inside, words(close, size)].filter((p) => p.width > 0))
    const [top, bottom] = [-(inside.up + 0.04 * size), inside.down + 0.04 * size]
    const w = 0.24 * size
    const bracket = (which: string, left: boolean): Piece => {
      if (!which.trim()) return NOTHING
      const [near, far] = left ? [w, 0.05 * size] : [0.05 * size, w]
      const middle = (top + bottom) / 2
      const d = which === '|' ? `M ${w / 2} ${top} L ${w / 2} ${bottom}`
        : '[]'.includes(which) ? `M ${near} ${top} L ${far} ${top} L ${far} ${bottom} L ${near} ${bottom}`
        : '{}'.includes(which) ? `M ${near} ${top} Q ${(near + far) / 2} ${top} ${(near + far) / 2} ${(top + middle) / 2} T ${far} ${middle} Q ${(near + far) / 2} ${middle} ${(near + far) / 2} ${(middle + bottom) / 2} T ${near} ${bottom}`
        : `M ${near} ${top} Q ${2 * far - near} ${middle} ${near} ${bottom}`
      return { parts: strokes(d, 1), width: 0.3 * size, up: -top, down: bottom }
    }
    return row([bracket(open, true), inside, bracket(close, false)])
  }

  /** Something drawn over the top: an arrow for a vector, a bar, a hat. */
  function over(kind: string, inside: Piece, size: number): Piece {
    const y = -(Math.min(inside.up, 0.62 * size) + 0.12 * size)
    const [a, b] = [0.02 * size, Math.max(inside.width, 0.3 * size)]
    const middle = (a + b) / 2
    const d = kind === 'vec' || kind === 'overrightarrow' ? `M ${a} ${y} L ${b} ${y} M ${b - 0.14 * size} ${y - 0.1 * size} L ${b} ${y} L ${b - 0.14 * size} ${y + 0.09 * size}`
      : kind === 'hat' ? `M ${middle - 0.13 * size} ${y + 0.04 * size} L ${middle} ${y - 0.1 * size} L ${middle + 0.13 * size} ${y + 0.04 * size}`
      : kind === 'dot' ? `M ${middle} ${y} L ${middle + 0.02 * size} ${y}`
      : `M ${a} ${y} L ${b} ${y}`
    return { ...inside, parts: [...inside.parts, ...strokes(d, 1)], up: Math.max(inside.up, -y + 0.12 * size) }
  }

  /** Reads and places one line of math. */
  function math(source: string, size: number): Piece {
    const tokens = source.replace(/(?<!\\)\$/g, '').match(/\\[a-zA-Z]+|\\[\s\S]|[\s\S]/gu) ?? []
    let next = 0

    /** One thing: a letter, a command with what it needs, or everything in { }. */
    function one(size: number): Piece {
      while (tokens[next] === ' ') next++
      if (tokens[next] === '{') { next++; return group(size, '}') }
      return group(size, null)
    }

    /** Everything up to `end`, or a single thing when `end` is null. */
    function group(size: number, end: string | null): Piece {
      const pieces: Piece[] = []
      let run = '' // plain letters waiting to be written together
      const flush = () => { if (run) { pieces.push(words(run, size)); run = '' } }
      const add = (piece: Piece) => { flush(); pieces.push(piece) }
      const last = () => run.at(-1) ?? (pieces.length ? 'x' : '')
      let afterSign = true // true where a minus would mean "negative"

      while (next < tokens.length) {
        const token = tokens[next++]!
        if (token === end) break
        if (token === '\\right') { next--; break }
        const name = token[0] === '\\' ? token.slice(1) : ''
        let char = name ? COMMANDS.get(name) ?? '' : token === '-' ? '−' : token === '*' ? '·' : token === '∆' ? 'Δ' : token
        if (char === '\u2032') char = "'"

        if (token === ' ' || name === ' ' || name === ',' || name === ';' || name === ':' || name === 'quad' || name === 'qquad' || token === '~' || token === '\n') {
          // Typed spaces only matter between words, but asked-for ones always do.
          const wanted = token !== ' ' && token !== '\n'
          // The space in "\mu g" only ends the command, so it isn't written.
          const between = /[\p{L}\p{N}.)]/u.test(last()) && /^[\p{L}\p{N}(]/u.test(tokens[next] ?? '') && !/^\\[a-zA-Z]/.test(tokens[next - 2] ?? '')
          if ((wanted || between) && last() !== ' ') run += ' '
          if (name.endsWith('quad')) run += '  '
          if (end === null && !wanted) continue
        } else if (token === '^' || token === '_' || token in RAISED || token in LOWERED) {
          flush()
          const base = pieces.at(-1) ?? NOTHING
          let up: Piece | null = null
          let down: Piece | null = null
          next--
          for (;;) {
            const mark = tokens[next] ?? ''
            if (mark === '^' && !up) {
              next++
              const rest = tokens.slice(next, next + 3).join('')
              if (/^(\\circ|\{\\circ\})/.test(rest)) { next += tokens[next] === '{' ? 3 : 1; const sign = words('°', size); up = { ...sign, up: 0, parts: shift(sign, 0, 0.36 * size) } }
              else up = one(0.68 * size)
            } else if (mark === '_' && !down) { next++; down = one(0.68 * size) }
            else if (mark in RAISED && !up) { let text = ''; while (tokens[next]! in RAISED) text += RAISED[tokens[next++]!]; up = words(text, 0.68 * size) }
            else if (mark in LOWERED && !down) { let text = ''; while (tokens[next]! in LOWERED) text += LOWERED[tokens[next++]!]; down = words(text, 0.68 * size) }
            else break
          }
          const limits = base.parts.some((p) => p.kind === 'words' && p.text === 'lim') || (base as { sign?: string }).sign === '∑' || (base as { sign?: string }).sign === '∏'
          if (limits) {
            const width = Math.max(base.width, up?.width ?? 0, down?.width ?? 0)
            const [rise, drop] = [-(base.up + 0.16 * size), base.down + 0.56 * size]
            pieces[pieces.length - 1] = {
              parts: [...shift(base, (width - base.width) / 2, 0), ...(down ? shift(down, (width - down.width) / 2, drop) : []), ...(up ? shift(up, (width - up.width) / 2, rise) : [])],
              width: width + 0.12 * size, up: up ? up.up - rise : base.up, down: down ? drop + down.down : base.down,
            }
          } else {
            const rise = -Math.max(0.36 * size, base.up - 0.36 * size)
            const drop = Math.max(0.2 * size, base.down - 0.02 * size)
            pieces.push({
              parts: [...(down ? shift(down, 0, drop) : []), ...(up ? shift(up, 0, rise) : [])],
              width: Math.max(up?.width ?? 0, down?.width ?? 0) + 0.05 * size,
              up: up ? up.up - rise : 0, down: down ? drop + down.down : 0,
            })
          }
          afterSign = false
          if (end === null) break
          continue
        } else if (token === '{') {
          add(group(size, '}'))
        } else if (token === '}' || token === '&' || name === '!' || name === '\\' || name === 'displaystyle' || name === 'limits') {
          if (name === '\\') run += '  '
          continue
        } else if (/^[dt]?frac$/.test(name)) {
          const top = one(0.86 * size)
          add(fraction(top, one(0.86 * size), size))
        } else if (name === 'sqrt' || token === '√') {
          let index: Piece | null = null
          if (tokens[next] === '[') { next++; index = group(0.55 * size, ']') }
          add(root(one(size), index, size))
        } else if (name === 'left') {
          const open = opener(tokens[next++])
          const inside = group(size, null_end)
          next++ // the \right
          add(hold(open, inside, opener(tokens[next++]), size))
        } else if (/^(vec|bar|hat|dot|overline|overrightarrow)$/.test(name)) {
          add(over(name, one(size), size))
        } else if (name === 'boxed') {
          const inside = one(size)
          const [x, top, bottom] = [inside.width + 0.36 * size, -(inside.up + 0.12 * size), inside.down + 0.12 * size]
          add({ parts: [...shift(inside, 0.18 * size, 0), ...strokes(`M 0 ${top} L ${x} ${top} L ${x} ${bottom} L 0 ${bottom} Z`, 1)], width: x + 0.1 * size, up: -top, down: bottom })
        } else if (name === 'cancel') {
          const inside = one(size)
          add({ ...inside, parts: [...inside.parts, ...strokes(`M 0 ${0.12 * size} L ${inside.width} ${-0.7 * size}`, 1)] })
        } else if (/^(text|textbf|mathrm|mathbf|operatorname|mathit|ce)$/.test(name)) {
          // Words, with their spaces. A command inside them still works.
          if (tokens[next] !== '{') continue
          next++
          for (let depth = 1; next < tokens.length;) {
            const inner = tokens[next]!
            if (/^\\[a-zA-Z]{2}/.test(inner)) { add(group(size, null)); continue }
            next++
            if (inner === '{') depth++
            else if (inner !== '}') run += inner.length === 2 && inner[0] === '\\' ? inner[1] : inner
            else if (--depth === 0) break
          }
        } else if (FUNCTIONS.has(name)) {
          if (/[\p{L}\p{N})]/u.test(last())) run += ' '
          if (name === 'lim') add(words('lim', size))
          else run += name
          if (/^(\\[a-zA-Z]|[\p{L}\p{N}\s])/u.test(tokens[next] ?? '') && !/^\\(left|frac)/.test(tokens[next] ?? '')) run += ' '
          while (tokens[next] === ' ') next++
        } else if (char in SIGNS) {
          const gap = BETWEEN.has(char) ? 0.22 * size : 0
          run = run.trimEnd()
          flush()
          const drawn = sign(char, size)
          pieces.push(Object.assign({ ...drawn, parts: shift(drawn, gap, 0), width: drawn.width + 2 * gap }, { sign: char }))
          afterSign = BETWEEN.has(char)
          if (end === null) break
          continue
        } else if (BETWEEN.has(char)) {
          if ((char === '−' || char === '+' || char === '±') && afterSign) run += char
          else {
            run = run.trimEnd() + ` ${char} `
            while (tokens[next] === ' ') next++
          }
          afterSign = true
          if (end === null) break
          continue
        } else {
          // An unknown command still says something, so its name is written out.
          run += char || (name.length > 1 ? name : name)
        }
        afterSign = '([{|,'.includes(token)
        if (end === null) break
      }
      // A sign at the very start or end has nothing to keep away from.
      run = run.trimEnd()
      if (!pieces.length) run = run.trimStart()
      flush()
      return row(pieces)
    }

    const opener = (token = '') => (token === '.' ? '' : token === '\\{' ? '{' : token === '\\}' ? '}' : token === '\\|' ? '|' : token)
    const null_end = '\\right-never'
    return group(size, 'nothing ends the whole line')
  }

  /** Splits a sentence into words, signs the font can't write, and $math$. */
  function sentence(text: string, size: number): Piece[] {
    const pieces: Piece[] = []
    const tidy = text.replace(/\\\(|\\\)/g, '$').replace(/\s+/g, ' ').trim()
    // "$x$" is math, but "$5 and $6" is money: the closing sign never follows a space or comes before a digit.
    tidy.split(/((?<!\\)\$(?=\S)[^$]*[^$\s\\]\$(?!\d))/).forEach((bit, i) => {
      if (i % 2) return pieces.push(math(bit, size))
      const typed = bit.replace(/\\\$/g, '$').replace(/∆/g, 'Δ').replace(/(^|[\s(])"/g, '$1“').replace(/"/g, '”').replace(/'/g, '’')
      for (const word of typed.replace(MAY_END, '\u200b').split(/([ \u200b])/)) {
        if (word === ' ' || word === '\u200b') pieces.push(word === ' ' ? SPACE : BREAK)
        else if (/\\[a-zA-Z]|\^|√|[\p{L}\p{N})]_[\p{L}\p{N}{]|[⁰¹²³⁴-⁹⁺⁻ⁿ₀-₉₊₋]/u.test(word)) pieces.push(math(word, size))
        else if (word) {
          const parts = word.split(/([→←⇒⇌≤≥≠≈≡∝∓∞∫∑∏∂∇∠⊥∥∈∴✓])/).filter(Boolean)
          pieces.push(row(parts.map((p) => (p in SIGNS ? sign(p, size) : words(p, size)))))
        }
      }
      return 0
    })
    return pieces
  }

  /** Fills one line after another. One little word alone at the end looks like a mistake, so then the lines above it get shorter. */
  function breakLines(words: Word[], width: number): Word[][] {
    const fill = (room: number) => {
      const lines: Word[][] = []
      let used = 0
      for (const word of words) {
        if (lines.length && used + word.space + word.width <= room) { lines.at(-1)!.push(word); used += word.space + word.width }
        else { lines.push([word]); used = word.width }
      }
      return { lines, end: used }
    }
    let best = fill(width)
    for (let share = 0.95; share > 0.6 && best.lines.length > 1 && best.end < width * 0.3; share -= 0.05) {
      const next = fill(width * share)
      if (next.lines.length > best.lines.length) break
      best = next
    }
    return best.lines
  }

  /** Writes a sentence across as many lines as it needs. */
  function paragraph(text: string, size: number, width: number, align: 'left' | 'center' = 'left'): Piece {
    const space = measure(' ', size)
    const all: Piece = { parts: [], width: 0, up: 0, down: 0 }
    const words: Word[] = []
    let group: Piece[] = [] // pieces with nothing between them stay together
    let before = 0
    const settle = (after: number) => { if (group.length) { words.push({ ...row(group), space: before }); before = 0 } group = []; before = Math.max(before, after) }
    for (const piece of sentence(text, size)) piece === SPACE ? settle(space) : piece === BREAK ? settle(0) : group.push(piece)
    settle(0)

    let y = 0
    breakLines(words, width).forEach((line, i) => {
      const joined = row(line.flatMap((piece, k) => (k ? [{ ...NOTHING, width: piece.space }, piece] : [piece])))
      const merged = joinWords(joined.parts, space)
      joined.width += settleWidths(merged, size)
      if (i === 0) all.up = joined.up
      else y += Math.max(1.22 * size, all.down + joined.up + 0.12 * size)
      const indent = align === 'center' ? (width - joined.width) / 2 : 0
      all.parts.push(...shift({ ...joined, parts: merged }, indent, y))
      all.width = Math.max(all.width, joined.width)
      all.down = joined.down
    })
    all.down += y
    return all
  }

  /** Letters sit closer together inside a sentence than alone, so everything after them has to move along. */
  function settleWidths(parts: Part[], size: number): number {
    let moved = 0
    parts.forEach((part, i) => {
      parts[i] = shift({ ...NOTHING, parts: [part] }, moved, 0)[0]!
      if (part.kind !== 'words' || part.y !== 0 || part.size !== size) return
      const width = measure(part.text, size)
      moved += width - part.width
      parts[i] = { ...parts[i] as typeof part, width }
    })
    return moved
  }

  /** Words next to each other are written in one go. */
  function joinWords(parts: Part[], space: number): Part[] {
    const joined: Part[] = []
    for (const part of parts) {
      const before = joined.at(-1)
      if (part.kind === 'words' && before?.kind === 'words' && before.size === part.size && before.y === part.y) {
        const gap = part.x - (before.x + before.width)
        if (gap > -1 && gap <= space * 1.05) {
          const text = gap > space * 0.5 ? `${before.text} ${part.text}` : before.text + part.text
          joined[joined.length - 1] = { ...before, text, width: part.x + part.width - before.x }
          continue
        }
      }
      joined.push({ ...part })
    }
    return joined
  }

  /** One line of math, made smaller if it would run off the board. */
  function formula(source: string, size: number, width: number): Piece {
    const piece = math(source, size)
    return piece.width <= width ? piece : math(source, Math.max(0.6 * size, (size * width) / piece.width))
  }

  /** One line, however long. */
  const label = (text: string, size: number) => paragraph(text, size, Infinity)

  return { math, formula, paragraph, label, measure }
}

export type Writer = ReturnType<typeof createWriter>
