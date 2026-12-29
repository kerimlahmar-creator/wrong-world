/**
 * Lets a phone send pictures of a page to this computer, without the internet.
 *
 * The phone opens a page from this computer over the home Wi-Fi and posts photos to it, several a second.
 * Phones only allow the camera on https pages, so this starts a second, https door just for the phone.
 * Only the newest photo is kept, in memory. Nothing is written to disk and nothing leaves the network.
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createServer } from 'node:https'
import { networkInterfaces } from 'node:os'
import { getCertificate } from '@vitejs/plugin-basic-ssl'
import type { Connect, Plugin } from 'vite'

const BIGGEST_PHOTO = 6 * 1024 * 1024
const MOST_ROOMS = 6
const WAIT = 4_000 // how long the computer waits for a new photo before asking again
const UNWATCHED = 30_000 // after this long with nobody looking, the link ends and the phone turns its camera off

/** All the phone may open: its own page, the files that page needs, and the photo drop-off. */
const FOR_PHONES = /^\/(phone\.html|link\/|assets\/|src\/|node_modules\/|@vite\/|@id\/|favicon\.svg)/

type Room = { photo: Buffer | null; count: number; waiting: Set<() => void>; lastLook: number }

export function createRooms(now = Date.now) {
  const rooms = new Map<string, Room>()

  return {
    open(): string {
      if (rooms.size >= MOST_ROOMS) rooms.delete(rooms.keys().next().value!)
      const code = randomBytes(16).toString('base64url')
      rooms.set(code, { photo: null, count: 0, waiting: new Set(), lastLook: now() })
      return code
    },
    get(code: string): Room | undefined {
      const room = rooms.get(code)
      if (room && room.waiting.size === 0 && now() - room.lastLook > UNWATCHED) rooms.delete(code)
      return rooms.get(code)
    },
    close: (code: string) => void rooms.delete(code),
    put(room: Room, photo: Buffer) {
      room.photo = photo
      room.count++
      for (const wake of room.waiting) wake()
    },
    /** Waits until there's a photo newer than number `after`. */
    async next(room: Room, after: number, wait = WAIT): Promise<{ photo: Buffer; count: number } | null> {
      if (room.count <= after) {
        await new Promise<void>((resolve) => {
          const wake = () => { clearTimeout(timer); room.waiting.delete(wake); resolve() }
          const timer = setTimeout(wake, wait)
          room.waiting.add(wake)
        })
      }
      room.lastLook = now()
      return room.photo && room.count > after ? { photo: room.photo, count: room.count } : null
    },
  }
}

export function phoneLink(): Plugin {
  const rooms = createRooms()

  async function start(app: Connect.Server, http: Pick<Server, 'once'> | null, cacheDir: string) {
    const pem = await getCertificate(cacheDir, 'wrong-world')
    let port = 0

    // The computer's side: only pages on this computer can start a link or see photos.
    app.use('/link', (req, res) => void answer(req, res, 'computer').catch(() => finish(res, 500)))

    const door = createServer({ key: pem, cert: pem }, (req, res) => {
      const path = req.url ?? '/'
      if (!FOR_PHONES.test(path)) return finish(res, 404)
      if (path.startsWith('/link/')) {
        req.url = path.slice('/link'.length)
        return void answer(req, res, 'phone').catch(() => finish(res, 500))
      }
      app(req, res)
    })
    const listening = () => { port = (door.address() as { port: number }).port }
    door.once('error', () => door.listen(0, listening)) // 5174 is taken, so any free port will do
    door.listen(5174, listening)
    http?.once('close', () => door.close())

    async function answer(req: IncomingMessage, res: ServerResponse, from: 'phone' | 'computer') {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const [, code = '', what = ''] = url.pathname.split('/')

      if (from === 'computer' && req.method === 'POST' && code === 'new') {
        // Another website can't send this header here, so it can't open links on your behalf.
        if (!req.headers['x-wrong-world'] || !isThisComputer(req)) return finish(res, 403)
        const address = wifiAddress()
        const opened = rooms.open()
        return sendJson(res, { room: opened, url: address && `https://${address}:${port}/phone.html#${opened}` })
      }

      if (from === 'computer' && req.method === 'DELETE' && isThisComputer(req)) {
        rooms.close(code)
        return finish(res, 204)
      }
      const room = rooms.get(code)
      if (!room || what !== 'photo') return finish(res, 404)

      if (req.method === 'POST') {
        const photo = await readBody(req)
        if (!photo) return finish(res, 413)
        if (photo[0] !== 0xff || photo[1] !== 0xd8) return finish(res, 415) // not a JPEG
        rooms.put(room, photo)
        return finish(res, 204)
      }
      if (req.method === 'GET' && from === 'computer' && isThisComputer(req)) {
        const next = await rooms.next(room, Number(url.searchParams.get('after')) || 0)
        if (!next) return finish(res, 204)
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'X-Photo': String(next.count), 'Cache-Control': 'no-store' })
        return void res.end(next.photo)
      }
      finish(res, 405)
    }
  }

  return {
    name: 'phone-link',
    configureServer: (server) => start(server.middlewares, server.httpServer as Server | null, server.config.cacheDir),
    configurePreviewServer: (server) => start(server.middlewares, server.httpServer as Server, server.config.cacheDir),
  }
}

const finish = (res: ServerResponse, status: number) => void res.writeHead(status, { 'Cache-Control': 'no-store' }).end()

function sendJson(res: ServerResponse, body: unknown) {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

const isThisComputer = (req: IncomingMessage) => /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? '')

async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const pieces: Buffer[] = []
  let size = 0
  for await (const piece of req as AsyncIterable<Buffer>) {
    size += piece.length
    if (size > BIGGEST_PHOTO) return null
    pieces.push(piece)
  }
  return Buffer.concat(pieces)
}

/** This computer's address on the home network. Virtual networks (VPNs, containers) don't reach a phone. */
export function wifiAddress(all = networkInterfaces()): string | null {
  const found = Object.entries(all)
    .filter(([name]) => !/^(utun|tun|tap|ppp|bridge|vmnet|veth|docker|br-|awdl|llw|vEthernet|VirtualBox)/i.test(name))
    .flatMap(([name, addresses]) => (addresses ?? []).map((x) => ({ name, ...x })))
    .filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'))
  return (found.find((x) => /^(en0|wlan|wi-?fi|wlp)/i.test(x.name)) ?? found[0])?.address ?? null
}
