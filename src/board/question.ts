/** A question on the board. The student picks an answer, drags a slider, or writes something. */
import { t } from '../language/language.ts'
import type { Drawer, Drawing, Mark } from './drawing.ts'
import { shake } from './ink.ts'
import { prepareAll, sheet, type Pen, type Step } from './pen.ts'
import { NOT_SURE, type Choice, type Of } from './script.ts'

type Tools = { drawer: Drawer; pen: Pen }

export function createQuestion(block: Of<'ask'>, box: HTMLElement, { drawer, pen }: Tools) {
  /** What happened to each choice. */
  const judged = new Map<number, boolean>()
  let said = ''
  /** The student's own words as they're drawn, and which of them the teacher underlined. */
  let own: { svg: SVGSVGElement; drawing: Drawing } | null = null
  const underlined: string[] = []
  let size = 24
  let answered: (answer: string | null) => void = () => {}
  let buttons: { button: HTMLButtonElement; svg: SVGSVGElement; drawing: Drawing }[] = []
  let form: HTMLFormElement | null = null

  /** A tick, or a line through it. */
  function verdict(index: number): Step[] {
    const { svg, drawing: { width: w, height: h } } = buttons[index]!
    const right = judged.get(index)!
    const line = right ? [{ x: w - 14, y: 4 }, { x: w - 5, y: 15 }, { x: w + 13, y: -13 }] : [{ x: 9, y: h * 0.7 }, { x: w - 9, y: h * 0.32 }]
    return prepareAll({ marks: [{ kind: 'stroke', line: shake(line, index + 3, 1), color: right ? 'green' : 'red', width: right ? 4.4 : 3.2, mover: null }], moving: [] }, svg).steps
  }

  /** A green line under a few of the student's words. */
  function underline(words: string): Step[] {
    if (!own) return []
    const marks = drawer.find(own.drawing, words).map(({ x, y, width, height }, i): Mark => {
      const under = y + height * 1.2
      return { kind: 'stroke', line: shake([{ x, y: under }, { x: x + width, y: under - 2 }], i + 5, 1), color: 'green', width: 3.4, mover: null }
    })
    return prepareAll({ marks, moving: [] }, own.svg).steps
  }

  /** Writes what the student said. */
  function writeOwn(width: number): Step[] {
    own = prepare(drawer.words('answer', said, 'purple', width, size))
    box.append(own.svg)
    return [...(own as ReturnType<typeof prepare>).steps, ...underlined.flatMap(underline)]
  }

  function lock() {
    const done = said !== '' || [...judged.values()].includes(true)
    buttons.forEach(({ button }, i) => { button.disabled = done || judged.has(i) })
    box.classList.toggle('answered', done)
  }

  return {
    block,
    /** Puts everything in the box again, for a board that got wider or narrower. `letter` is how big the teacher writes. */
    build(width: number, letter: number): Step[] {
      size = letter
      const { steps: words, svg } = prepare(drawer.words('question', block.text, 'blue', width, size))
      // The field stays, because someone may be typing in it. On a phone, the keyboard makes the board smaller.
      for (const child of [...box.children]) if (child !== form && !child.matches('.mine')) child.remove()
      box.prepend(svg)
      const steps = [...words]
      buttons = []
      if (block.choices.length) {
        const row = Object.assign(document.createElement('div'), { className: 'choices' })
        block.choices.forEach((choice, i) => {
          const { steps: drawn, svg, drawing } = prepare(drawer.choice(choice.text, width, 11 + i, size))
          const button = Object.assign(document.createElement('button'), { type: 'button', className: 'choice' })
          button.setAttribute('aria-label', choice.text.replace(/[\\${}]/g, ' '))
          button.append(svg)
          button.addEventListener('click', () => answered(choice.text))
          row.append(button)
          buttons.push({ button, svg, drawing })
          steps.push(...drawn)
        })
        box.append(row)
        for (const i of judged.keys()) steps.push(...verdict(i))
      }
      if (said) steps.push(...writeOwn(width))
      else if (!form && !block.choices.length && !block.goal) {
        form = document.createElement('form')
        form.className = 'reply'
        const input = Object.assign(document.createElement('input'), { type: 'text', autocomplete: 'off', maxLength: 600, placeholder: t('Write your answer here') })
        input.setAttribute('aria-label', t('Your answer'))
        form.append(input, Object.assign(document.createElement('button'), { textContent: t('Answer') }))
        form.addEventListener('submit', (event) => { event.preventDefault(); const text = input.value.trim(); if (text) answered(text); else input.focus() })
        box.append(form)
      }
      lock()
      return steps
    },
    /** The next thing the student answers. Null when they'd rather go on. */
    next: () => new Promise<string | null>((done) => { answered = done }),
    skip: () => answered(null),
    pick: (choice: Choice) => answered(choice.text),
    /** The student has no idea. */
    unsure: () => answered(NOT_SURE),
    /** The wrong picks that aren't crossed out yet. */
    get wrong() { return block.choices.some(({ right }) => right) ? block.choices.filter(({ right }, i) => !right && !judged.has(i)) : [] },
    /** Ticks or crosses out what the student picked. */
    judge(text: string, right: boolean) {
      const index = block.choices.findIndex((choice) => choice.text === text)
      if (index < 0 || judged.has(index)) return
      judged.set(index, right)
      lock()
      pen.draw(...verdict(index))
    },
    /** Writes the student's own words under the question. */
    write(text: string, width: number) {
      said = text
      form?.remove()
      form = null
      const steps = writeOwn(width)
      lock()
      pen.draw(...steps)
    },
    /** Shows the student which of their own words were good. */
    underline(words: string) { underlined.push(words); pen.draw(...underline(words)) },
    /** True when they answered in their own words. */
    get inOwnWords() { return said.trim() !== '' },
    close() { said ||= ' '; form?.remove(); form = null; lock() },
    get input() { return form?.querySelector('input') ?? null },
  }

  function prepare(drawing: Drawing) {
    const svg = sheet(drawing)
    return { drawing, svg, steps: prepareAll(drawing, svg).steps }
  }
}

export type Question = ReturnType<typeof createQuestion>
