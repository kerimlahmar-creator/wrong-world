/**
 * A phone as the camera, without cables or Wi-Fi settings. The phone opens this same page on claude.ai, and the two find each
 * other there. The phone follows the page by itself (eye.ts), and only tells the computer what's new:
 *
 * - `look`: where the page is, with a tiny picture of what the phone sees. The student looks at the computer to aim the phone.
 * - `page`: all of the page. That's too big for a message, so it's a file on claude.ai, and the message says which one.
 * - `piece`: a small square of the page that has new writing on it.
 * - `photo`: a photo that the student took by hand.
 */
import type { Point } from '../board/path.ts'
import { use } from '../claude/claude.ts'
import type { Camera } from './camera.ts'
import { createLifter, paintView, watchCamera, type Eye, type Sees, type View } from './eye.ts'
import type { Trouble } from './follow.ts'
import { SIDE } from './keep.ts'
import { asPhoto, openSent, type Photo } from './photo.ts'
import type { Order, Scan } from './worker.ts'

/** Milliseconds: how long the computer waits for an answer, how often the phone sends a picture of what it sees while somebody places it and after that, and how often a piece. */
const [WAIT, AIMING, FOLLOWING, PIECE_EVERY] = [30_000, 330, 1000, 125]
/** After the page was readable for so long, the phone is where it should be. */
const SETTLED = 3000
/** Messages can get lost, so every piece is sent twice, with this many milliseconds between. */
const [TIMES, AGAIN] = [2, 2500]
/** A piece is this many pixels wide and tall. A message has room for 4096 letters, so its picture has to be smaller than that. */
const [PIECE, ROOM_FOR] = [2 * SIDE, 3600]

type Said = { to?: string; ask?: string; id?: string; order?: Order | { do: 'send' }; sheet?: number; view?: number; at?: number; picture?: string; corners?: Point[] | null; found?: boolean; sure?: boolean; trouble?: Trouble | null }
const read = (data: unknown): Said => (data && typeof data === 'object' ? data as Said : {})
const JPG = 'data:image/jpeg;base64,'
/** As sharp as it can be in one message. */
function small(canvas: HTMLCanvasElement, best: number): string {
  let url = ''
  for (let quality = best; quality > 0.1; quality -= 0.15) { url = canvas.toDataURL('image/jpeg', quality); if (url.length < ROOM_FOR) break }
  return url.slice(JPG.length)
}
const open = async (picture: string) => { const image = new Image(); image.src = JPG + picture; await image.decode(); return image }

/** The photos a phone sent, remembered across reloads, so Wipe can delete them all. */
const KEY = 'wrong-world-sent'
function sent(change?: string[]): string[] {
  try {
    if (change) localStorage.setItem(KEY, JSON.stringify(change))
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
  } catch { return change ?? [] }
}

