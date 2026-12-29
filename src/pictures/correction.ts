/** The correction, before it's saved. The student writes it, and sees right away what the sheet looks like. */
import { narrow } from '../board/screen.ts'
import type { Work } from '../board/work.ts'
import { t } from '../language/language.ts'
import type { Strip } from '../teacher/strip.ts'
import { headline, type Riddle } from './card.ts'
import { createKeeper, type Find } from './keeper.ts'
import { drawSheet } from './sheet.ts'

export function createCorrection(find: Find, strip: Strip, work: Work, font: string) {
  const keeper = createKeeper(find, 'correction', 'my-correction.png', () => strip.show('Saved. It’s ready to hand in.'))
  const [why, right] = [find<HTMLTextAreaElement>('correction-why'), find<HTMLTextAreaElement>('correction-right')]
  let riddle: Riddle
  let drawing = 0

  function draw() {
    const own = { why: why.value, right: right.value }
    keeper.put(drawSheet(riddle, own, work, font, document.querySelector('header h1 svg')!), [t('My correction'), headline(riddle), own.why, own.right].filter(Boolean).join(' '))
  }
  for (const box of [why, right]) box.addEventListener('input', () => { cancelAnimationFrame(drawing); drawing = requestAnimationFrame(draw) })

  return {
    /** `said` is how the student explained it to a friend, if they did. */
    show(next: Riddle, said: string) {
      // What they wrote stays when they close it and come back.
      if (riddle?.then !== next.then) why.value = right.value = ''
      riddle = next
      why.value ||= said
      draw()
      keeper.open('')
      if (!narrow()) why.focus() // on a phone, the keyboard would cover the sheet
    },
  }
}
