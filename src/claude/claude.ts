/** What a page on claude.ai can ask for. Anywhere else, `window.claude` isn't there and every answer is null. */

export type Sample = {
  (prompt: string, options: { images?: Blob[]; signal?: AbortSignal; modelTier?: 'default' | 'complex'; cache?: boolean; onText?: (part: { text: string; delta: string }) => void }): Promise<{ text: string; truncated?: boolean }>
  limits(): Promise<{ images?: boolean }>
}
type Sender = { peer: string; isMe: boolean; sameTab: boolean }
export type Room = {
  emit(topic: string, data?: unknown): Promise<void>
  on(topic: string, hear: (message: Sender & { data?: unknown }) => void): () => void
  presence(patch: Record<string, unknown>): Promise<void>
  peers(): readonly (Sender & { presence: Readonly<Record<string, unknown>> })[]
  onPeers(hear: (change: { peers: readonly (Sender & { presence: Readonly<Record<string, unknown>> })[] }) => void): () => void
}
export type Assets = { upload(file: Blob): Promise<{ id: string; url: string }>; delete(id: string): Promise<void> }
export type Tts = {
  add(lines: { text: string; id?: string; gapBeforeMs?: number }[], options?: { language?: string }): Promise<unknown>
  stop(): Promise<void>
  onState(hear: (now: { state: string; reason?: string }) => void): () => void
  onLine(hear: (now: { line: number; id?: string }) => void): () => void
}
export type Dictation = {
  start(): Promise<void>
  stop(): Promise<void>
  onPartial(hear: (guess: { text: string }) => void): () => void
  onFinal(hear: (words: { text: string }) => void): () => void
  onState(hear: (now: { state: string; reason?: string }) => void): () => void
}
export type Downloads = { save(file: { filename: string; data: Blob }): Promise<unknown> }
type Uses = { sample: Sample; room: Room; assets: Assets; tts: Tts; dictation: Dictation; downloads: Downloads }

declare global {
  interface Window {
    claude?: {
      use<K extends keyof Uses>(name: K): Promise<Uses[K] | null>
      hot?: { data?: unknown; ready?(start: (data: unknown) => void): void; snapshot?(save: () => unknown): void }
    }
  }
}

const asked = new Map<string, Promise<unknown>>()

/** Null means this page can't have it, for whatever reason. */
export function use<K extends keyof Uses>(name: K): Promise<Uses[K] | null> {
  if (!asked.has(name)) asked.set(name, Promise.resolve(window.claude?.use(name) ?? null).catch(() => null))
  return asked.get(name) as Promise<Uses[K] | null>
}
