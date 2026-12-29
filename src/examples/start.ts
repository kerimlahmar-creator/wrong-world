/** The empty board: one sentence that says what this is, five worlds to visit, and the student's own ones. */
import './worlds.css'
import { write, type Drawing } from '../board/drawing.ts'
import { ring } from '../board/on-page.ts'
import { prepareAll, sheet, showAll, type Step } from '../board/pen.ts'
import { calm } from '../board/screen.ts'
import type { Piece, Writer } from '../board/writing.ts'
import { t, translate } from '../language/language.ts'
import { createList } from '../memory/list.ts'
import type { Memory, World } from '../memory/memory.ts'
import { EXAMPLES, lean, type Example } from './pages.ts'
import { figures, WORLDS } from './worlds.ts'

/** `student` measures the student's handwriting, and `draw` lets the marker draw something. */
type Hands = { student: Writer; draw(...steps: Step[]): void }
type Hears = { onVisit(example: Example): void; onTry(world: World): void; onForget(): void }

export function createStart(find: (id: string) => HTMLElement, { student, draw }: Hands, memory: Memory, { onVisit, ...hears }: Hears) {
  let now = EXAMPLES[0]!
  const list = createList(find('been'), memory, hears)

  /** Shows one of the examples, or the student's own worlds. */
  function open(tab: string) {
    for (const button of find('classes').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.id === tab))
    const own = tab === 'your-worlds'
    find('been').hidden = !own
    for (const id of ['slip', 'scene', 'if', 'visit']) find(id).hidden = own
  }
  function showOwn() {
    open('your-worlds')
    list.show()
  }

  /** One line of somebody's homework, and a red ring around what's wrong with it. */
  function slip({ line }: Example): Drawing {
    const size = 44
    const isMath = /[\\^_=]/.test(line.join(''))
    const [before, wrong, after] = line.map((text) => (isMath ? student.math(text, size) : student.label(text, size))) as [Piece, Piece, Piece]
    const gap = 26 // so the ring doesn't touch the words next to it
    const [x, y] = [before.width + gap, Math.max(before.up, wrong.up, after.up) + 8]
    const up = Math.max(size * 0.52, wrong.up * 0.8)
    const end = x + wrong.width + gap + after.width
    return {
      width: end + 14, height: y + size * 0.42, moving: [], seconds: 0,
      marks: [
        ...write(before, 0, y, size, 'black'), ...write(wrong, x, y, size, 'black'), ...write(after, x + wrong.width + gap, y, size, 'black'),
        ring({ x, y: y - up, width: wrong.width, height: up + size * 0.08 }),
      ],
    }
  }

  /** Shows one line, the world where it's right, and the real one. The marker circles the mistake. */
  function show(example: Example) {
    now = example
    open(`example-${example.id}`)
    find('then').textContent = t(example.then)
    find('scene').innerHTML = figures(WORLDS[example.id])
    translate(find('scene'))

    const line = slip(example)
    const svg = sheet(line)
    svg.setAttribute('aria-hidden', 'true')
    svg.querySelectorAll('text').forEach((words, i) => words.setAttribute('rotate', [...words.textContent].map((_, j) => lean(i * 7 + j)).join(' ')))
    find('slip').replaceChildren(svg)
    const steps = prepareAll(line, svg).steps
    const circle = steps.pop()!
    showAll(steps)
    if (calm()) circle.show(1)
    else draw(circle)
  }

  for (const example of EXAMPLES) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'class', id: `example-${example.id}`, textContent: example.subject })
    button.addEventListener('click', () => show(example))
    find('classes').append(button)
  }
  find('visit').addEventListener('click', () => onVisit(now))
  find('scene').addEventListener('click', () => onVisit(now))
  find('your-worlds').addEventListener('click', showOwn)

  return {
    /** When there's something to try again today, the student's own worlds come first. */
    show() {
      const some = memory.all.length > 0
      find('your-worlds').hidden = !some
      find('invite').textContent = t(some ? 'Examples' : 'No homework with you? Try')
      if (memory.due.length) showOwn()
      else show(now)
    },
  }
}