/** The computer's side. Null when this page can't talk to a phone. `onPhoto` hears about photos that were taken by hand. */
export async function findPhone(onChange: (connected: boolean) => void, onPhoto: (photo: Photo) => void) {
  const [room, assets] = await Promise.all([use('room'), use('assets')])
  if (!room || !assets) return null
  let phone: string | null = null
  let wanted = false
  let kept = sent()
  const waiting = new Map<string, () => void>()
  let sees: Sees | null = null
  let view: View | null = null
  /** The page as far as it's here. */
  let page: { canvas: HTMLCanvasElement; sheet: number; view: number } | null = null
  /** Pieces of a page that's still on its way. */
  let early: Said[] = []
  const lift = createLifter()

  /** My phone hears this as soon as it opens the page. Once it's the camera, there's nothing left to ask for. */
  const tell = () => void room.presence({ wants: wanted && phone === null ? 'phone' : null }).catch(() => {})

  async function openFile(id: string | undefined): Promise<Photo> {
    if (!id || !/^[\w-]+$/.test(id)) throw new Error('Your phone couldn’t send the photo. Try again.')
    kept = sent([...kept, id])
    return openSent(id).catch(() => { throw new Error('The photo didn’t arrive. Try again.') })
  }

  /** Puts a piece in its place. */
  async function add({ picture, at = 0, view: of }: Said) {
    const image = await open(picture!)
    if (!page || page.view !== of) return
    const across = Math.ceil(page.canvas.width / PIECE)
    page.canvas.getContext('2d')!.drawImage(image, (at % across) * PIECE, Math.floor(at / across) * PIECE)
  }
  let showing: Promise<void> | null = null
  let more = false
  /** Hands the page to the board. Pieces that come in the meantime get their own turn. */
  function show(): Promise<void> {
    more = true
    return showing ??= (async () => {
      while (more && page) {
        more = false
        const { canvas, sheet, view } = page, { width, height } = canvas
        const copy = Object.assign(document.createElement('canvas'), { width, height }), ctx = copy.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(canvas, 0, 0)
        const lifted = await lift(ctx.getImageData(0, 0, width, height))
        if (page?.view === view) sees?.onPage({ photo: asPhoto(copy, lifted), sheet, view })
      }
      showing = null
    })()
  }

  room.onPeers(({ peers }) => {
    // Only my own other device counts, never someone else's.
    const now = peers.find((peer) => peer.isMe && !peer.sameTab && peer.presence.camera === 'on')?.peer ?? null
    if (now === phone) return
    phone = now
    page = view = null
    early = []
    tell()
    onChange(phone !== null)
  })
  const hear = (topic: string, run: (said: Said) => void) => room.on(topic, (message) => { if (message.isMe && !message.sameTab) run(read(message.data)) })
  hear('photo', ({ id }) => void openFile(id).then(onPhoto, () => {}))
  hear('look', ({ corners = null, found = false, sure = false, trouble = null, picture }) => {
    if (picture) void open(picture).then((image) => { view = { image, width: image.naturalWidth, height: image.naturalHeight } }, () => {})
    sees?.onLook({ corners, found, sure, trouble, calm: false, page: null })
  })
  hear('page', async ({ ask, id, sheet = 0, view = 0 }) => {
    try {
      if (id && view >= (page?.view ?? 0)) {
        const { canvas } = await openFile(id)
        page = { canvas, sheet, view }
        for (const piece of early.splice(0)) await add(piece)
        await show()
      }
    } catch { /* The next one will arrive. */ }
    if (ask) waiting.get(ask)?.()
  })
  hear('piece', async (piece) => {
    if (piece.view !== page?.view) { early = [...early, piece].slice(-400); return }
    await add(piece).then(show, () => {})
  })

  return {
    get connected() { return phone !== null },
    /** From now on, my phone should be the camera, or not anymore. */
    want(on: boolean) { if (on !== wanted) { wanted = on; tell() } },
    /** Follows the page through my phone. */
    watch(hears: Sees): Eye {
      sees = hears
      const order = (order: Said['order'], ask?: string) => room.emit('order', { to: phone, order, ask })
      return {
        get view() { return view },
        tell(next) { void order(next).catch(() => {}) },
        /** Asks for all of the page once more, because it gets better with every look. */
        rest: () => new Promise((done, fail) => {
          const ask = Math.random().toString(36).slice(2), end = () => { clearTimeout(timer); waiting.delete(ask) }
          const timer = setTimeout(() => { end(); fail(new Error('Your phone didn’t answer. Wake it up, open its page again, then try once more.')) }, WAIT)
          waiting.set(ask, () => { end(); done() })
          order({ do: 'send' }, ask).catch(() => { end(); fail(new Error('This page can’t reach your phone. Choose a photo instead.')) })
        }),
        stop() { sees = null },
      }
    },
    /** Deletes every photo the phone sent. Only call this when the student asks for it. */
    async forget() {
      const old = kept
      kept = sent([])
      await Promise.all(old.map((id) => assets.delete(id).catch(() => {})))
    },
  }
}

/** On a phone: calls back when my computer wants this phone to be its camera. */
export async function whenWanted(run: () => void) {
  const room = await use('room')
  room?.onPeers(({ peers }) => { if (peers.some((peer) => peer.isMe && !peer.sameTab && peer.presence.wants === 'phone')) run() })
}

export type PhoneSays = 'ready' | 'taking' | 'sent' | 'trouble'

