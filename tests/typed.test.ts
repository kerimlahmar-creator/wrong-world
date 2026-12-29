import { describe, expect, it } from 'vitest'
import { buildPrompt } from '../src/claude/prompt.ts'
import { isProgram, wrap } from '../src/page/typed.ts'

/** Every letter is 10 wide. */
const measure = (text: string) => text.length * 10

const JAVA = 'double area(int b, int h) {\n    return b * h / 2;\n}'
const PYTHON = 'for s in scores:\n    total = s'

describe('homework that was typed', () => {
  it('breaks long lines between words, and keeps the empty ones', () =>
    expect(wrap('one two three four\n\nfive', 90, measure)).toEqual(['one two', 'three', 'four', '', 'five']))
  it('keeps the space at the start of a line, because Python needs it', () => {
    expect(wrap(PYTHON, 400, measure)).toEqual(['for s in scores:', '    total = s'])
    expect(wrap('if x:\r\n\tprint(x)', 400, measure)).toEqual(['if x:', '    print(x)'])
  })
  it('breaks what has no spaces', () => {
    expect(wrap('学习让他改变了自己', 40, measure)).toEqual(['学习让他', '改变了自', '己'])
    for (const row of wrap('a'.repeat(130), 450, measure)) expect(measure(row)).toBeLessThanOrEqual(450)
  })
  it('knows a program from an essay', () => {
    for (const program of [JAVA, PYTHON]) expect(isProgram(program), program).toBe(true)
    for (const text of ['He read;\nthen he was free.', 'Solve for x:\n3x = 12', 'If you look closely:\nit is a lie.', 'x^2 + 9']) expect(isProgram(text), text).toBe(false)
  })
  it('goes to Claude letter by letter, next to its picture', () => {
    const prompt = buildPrompt({ want: 'check', photo: { width: 900, height: 463, typed: JAVA }, turns: [] })
    expect(prompt).toContain(`This is what they typed, letter by letter:\n"""\n${JAVA}\n"""`)
    expect(prompt).toContain('900 pixels wide and 463 pixels tall')
    expect(buildPrompt({ want: 'check', photo: { width: 900, height: 463 }, turns: [] })).not.toContain('letter by letter')
  })
})
