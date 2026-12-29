/** Finding the answer a student means when they say it instead of pressing its box. */
import { describe, expect, it } from 'vitest'
import { isUnsure, pickOf } from '../src/teacher/pick.ts'

const choices = (...texts: string[]) => texts.map((text, i) => ({ text, right: i === 1, say: '' }))
const pick = (texts: string[], said: string, code: Parameters<typeof pickOf>[2] = 'en') => pickOf(choices(...texts), said, code)?.text ?? null

describe('saying an answer', () => {
  it.each([
    [['$5x$', '$10x$', '$25$'], '$10x$', ['10x', '10 x', 'ten x', 'Ten X.', 'I think it’s 10x', 'um, is it ten x?', 'the second one', 'number 2', 'option two', 'B']],
    [['$\\sin\\theta$', '$\\cos\\theta$', '$\\tan\\theta$'], '$\\cos\\theta$', ['cos theta', 'cosine theta', 'cosθ', 'It’s cosine theta', 'the second']],
    [['$mg\\sin\\theta$', '$mg\\cos\\theta$', '$mg$'], '$mg$', ['mg', 'm g', 'the last one', 'third', 'C']],
    [['$4x^2 + 1$', '$4x^2 + 4x + 1$'], '$4x^2 + 4x + 1$', ['4x^2+4x+1', '4x² + 4x + 1', 'four x squared plus four x plus one']],
    [['whoever is running', 'still my backpack', 'nobody, drop the comma'], 'whoever is running', ['Whoever is running!', 'I guess whoever is running', 'first one']],
    [['my backpack', 'still my backpack'], 'still my backpack', ['still my backpack', 'it’s still my backpack']],
    [['12.0', '24.0', '0.0'], '12.0', ['12', 'twelve', '12.0']],
    [['$-3$', '$3$'], '$-3$', ['-3', 'minus three', 'minus 3']],
    [['$-3$', '$3$'], '$3$', ['3', 'three', 'it is 3']],
    [['the bell', 'the students'], 'the students', ['the students', 'students']],
    [['$a$', '$b$', '$c$'], '$b$', ['b', 'B.']],
  ])('finds the one they mean in %j: %s', (texts, meant, ways) => {
    for (const way of ways) expect([way, pick(texts, way)]).toEqual([way, meant])
  })

  it('leaves everything else alone, because it may be a question', () => {
    const texts = ['$5x$', '$10x$', '$25$']
    for (const said of ['', '?', 'why isn’t it 10x?', 'not 10x', '5x or 10x', '10', 'what does the middle part mean', 'the second world is weird, why?', 'the fourth one', 'number nine', 'a big one', 'E']) expect([said, pick(texts, said)]).toEqual([said, null])
    // Two boxes that say the same thing
    expect(pick(['$3$', 'three'], '3')).toBeNull()
  })

  it.each([
    ['es', ['$5x$', '$10x$', 'mi mochila'], { '$10x$': ['diez x', 'creo que es 10x', 'la segunda', 'la segunda opción', 'opción dos'], 'mi mochila': ['Mi mochila', 'es mi mochila', 'la última'] }],
    ['zh', ['$5x$', '$10x$', '我的书包'], { '$10x$': ['十x', '我觉得是10x', '第二个', '选项二'], 我的书包: ['我的书包', '应该是我的书包', '最后一个'] }],
    ['vi', ['$5x$', '$10x$', 'cái ba lô'], { '$10x$': ['mười x', 'em nghĩ là 10x', 'cái thứ hai', 'số hai'], 'cái ba lô': ['ba lô', 'là cái ba lô', 'cái cuối cùng'] }],
    ['pt', ['$5x$', '$10x$', 'minha mochila'], { '$10x$': ['dez x', 'acho que é 10x', 'a segunda', 'opção dois'], 'minha mochila': ['Minha mochila.', 'é minha mochila', 'a última'] }],
  ] as const)('works in the student’s language: %s', (code, texts, ways) => {
    for (const [meant, all] of Object.entries(ways)) for (const way of all) expect([way, pick([...texts], way, code)]).toEqual([way, meant])
  })

  it('knows when they don’t know', () => {
    for (const [code, ways] of Object.entries({ en: ['I’m not sure', 'I don’t know.', 'um, no idea', 'idk'], es: ['No sé', 'no lo sé', 'ni idea'], zh: ['不知道', '我不确定'], vi: ['em không biết', 'em chưa chắc'], pt: ['não sei', 'Eu não sei'] })) {
      for (const way of ways) expect([way, isUnsure(way, code as 'en')]).toEqual([way, true])
    }
    for (const way of ['I know', 'why is it not sure to work', '10x', 'I don’t know why it’s zero']) expect([way, isUnsure(way, 'en')]).toEqual([way, false])
  })
})