/** The phone's side. Null when this page can't talk to the computer. */
export async function findComputer(say: (state: PhoneSays) => void) {
  const [room, assets] = await Promise.all([use('room'), use('assets')])
  if (!room || !assets) return null

  /** Puts a photo on claude.ai and tells the computer where it is. */
  async function send(topic: 'photo' | 'page', photo: Photo, more: Said = {}) {
    say('taking')
    try {
      const { id } = await assets!.upload(await photo.file())
      await room!.emit(topic, { ...more, id })
      say('sent')
    } catch {
      if (more.ask) await room!.emit(topic, { ask: more.ask }).catch(() => {})
      say('trouble')
    }
  }

  return {
    send: (photo: Photo) => send('photo', photo),
    /** From now on, this phone follows the page and tells the computer about it. `onLook` hears where the page is. */
    async follow(camera: Camera, onLook: Sees['onLook']): Promise<Eye> {
      let page: { canvas: HTMLCanvasElement; sheet: number; view: number } | null = null
      /** Pieces that still have to be sent: how often, and not before when. */
      const pieces = new Map<number, { times: number; after: number }>()
      const [tiny, piece] = [document.createElement('canvas'), Object.assign(document.createElement('canvas'), { width: PIECE, height: PIECE })]
      /** When it last said what it sees, what that was, and since when. */
      let [told, last, since] = [0, '', 0]

      function keepUp({ pixels, width, height, sheet, view, changed }: Scan) {
        if (!page || changed === null) { page = { canvas: Object.assign(document.createElement('canvas'), { width, height }), sheet, view }; pieces.clear() }
        page.canvas.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
        if (changed === null) return void sendPage()
        const [squares, across] = [Math.ceil(width / SIDE), Math.ceil(width / PIECE)]
        for (const s of changed) pieces.set((Math.floor(s / squares) >> 1) * across + ((s % squares) >> 1), { times: TIMES, after: 0 })
      }
      const sendPage = async (ask?: string) => { if (page) await send('page', asPhoto(page.canvas), { ask, sheet: page.sheet, view: page.view }); else await room.emit('page', { ask }).catch(() => {}) }

      const eye = watchCamera(camera, (look) => {
        onLook(look)
        if (look.page) keepUp(look.page)
        const time = Date.now(), state = `${look.sure} ${look.found} ${look.trouble}`
        if (state !== last) [last, since] = [state, time]
        // Somebody who looks at their computer to place the phone needs to see every move. After that, once a second is enough.
        const placed = look.found && look.sure && !look.trouble && time - since > SETTLED
        if (!eye.view || time - told < (placed ? FOLLOWING : AIMING)) return
        told = time
        paintView(tiny, eye.view, null, 'looking', 200)
        const { found, sure, trouble } = look, corners = look.corners?.map(({ x, y }) => ({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 })) ?? null
        room.emit('look', { corners, found, sure, trouble, picture: small(tiny, 0.6) }).catch(() => {})
      }, false)

      setInterval(() => {
        const time = Date.now(), next = [...pieces].find(([, { after }]) => after <= time)
        if (!page || !next) return
        const [at, { times }] = next, across = Math.ceil(page.canvas.width / PIECE), ctx = piece.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, PIECE, PIECE)
        ctx.drawImage(page.canvas, -(at % across) * PIECE, -Math.floor(at / across) * PIECE)
        if (times > 1) pieces.set(at, { times: times - 1, after: time + AGAIN }); else pieces.delete(at)
        room.emit('piece', { view: page.view, at, picture: small(piece, 0.85) }).catch(() => { pieces.set(at, { times, after: time + AGAIN }) })
      }, PIECE_EVERY)

      room.on('order', async (message) => {
        const { to, order, ask } = read(message.data)
        if (!message.isMe || message.sameTab || !order || to !== room.peers().find((peer) => peer.sameTab)?.peer) return
        if (order.do !== 'send') return eye.tell(order)
        await eye.rest()
        await sendPage(ask)
      })
      await room.presence({ camera: 'on' })
      say('ready')
      return eye
    },
  }
}
