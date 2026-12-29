/** The card for a friend, before it's saved. */
import type { Work } from '../board/work.ts'
import { t } from '../language/language.ts'
import type { Strip } from '../teacher/strip.ts'
import { drawCard, headline, question, type Riddle } from './card.ts'
import { createKeeper, type Find } from './keeper.ts'

export function createFriend(find: Find, strip: Strip, work: Work, font: string) {
  const keeper = createKeeper(find, 'friend', 'my-wrong-world.png', () => strip.show('Saved. Now see if they can find it.'))
  return {
    show(riddle: Riddle) {
      keeper.put(drawCard(riddle, work, font, document.querySelector('header h1 svg')!), `${headline(riddle)} ${question(riddle)}`)
      keeper.open(t('Your own handwriting is on it, so look it over first.'))
    },
  }
}
