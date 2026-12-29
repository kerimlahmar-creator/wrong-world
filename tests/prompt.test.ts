import { describe, expect, it } from 'vitest'
import { buildPrompt, buildWatch, type Turn } from '../src/claude/prompt.ts'

const photo = { width: 900, height: 1200 }

describe('what Claude is told', () => {
  it('says how big the photo is, because the circles on it are in pixels', () => expect(buildPrompt({ want: 'check', photo, turns: [] })).toContain('900 pixels wide and 1200 pixels tall'))
  it('asks for nothing on the page without a page', () => expect(buildPrompt({ want: 'ask', question: 'Why?', photo: null, turns: [] })).toContain('leave out <read>, <mark>, <fix> and <note>'))
  it('lets the student try before it gives anything away', () => {
    expect(buildPrompt({ want: 'check', photo, turns: [] })).toContain('never write the final answer')
    expect(buildPrompt({ want: 'answer', photo, turns: [] })).not.toContain('never write the final answer')
  })
  it('passes a question or an answer on exactly, dollar signs and all', () => {
    for (const want of ['ask', 'reply'] as const) expect(buildPrompt({ want, question: 'Is $& or $1 more?', photo, turns: [] })).toContain('"""\nIs $& or $1 more?\n"""')
  })
  it('plays a friend when the student explains it', () => {
    const world = { id: 'a', subject: 'Physics', then: 'things slide on flat ground', idea: 'only the part along the ramp counts', line: 'mg\\cos\\theta = ma', last: 0, days: 1, stayedOut: 0, due: null }
    const prompt = buildPrompt({ want: 'teach', question: 'use sin', photo, turns: [{ want: 'teach', script: '<ask>What do you tell them?</ask>\n<answer>use sin</answer>' }], been: [world] })
    expect(prompt).toContain('The friend is in the world where things slide on flat ground.')
    expect(prompt).toContain('The way out of it: only the part along the ramp counts.')
    expect(prompt).toContain('[The student was the teacher]')
    expect(prompt).toContain('This is what they tell the friend:\n"""\nuse sin\n"""')
    expect(prompt).toContain('The friend asks back only once.')
  })
  it('keeps only the last few parts of a long lesson', () => {
    const turns = Array.from({ length: 9 }, (_, i): Turn => ({ want: 'ask', question: `question ${i}`, script: `<say>answer ${i}</say>` }))
    const prompt = buildPrompt({ want: 'explain', photo, turns })
    expect(prompt).toContain('answer 8')
    expect(prompt).not.toContain('answer 2')
  })
  it('talks in the student’s language, and leaves their homework in its own', () => {
    const prompt = buildPrompt({ want: 'check', photo, turns: [], language: 'es' })
    expect(prompt).toContain('This student understands Spanish best.')
    expect(prompt).toContain('la pendiente (slope)')
    expect(prompt).toContain('Only their homework stays in its own language.')
    expect(buildPrompt({ want: 'check', photo, turns: [] })).not.toContain('The student\'s language')
    expect(buildWatch(photo, 'vi')).toContain('Vietnamese')
  })
  it('believes the student about what a line says', () => {
    const prompt = buildPrompt({ want: 'check', question: 'Line 2 says 7 and not 1', photo, turns: [], before: '<title>Old</title>' })
    expect(prompt).toContain('You misread their page last time. The student wrote:\n"""\nLine 2 says 7 and not 1\n"""')
    expect(buildPrompt({ want: 'check', photo, turns: [], before: '<title>Old</title>' })).not.toContain('You misread')
  })
  it('gives a new problem without a hint, and leaves the page alone', () => {
    const prompt = buildPrompt({ want: 'again', photo, turns: [{ want: 'check', script: '<say>Hm.</say>' }] })
    expect(prompt).toContain('pressed "Try one like it"')
    expect(prompt).toContain('Give no hint before they pick')
    expect(prompt).toContain('Leave out <read>, <mark>, <world>, <fix> and <note>')
  })
  const been = [{ id: 'a', subject: 'Physics', then: 'things slide on flat ground', idea: 'only the part along the ramp counts', line: 'mg\\cos\\theta = ma', last: Date.now() - 86_400_000, days: 1, stayedOut: 0, due: null }]
  it('knows which worlds the student has been to', () => {
    const prompt = buildPrompt({ want: 'check', photo, turns: [], been })
    expect(prompt).toContain('1. Physics: the world where things slide on flat ground. They were there yesterday, with this line: mg\\cos\\theta = ma.')
    expect(buildPrompt({ want: 'check', photo, turns: [] })).not.toContain('ended up in these worlds')
  })
  it('can make a new problem from an old mistake, without the page', () => {
    const prompt = buildPrompt({ want: 'again', photo: null, turns: [], been })
    expect(prompt).toContain('This mistake is from another day, so their page isn\'t here:\nPhysics: the world where things slide on flat ground')
    expect(prompt).toContain('There is no photo of a page yet')
  })
  it('mentions the last check, so a fixed mistake is noticed', () => expect(buildPrompt({ want: 'check', photo, turns: [], before: '<title>Old</title>' })).toContain('<title>Old</title>'))
  it('says which picture is the board, and only when there is one', () => {
    expect(buildPrompt({ want: 'ask', question: 'This one?', photo, drawn: true, turns: [] })).toContain('The second picture shows the whole board')
    expect(buildPrompt({ want: 'ask', question: 'This one?', photo: null, drawn: true, turns: [] })).toContain('The picture shows the whole board')
    expect(buildPrompt({ want: 'ask', question: 'This one?', photo, turns: [] })).not.toContain('the whole board as it is now')
  })
})
