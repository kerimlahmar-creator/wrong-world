import type { Lens } from './straighten.ts'

type Choice = { id: string; name: string }
/** Any camera this device can see. On a Mac, that includes an iPhone that's close by. */
export type Camera = { video: HTMLVideoElement; choices: Choice[]; id: string; lens: Lens; /** No picture yet, or not anymore. */ readonly paused: boolean; stop(): void }

/** An iPhone can be the camera of a Mac, and some Android phones can be the camera of any computer. Nobody has to sign in on the phone for that. */
export const isIphone = (name: string) => /iphone|ipad/i.test(name) && !/desk view/i.test(name)
export const isPhone = (name: string) => isIphone(name) || /android/i.test(name)
/** An iPad says that it's a Mac, but a Mac has no touch screen. */
export const onMac = /^Mac/.test(navigator.platform) && !navigator.maxTouchPoints

const KEY = 'wrong-world-camera'
const remember = (id?: string) => { try { if (id) localStorage.setItem(KEY, id); return localStorage.getItem(KEY) ?? undefined } catch { return undefined } }

/** The lens that sees the most. A phone that leans on something right next to a page is too close for the other ones. Its name is in the phone's language. */
const WIDE = /ultra|超广角|超廣角|siêu rộng/i
const FRONT = /front|前|trước/i
/** A camera that's made of two or three lenses. Nobody knows which one of them it's using right now. */
const SEVERAL = /dual|dupla|doble|tripl|kép|\bba\b|双|雙|三/i

/** Small letters at the far end of the page need every pixel there is, so this asks for the sharpest picture. */
function open(id?: string) {
  const size = { width: { ideal: 3840 }, height: { ideal: 2160 } }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { deviceId: { exact: id }, ...size } : { facingMode: { ideal: 'environment' }, ...size } })
}
const idOf = (stream: MediaStream) => stream.getVideoTracks()[0]?.getSettings().deviceId ?? ''
const close = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop())

/** What to tell the student when a camera doesn't start. */
function explain(error: unknown): never {
  const { name } = error as DOMException
  throw new Error(name === 'NotAllowedError' ? 'No camera yet. If you just clicked Allow, press the button once more. If that doesn’t help, open this page in Chrome or Safari, or choose a photo.'
    : name === 'NotReadableError' ? 'Another app is using that camera. Close it, then try again.'
    : name === 'AbortError' ? 'That camera isn’t sending a picture. If it’s your iPhone, lock it, then try again.'
    : 'I can’t find a camera. Choose a photo instead.')
}

/** Every camera. Browsers only tell their names after one of them has been allowed. */
const list = async (): Promise<Choice[]> => (await navigator.mediaDevices.enumerateDevices().catch(() => []))
  .filter(({ kind }) => kind === 'videoinput').map(({ deviceId, label }) => ({ id: deviceId, name: label }))

/** Finds a phone among the cameras of this computer. With `ask`, any camera goes on for a moment when their names aren't known yet. Before the student allowed that, the list can also be empty. */
export async function findPhoneCamera(ask: boolean): Promise<string | null> {
  if (!navigator.mediaDevices) return null
  let cameras = await list()
  if (ask && !cameras.some(({ name }) => name)) {
    const stream = await open().catch((error) => (error.name === 'NotFoundError' ? null : explain(error)))
    cameras = await list()
    if (stream) close(stream)
  }
  return cameras.find(({ name }) => isPhone(name))?.id ?? null
}

/** An iPhone that isn't locked may take long until it sends a picture, so nobody waits more than this many milliseconds for the first one. */
const FIRST = 1500

/** `onEnd` hears when the camera is gone for good. */
export async function startCamera(wanted?: string, onEnd: () => void = () => {}): Promise<Camera> {
  if (!navigator.mediaDevices) explain(new DOMException('', 'NotAllowedError'))
  let stream = await open(wanted ?? remember()).catch((error) => { if (wanted || error.name === 'NotAllowedError') throw error; return open() }).catch(explain)
  const choices = (await list()).map(({ id, name }, i) => ({ id, name: name || `Camera ${i + 1}` }))
  if (wanted) remember(wanted)
  else if (idOf(stream) !== remember()) stream = await better(stream, choices)

  const video = Object.assign(document.createElement('video'), { className: 'feed', muted: true, playsInline: true })
  document.body.append(video) // an iPhone stops the picture of a video that isn't on the page
  const id = idOf(stream), name = choices.find((choice) => choice.id === id)?.name ?? ''
  let [gone, busy, stopped] = [false, false, false]
  function use(next: MediaStream) {
    video.srcObject = stream = next
    // Somebody who picks up their iPhone to answer a message puts it back later. Until then, it may not be one of the Mac's cameras.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (onMac && isIphone(name)) gone = true; else onEnd() })
    return video.play().catch(() => {})
  }
  async function comeBack() {
    if (!gone || busy || stopped) return
    busy = true
    const same = (await list()).find((camera) => camera.name === name), next = same ? await open(same.id).catch(() => null) : null
    busy = false
    if (next && !stopped) { gone = false; void use(next) }
    else if (next) close(next)
    else if (same) setTimeout(comeBack, 2000) // it's there, but not ready yet
  }
  navigator.mediaDevices.addEventListener('devicechange', comeBack)
  await Promise.race([use(stream), new Promise((done) => setTimeout(done, FIRST))])
  return {
    video, choices, id, lens: lensOf(stream),
    get paused() { return gone || !video.videoWidth || stream.getVideoTracks()[0]?.muted === true },
    stop() { stopped = true; navigator.mediaDevices.removeEventListener('devicechange', comeBack); close(stream); video.remove() },
  }
}

function lensOf(stream: MediaStream): Lens {
  const [track] = stream.getVideoTracks(), { facingMode, zoom } = (track?.getSettings() ?? {}) as MediaTrackSettings & { zoom?: number }
  // Only phones and tablets say which way a camera looks.
  if (!track || facingMode !== 'environment' || SEVERAL.test(track.label)) return null
  return WIDE.test(track.label) || (zoom && zoom < 1) ? 'wide' : 'main'
}

/** On a computer, a phone is the best camera. On a phone, it's the lens that sees the most. */
async function better(stream: MediaStream, choices: Choice[]): Promise<MediaStream> {
  const [track] = stream.getVideoTracks(), first = idOf(stream)
  const best = choices.find(({ name }) => isPhone(name)) ?? choices.find(({ name }) => WIDE.test(name) && !FRONT.test(name))
  if (best && best.id !== first) {
    close(stream) // a phone can only use one lens at a time
    return open(best.id).catch(() => open(first))
  }
  // Android phones have one camera with a zoom, and below 1 it's the wide lens.
  const { zoom } = (track?.getCapabilities?.() ?? {}) as { zoom?: { min: number } }
  if (zoom && zoom.min < 1) await track!.applyConstraints({ advanced: [{ zoom: zoom.min } as MediaTrackConstraintSet] }).catch(() => {})
  return stream
}
