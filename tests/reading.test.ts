import { describe, expect, it } from 'vitest'
import { readFormula, readNumbers } from '../src/board/formula.ts'
import { niceStep, readGraph } from '../src/board/graph.ts'
import { readInk } from '../src/board/ink.ts'
import { readTag } from '../src/board/markup.ts'
import { move, readPath, readTransform, combine, undo } from '../src/board/path.ts'
import { createReader, readPicture, readScript, type Block, type Of } from '../src/board/script.ts'
import { readSketch } from '../src/board/sketch.ts'
import { fill, uses } from '../src/board/values.ts'

const tag = (text: string) => readTag(text)!.tag

describe('formulas', () => {
  it.each<[string, number, number]>([
    ['x^2', 3, 9], ['-x^2', 3, -9], ['2x + 1', 3, 7], ['2(x-1)^2', 3, 8], ['y = 3x', 2, 6], ['f(x) = x/4', 2, 0.5],
    ['sin(pi x)', 0.5, 1], ['2sin(3x)', 0.2, 2 * Math.sin(0.6)], ['sin^2(x)', 1, Math.sin(1) ** 2], ['sin 2x', 0.3, Math.sin(0.6)],
    ['e^(-x)', 1, Math.exp(-1)], ['ln(x)', Math.E, 1], ['log(x)', 100, 2], ['|x - 5|', 2, 3], ['sqrt(x+1)', 8, 3], ['min(40*t^2, 180)', 3, 180],
    ['x²', 4, 16], ['1/2 x', 4, 2], ['1e3 x', 2, 2000], ['2.5e-2', 1, 0.025], ['2e^x', 0, 2], ['log2(x)', 8, 3], ['log_{2}(x)', 8, 3], ['log_10(x)', 100, 2], ['2|x - 3|', 1, 4], ['|x|(x + 1)', -2, -2], ['x**3', 2, 8], ['0.5*9.8*t^2', 2, 19.6], ['3', 9, 3], ['xsin(x)', 2, 2 * Math.sin(2)], ['2^x', 3, 8],
  ])('%s', (text, x, y) => expect(readFormula(text)!(x)).toBeCloseTo(y, 9))

  it.each(['', 'x +', '(x', 'alert(1)', 'x; y', 'window', 'x = = 2', '^2'])('refuses %s', (text) => expect(readFormula(text)).toBeNull())
  it('reads ranges', () => {
    expect(readNumbers('0, 2pi')[1]).toBeCloseTo(2 * Math.PI)
    expect(readNumbers('-3 to 4')).toEqual([-3, 4])
    expect(readNumbers(undefined)).toEqual([])
  })
})

describe('paths', () => {
  it('goes on after a line was closed', () => expect(readPath('M0 0L9 9Z5 5 6 6')).toEqual([[{ x: 0, y: 0 }, { x: 9, y: 9 }, { x: 0, y: 0 }]]))
  it('survives an arc with a broken number', () => expect(readPath('M 0 0 A 5 5 x 0 1 9 9 L 3 3').every((line) => line.every((p) => Number.isFinite(p.x + p.y)))).toBe(true))
  it('reads corners, curves and shortcuts', () => {
    expect(readPath('M 0 0 L 10 0 10 10 Z')).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0 }]])
    expect(readPath('m5 5h10v-5')[0]!.at(-1)).toEqual({ x: 15, y: 0 })
    expect(readPath('M0,0C10,0 10,10 0,10')[0]!.at(-1)).toEqual({ x: 0, y: 10 })
    expect(readPath('M0 0L5 5M9 9L8 8')).toHaveLength(2)
  })
  it('goes around a circle and not through it', () => {
    const line = readPath('M 10 0 A 10 10 0 1 1 -10 0 A 10 10 0 0 1 10 0')[0]!
    for (const p of line) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 6)
    expect(line.at(-1)).toEqual({ x: 10, y: 0 })
  })
  it.each(['', 'hello', 'M', 'M 1', 'L 5 5', 'M 0 0 C 1', 'M0 0 A 0 0 0 0 0 5 5'])('survives "%s"', (d) => expect(() => readPath(d)).not.toThrow())
  it('puts things back where they were', () => {
    const m = readTransform('translate(10 20) rotate(30 50 50) scale(2)')
    const p = move(combine(undo(m), m), { x: 7, y: -3 })
    expect(p.x).toBeCloseTo(7, 9)
    expect(p.y).toBeCloseTo(-3, 9)
    expect(move(readTransform('rotate(90 10 10)'), { x: 20, y: 10 }).y).toBeCloseTo(20, 9)
  })
})

