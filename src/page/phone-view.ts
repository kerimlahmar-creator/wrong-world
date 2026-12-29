/** What a phone shows when it's the camera: first how to set it up, and then what it sees and if it can read that. */
import { t } from '../language/language.ts'
import { createAim, levelOf, showSign } from './aim.ts'
import { startCamera } from './camera.ts'
import { paintView, type Eye } from './eye.ts'
import { findComputer, type PhoneSays } from './phone.ts'
import { openPhoto } from './photo.ts'
import type { Look } from './worker.ts'

const NOTES: Record<PhoneSays, string> = {
  ready: 'Connected to your computer.',
  taking: 'Sending your page…',
  sent: 'Your page is on your computer. Leave this open.',
  trouble: 'That photo didn’t get through. Try again.',
}
const ALONE = 'This phone can’t reach your computer. Open the link in Safari or Chrome, signed in to the same Claude account.'

/** Two soft tones, up. While somebody sets up their phone, its screen faces away from them, but they hear when it can read their page. */
function ding(audio: AudioContext) {
  for (const [i, pitch] of [660, 990].entries()) {
    const at = audio.currentTime + i * 0.14, tone = audio.createOscillator(), loud = audio.createGain()
    tone.frequency.value = pitch
    loud.gain.setValueAtTime(0.0001, at)
    loud.gain.exponentialRampToValueAtTime(0.3, at + 0.02)
    loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.5)
    tone.connect(loud).connect(audio.destination)
    tone.start(at)
    tone.stop(at + 0.5)
  }
}

export function showPhoneView() {
  const find = <T extends Element = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!
  if (find('room').hidden) return // already showing
  find('room').hidden = true
  find('phone-view').hidden = false
  const view = find('phone-view')
  const note = find('phone-note')
  const start = find<HTMLButtonElement>('phone-start')
  const snap = find<HTMLButtonElement>('phone-snap')
  const file = find<HTMLInputElement>('phone-file')
  const canvas = find<HTMLCanvasElement>('phone-photo')
  const say = (text: string) => { note.textContent = t(text) }
  const computer = findComputer((state) => say(NOTES[state]))

  start.addEventListener('click', async () => {
    start.disabled = true
    say('Starting the camera…')
    const audio = new AudioContext() // it may only make a sound because somebody just pressed a button
    try {
      const camera = await startCamera()
      // Keeps the screen on, where the browser allows it.
      const stayOn = () => void navigator.wakeLock?.request('screen').catch(() => {})
      stayOn()
      document.addEventListener('visibilitychange', () => { if (!document.hidden) stayOn() })
      say('Looking for your computer…')
      const found = await computer
      if (!found) throw new Error(ALONE)
      let corners: Look['corners'] = null
      let quiet = false
      const aim = createAim((about) => {
        const level = view.dataset.level = levelOf(about)
        showSign(find('phone-sign'), about, 'phone', true)
        if (level === 'good' && !quiet) { quiet = true; ding(audio); navigator.vibrate?.(120) }
      })
      view.dataset.level = levelOf(aim.now)
      showSign(find('phone-sign'), aim.now, 'phone', true)
      const eye: Eye = await found.follow(camera, (look) => { corners = look.corners; aim.hear(look) })
      const paint = () => { if (eye.view) paintView(canvas, eye.view, corners, aim.now, 1000); setTimeout(paint, 80) }
      paint()
      start.hidden = snap.hidden = true
    } catch (error) {
      say((error as Error).message)
      start.disabled = false
      // Some apps don't let a page use the camera, but they do let it ask for a photo.
      snap.hidden = false
    }
  })

  snap.addEventListener('click', () => file.click())
  file.addEventListener('change', async () => {
    const picked = file.files?.[0]
    file.value = ''
    if (!picked) return
    try {
      const photo = await openPhoto(picked)
      const found = await computer
      if (!found) throw new Error(ALONE)
      view.dataset.level = 'photo'
      ;[canvas.width, canvas.height] = [photo.width, photo.height]
      canvas.getContext('2d')!.drawImage(photo.canvas, 0, 0)
      await found.send(photo)
    } catch (error) { say((error as Error).message) }
  })
}
