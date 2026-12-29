/**
 * Opens iPhone photos (HEIC) in browsers that don't know them, such as Chrome.
 * A HEIC file is a photo cut into squares, and each square is saved like one frame of a video. So the browser's own video decoder can
 * open the squares, and this file finds them, puts them next to each other and turns the photo upright.
 *
 * The file is made of boxes inside of boxes. Each one starts with its length and a name of four letters.
 */
type Part = { name: string; at: number; end: number }
type Item = { type: string; places: { at: number; length: number }[]; inside: boolean; looks: Part[] }

const words = (view: DataView, at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))

/** The boxes between two spots in the file. `at` is where what's inside of a box begins. */
function boxes(view: DataView, from: number, to: number): Part[] {
  const found: Part[] = []
  for (let at = from; at + 8 <= to;) {
    let [length, head] = [view.getUint32(at), 8]
    if (length === 1) { length = Number(view.getBigUint64(at + 8)); head = 16 }
    if (length === 0) length = to - at // it goes on until the end
    if (length < head || at + length > to) break
    found.push({ name: words(view, at + 4), at: at + head, end: at + length })
    at += length
  }
  return found
}

/** Reads numbers one after another. */
function reader(view: DataView, at: number) {
  return {
    get at() { return at },
    next(bytes: number): number {
      let value = 0
      for (let i = 0; i < bytes; i++) value = value * 256 + view.getUint8(at++)
      return value
    },
  }
}

export type Heic = {
  width: number; height: number
  /** How many squares are next to each other. */
  columns: number
  tile: { width: number; height: number }
  /** What the decoder needs to know before the first square. */
  codec: string; description: Uint8Array<ArrayBuffer>
  tiles: Uint8Array<ArrayBuffer>[]
  /** Quarter turns to the left, and mirrors, in this order. */
  turns: ({ turn: number } | { mirror: 'sides' | 'ends' })[]
}

/** The name of a kind of video, the way browsers want it. */
export function codecOf(description: Uint8Array): string {
  const [kind, level] = [description[1]!, description[12]!]
  // The next 32 bits count from the other side here.
  let fits = 0
  for (let i = 0; i < 32; i++) if (description[2 + (i >> 3)]! & (0x80 >> (i & 7))) fits += 2 ** i
  const limits = [...description.slice(6, 12)]
  while (limits.length && !limits.at(-1)) limits.pop()
  return ['hvc1', ['', 'A', 'B', 'C'][kind >> 6]! + (kind & 31), fits.toString(16).toUpperCase(), (kind & 32 ? 'H' : 'L') + level,
    ...limits.map((part) => part.toString(16).toUpperCase())].join('.')
}

