/** Stands in for claude.ai in tests: answers with a script, and connects two open pages like a room does. */
import type { BrowserContext } from '@playwright/test'

type Fake = {
  answers?: string[]; fail?: string; pause?: number
  /** The first answer breaks off after this many letters. */
  breaksAt?: number
  /** Milliseconds each line takes to say. Without it, there's no voice here. */
  voice?: number
  microphone?: boolean
  /** Without it, nothing can be saved here. */
  downloads?: boolean
}

export async function withClaude(context: BrowserContext, fake: Fake = {}) {
  const files = new Map<string, Buffer>()
  await context.exposeFunction('keepFile', (id: string, data: string) => { files.set(id, Buffer.from(data, 'base64')) })
  await context.exposeFunction('dropFile', (id: string) => { files.delete(id) })
  await context.route('**/_blob/*', (route) => {
    const body = files.get(route.request().url().split('/').at(-1)!)
    return body ? route.fulfill({ body, contentType: 'image/jpeg' }) : route.fulfill({ status: 404 })
  })
  await context.addInitScript(({ answers = [], fail, pause = 15, breaksAt, voice, microphone, downloads }: Fake) => {
    const w = window as unknown as Record<string, any>
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    w.calls = []
    w.fail = fail

    const sample = Object.assign(async (prompt: string, options: any) => {
      const pictures = await Promise.all((options.images ?? []).map((image: Blob) => createImageBitmap(image)))
      const sizes = pictures.map(({ width, height }) => [width, height])
      // How much of each picture isn't white.
      const filled = pictures.map((picture) => {
        const c = Object.assign(document.createElement('canvas'), { width: 100, height: 100 }).getContext('2d')!
        c.drawImage(picture, 0, 0, 100, 100)
        return c.getImageData(0, 0, 100, 100).data.filter((light, i) => i % 4 === 1 && light < 235).length / 10_000
      })
      w.calls.push({ prompt, image: sizes[0], images: sizes, filled, tier: options.modelTier, cache: options.cache })
      if (w.fail) { const code = w.fail; w.fail = null; throw Object.assign(new Error('no'), { code }) }
      const answer = answers[Math.min(w.calls.length, answers.length) - 1] ?? ''
      for (let i = 0; i < answer.length;) {
        await wait(pause)
        if (options.signal?.aborted) throw Object.assign(new Error('stopped'), { code: 'cancelled' })
        i = Math.min(answer.length, i + 37)
        options.onText?.({ text: answer.slice(0, i), delta: '' })
        if (breaksAt && i > breaksAt && w.calls.length === 1) throw Object.assign(new Error('gone'), { code: 'rate_limited' })
      }
      return { text: answer, truncated: false }
    }, { limits: async () => ({ images: true }) })

    const channel = new BroadcastChannel('room')
    const me = Math.random().toString(36).slice(2)
    const others = new Map<string, Record<string, unknown>>()
    let mine: Record<string, unknown> = {}
    const ears: { topic: string; hear: (m: unknown) => void }[] = []
    const watchers: ((change: unknown) => void)[] = []
    const peers = () => [{ peer: me, isMe: true, sameTab: true, presence: mine }, ...[...others].map(([peer, presence]) => ({ peer, isMe: true, sameTab: false, presence }))]
    const tell = () => watchers.forEach((hear) => hear({ peers: peers(), joined: [], left: [], updated: [] }))
    channel.onmessage = ({ data }) => {
      if (data.kind === 'hello') channel.postMessage({ kind: 'here', from: me, presence: mine })
      if (data.kind === 'bye') { others.delete(data.from); tell() }
      if (data.kind === 'hello' || data.kind === 'here') { others.set(data.from, data.presence); tell() }
      if (data.kind === 'event') ears.filter((e) => e.topic === data.topic).forEach((e) => e.hear({ data: data.data, peer: data.from, isMe: true, sameTab: false }))
    }
    addEventListener('pagehide', () => channel.postMessage({ kind: 'bye', from: me }))
    const room = {
      emit: async (topic: string, data: unknown) => { channel.postMessage({ kind: 'event', from: me, topic, data: JSON.parse(JSON.stringify(data)) }) },
      on: (topic: string, hear: (m: unknown) => void) => { const ear = { topic, hear }; ears.push(ear); return () => { ears.splice(ears.indexOf(ear), 1) } },
      presence: async (patch: Record<string, unknown>) => { mine = { ...mine, ...patch }; channel.postMessage({ kind: 'here', from: me, presence: mine }) },
      peers, onPeers: (hear: (change: unknown) => void) => { watchers.push(hear); hear({ peers: peers() }); return () => {} },
    }
    channel.postMessage({ kind: 'hello', from: me, presence: mine })

    const assets = {
      upload: async (file: Blob) => {
        const id = `photo-${Math.random().toString(36).slice(2)}`
        const data = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(',')[1]!); r.readAsDataURL(file) })
        await w.keepFile(id, data)
        return { id, url: `/_blob/${id}` }
      },
      delete: async (id: string) => { w.dropped = [...(w.dropped ?? []), id]; await w.dropFile(id) },
    }

    // The voice says one line after another. Tests see what was said in `spoken`.
    w.spoken = []
    w.tongues = [] // the language of each
    const lines: { text: string; id?: string; language?: string; done(): void; fail(error: unknown): void }[] = []
    const hears: { state: ((now: unknown) => void)[]; line: ((now: unknown) => void)[] } = { state: [], line: [] }
    let talking = false
    const quiet = (reason: string) => {
      lines.splice(0).forEach((line) => line.fail({ code: 'stopped', reason }))
      if (talking) { talking = false; hears.state.forEach((hear) => hear({ state: 'idle', reason })) }
    }
    const talk = async () => {
      if (talking) return
      talking = true
      hears.state.forEach((hear) => hear({ state: 'speaking' }))
      for (let line = lines[0]; line; line = lines[0]) {
        w.spoken.push(line.text)
        w.tongues.push(line.language)
        hears.line.forEach((hear) => hear({ line: w.spoken.length - 1, id: line!.id }))
        await wait(voice!)
        if (lines[0] !== line) return
        lines.shift()
        line.done()
      }
      talking = false
      hears.state.forEach((hear) => hear({ state: 'idle', reason: 'completed' }))
    }
    const tts = voice === undefined ? null : {
      add: (more: { text: string; id?: string }[], options: { language?: string } = {}) => {
        if (w.mute) { const code = w.mute; return Promise.reject({ code }) }
        const all = Promise.all(more.map((line) => new Promise<void>((done, fail) => { lines.push({ ...options, ...line, done, fail }) })))
        void talk()
        return all
      },
      stop: async () => quiet('stopped'),
      onState: (hear: (now: unknown) => void) => { hears.state.push(hear); return () => {} },
      onLine: (hear: (now: unknown) => void) => { hears.line.push(hear); return () => {} },
    }
    w.stopVoice = () => quiet('viewer_stopped')

    const heard: Record<string, ((now: unknown) => void)[]> = { partial: [], final: [], state: [] }
    const listen = (what: string) => (hear: (now: unknown) => void) => { heard[what]!.push(hear); return () => {} }
    const dictation = !microphone ? null : {
      start: async () => { if (w.noMic) throw { code: w.noMic }; heard.state!.forEach((hear) => hear({ state: 'listening' })) },
      stop: async () => { heard.state!.forEach((hear) => hear({ state: 'idle' })) },
      onPartial: listen('partial'), onFinal: listen('final'), onState: listen('state'),
    }
    /** What the microphone picks up: a guess first, then the real words. */
    w.speak = (guess: string, words: string) => { heard.partial!.forEach((hear) => hear({ text: guess })); heard.final!.forEach((hear) => hear({ text: words })) }

    w.saved = []
    const files = !downloads ? null : {
      save: async ({ filename, data }: { filename: string; data: Blob }) => {
        if (w.noSave) throw { code: w.noSave }
        const { width, height } = await createImageBitmap(data)
        w.saved.push({ filename, width, height })
        return { status: 'saved' }
      },
    }

    // What claude.ai keeps for a page while it reloads.
    const hot = {
      ready: (start: (kept: unknown) => void) => start(JSON.parse(sessionStorage.getItem('kept') ?? 'null')),
      snapshot: (save: () => unknown) => addEventListener('pagehide', () => sessionStorage.setItem('kept', JSON.stringify(save()))),
    }
    w.claude = { hot, use: async (name: string) => ({ sample, room, assets, tts, dictation, downloads: files } as Record<string, unknown>)[name] ?? null }
  }, fake)
  return files
}
