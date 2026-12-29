/** Where the student's page comes from: a camera, a phone, a file, or something pasted. */
import { t } from '../language/language.ts'
import { renderSVG } from 'uqr'
import { showOffers, type Offer } from '../teacher/strip.ts'
import { advice, createAim, levelOf, showSign, SYMBOL, type About, type Through } from './aim.ts'
import { findPhoneCamera, isIphone, isPhone, onMac, startCamera } from './camera.ts'
import { createCorners } from './corners.ts'
import { paintView, ROOM, watchPage, type Eye, type Page as Seen, type Sees } from './eye.ts'
import type { Trouble } from './follow.ts'
import { LINK, PHONE_LINK } from './link.ts'
import { findPhone } from './phone.ts'
import { openPhoto, takePhoto, type Photo } from './photo.ts'
import { setupFigure } from './setup.ts'
import type { Look } from './worker.ts'

const find = <T extends Element = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!

/** What the teacher says when the camera goes on. */
const HELLO: Record<Through, string> = {
  webcam: 'Point the camera at your whole page.',
  phone: 'Lean your phone on something next to your page, so it sees all four corners.',
  iphone: 'That’s what your iPhone sees. Stand it next to your page, and zoom it out to 0.5×.',
}

type Hears = {
  /**
   * A page to put on the board, or none at all. It can `fall` out of its paper, or `swap` with an older picture of itself.
   * With `more`, it only has some more writing on it, and the lesson on the board can go on.
   */
  onPage(photo: Photo | null, how: 'fall' | 'swap' | 'more'): void
  /** The camera found a page. `fix` lets the student show where the page really is. */
  onFound(fix: () => void): void
  /** The page changed after it was checked. */
  onChange(): void
  /** A phone can be used as the camera too. */
  onPhoneFound(): void
  say(text: string): void
  offer(...offers: Offer[]): void
}

