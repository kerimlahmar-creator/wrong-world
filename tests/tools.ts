import { createWriter } from '../src/board/writing.ts'

/** Every letter is half as wide as it is tall, which is close enough to test with. */
export const writer = createWriter((text, size) => [...text].length * size * 0.5)
/** All the words in a piece, in the order they'd be written. */
export const wordsIn = (piece: { parts: { kind: string }[] }) => piece.parts.flatMap((p) => (p.kind === 'words' ? [(p as unknown as { text: string }).text] : []))
export const strokesIn = (piece: { parts: { kind: string }[] }) => piece.parts.filter((p) => p.kind === 'stroke').length