describe('tags', () => {
  it('leaves a "<" in math alone', () => expect(tag('<math>a < b</math>').text).toBe('a < b'))
  it('reads the usual codes for signs', () => expect(tag('<say>5 &lt; 6 &amp; 7 &#176;</say>').text).toBe('5 < 6 & 7 °'))
  it('copes with shapes that forgot to close', () => {
    const { inside } = tag('<sketch><line x1="1"><g><circle r="4"></circle></sketch>')
    expect(inside.map((t) => t.name)).toEqual(['line', 'g'])
    expect(inside[1]!.inside[0]!.has.r).toBe('4')
  })
  it('lets a value quote a word', () => {
    const { inside, text } = tag('<ask>Which one?<choice right="yes" say="You wrote "cos" here.">$\\sin$</choice><choice say=\'It\'>b</choice></ask>')
    expect(text).toBe('Which one?')
    expect(inside.map((t) => t.has)).toEqual([{ right: 'yes', say: 'You wrote "cos" here.' }, { say: 'It' }])
    expect(tag('<choice say="Is it "x"" right>a</choice>').has).toEqual({ say: 'Is it "x"', right: 'yes' })
  })
  it('knows a sign from a tag for bold letters', () => {
    expect(tag('<say>If a<b then -a>-b.</say>').text).toBe('If a<b then -a>-b.')
    expect(tag('<say>Not <b>this</b> one<br/></say>').text).toBe('Not this one')
  })
  it('ends words nobody closed at the next tag', () => {
    expect(readScript('<say>Look here. <mark box="1,2,30,40"/> <say>And here.</say>').map((b) => b.kind)).toEqual(['say', 'mark', 'say'])
    expect(tag('<sketch><text x="1" y="1">m <line x1="0" y1="0" x2="9" y2="9"/></sketch>').inside.map((t) => t.name)).toEqual(['text', 'line'])
  })
  it('says when the end hasn’t arrived', () => {
    expect(readTag('<sketch><line x1="1"/>')).toBeNull()
    expect(readTag('<say>Almost')).toBeNull()
  })
})

const ANSWER = `Here you go:
<read box="120, 80, 400, 130" is="right">F = ma</read>
<read box="120,150,420,200" is="wrong">a = g\\cos\\theta</read>
<mark box="250,150,330,200"/>
<say at="250,150,330,200">Let's try this on flat ground.</say>
<slider name="Tilt" from="0" to="60" value="30" unit="°">tilt</slider>
<sketch title="Tilted [tilt]°" color="red" width="400" height="240"><line x1="20" y1="200" x2="[20 + 6*tilt]" y2="200"/>
  <g move="20*t^2, 0"><rect x="40" y="160" width="40" height="40" fill="red"/><text x="60" y="185" text-anchor="middle">m</text></g></sketch>
<ask slider="tilt" from="1" to="0">Make the ramp flat.</ask>
<ask>Which one is zero at $\\theta < 1$?
<choice right="yes" say="Right, so nothing pulls it.">$\\sin\\theta$</choice>
<choice say="Then it's 1, and the block takes off.">$\\cos\\theta$</choice>
</ask>
<fix box="250,150,330,200">\\sin\\theta</fix>
<title>Flat ground</title>`

const only = <K extends Block['kind']>(script: string, kind: K) => readScript(script).filter((b): b is Of<K> => b.kind === kind)

