/** Runs on the phone: looks at the page with the back camera and sends photos of it to the computer. */
import '@fontsource-variable/commissioner/wght.css'
import './phone.css'

const GAP = 110 // ms between photos, so about eight a second
const LONG_SIDE = 1920 // sharp enough to read small handwriting

const video = document.querySelector('video')!
const start = document.querySelector<HTMLButtonElement>('#start')!
const stop = document.querySelector<HTMLButtonElement>('#stop')!
const status = document.querySelector<HTMLElement>('#status')!
const room = location.hash.slice(1)

let stream: MediaStream | null = null
let awake: WakeLockSentinel | null = null

function say(text: string, live = false) {
  status.textContent = text
  document.body.classList.toggle('live', live)
}

async function begin() {
  start.disabled = true
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    })
  } catch (error) {
    start.disabled = false
    return say((error as DOMException).name === 'NotAllowedError'
      ? 'The camera is blocked. Reload this page and tap Allow when it asks.'
      : 'This phone’s camera didn’t start. Close other apps that use it, then try again.')
  }
  video.srcObject = stream
  await video.play()
  void stayAwake()
  document.body.classList.add('on')
  void send(stream)
}

function end(message = 'Stopped. Your computer can’t see your page anymore.') {
  stream?.getTracks().forEach((track) => track.stop())
  stream = null
  video.srcObject = null
  void awake?.release()
  document.body.classList.remove('on')
  start.disabled = false
  say(message)
}

/** One photo at a time: the next one waits until the last one has arrived. */
async function send(from: MediaStream) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  let missed = 0
  while (stream === from) {
    const began = performance.now()
    if (!document.hidden && video.videoWidth) {
      const shrink = Math.min(1, LONG_SIDE / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * shrink)
      canvas.height = Math.round(video.videoHeight * shrink)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const photo = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
      try {
        const answer = await fetch(`/link/${room}/photo`, { method: 'POST', body: photo })
        if (stream !== from) return
        if (answer.status === 404) return end('This link has ended. Scan the new code on your computer.')
        missed = 0
        say('Your computer can see your page. Prop the phone up and start working.', true)
      } catch {
        if (++missed > 3) say('Can’t reach your computer. Is it still on, and on the same Wi-Fi?')
      }
    }
    await new Promise((next) => setTimeout(next, Math.max(20, GAP - (performance.now() - began))))
  }
}

/** Without this the screen turns off after a minute, and the camera with it. */
async function stayAwake() {
  try { awake = await navigator.wakeLock.request('screen') } catch { /* older phones can't, so the screen may dim */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && stream) void stayAwake() })

start.addEventListener('click', () => void begin())
stop.addEventListener('click', () => end())
if (!room) {
  start.hidden = true
  say('Scan the code on your computer to open this page.')
}