export function setUpPage({ onPage, onFound, onChange, onPhoneFound, say, offer }: Hears) {
  const surface = find('surface')
  const picture = find<HTMLCanvasElement>('camera-picture')
  const corner = find<HTMLButtonElement>('corner')
  const cameras = find<HTMLSelectElement>('cameras')
  const file = find<HTMLInputElement>('file')
  corner.innerHTML = SYMBOL

  let photo: Photo | null = null
  /** The camera or the phone that follows the page. */
  let eye: Eye | null = null
  /** The last thing it saw, the newest page it sent, and the page that's on the board. */
  let look: Pick<Look, 'corners' | 'found' | 'sure' | 'trouble'> = { corners: null, found: false, sure: false, trouble: null }
  /** What the sign says about it. */
  let aim = createAim(() => {})
  let through: Through = 'webcam'
  let newest: Seen | null = null
  let shown: Seen | null = null
  /** The next page goes onto the board right away, because the student showed where it is, or it's a phone that just came back. */
  let welcome = false
  /** The last new page that the student was asked about. */
  let asked = 0
  let phone: Awaited<ReturnType<typeof findPhone>> = null
  let usePhone = false
  /** Goes up with every new choice, so a camera that takes long to start notices that it's no longer wanted. */
  let choice = 0
  /** True when the photo came from a file, so it could be sideways. */
  let canBeTurned = false
  /** While the board is about this page, a change doesn't replace it. */
  let frozen = false
  /** True while `look` waits for the newest page. */
  let checking = false
  const dots = createCorners(find('frame'), (n) => t('Corner {n} of your page', { n }))
  for (const place of document.querySelectorAll('.setup-drawing')) place.innerHTML = setupFigure()

  /** `aim` shows the camera's picture on the board, until there's writing to put there. */
  function state(next: 'empty' | 'link' | 'aim' | 'page') {
    surface.dataset.page = next
    find('tools').dataset.for = eye ? 'camera' : next === 'page' ? 'photo' : ''
    find(next === 'aim' ? 'frame' : 'corner').prepend(picture)
    corner.hidden = !eye || next !== 'page'
  }

  function stopCamera() {
    choice++
    eye?.stop()
    eye = newest = shown = null
    look = { corners: null, found: false, sure: false, trouble: null }
    endFix()
    usePhone = welcome = false
    phone?.want(false)
    find('camera-choice').hidden = true
  }

  function show(next: Photo, how: 'fall' | 'swap' | 'more') {
    photo = next
    state('page')
    onPage(next, how)
  }

  /** Throws the page away and asks for a new one. */
  function empty(message = 'Ready for your next page.') {
    stopCamera()
    photo = null
    frozen = canBeTurned = false
    state('empty')
    onPage(null, 'fall')
    say(message)
  }

  /** When there's no camera anymore, a page that's on the board already stays there. */
  function lose(message: string) {
    stopCamera()
    state(photo ? 'page' : 'empty')
    say(photo ? `${t(message)} ${t('Your page stays here.')}` : message)
  }

  /** A page that doesn't come from a camera. */
  function give(next: Photo, message = '', canTurn = true) {
    stopCamera()
    frozen = false
    canBeTurned = canTurn
    find('tools').toggleAttribute('data-turn', canTurn)
    show(next, 'fall')
    if (message) say(message)
  }

  let opening: Promise<void> | null = null
  function open(blob: Blob | null | undefined) {
    if (!blob) return
    const mine = opening = openPhoto(blob).then(
      (next) => { if (opening === mine) { opening = null; give(next, 'Got it. Press “Check my work” when you’re ready.') } },
      (error: Error) => { if (opening === mine) { opening = null; say(error.message) } })
    say('Opening your photo…')
  }

  /* ---------- Following a page ---------- */

  async function live(id?: string) {
    stopCamera()
    say('Starting the camera…')
    const mine = choice
    try {
      const camera = await startCamera(id, () => { if (mine === choice) lose('The camera stopped.') })
      if (mine !== choice) return camera.stop()
      cameras.replaceChildren(...camera.choices.map((choice) => new Option(choice.name, choice.id, false, choice.id === camera.id)))
      const name = cameras.selectedOptions[0]?.text ?? ''
      follow((sees) => {
        const eye = watchPage(camera, sees)
        return { ...eye, get view() { return eye.view }, stop() { eye.stop(); camera.stop() } }
      }, onMac && isIphone(name) ? 'iphone' : isPhone(name) || matchMedia('(pointer: coarse)').matches ? 'phone' : 'webcam')
      find('camera-choice').hidden = camera.choices.length < 2
    } catch (error) {
      if (mine === choice) lose((error as Error).message)
    }
  }

  /** Looks for a page, and keeps the writing on the board up to date. */
  function follow(open: (sees: Sees) => Eye, by: Through, message = HELLO[by]) {
    // Somebody with a webcam doesn't need to know how to lean a phone on something (style.css).
    find('aim').dataset.through = through = by
    aim = createAim(sign)
    sign(aim.now)
    ;[picture.width, picture.height] = [1000, 750] // until there's something to see
    /** The last thing it said about the page on the board, and for which page it said that some writing is too small. */
    let [told, tiny]: [Trouble | null, number] = [null, 0]
    photo = newest = shown = null
    frozen = canBeTurned = false
    asked = 0
    onPage(null, 'fall')
    const mine: Eye = eye = open({
      onLook(now) {
        if (eye !== mine) return
        look = now
        aim.hear(now)
        if (surface.dataset.page === 'aim') { if (newest) take(newest); return }
        // Somebody who leans over their page doesn't want to hear about it, and neither does somebody who's in a lesson.
        const trouble = now.trouble === 'lost' || now.trouble === 'arm' || now.trouble === 'dark' || now.trouble === 'paused' ? now.trouble : null
        if (frozen) return
        if (now.trouble === 'tiny' && shown && tiny !== shown.sheet) { tiny = shown.sheet; say(advice('tiny', by)) }
        if (trouble === told) return
        say(trouble === 'lost' ? 'I can’t see your page anymore. What you wrote stays here.' : trouble ? advice(trouble, by) : 'I can see your page again.')
        told = trouble
      },
      onPage(next) { if (eye === mine) { newest = next; if (!checking) take(next) } },
    })
    state('aim')
    say(message)
    paint(mine)
  }

  /** Says if the page can be read. While the student is still placing the camera, there are buttons for what they can do instead. */
  function sign(about: About) {
    showSign(find('sign'), about, through)
    find('frame').dataset.level = corner.dataset.level = levelOf(about)
    const anyway: Offer = { label: 'Use it anyway', main: true, run: () => { welcome = true; if (newest) take(newest); else eye?.tell({ do: 'settle' }) } }
    const yes: Offer = { label: 'Yes, it is', main: true, run: () => { welcome = true; if (look.corners) eye?.tell({ do: 'set', corners: look.corners }) } }
    const mark: Offer = { label: 'Mark the corners', run: fix }
    const list = about === 'unsure' ? [yes, mark] : about === 'cut' || about === 'far' ? [anyway, mark] : about === 'tiny' || about === 'arm' ? [anyway] : about === 'lost' ? [mark, { label: 'Choose a photo', run: () => file.click() }] : []
    showOffers(find('sign-offers'), list)
  }

  /** There's something new on the page. */
  function take(next: Seen) {
    if (dots.on) return // they're still busy with the corners
    if (frozen) {
      if (next.view === shown?.view) { shown = next; show(next.photo, 'more') }
      if (!welcome) onChange()
      return
    }
    // The first page waits until the student saw the sign.
    if (!shown && !welcome && !aim.done()) return
    if (!shown || welcome) { put(next); return onFound(fix) }
    if (next.sheet === shown.sheet) return put(next)
    if (asked === next.sheet) return
    asked = next.sheet
    say('Is that a new page?')
    offer({ label: 'Put it on the board', main: true, run: () => { offer(); if (newest) put(newest) } }, { label: 'No, keep this one', run: () => { offer(); newest = shown; eye?.tell({ do: 'back' }) } })
  }
  function put(next: Seen) {
    const how = next.view === shown?.view ? 'swap' : 'fall'
    shown = next
    welcome = false
    show(next.photo, how)
  }

  /** The student shows where the page is. */
  function fix() {
    if (!eye || frozen) return
    state('aim')
    find('sign').hidden = find('sign-offers').hidden = true
    dots.show(look.corners)
    say('Drag the dots onto the four corners of your page.')
    offer({ label: 'Done', main: true, run: () => {
      const { corners } = dots
      if (!corners) return say('Put one dot on each corner of your page.')
      done({ do: 'set', corners })
      say('Thanks. One moment.')
    } }, { label: 'Find it for me', run: () => {
      done({ do: 'search' })
      if (shown) state('page')
      say('Okay, I’m looking for it.')
    } })
    const done = (order: Parameters<Eye['tell']>[0]) => { endFix(); offer(); welcome = true; newest = null; eye?.tell(order) }
  }
  function endFix() {
    dots.hide()
    find('sign').hidden = find('sign-offers').hidden = false
  }

  /** Shows what the camera sees, about 15 times a second, with a line around the page. */
  function paint(mine: Eye) {
    if (eye !== mine) return
    const aiming = surface.dataset.page === 'aim'
    if (mine.view) paintView(picture, mine.view, dots.on ? dots.now : look.corners, dots.on ? 'fine' : aim.now, aiming ? 1000 : 320, dots.on ? ROOM : 0)
    setTimeout(() => paint(mine), 66)
  }

  /* ---------- Buttons ---------- */

  find('use-camera').addEventListener('click', () => void live())
  cameras.addEventListener('change', () => void live(cameras.value))
  corner.addEventListener('click', fix)
  find('use-file').addEventListener('click', () => file.click())
  file.addEventListener('change', () => { open(file.files?.[0]); file.value = '' })
  find('other-page').addEventListener('click', () => empty())
  find('turn').addEventListener('click', () => {
    if (eye) eye.tell({ do: 'turn' })
    else if (photo) give(takePhoto(photo.canvas, photo.width, photo.height, 1))
  })

  addEventListener('paste', (event) => { const item = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/')); if (item) { event.preventDefault(); open(item) } })
  addEventListener('dragover', (event) => event.preventDefault())
  addEventListener('drop', (event) => { event.preventDefault(); open(event.dataTransfer?.files[0]) })

  /* ---------- A phone as the camera ---------- */

  /**
   * An iPhone that's close to a Mac is one of the Mac's cameras. That's the best way, because nobody has to scan a code, or sign in on the phone.
   * Returns null when that worked, or else what to tell the student. With `ask`, the browser may ask if this page can use a camera.
   */
  async function useAsCamera(ask: boolean): Promise<string | null> {
    const mine = choice
    let [id, why]: [string | null, string] = [null, 'I don’t see your phone yet. As soon as I do, I’ll go on.']
    try { id = await findPhoneCamera(ask) } catch (error) { why = (error as Error).message }
    if (mine !== choice) return null
    if (id) void live(id)
    return id ? null : why
  }
  /** Every other phone opens this page by itself, and the code is its address. With `other`, there's an iPhone too, but it's the wrong one. */
  function connect(other = false) {
    usePhone = true
    phone?.want(true)
    if (phone?.connected) return ready()
    find('scan').hidden = !phone
    find('iphone').hidden = !onMac || other
    find('android').hidden = onMac || other
    find('look-again').hidden = other
    find('code').innerHTML = renderSVG(PHONE_LINK, { border: 0, blackColor: '#22282a', whiteColor: '#fdfefd' })
    state('link')
  }
  const ready = () => follow((sees) => phone!.watch(sees), 'phone', 'Your phone is connected. Lean it on something next to your page, and look here to see what it sees.')

  find('use-phone').addEventListener('click', async () => {
    stopCamera()
    if (!phone?.connected) {
      say('Looking for your phone…')
      const why = await useAsCamera(onMac)
      if (!why) return
      say(why)
    }
    connect()
  })
  find('look-again').addEventListener('click', async () => { const why = await useAsCamera(true); if (why) say(why) })
  // An iPhone shows up by itself as soon as it's locked, or closer.
  navigator.mediaDevices?.addEventListener('devicechange', () => { if (surface.dataset.page === 'link' && !find('look-again').hidden) void useAsCamera(false) })
  find('other-phone').addEventListener('click', () => { stopCamera(); say('Scan the code with the phone you want to use.'); connect(true) })
  find('cancel-link').addEventListener('click', () => empty('Okay. Use a camera or a photo instead.'))

  // On a phone, the camera is already in your hand.
  const onPhone = matchMedia('(pointer: coarse) and (max-width: 820px)').matches
  find('use-phone').hidden = !onMac
  find('other-phone').hidden = true
  if (LINK && !onPhone) {
    void findPhone((connected) => {
      if (surface.dataset.page === 'link') { if (connected) ready() }
      else if (usePhone) {
        welcome = true // it's probably the same page, but the phone doesn't know that anymore
        say(connected ? 'Your phone is connected again.' : 'Your phone disconnected. Open its page again.')
      }
    }, (photo) => give(photo, 'That’s from your phone. Press “Check my work” when you’re ready.')).then((found) => {
      phone = found
      find('other-phone').hidden = !found
      if (found && !onMac) { find('use-phone').hidden = false; onPhoneFound() }
    })
  }

  /** True when a camera or a phone sees every change on the page. */
  const isLive = () => eye !== null && (!usePhone || phone?.connected === true)

  state('empty')
  return {
    get photo() { return photo },
    /** Done when a photo the student just chose is on the board. */
    get opening() { return opening },
    get live() { return isLive() },
    /** True when that's a phone. Then the newest page takes a moment. */
    get byPhone() { return usePhone },
    give, empty,
    /** The page as it is right now. Null when there's none. From now on, the board is about this one. */
    async look(): Promise<Photo | null> {
      if (eye && isLive()) {
        const mine = eye
        checking = true
        eye.tell({ do: 'settle' })
        await eye.rest().finally(() => { checking = false })
        if (eye !== mine) return null
        if (!newest) throw new Error(advice(look.trouble ?? 'lost', through))
        endFix()
        if (newest !== shown) put(newest)
      }
      find('tools').removeAttribute('data-turn')
      corner.disabled = frozen = photo !== null
      return photo
    },
    /** The lesson was wiped, so the page may change again. If it did already, the board shows that now. */
    release() {
      corner.disabled = frozen = false
      if (newest && newest !== shown) take(newest)
      find('tools').toggleAttribute('data-turn', canBeTurned && photo !== null)
    },
    forgetPhonePhotos: () => phone?.forget(),
  }
}

export type Page = ReturnType<typeof setUpPage>
