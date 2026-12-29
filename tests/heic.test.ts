/** Reading iPhone photos. The one here is a page of homework that's saved lying on its side, the way a phone does it. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readHeic } from '../src/page/heic.ts'

const file = () => new Uint8Array(readFileSync('tests/photos/page.heic')).buffer

describe('an iPhone photo', () => {
  it('is made of squares, and says which way is up', () => {
    const photo = readHeic(file())
    expect(photo).toMatchObject({ width: 1160, height: 900, columns: 3, tile: { width: 512, height: 512 }, codec: 'hvc1.3.E.L90.B0', turns: [{ turn: 3 }] })
    expect(photo.tiles).toHaveLength(6)
    // A square is whole when its pieces, which begin with how long they are, end right where it ends.
    for (const tile of photo.tiles) {
      const view = new DataView(tile.buffer)
      let at = 0
      while (at < tile.length) at += 4 + view.getUint32(at)
      expect(at).toBe(tile.length)
    }
  })

  it('is nothing else', () => {
    for (const other of [new ArrayBuffer(0), new Uint8Array(readFileSync('tests/photos/page.jpg')).buffer, file().slice(0, 500)]) expect(() => readHeic(other)).toThrow()
  })
})
