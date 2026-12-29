/** A dialog with a picture in it that can be saved. Nothing leaves the page before the student has seen it. */
import { use } from '../claude/claude.ts'
import { t } from '../language/language.ts'

export type Find = <T extends Element = HTMLElement>(id: string) => T

/** On claude.ai, Claude asks the student if it's okay to save something. Anywhere else, the browser does it. */
async function save(filename: string, picture: Blob): Promise<'saved' | 'not now' | 'never'> {
  const downloads = await use('downloads')
  if (downloads) return downloads.save({ filename, data: picture }).then(() => 'saved', ({ code }) => (code === 'declined' || code === 'rate_limited' ? 'not now' : 'never'))
  if (window.claude) return 'never'
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(picture), download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  return 'saved'
}

/** `id` is the dialog's, and the parts in it start with the same word. */
export function createKeeper(find: Find, id: 'friend' | 'correction', filename: string, onSaved: () => void) {
  const dialog = find<HTMLDialogElement>(id)
  const [button, note] = [find(`${id}-save`), find(`${id}-note`)]
  /** Ready before the button is pressed, because saving has to start right away. */
  let picture: Promise<Blob | null> | null = null

  find(`${id}-close`).addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
  button.addEventListener('click', async () => {
    const ready = await picture
    const how = ready ? await save(filename, ready) : 'never'
    if (how === 'saved') { dialog.close(); onSaved() }
    if (how !== 'never') return
    button.hidden = true
    note.textContent = t('It can’t be saved from here. Take a screenshot of it instead.')
  })

  return {
    /** Shows a picture in place of the one before. `label` says what's on it. */
    put(canvas: HTMLCanvasElement, label: string) {
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', label)
      picture = new Promise((done) => canvas.toBlob(done, 'image/png'))
      find(`${id}-picture`).replaceChildren(canvas)
    },
    open(hint: string) {
      void use('downloads')
      button.hidden = false
      note.textContent = hint
      dialog.showModal()
    },
  }
}
