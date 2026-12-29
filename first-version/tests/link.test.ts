import { describe, expect, it } from 'vitest'
import { createRooms, wifiAddress } from '../server/phone-link.ts'
import { apply, makesAPage, warp, type Corners } from '../src/link/warp.ts'

describe('phone rooms', () => {
  it('hands over the newest photo and skips the ones in between', async () => {
    const rooms = createRooms()
    const room = rooms.get(rooms.open())!
    rooms.put(room, Buffer.from('one'))
    rooms.put(room, Buffer.from('two'))
    expect(await rooms.next(room, 0)).toEqual({ photo: Buffer.from('two'), count: 2 })
  })

  it('waits for a new photo, and gives up after a while', async () => {
    const rooms = createRooms()
    const room = rooms.get(rooms.open())!
    const waiting = rooms.next(room, 0, 1000)
    rooms.put(room, Buffer.from('new'))
    expect((await waiting)?.count).toBe(1)
    expect(await rooms.next(room, 1, 5)).toBeNull()
  })

  it('ends a link that nobody looks at, so a camera isn’t left on', () => {
    let time = 0
    const rooms = createRooms(() => time)
    const code = rooms.open()
    time = 29_000
    expect(rooms.get(code)).toBeDefined()
    time = 31_000
    expect(rooms.get(code)).toBeUndefined()
  })

  it('makes codes nobody can guess, and keeps only a few links', () => {
    const rooms = createRooms()
    const codes = Array.from({ length: 10 }, () => rooms.open())
    expect(new Set(codes).size).toBe(10)
    expect(codes[0]).toMatch(/^[\w-]{22}$/)
    expect(codes.filter((code) => rooms.get(code))).toHaveLength(6)
  })
})

describe('finding this computer on the Wi-Fi', () => {
  const at = (address: string, internal = false) => [{ address, internal, family: 'IPv4' as const, netmask: '', mac: '', cidr: null }]
  it('picks the Wi-Fi and ignores VPNs and containers', () => {
    expect(wifiAddress({ lo0: at('127.0.0.1', true), utun3: at('10.8.0.2'), bridge100: at('192.168.64.1'), en0: at('192.168.1.20') })).toBe('192.168.1.20')
    expect(wifiAddress({ en5: at('10.0.0.4') })).toBe('10.0.0.4')
    expect(wifiAddress({ lo0: at('127.0.0.1', true), en0: at('169.254.3.3') })).toBeNull()
  })
})

describe('straightening a page', () => {
  const slanted: Corners = [{ x: 30, y: 12 }, { x: 80, y: 10 }, { x: 95, y: 90 }, { x: 5, y: 92 }]
  const flat: Corners = [{ x: 0, y: 0 }, { x: 85, y: 0 }, { x: 85, y: 110 }, { x: 0, y: 110 }]

  it('moves every corner to where it belongs', () => {
    const matrix = warp(slanted, flat)
    slanted.forEach((corner, i) => {
      const moved = apply(matrix, corner)
      expect(moved.x).toBeCloseTo(flat[i]!.x, 6)
      expect(moved.y).toBeCloseTo(flat[i]!.y, 6)
    })
  })

  it('keeps straight lines straight', () => {
    const matrix = warp(slanted, flat)
    const [a, b] = [slanted[0], slanted[2]].map((p) => apply(matrix, p!))
    const middle = apply(matrix, { x: 62.5, y: 51 })
    expect((b!.x - a!.x) * (middle.y - a!.y) - (b!.y - a!.y) * (middle.x - a!.x)).toBeCloseTo(0, 4)
  })

  it('refuses corners that cross over', () => {
    expect(makesAPage(slanted)).toBe(true)
    expect(makesAPage([slanted[1], slanted[0], slanted[2], slanted[3]])).toBe(false)
  })
})
