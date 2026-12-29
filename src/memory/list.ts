/** The student's own wrong worlds, listed on the empty board. */
import { t } from '../language/language.ts'
import { when, type Memory, type World } from './memory.ts'

/** So many fit next to the headline. */
const FIRST = 4

export function createList(box: HTMLElement, memory: Memory, hears: { onTry(world: World): void; onForget(): void }) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className })

  function button(text: string, run: () => void, className = '') {
    const it = Object.assign(make('button', t(text), className), { type: 'button' })
    it.addEventListener('click', run)
    return it
  }

  function row(world: World): HTMLLIElement {
    const { subject, days, due } = world
    const then = t(world.then)
    const item = make('li', '', due === null ? 'out' : '')
    item.append(
      make('b', then[0]!.toUpperCase() + then.slice(1)),
      make('span', [t(subject), days > 1 ? t('on {days} different days', { days }) : ''].filter(Boolean).join(', ')),
      make('span', due === null ? t('You got out') : t('Back {when}', { when: when(due) }), 'next'),
      button('Try one like it', () => hears.onTry(world)),
    )
    return item
  }

  /** The one to try today. The name of a world gives its mistake away, so that only comes after the try. */
  function today(world: World, more: number): HTMLLIElement {
    const item = make('li', '', 'due')
    item.append(
      make('b', world.subject ? t('A wrong world in {subject}', { subject: t(world.subject) }) : t('A wrong world')),
      make('span', [t('Last time was {when}. Ready for another try?', { when: when(world.last) }), ...(more ? [t('{more} more after it.', { more })] : [])].join(' ')),
      button('Try again', () => hears.onTry(world), 'main'),
    )
    return item
  }

  return {
    /** The one to try today is on top, and the ones they got out of are at the bottom. */
    show(all = false) {
      const { due } = memory
      const others = memory.all.filter((world) => !due.includes(world)).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || b.last - a.last)
      const rows = [...due.slice(0, 1).map((world) => today(world, due.length - 1)), ...others.map(row)]
      const list = make('ul')
      list.append(...rows.slice(0, all ? undefined : FIRST))
      const note = make('p', t('Only this browser remembers these.'))
      if (rows.length > FIRST && !all) note.append(button(t('Show all {count}', { count: rows.length }), () => this.show(true)))
      note.append(button('Forget them', hears.onForget))
      box.replaceChildren(list, note)
    },
  }
}
