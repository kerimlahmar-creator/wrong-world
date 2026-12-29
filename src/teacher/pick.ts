/**
 * Finds the answer a student means when they say it or type it, and don't press its box: "ten x", "I think it's my backpack" or
 * "the second one". Anything that isn't clearly one of the answers is left alone, because it could be a question.
 */
import type { Choice } from '../board/script.ts'
import { language, type Code } from '../language/language.ts'
import { aloud } from './aloud.ts'

/** How people say these things. There are no accents in here, because they're taken off first. */
type Sayings = {
  /** What can come before an answer. */
  before: RegExp
  /** From the first one to the fourth, and then the last. */
  order: string[]
  /** As in "number two". */
  names: string
  /** From zero on. */
  numbers: string
  unsure: RegExp
}
const SAYINGS: Record<Code, Sayings> = {
  en: {
    before: /^(?:u+[mh]+|hm+|well|so|okay|ok|i think|i guess|i'd say|maybe|probably|is it|it's|its|it is|that's|it would be|the answer is|the)\b[\s,]*/,
    order: ['first', 'second', 'third', 'fourth', 'last'], names: 'number|option|choice|answer|box',
    numbers: 'zero one two three four five six seven eight nine ten eleven twelve',
    unsure: /^(?:(?:i'm |i am )?not (?:really |so )?sure|(?:i )?(?:don't|do not|dont) know|(?:i have )?no idea|no clue|idk)$/,
  },
  es: {
    before: /^(?:eh+|pues|bueno|creo que|yo creo que|pienso que|me parece que|quizas|tal vez|la respuesta es|es|son|seria|el|la|los|las)\b[\s,]*/,
    order: ['primer', 'segund', 'tercer', 'cuart', 'ultim'], names: 'numero|opcion|respuesta',
    numbers: 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce',
    unsure: /^(?:no (?:lo )?se|(?:no tengo )?ni idea|no estoy segur[oa])$/,
  },
  zh: {
    before: /^(?:嗯+|呃+|我觉得|我认为|我想|应该|可能|大概|答案|是)[\s，,]*/,
    order: ['第一', '第二', '第三', '第四', '最后'], names: '选项|答案',
    numbers: '零 一 二 三 四 五 六 七 八 九 十 十一 十二',
    unsure: /^(?:我)?(?:不知道|不确定|不会|不太确定)$/,
  },
  vi: {
    before: /^(?:u+m+|a+|em nghi la|em nghi|em doan la|chac la|co le la|co le|dap an la|la|cai|o)\b[\s,]*/,
    order: ['dau tien|thu nhat', 'thu hai', 'thu ba', 'thu tu', 'cuoi'], names: 'so|cau|dap an',
    numbers: 'khong mot hai ba bon nam sau bay tam chin muoi',
    unsure: /^(?:em )?(?:khong biet|khong chac|chua chac|khong ro)(?: a)?$/,
  },
  pt: {
    before: /^(?:hu+m+|eh+|bom|acho que|eu acho que|penso que|talvez|a resposta e|e|sao|seria|o|a|os|as)\b[\s,]*/,
    order: ['primeir', 'segund', 'terceir', 'quart', 'ultim'], names: 'numero|opcao|resposta',
    numbers: 'zero um dois tres quatro cinco seis sete oito nove dez onze doze',
    unsure: /^(?:(?:eu )?nao sei|nao tenho certeza|(?:nao )?(?:faco|tenho) ideia|sem ideia)$/,
  },
}

/** Lowercase, without accents, and without "I think it's" in front. */
function bare(text: string, { before }: Sayings): string {
  let said = aloud(text.replace(/(^|[\s=(])[-–](?=[\d.a-z])/gi, '$1−')).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/[’‘]/g, "'")
  said = said.replace(/[\s.!?。！？]+$/, '').trim()
  for (let was = ''; was !== said;) { was = said; const rest = said.replace(before, ''); if (rest) said = rest }
  return said
}

/** The same for "ten x", "10x" and "$10x$". */
function same(said: string, { numbers }: Sayings): string {
  const list = numbers.split(' ')
  // "Twelve" has to go before "two", because in some languages it starts the same way.
  const byLength = list.map((word, value) => ({ word, value })).sort((a, b) => b.word.length - a.word.length)
  for (const { word, value } of byLength) said = said.replace(/^[a-z]/.test(word) ? new RegExp(`\\b(?:${word})\\b`, 'g') : new RegExp(word, 'g'), String(value))
  said = said.replace(/\b(sin|cos)ine\b/g, '$1').replace(/\btangent\b/g, 'tan').replace(/[^\p{L}\p{N}.]+/gu, '')
  return /^\d*\.?\d+$/.test(said) ? String(Number(said)) : said.replace(/\.(?!\d)/g, '')
}

/** Which of the answers they mean. Null when it could be something else. */
export function pickOf(choices: Choice[], words: string, code = language.now): Choice | null {
  const sayings = SAYINGS[code]
  const said = bare(words, sayings)
  const meant = same(said, sayings)
  if (!meant) return null
  const alike = choices.filter(({ text }) => same(bare(text, sayings), sayings) === meant)
  if (alike.length) return alike.length === 1 ? alike[0]! : null
  // "The second one"
  const place = sayings.order.findIndex((word) => new RegExp(`^(?:${word})[a-z]*(?:\\s?[^\\s]+)?$`).test(said))
  if (place >= 0) return (place === sayings.order.length - 1 ? choices.at(-1) : choices[place]) ?? null
  // "Number two", or just "B"
  const named = new RegExp(`^(?:(?:${sayings.names})\\s*)?([a-e])$|^(?:${sayings.names})\\s*(\\d+|\\S+)$`).exec(said)
  if (!named) return null
  return choices[named[1] ? named[1].charCodeAt(0) - 97 : Number(same(named[2]!, sayings)) - 1] ?? null
}

/** True for "I don't know". */
export const isUnsure = (words: string, code = language.now) => SAYINGS[code].unsure.test(bare(words, SAYINGS[code]))