describe('Claude’s answer', () => {
  it('comes out as blocks, in order', () => {
    const blocks = readScript(ANSWER)
    expect(blocks.map((b) => b.kind)).toEqual(['read', 'read', 'mark', 'say', 'slider', 'picture', 'ask', 'ask', 'fix', 'title'])
    expect(blocks[0]).toEqual({ kind: 'read', text: 'F = ma', box: { x: 120, y: 80, width: 280, height: 50 }, is: 'right', source: '<read box="120, 80, 400, 130" is="right">F = ma</read>' })
  })

  it('is the same however it arrives', () => {
    for (const step of [1, 7, 40]) {
      const blocks: Block[] = []
      const read = createReader((block) => blocks.push(block))
      for (let end = step; end < ANSWER.length; end += step) read(ANSWER.slice(0, end))
      read(ANSWER, true)
      expect(blocks, `${step} letters at a time`).toEqual(readScript(ANSWER))
    }
  })

  it('waits for the end of every tag that has words in it', () => {
    for (const name of ['read is="right"', 'say', 'title', 'write', 'math', 'answer', 'underline', 'world class="Math"', 'fix box="1,2,3,4"', 'note box="1,2,3,4"']) {
      const blocks: Block[] = []
      const read = createReader((block) => blocks.push(block))
      const whole = `<${name}>a few words</${name.split(' ')[0]}>`
      for (let end = 1; end <= whole.length; end++) read(whole.slice(0, end))
      expect(blocks, name).toMatchObject([{ text: 'a few words' }])
    }
  })

  it('shows nothing until a block is finished, then shows it at once', () => {
    const blocks: Block[] = []
    const read = createReader((block) => blocks.push(block))
    read('<title>Hel')
    expect(blocks).toHaveLength(0)
    read('<title>Hello</title><say>')
    expect(blocks).toHaveLength(1)
  })

  it('reads questions with choices, and tasks for a slider', () => {
    const [task, question] = only(ANSWER, 'ask')
    expect(task).toMatchObject({ text: 'Make the ramp flat.', choices: [], goal: { slider: 'tilt', from: 0, to: 1 } })
    expect(question).toMatchObject({ text: 'Which one is zero at $\\theta < 1$?', goal: null })
    expect(question!.choices).toEqual([
      { text: '$\\sin\\theta$', right: true, say: 'Right, so nothing pulls it.' },
      { text: '$\\cos\\theta$', right: false, say: "Then it's 1, and the block takes off." },
    ])
  })

  it('keeps a slider between its ends', () => {
    expect(only(ANSWER, 'slider')[0]!.slider).toMatchObject({ name: 'tilt', label: 'tilt', unit: '°', from: 0, to: 60, value: 30 })
    expect(only('<slider name="a" from="0" to="5" value="80">a</slider>', 'slider')[0]!.slider.value).toBe(5)
    expect(only('<slider name="temperature" to="50">T</slider>', 'slider')[0]!.slider.name).toBe('temperature')
    expect(readScript('<slider name="a" from="5" to="5">a</slider><slider name="two words" to="5">a</slider>')).toEqual([])
  })

  it('draws a picture with the number the slider is at', () => {
    const [{ tag }] = only(ANSWER, 'picture') as [Of<'picture'>]
    const at = (tilt: number) => { const { title, color, sketch } = readPicture(tag, { tilt }); return [title, color, sketch.items[0]!.kind === 'stroke' && sketch.items[0]!.line.at(-1)!.x] }
    expect(at(10)).toEqual(['Tilted 10°', 'red', 80])
    expect(at(50)).toEqual(['Tilted 50°', 'red', 320])
  })

  it('skips a broken block and keeps the rest', () => {
    expect(readScript('<sketch><rect x="1"/> <say>Still here</say>').map((b) => b.kind)).toEqual(['say'])
    expect(readScript('<mark box="oops"/><say></say><title>Yes</title>').map((b) => b.kind)).toEqual(['title'])
    expect(readScript('<ask>Lost its end? <choice right="yes">a</choice> <title>Yes</title>').map((b) => b.kind)).toEqual(['title'])
    expect(readScript('No tags at all')).toEqual([])
  })
})

describe('numbers from a slider', () => {
  it.each<[string, string]>([
    ['[2*tilt]°', '60°'], ['x = [100 + 260*cos(tilt*pi/180)]', 'x = 325.17'], ['[tilt/7]', '4.29'], ['[TILT]', '30'],
    ['[tan(0)]', '[tan(0)]'], ['[1] and [banana]', '[1] and [banana]'], ['no brackets', 'no brackets'], ['[tilt +]', '[tilt +]'],
  ])('%s', (text, filled) => expect(fill(text, { tilt: 30 })).toBe(filled))

  it('leaves time and x for later, because a movement or a curve needs them', () => {
    expect(readFormula(fill('[tilt*t]', { tilt: 30 }))!(2)).toBe(60)
    expect(readFormula(fill('[a*x^2]', { a: 3 }))!(2)).toBe(12)
  })
  it('doesn’t find a short name inside a longer word', () => {
    expect(fill('[tan(a)]', { a: 0 })).toBe('0')
    expect(uses(tag('<sketch><line x2="[tan(1)]"/></sketch>'), 'a')).toBe(false)
    expect(uses(tag('<sketch><g><line x2="[2*a]"/></g></sketch>'), 'a')).toBe(true)
  })
})