/** Finds the photo in a HEIC file. Throws when it's something else. */
export function readHeic(file: ArrayBuffer): Heic {
  const view = new DataView(file)
  const bytes = (at: number, length: number) => new Uint8Array(file.slice(at, at + length))
  const outer = boxes(view, 0, view.byteLength)
  const meta = outer.find(({ name }) => name === 'meta')
  if (outer[0]?.name !== 'ftyp' || !meta) throw new Error('Not a HEIC')
  const inner = boxes(view, meta.at + 4, meta.end)
  const box = (name: string, among = inner) => { const it = among.find((b) => b.name === name); if (!it) throw new Error(`No ${name}`); return it }

  // What's in the file: squares, the photo they make, a small preview and more.
  const items = new Map<number, Item>()
  {
    const { at, end } = box('iinf')
    for (const entry of boxes(view, at + (view.getUint8(at) ? 8 : 6), end)) {
      const version = view.getUint8(entry.at)
      const read = reader(view, entry.at + 4)
      const id = read.next(version > 2 ? 4 : 2)
      read.next(2)
      items.set(id, { type: words(view, read.at), places: [], inside: false, looks: [] })
    }
  }
  // Where each one is.
  {
    const { at } = box('iloc')
    const version = view.getUint8(at)
    const read = reader(view, at + 4)
    const [sizes, more] = [read.next(1), read.next(1)]
    const count = read.next(version < 2 ? 2 : 4)
    for (let i = 0; i < count; i++) {
      const item = items.get(read.next(version < 2 ? 2 : 4))
      const inside = version > 0 && (read.next(2) & 15) === 1
      read.next(2)
      const base = read.next(more >> 4)
      const places = Array.from({ length: read.next(2) }, () => {
        if (version > 0) read.next(more & 15)
        const from = read.next(sizes >> 4)
        return { at: base + from, length: read.next(sizes & 15) }
      })
      if (item) Object.assign(item, { inside, places })
    }
  }
  // What they look like: how big they are, which way is up, and so on.
  {
    const kinds = box('iprp')
    const both = boxes(view, kinds.at, kinds.end)
    const looks = box('ipco', both)
    const all = boxes(view, looks.at, looks.end)
    const { at } = box('ipma', both)
    const [version, isWide] = [view.getUint8(at), view.getUint8(at + 3) & 1]
    const read = reader(view, at + 4)
    for (let i = read.next(4); i > 0; i--) {
      const item = items.get(read.next(version ? 4 : 2))
      for (let k = read.next(1); k > 0; k--) {
        const which = isWide ? read.next(2) & 0x7fff : read.next(1) & 0x7f
        const look = all[which - 1]
        if (item && look) item.looks.push(look)
      }
    }
  }
  const data = (item: Item) => {
    const start = item.inside ? box('idat').at : 0
    const pieces = item.places.map(({ at, length }) => bytes(start + at, length))
    const whole = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0))
    pieces.reduce((at, piece) => { whole.set(piece, at); return at + piece.length }, 0)
    return whole
  }
  const get = (id: number) => { const item = items.get(id); if (!item) throw new Error('A piece is missing'); return item }
  const sizeOf = (item: Item) => { const { at } = box('ispe', item.looks); return { width: view.getUint32(at + 4), height: view.getUint32(at + 8) } }

  const main = box('pitm')
  const id = view.getUint8(main.at) ? view.getUint32(main.at + 4) : view.getUint16(main.at + 4)
  const photo = get(id)
  let { width, height } = sizeOf(photo)
  let [columns, squares] = [1, [photo]]
  if (photo.type === 'grid') {
    const grid = data(photo)
    columns = grid[3]! + 1
    const read = reader(new DataView(grid.buffer), 4)
    const long = grid[1]! & 1 ? 4 : 2
    ;[width, height] = [read.next(long), read.next(long)]
    // Which squares it's made of.
    const links = box('iref')
    const isLong = view.getUint8(links.at) > 0
    const link = boxes(view, links.at + 4, links.end).find(({ name, at }) => name === 'dimg' && (isLong ? view.getUint32(at) : view.getUint16(at)) === id)
    if (!link) throw new Error('No squares')
    const list = reader(view, link.at + (isLong ? 4 : 2))
    squares = Array.from({ length: list.next(2) }, () => get(list.next(isLong ? 4 : 2)))
  }
  if (!squares[0] || squares.some(({ type }) => type !== 'hvc1')) throw new Error('Not the kind of squares an iPhone makes')
  const about = box('hvcC', squares[0].looks)
  const description = bytes(about.at, about.end - about.at)
  return {
    width, height, columns, tile: sizeOf(squares[0]), codec: codecOf(description), description, tiles: squares.map(data),
    turns: photo.looks.flatMap(({ name, at }): Heic['turns'] => {
      const value = view.getUint8(at)
      return name === 'irot' ? [{ turn: value & 3 }] : name === 'imir' ? [{ mirror: value & 1 ? 'sides' : 'ends' }] : []
    }),
  }
}

/** Opens a HEIC photo, right side up. Throws when this browser has no decoder for it. */
export async function openHeic(file: Blob): Promise<HTMLCanvasElement> {
  const { width, height, columns, tile, codec, description, tiles, turns } = readHeic(await file.arrayBuffer())
  const sheet = (w: number, h: number) => { const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }); return [canvas, canvas.getContext('2d')!] as const }
  let [canvas, ctx] = sheet(width, height)
  await new Promise<void>((done, fail) => {
    const decoder = new VideoDecoder({
      output(frame) {
        const i = frame.timestamp
        ctx.drawImage(frame, (i % columns) * tile.width, Math.floor(i / columns) * tile.height)
        frame.close()
      },
      error: fail,
    })
    decoder.configure({ codec, codedWidth: tile.width, codedHeight: tile.height, description })
    tiles.forEach((data, timestamp) => decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp, data })))
    decoder.flush().then(() => { decoder.close(); done() }, fail)
  })
  for (const step of turns) {
    const turned = 'turn' in step && step.turn % 2 === 1
    const [next, on] = sheet(turned ? canvas.height : canvas.width, turned ? canvas.width : canvas.height)
    on.translate(next.width / 2, next.height / 2)
    if ('turn' in step) on.rotate(-step.turn * Math.PI / 2)
    else on.scale(step.mirror === 'sides' ? -1 : 1, step.mirror === 'ends' ? -1 : 1)
    on.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
    canvas = next
  }
  return canvas
}
