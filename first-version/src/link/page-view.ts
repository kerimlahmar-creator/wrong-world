/** Your homework on the screen: links the phone, shows its photos, and straightens the page. */
import { renderSVG } from 'uqr'
import { cssMatrix, makesAPage, warp, type Corners } from './warp.ts'

const PAPER = 11 / 8.5
const WHOLE: Corners = [{ x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 }, { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 }]
const CORNER_NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']

const find = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!

export function setUpPageView() {
  const box = find('#page')
  const help = find('#page-help')
  const frame = find('#page-frame')
  const canvas = find<HTMLCanvasElement>('#page-photo')
  const outline = find<SVGPolygonElement>('#page-outline polygon')
  const straighten = find<HTMLButtonElement>('#straighten')
  const ctx = canvas.getContext('2d')!

  let turn = 0
  let corners: Corners = structuredClone(WHOLE)
  let mode: 'photo' | 'corners' | 'straight' = 'photo'
  /** Changes whenever the source changes, which tells the old source to stop. */
  let session = 0
  let camera: MediaStream | null = null
  let room: string | null = null

  const show = (state: 'start' | 'code' | 'live') => { box.dataset.state = state }
  const say = (text: string) => { help.textContent = text; help.hidden = !text }

  /* ---------- Where the picture comes from ---------- */

  function stop(message = '') {
    session++
    camera?.getTracks().forEach((track) => track.stop())
    camera = null
    // Ending the link also turns off the phone's camera.
    if (room) void fetch(`/link/${room}`, { method: 'DELETE', keepalive: true }).catch(() => {})
    room = null
    setBig(false)
    setMode('photo')
    turn = 0
    corners = structuredClone(WHOLE)
    show('start')
    say(message)
  }

  async function linkPhone() {
    stop()
    const mine = session
    let link: { room: string; url: string | null }
    try {
      const answer = await fetch('/link/new', { method: 'POST', headers: { 'X-Wrong-World': '1' } })
      if (!answer.ok) throw new Error()
      link = await answer.json()
      room = link.room
    } catch {
      return say('Linking a phone only works when Wrong World runs on your own computer, with npm start.')
    }
    if (!link.url) return say('This computer isn’t on Wi-Fi. Connect it to the same Wi-Fi as your phone, then try again.')

    find('#code').innerHTML = renderSVG(link.url, { border: 2, blackColor: '#2b3230', whiteColor: '#ffffff' })
    find<HTMLAnchorElement>('#code-link').textContent = link.url.split('#')[0]!.replace('/phone.html', '')
    show('code')
    await watchPhone(link.room, mine)
  }

  async function watchPhone(room: string, mine: number) {
    let count = 0
    let quiet = false
    while (session === mine) {
      let answer: Response
      try {
        answer = await fetch(`/link/${room}/photo?after=${count}`, { cache: 'no-store' })
      } catch {
        await new Promise((next) => setTimeout(next, 1000))
        continue
      }
      if (session !== mine) return
      if (answer.status === 404) return stop('That link has ended. Connect your phone again.')
      if (answer.status !== 200) {
        // Nothing new for a while: the phone is locked, or its page was closed.
        if (count > 0) { quiet = true; say('Your phone stopped sending. Unlock it and open its page again.') }
        continue
      }
      const photo = await createImageBitmap(await answer.blob())
      count = Number(answer.headers.get('X-Photo'))
      if (session !== mine) return photo.close()
      if (box.dataset.state !== 'live' || quiet) { quiet = false; show('live'); say('') }
      paint(photo, photo.width, photo.height)
      photo.close()
    }
  }

  async function useCamera() {
    stop()
    const mine = session
    try {
      camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 } } })
    } catch (error) {
      return say((error as DOMException).name === 'NotAllowedError'
        ? 'The camera is blocked. Allow it in your browser’s address bar, then try again.'
        : 'No camera found on this computer.')
    }
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: camera })
    await video.play()
    show('live')
    const next = () => {
      if (session !== mine) return
      if (video.videoWidth) paint(video, video.videoWidth, video.videoHeight)
      setTimeout(next, 80)
    }
    next()
  }

  /* ---------- Showing it ---------- */

  function paint(picture: CanvasImageSource, width: number, height: number) {
    const sideways = turn % 2 === 1
    const [w, h] = sideways ? [height, width] : [width, height]
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      layOut()
    }
    ctx.setTransform(1, 0, 0, 1, w / 2, h / 2)
    ctx.rotate((turn * Math.PI) / 2)
    ctx.drawImage(picture, -width / 2, -height / 2)
  }

  function layOut() {
    if (!canvas.width || !box.clientWidth) return
    const shape = mode === 'straight' ? PAPER : canvas.height / canvas.width
    // When it's big, the whole page should still fit on the screen.
    frame.style.maxWidth = box.classList.contains('big') ? `${(window.innerHeight - 100) / shape}px` : ''
    const width = frame.clientWidth
    const height = (width * canvas.height) / canvas.width
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    if (mode === 'straight') {
      const to: Corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: width * PAPER }, { x: 0, y: width * PAPER }]
      const from = corners.map((p) => ({ x: p.x * width, y: p.y * height })) as Corners
      canvas.style.transform = cssMatrix(warp(from, to))
      frame.style.height = `${width * PAPER}px`
    } else {
      canvas.style.transform = ''
      frame.style.height = `${height}px`
    }
    outline.setAttribute('points', corners.map((p) => `${p.x * width},${p.y * height}`).join(' '))
    handles.forEach((handle, i) => {
      handle.style.left = `${corners[i]!.x * 100}%`
      handle.style.top = `${corners[i]!.y * 100}%`
    })
  }

  function setMode(next: typeof mode) {
    mode = next
    frame.dataset.mode = mode
    straighten.textContent = { photo: 'Straighten', corners: 'Done', straight: 'Show the whole photo' }[mode]
    say(mode === 'corners' ? 'Drag the four dots onto the corners of your page.' : '')
    layOut()
  }

  const handles = CORNER_NAMES.map((name, i) => {
    const handle = document.createElement('button')
    handle.type = 'button'
    handle.className = 'corner'
    handle.setAttribute('aria-label', `${name} corner of the page. Drag it, or use the arrow keys.`)
    const move = (x: number, y: number) => {
      const next = structuredClone(corners)
      next[i] = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
      if (!makesAPage(next)) return
      corners = next
      layOut()
    }
    handle.addEventListener('pointerdown', (event) => { handle.setPointerCapture(event.pointerId); event.preventDefault(); handle.focus() })
    handle.addEventListener('pointermove', (event) => {
      if (!handle.hasPointerCapture(event.pointerId)) return
      const area = frame.getBoundingClientRect()
      move((event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height)
    })
    handle.addEventListener('keydown', (event) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!by) return
      event.preventDefault()
      move(corners[i]!.x + by[0]! * 0.01, corners[i]!.y + by[1]! * 0.01)
    })
    frame.append(handle)
    return handle
  })

  find('#link-phone').addEventListener('click', () => void linkPhone())
  find('#use-camera').addEventListener('click', () => void useCamera())
  find('#cancel-link').addEventListener('click', () => stop())
  find('#stop-page').addEventListener('click', () => stop())
  find('#turn').addEventListener('click', () => {
    turn = (turn + 1) % 4
    corners = structuredClone(WHOLE)
    if (mode === 'straight') setMode('photo')
  })
  straighten.addEventListener('click', () => setMode(({ photo: 'corners', corners: 'straight', straight: 'photo' } as const)[mode]))

  const bigger = find<HTMLButtonElement>('#bigger')
  const setBig = (big: boolean) => {
    box.classList.toggle('big', big)
    bigger.textContent = big ? 'Smaller' : 'Bigger'
    bigger.setAttribute('aria-pressed', String(big))
    layOut()
  }
  bigger.addEventListener('click', () => setBig(!box.classList.contains('big')))
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setBig(false) })
  new ResizeObserver(layOut).observe(box)
}