describe('sketches', () => {
  it('reads shapes with their colors', () => {
    const { items } = readSketch(tag('<sketch><rect x="0" y="0" width="10" height="10" color="red" fill="blue"/><circle cx="5" cy="5" r="3" stroke="#1a8f4c"/><arrow x1="0" y1="0" x2="50" y2="0"/></sketch>'))
    expect(items.map((i) => (i.kind === 'stroke' ? [i.color, i.fill] : null))).toEqual([['red', 'blue'], ['green', null], ['black', null], ['black', null]])
  })
  it('keeps colors when they come from the group around a shape', () => {
    const { items } = readSketch(tag('<sketch><g color="green"><line x2="9" y2="9"/><text x="1" y="1">hi</text></g></sketch>'))
    expect(items.map((i) => i.color)).toEqual(['green', 'green'])
  })
  it('moves a group along a turned ramp', () => {
    const sketch = readSketch(tag('<sketch seconds="3"><g transform="rotate(90)"><g move="10*t, 0"><circle r="2"/></g></g></sketch>'))
    expect(sketch.seconds).toBe(3)
    const p = move(sketch.movers[0]!(2), { x: 0, y: 0 })
    expect(p.x).toBeCloseTo(0, 9)
    expect(p.y).toBeCloseTo(20, 9)
  })
  it('moves something inside something that moves', () => {
    const { movers, items } = readSketch(tag('<sketch><g move="10*t, 0"><rect width="9" height="9"/><g turn="90*t" about="0, 0"><circle cx="5" r="2"/></g></g></sketch>'))
    const p = move(movers[items[1]!.mover!]!(1), { x: 5, y: 0 })
    expect(p.x).toBeCloseTo(10, 9)
    expect(p.y).toBeCloseTo(5, 9)
  })
  it('stops at a wall when the formula says so', () => {
    const at = readSketch(tag('<sketch><g move="min(50*t, 80), 0"><circle r="2"/></g></sketch>')).movers[0]!
    expect(move(at(1), { x: 0, y: 0 }).x).toBeCloseTo(50)
    expect(move(at(9), { x: 0, y: 0 }).x).toBeCloseTo(80)
  })
  it('makes room for anything drawn past the edge', () => {
    const { x, y, width, height } = readSketch(tag('<sketch width="100" height="100"><line x1="-50" y1="0" x2="200" y2="140"/></sketch>'))
    expect(x).toBeLessThan(-50)
    expect(x + width).toBeGreaterThan(200)
    expect(y + height).toBeGreaterThan(140)
  })
  it('survives a formula it can’t read', () => {
    const at = readSketch(tag('<sketch><g move="banana, 3"><circle r="2"/></g></sketch>')).movers[0]!
    expect(move(at(1), { x: 0, y: 0 })).toEqual({ x: 0, y: 3 })
  })
})

describe('graphs', () => {
  const curves = (text: string) => readGraph(tag(text)).items.filter((i) => i.kind === 'stroke' && i.width === 3.2)
  it('puts a curve where its formula says', () => {
    const [curve] = curves('<graph x="0,10" y="0,10"><curve f="x"/></graph>')
    const line = (curve as { line: { x: number; y: number }[] }).line
    expect(line[0]!.x).toBeLessThan(line.at(-1)!.x)
    expect(line[0]!.y).toBeGreaterThan(line.at(-1)!.y)
  })
  it('writes the name of a line next to it', () => {
    const labels = readGraph(tag('<graph x="0,10" y="0,10"><line x1="0" y1="0" x2="8" y2="8" color="red">rise</line><arrow x1="1" y1="5" x2="6" y2="5">run</arrow><line x1="0" y1="2" x2="3" y2="2"/></graph>')).items.flatMap((i) => (i.kind === 'label' ? [i.text] : []))
    expect(labels).toEqual(expect.arrayContaining(['rise', 'run']))
  })
  it('breaks a curve that jumps', () => expect(curves('<graph x="-5,5" y="-5,5"><curve f="1/x"/></graph>')).toHaveLength(2))
  it('stays inside the graph', () => {
    for (const item of readGraph(tag('<graph x="-5,5" y="-5,5"><curve f="x^3"/><area f="x^2" from="0" to="5"/><line x1="-50" y1="-90" x2="60" y2="70"/><arrow x1="0" y1="0" x2="2" y2="900"/><point x="80" y="2">far</point></graph>')).items) {
      expect(item.kind === 'label' ? item.text : '').not.toBe('far')
      if (item.kind === 'stroke') for (const p of item.line) { expect(p.y).toBeGreaterThan(10); expect(p.y).toBeLessThan(260) }
    }
  })
  it('numbers the axes in friendly steps', () => {
    expect([niceStep(10), niceStep(3), niceStep(100), niceStep(0.7)].map((n) => Number(n.toFixed(4)))).toEqual([2, 1, 20, 0.2])
    const labels = readGraph(tag('<graph x="0,2pi" y="-1,1"><curve f="sin(x)"/></graph>')).items.flatMap((i) => (i.kind === 'label' ? [i.text] : []))
    expect(labels).toContain('π/2')
    expect(labels).toContain('2π')
  })
  it('survives a graph with nothing right in it', () => expect(() => readGraph(tag('<graph x="a" y="5,1"><curve f="???"/><point x="q"/></graph>'))).not.toThrow())
})

it('picks the closest marker', () => {
  expect(['#ff0000', 'lightblue', '#1a7f37', 'grey', '#333', 'rebeccapurple', '#ffa500', undefined].map((c) => readInk(c, 'black')))
    .toEqual(['red', 'blue', 'green', 'gray', 'black', 'black', 'orange', 'black'])
})
