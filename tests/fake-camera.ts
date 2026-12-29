/** A camera that sees whatever the test puts in front of it: a desk, a page, more writing, or a hand. */
import type { Page } from '@playwright/test'

export type Scene = {
  /** Address of a picture of a whole desk, as a phone sees it that leans on something next to the page. */
  desk?: string
  /** The phone stands too close to the desk in that picture, so a part of the page is missing. */
  close?: boolean
  /** Address of a photo of a page, lying on the desk. */
  page?: string
  /** One more line, written under the others. */
  more?: string
  hand?: boolean
  /** How big the page is in the picture. 1 is as tall as fits. */
  size?: number
  /** Where the page starts in the picture, which is 1280 wide. */
  left?: number
  /** 1 is a bright room, and 0 is a dark one. */
  light?: number
}

/** What the test can do to the camera while the page is open. */
type Controls = {
  look(scene: Scene): Promise<void>
  /** The names of the cameras that went on, one after the other, and how many of them are still on. */
  opened: string[]
  on(): number
  /** Another camera shows up. */
  plug(name: string): void
  /** The camera that's on is gone. */
  unplug(): void
  /** Like an iPhone that somebody unlocks: its picture stops, and goes on later. */
  pause(on: boolean): void
  /** The name of the error, when no camera goes on. */
  refuses?: string
}

/**
 * A computer with these cameras. It's a Mac if the test doesn't say something else.
 * Until one of them went on, a browser keeps their names a secret, and claude.ai hides all of them. That's what `hides` is for.
 */
export async function withCamera(page: Page, names = ['FaceTime HD Camera', 'iPhone Camera'], size = [1280, 960], { mac = true, hides = 'nothing' as 'nothing' | 'names' | 'all' } = {}) {
  await page.addInitScript(([names, [width, height], mac, hides]) => {
    const w = window as unknown as Controls
    Object.defineProperty(navigator, 'platform', { get: () => (mac ? 'MacIntel' : 'Win32') })
    const canvas = Object.assign(document.createElement('canvas'), { width: width!, height: height! })
    const ctx = canvas.getContext('2d')!
    let scene: Scene = {}
    let photo: ImageBitmap | null = null
    const pictures = new Map<string, Promise<ImageBitmap>>()
    const open = (url: string) => { if (!pictures.has(url)) pictures.set(url, fetch(url).then((r) => r.blob()).then((blob) => createImageBitmap(blob))); return pictures.get(url)! }
    const tracks: MediaStreamTrack[] = []
    let paused = false
    w.opened = []
    w.on = () => tracks.filter(({ readyState }) => readyState === 'live').length
    w.plug = (name) => { names.push(name); navigator.mediaDevices.dispatchEvent(new Event('devicechange')) }
    w.pause = (on) => { paused = on }
    w.look = async (next) => {
      const url = next.desk ?? next.page
      if (url) photo = await open(url)
      scene = next
    }
    let drawing: ReturnType<typeof setInterval> | undefined
    const draw = () => {
      ctx.fillStyle = '#6b4a30'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const size = scene.size ?? 1
      const [k, w, h] = [scene.close ? 1.5 : 1, canvas.width, canvas.height]
      if (photo && scene.desk) ctx.drawImage(photo, (w - w * k) / 2, (h - h * k) / 2, w * k, h * k)
      if (photo && scene.page) ctx.drawImage(photo, scene.left ?? 300, 30, 698 * size, 900 * size)
      ctx.fillStyle = '#33393c'
      ctx.font = '46px "Nanum Pen Script"'
      if (scene.more) ctx.fillText(scene.more, 420, 420)
      ctx.fillStyle = '#b98566'
      if (scene.hand) { ctx.beginPath(); ctx.ellipse(800, 700, 260, 170, -0.6, 0, 7); ctx.fill() }
      ctx.fillStyle = `rgb(0 0 0 / ${1 - (scene.light ?? 1)})`
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    const media = navigator.mediaDevices
    media.getUserMedia = async (wanted) => {
      const id = ((wanted!.video as MediaTrackConstraints).deviceId as { exact: string } | undefined)?.exact ?? '0'
      if (w.refuses || !names.length) throw new DOMException('', w.refuses ?? 'NotFoundError')
      w.opened.push(names[Number(id)]!)
      drawing ||= setInterval(draw, 40) // a computer without a camera has nothing to do
      const stream = canvas.captureStream(25)
      const [track] = stream.getVideoTracks()
      tracks.push(track!)
      track!.getSettings = () => ({ deviceId: id })
      Object.defineProperty(track, 'muted', { get: () => paused })
      w.unplug = () => { track!.stop(); track!.dispatchEvent(new Event('ended')) }
      return stream
    }
    media.enumerateDevices = async () => {
      const hidden = w.opened.length ? 'nothing' : hides
      return hidden === 'all' ? [] : names.map((label, i) => ({ kind: 'videoinput', deviceId: String(i), groupId: '', label: hidden === 'names' ? '' : label, toJSON() {} }))
    }
  }, [names, size, mac, hides] as const)
}
