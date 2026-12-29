/** Turns "$mg\cos\theta$" into "m g cosine theta", because a voice can't read signs. It does that in the student's language. */
import { t } from '../language/language.ts'

/** Goes between the letters of "mg". On the screen it's too thin to see, but the voice stops there, so it doesn't say "milligrams". */
export const THIN = '\u200a'

const WORDS: Record<string, string> = {
  sin: 'sine', cos: 'cosine', tan: 'tangent', sec: 'secant', csc: 'cosecant', cot: 'cotangent', ln: 'the natural log of', log: 'the log of', lim: 'the limit of', int: 'the integral of', sum: 'the sum of', Sigma: 'the sum of',
  cdot: 'times', times: 'times', div: 'divided by', pm: 'plus or minus', le: 'is at most', leq: 'is at most', ge: 'is at least', geq: 'is at least', ne: 'isn’t', neq: 'isn’t', approx: 'is about', to: 'goes to', rightarrow: 'goes to', infty: 'infinity', circ: 'degrees', partial: 'partial', varepsilon: 'epsilon', varphi: 'phi',
  left: '', right: '', quad: '', vec: '', boxed: '', displaystyle: '', max: 'the biggest of', min: 'the smallest of',
}
const SIGNS: Record<string, string> = {
  '=': 'equals', '+': 'plus', '−': 'minus', '×': 'times', '·': 'times', '÷': 'divided by', '≤': 'is at most', '≥': 'is at least', '≠': 'isn’t', '≈': 'is about', '±': 'plus or minus', '→': 'goes to', '⇌': 'and back',
  '√': 'the square root of', '∞': 'infinity', '∫': 'the integral of', '½': 'one half', π: 'pi', θ: 'theta', Δ: 'delta', '∆': 'delta', Σ: 'the sum of', '∑': 'the sum of', α: 'alpha', β: 'beta', γ: 'gamma', λ: 'lambda', μ: 'mu', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'phi', ω: 'omega', ε: 'epsilon',
}
const POWERS: Record<string, string> = { '2': 'squared', '3': 'cubed', '\\circ': 'degrees', "'": 'prime' }
const UNITS: [RegExp, string][] = [
  [/\bm\/s(?:²|\^\{?2\}?)/g, 'meters per second squared'], [/\bm\/s\b/g, 'meters per second'], [/\bkm\/h\b/g, 'kilometers per hour'], [/\bmol\/L\b/g, 'moles per liter'], [/\bg\/mol\b/g, 'grams per mole'],
]

/** What's in the curly brackets that open at `at`, or the one letter that's there. */
function group(text: string, at: number): [string, number] {
  if (text[at] !== '{') { const one = /^(?:\\[a-zA-Z]+|.)/.exec(text.slice(at))?.[0] ?? ''; return [one, at + one.length] }
  let depth = 0
  for (let i = at; i < text.length; i++) {
    depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0
    if (!depth) return [text.slice(at + 1, i), i + 1]
  }
  return [text.slice(at + 1), text.length]
}

/** With `spell`, letters next to each other are variables and not a word. */
function math(text: string, spell = true): string {
  let said = ''
  for (let at = 0; at < text.length;) {
    // In a sentence, "What's" and "well-known" are words, and not math.
    const word = spell ? null : /^[a-z]+(?:['’][a-z]+|(?<=[a-z]{2})-[a-z]{2,})+/i.exec(text.slice(at))
    if (word) { said += word[0]; at += word[0].length; continue }
    const command = /^\\([a-zA-Z]+)\s*/.exec(text.slice(at))
    if (command) {
      const [all, name] = [command[0], command[1]!]
      at += all.length
      if (/^[dt]?frac$/.test(name)) {
        const [top, middle] = group(text, at)
        const [bottom, end] = group(text, middle)
        said += ` ${math(top, spell)} ${t('over')} ${math(bottom, spell)} `
        at = end
      } else if (name === 'sqrt') { const [inside, end] = group(text, at); said += ` ${t('the square root of')} ${math(inside, spell)} `; at = end }
      else if (/^(text|math\w+|operatorname)$/.test(name)) { const [inside, end] = group(text, at); said += ` ${inside} `; at = end }
      else said += ` ${t(WORDS[name] ?? name)} `
      continue
    }
    const sign = text[at]!
    if (sign === '^') {
      const [power, end] = group(text, at + 1)
      said += ` ${t(POWERS[power.trim()] ?? 'to the power {power}', { power: math(power, spell) })} `
      at = end
    } else if (spell && /[a-z]/i.test(sign)) {
      const letters = /^[a-z]+/i.exec(text.slice(at))![0]
      said += WORDS[letters] ? ` ${t(WORDS[letters])} ` : letters.length < 4 ? [...letters].join(THIN) : letters
      at += letters.length
    } else {
      said += sign === '_' ? ' ' : /[{}\\]/.test(sign) ? '' : sign === '-' ? ` ${t('minus')} ` : /['′]/.test(sign) ? ` ${t('prime')} ` : sign === '<' ? ` ${t('is less than')} ` : sign === '>' ? ` ${t('is greater than')} ` : sign
      at++
    }
  }
  return said
}

export function aloud(text: string): string {
  let said = text
  for (const [unit, words] of UNITS) said = said.replace(unit, t(words))
  said = said.replace(/_{2,}/g, '…') // a blank to fill in
  // Dollar signs hold math, but not in "$20 and $5". Outside of them, only signs that can't be anything else are read as math.
  said = said.replace(/\$(?=\S)([^$]*[^$\s])\$(?!\d)/g, (_, inside: string) => math(inside))
  if (/\\[a-z]|[a-z\d)][\^_][a-z\d({\\]/i.test(said)) said = math(said, false)
  return said
    .replace(/²/g, ` ${t('squared')}`).replace(/³/g, ` ${t('cubed')}`).replace(/\s*°\s?C\b/g, ` ${t('degrees Celsius')}`).replace(/\s*°/g, ` ${t('degrees')}`)
    .replace(/[=+−×·÷≤≥≠≈±→⇌√∞∫½πθΔ∆Σ∑αβγλμρστφωε]/g, (sign) => ` ${t(SIGNS[sign]!)} `)
    .replace(/[^\S\u200a]+/g, ' ').replace(/\s+([.,;:!?)])/g, '$1').trim()
}
