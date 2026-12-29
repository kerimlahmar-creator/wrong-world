/**
 * Homework that never was on paper, such as an essay or a program. The student types it or pastes it,
 * and it's put on a sheet of paper. So everything after that works the way it does for a photo.
 */
import { narrow } from '../board/screen.ts'
import { takePhoto, type Photo } from './photo.ts'

/** About 500 words. With more on one page, the letters get too small. */
export const MOST = 3000

/** On a phone, the page is narrower, so its letters don't get tiny. */
const PAGE = { width: 900, narrow: 620, height: 1270, margin: 56 }
const SIZES = { biggest: 30, smallest: 18 }
const CODE = 'ui-monospace, Menlo, Consolas, monospace'

type Measure = (text: string) => number

/** In a program, the letters have to be equally wide, or its lines don't stand where they should. */
export const isProgram = (text: string) => (text.match(/[;{}]\s*$/gm)?.length ?? 0) > 1 || /^\s*(?:def|for|while|if|else|elif|class)\b.*:\s*$/m.test(text)

/** Breaks the text into rows that fit. Spaces at the start of a line stay, because a program may need them. */
export function wrap(text: string, width: number, measure: Measure): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').trimEnd().split('\n').flatMap((line) => {
    const rows: string[] = []
    let row = ''
    // Word by word, with the spaces after it. Chinese has no spaces, so there a row can end after any sign.
    for (const word of line.match(/^\s+|[\u3000-\u9fff\uff00-\uffef]\s*|[^\s\u3000-\u9fff\uff00-\uffef]{1,40}\s*/g) ?? []) {
      if (row.trim() && measure((row + word).trimEnd()) > width) { rows.push(row.trimEnd()); row = '' }
      row += word
    }
    return [...rows, row.trimEnd()]
  })
}

/** Writes the text on a page, as big as it fits. */
export function typedPage(text: string, font: string): Photo {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const program = isProgram(text)
  const family = program ? CODE : font
  const width = narrow() && !program ? PAGE.narrow : PAGE.width
  const inside = width - 2 * PAGE.margin
  let size = SIZES.biggest
  let rows: string[]
  for (;; size--) {
    ctx.font = `${size}px ${family}`
    rows = wrap(text, inside, (words) => ctx.measureText(words).width)
    // A line of a program should stay in one piece.
    const fits = rows.length * size * 1.5 + 2 * PAGE.margin <= PAGE.height && (!program || rows.length === text.trimEnd().split('\n').length)
    if (fits || size === SIZES.smallest) break
  }
  const row = size * 1.5
  Object.assign(canvas, { width, height: Math.round(rows.length * row + 2 * PAGE.margin) })
  ctx.fillStyle = '#fdfdfb'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#1f2426'
  ctx.font = `${size}px ${family}` // a canvas forgets it when its size changes
  rows.forEach((words, i) => ctx.fillText(words, PAGE.margin, PAGE.margin + i * row + size))
  return Object.assign(takePhoto(canvas, canvas.width, canvas.height, 0, null), { typed: text })
}

/** The box to type in. `onDone` hears what's in it. */
export function createTyping(find: <T extends Element = HTMLElement>(id: string) => T, onDone: (text: string) => void) {
  const dialog = find<HTMLDialogElement>('typing')
  const field = find<HTMLTextAreaElement>('typed')
  const note = find('typing-note')
  const isLong = () => field.value.length > MOST
  const look = () => { note.hidden = !isLong(); field.classList.toggle('program', isProgram(field.value)) }

  const open = (text?: string) => {
    if (text !== undefined) field.value = text
    look()
    dialog.showModal()
    field.focus()
  }
  field.addEventListener('input', look)
  /** Puts it on the board. */
  const put = (text: string) => { field.value = text; onDone(text) }
  find('type').addEventListener('click', () => open())
  find('edit').addEventListener('click', () => open())
  find('typing-close').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  find('typing-form').addEventListener('submit', (event) => {
    event.preventDefault()
    if (!field.value.trim() || isLong()) return field.focus()
    dialog.close()
    put(field.value)
  })
  return { open, put }
}
