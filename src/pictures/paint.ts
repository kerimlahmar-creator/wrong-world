/** Paints a drawing in one go, for a picture that leaves the page. On the board, the marker does this (pen.ts). */
import { write, type Drawing, type Mark } from '../board/drawing.ts'
import { INKS, type Ink } from '../board/ink.ts'
import { distances, move, type Point } from '../board/path.ts'
import { THICK } from '../board/pen.ts'
import type { Mover } from '../board/sketch.ts'
import type { Writer } from '../board/writing.ts'

/** A few lines of handwriting. */
export function words(writer: Writer, text: string, size: number, color: Ink, width: number): Drawing {
  const piece = writer.paragraph(text, size, width)
  return { width: piece.width, height: piece.up + piece.down, marks: write(piece, 0, piece.up, size, color), moving: [], seconds: 0 }
}

/** When something has gone half its way. That's later than half the time for a block that starts slowly. */
export function halfway(at: Mover, seconds: number, from: Point): number {
  const STEPS = 40
  const along = distances(Array.from({ length: STEPS + 1 }, (_, i) => move(at((seconds * i) / STEPS), from)))
  return (seconds * along.findIndex((way) => way >= along.at(-1)! / 2)) / STEPS
}

function paintMark(ctx: CanvasRenderingContext2D, mark: Mark, strength: number, font: string) {
  ctx.globalAlpha = strength
  ctx.fillStyle = ctx.strokeStyle = INKS[mark.color]
  if (mark.kind === 'words') {
    const place = [mark.text, mark.x, mark.y] as const
    ctx.font = `${mark.size}px ${font}`
    if (mark.halo) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeText(...place); ctx.strokeStyle = INKS[mark.color] }
    ctx.lineWidth = mark.size * THICK
    ctx.strokeText(...place)
    return ctx.fillText(...place)
  }
  ctx.beginPath()
  for (const { x, y } of mark.line) ctx.lineTo(x, y)
  if (mark.kind === 'stroke') { ctx.lineWidth = mark.width; return ctx.stroke() }
  if (!mark.solid && mark.color !== 'highlighter') ctx.globalAlpha *= 0.17
  ctx.fill()
}

/** (x, y) is where its top left corner goes. */
export function paint(ctx: CanvasRenderingContext2D, { marks, moving, seconds }: Pick<Drawing, 'marks' | 'moving' | 'seconds'>, x: number, y: number, font: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.lineCap = ctx.lineJoin = 'round'
  const done = new Set<number>()
  for (const mark of marks) {
    if (mark.mover === null) { paintMark(ctx, mark, 1, font); continue }
    if (done.has(mark.mover)) continue
    done.add(mark.mover)
    const { at, inside } = moving[mark.mover]!
    // What moves is there three times, like in a photo with a flashing light: where it starts, halfway, and where it ends up.
    const middle = halfway(at, seconds, mark.kind === 'words' ? mark : mark.line[0]!)
    for (const [time, strength] of [[0, 0.22], [middle, 0.45], [seconds, 1]] as const) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(inside.x, inside.y, inside.width, inside.height)
      ctx.clip()
      ctx.transform(...at(time))
      // Three times the same words on top of each other can't be read.
      for (const part of marks) if (part.mover === mark.mover && (strength === 1 || part.kind !== 'words')) paintMark(ctx, part, strength, font)
      ctx.restore()
    }
  }
  ctx.restore()
}
