import { beforeEach, describe, expect, it } from 'vitest'
import { createMemory, day, firstTry, when } from '../src/memory/memory.ts'

const DAY = 86_400_000
/** A Tuesday evening. */
const START = new Date(2027, 0, 5, 21, 30).getTime()
const ramp = { subject: 'Physics', then: 'things slide on flat ground', idea: 'only the part along the ramp counts', line: 'mg\\cos\\theta = ma' }

let kept: Record<string, string> = {}
let now = START
beforeEach(() => {
  kept = {}
  now = START
  globalThis.localStorage = { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, text: string) => { kept[key] = text } } as Storage
})
const memory = () => createMemory(() => now)

describe('remembering wrong worlds', () => {
  it('asks again two days later, even in the morning', () => {
    const { visit } = memory()
    visit(ramp)
    now += DAY
    expect(memory().due).toHaveLength(0)
    now = new Date(2027, 0, 7, 7).getTime()
    expect(memory().due.map(({ then }) => then)).toEqual(['things slide on flat ground'])
  })
  it('waits longer every time the student stays out, and then stops asking', () => {
    const it = memory()
    let world = it.visit(ramp)
    const waits = []
    for (let i = 0; i < 9 && world.due !== null; i++) {
      waits.push((world.due - day(now)) / DAY)
      now = world.due + DAY / 2
      world = it.score(world, true)
    }
    expect(waits.length).toBeGreaterThan(1)
    expect(waits).toEqual([...waits].sort((a, b) => a - b))
    expect(world.due).toBeNull()
    expect(it.due).toHaveLength(0)
  })
  it('goes back one step when the student ends up there again', () => {
    const it = memory()
    let world = it.visit(ramp)
    while (world.due !== null) { now = world.due; world = it.score(world, true) }
    const steps = world.stayedOut
    world = it.score(world, false) // out for good, or so it seemed
    expect(world.stayedOut).toBe(steps - 1)
    expect((world.due! - day(now)) / DAY).toBe(2)
    now = world.due!
    expect(it.score(world, true).due).toBeNull()
  })
  it('doesn’t count a right answer on the same day, when nobody had time to forget', () => {
    const it = memory()
    const world = it.visit(ramp)
    expect(it.score(world, true)).toEqual(world)
  })
  it('counts the same world once a day', () => {
    const it = memory()
    const world = it.visit(ramp)
    it.visit(ramp, world)
    expect(it.all.map(({ days }) => days)).toEqual([1])
    now += DAY
    it.visit({ ...ramp, line: 'N = mg\\sin\\theta' }, it.all[0])
    expect(it.all.map(({ days, line }) => [days, line])).toEqual([[2, 'N = mg\\sin\\theta']])
  })
  it('knows an example it has seen before, and keeps it apart from the student’s own work', () => {
    const it = memory()
    it.visit({ ...ramp, example: 'ramp' })
    it.visit({ ...ramp, example: 'ramp' })
    it.visit(ramp)
    expect(it.all.map(({ example }) => example)).toEqual(['ramp', undefined])
  })
  it('forgets a visit that came from a misread line, and only that one', () => {
    const it = memory()
    it.visit(ramp)
    it.visit({ ...ramp, then: 'one is seven' })
    it.undo()
    it.undo()
    expect(it.all.map(({ then }) => then)).toEqual(['things slide on flat ground'])
  })
  it('forgets everything when asked, and can take that back', () => {
    const it = memory()
    it.visit(ramp)
    const undo = it.forget()
    expect(memory().all).toEqual([])
    undo()
    expect(memory().all).toHaveLength(1)
  })
  it('works when the browser keeps nothing, or something strange', () => {
    kept['wrong-world-been'] = '{"not":"a list"}'
    expect(memory().all).toEqual([])
    kept['wrong-world-been'] = '[null, 3, {"id":"a"}]'
    expect(memory().all).toEqual([])
    globalThis.localStorage = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } } as unknown as Storage
    const it = memory()
    it.visit(ramp)
    expect(it.all).toHaveLength(1)
  })
})

describe('the first try', () => {
  const ask = '<ask>Which one?<choice say="No.">a</choice><choice right="yes">b</choice></ask>'
  it('is right when no wrong answer came before', () => {
    expect(firstTry(`${ask}<answer>b</answer>`)).toBe(true)
    expect(firstTry(`${ask}<answer>a</answer><answer>b</answer>`)).toBe(false)
    expect(firstTry(`${ask}<answer>b</answer>${ask}<answer>a</answer><answer>b</answer>`)).toBe(false)
  })
  it('says nothing about a question that was skipped or is still open', () => {
    expect(firstTry(`${ask}<answer>(skipped)</answer>`)).toBeNull()
    expect(firstTry(ask)).toBeNull()
    expect(firstTry('<say>Hello.</say>')).toBeNull()
  })
  it('leaves guesses and sliders out of it', () => expect(firstTry(`<ask>Guess.<choice>x</choice><choice>y</choice></ask><answer>x</answer>${ask}<answer>b</answer>`)).toBe(true))
})

describe('naming a day', () => {
  const on = (later: number) => when(START + later * DAY, START)
  it('sounds like a person', () => expect([-9, -2, -1, 0, 1, 3, 7].map(on)).toEqual(['on December 27', 'on Sunday', 'yesterday', 'today', 'tomorrow', 'on Friday', 'on January 12']))
  it('does so in every language', () => {
    const names = (code: 'es' | 'zh' | 'vi' | 'pt') => [-9, -1, 3].map((later) => when(START + later * DAY, START, code))
    expect(names('es')).toEqual(['el 27 de diciembre', 'ayer', 'el viernes'])
    expect(names('zh')).toEqual(['12月27日', '昨天', '星期五'])
    expect(names('vi')).toEqual(['vào ngày 27 tháng 12', 'hôm qua', 'vào Thứ Sáu'])
    expect(names('pt')).toEqual(['em 27 de dezembro', 'ontem', 'sexta-feira'])
  })
})
