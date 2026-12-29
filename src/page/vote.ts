/**
 * One look at a desk can be wrong: an arm lies over the page, or a white shirt looks like one for a moment. So every look
 * has a vote. It goes to the shapes that look most like a page (find.ts), or to "there's no page here at all".
 */
import type { Point } from '../board/path.ts'
import { areaOf, cut, findPages, toPage, type Picture } from './find.ts'

/** "There's no page" always has this score. Of all shapes with less, most are something else, like a white shirt. Its votes never add up to more than `MOST`, so a page that shows up later still has a chance. */
const [NOTHING, MOST] = [12, 1.5]
/** How far down a phone looks that leans on something: 0 is straight ahead, and below that it looks up a bit, because it leans back. What it would have to see from far above is mostly standing up, like a person. Every degree more costs points. */
const [LOW, HIGH, DEGREE] = [-28, 48, 0.15]
/** A page with at least `GOOD` points wins when it leads by this much. Each look has one vote, and can split it. When there's been one for `LATE` milliseconds, any lead is enough. If that was wrong, it doesn't last (follow.ts). */
const [LEAD, LATE] = [0.85, 2000]
export const GOOD = 16
/** With fewer points, it also has to stay in the same place for `STILL` milliseconds, to within `PLACE` of the picture's longer side. Paper lies still, and a person never does. */
const [STILL, PLACE] = [2500, 0.008]
/** For so many milliseconds, a shape that wasn't the page can't be picked again. */
const AGAINST = 3500
/** With each look, the votes from before count this much. A picture from a moment ago can have an arm in it that's gone now. */
const FADE = 0.85
/** How far off corners can be that somebody put by hand, compared to the picture's longer side. */
const FINGER = 0.05

/** The corners of a page from 0 to 1, clockwise, and the part of it that the camera sees. */
export type Shape = { corners: Point[]; part: Point[] }
/** `writing` is how much of that is on it, from 0 to 1. */
export type Scored = Shape & { score: number; writing: number }

const shapeOf = (corners: Point[]): Shape => ({ corners, part: cut(corners, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]) })

/** How much two shapes cover the same part of the picture, from 0 to 1. */
function shared(a: Point[], b: Point[]): number {
  const both = areaOf(cut(a, b))
  return both / (areaOf(a) + areaOf(b) - both)
}
const alike = (a: Shape, b: Shape) => shared(a.part, b.part) > 0.88
/** Are they the same on the desk, too? From a low camera, a tenth of the page can be just a few pixels at its far end. */
function same(a: Shape, b: Shape): boolean {
  if (!alike(a, b)) return false
  const flat = toPage(a.corners)
  return shared(a.part.map(flat), b.part.map(flat)) > 0.95
}

/** How far the corners of two shapes are from each other at most, compared to the picture's longer side. */
export function apart(a: Point[], b: Point[], { width, height }: { width: number; height: number }): number {
  return Math.min(...[0, 1, 2, 3].map((turn) => Math.max(...a.map((p, i) => { const q = b[(i + turn) % 4]!; return Math.hypot((p.x - q.x) * width, (p.y - q.y) * height) })))) / Math.max(width, height)
}
/** Somebody put the corners here by hand, so they're a bit off. Which shape did they mean? */
export function meant(corners: Point[], picture: Picture): Point[] | null {
  const near = findPages(picture).map((t) => ({ score: t.score, corners: t.corners.map((p) => ({ x: p.x / picture.width, y: p.y / picture.height })) }))
    .map((t) => ({ ...t, off: apart(t.corners, corners, picture) })).filter(({ score, off }) => off < FINGER && score > NOTHING / 2)
  return near.sort((a, b) => b.score - 60 * b.off - a.score + 60 * a.off)[0]?.corners ?? null
}

export function createVote() {
  let groups: (Scored & { votes: number; still: number })[] = []
  let nothing = 0
  /** Since when is there a good one? */
  let since: number | null = null
  let last: number | null = null
  let wrong: (Shape & { until: number; times: number })[] = []

  /** What could be the page? The best one comes first, and nothing that's known to be something else. */
  function look(picture: Picture, time: number): Scored[] {
    const not = wrong.filter((w) => w.until > time), { width, height } = picture
    return findPages(picture).map(({ corners, score, high, clues }) => ({ corners, score: score - DEGREE * Math.max(0, high - HIGH, LOW - high), writing: clues.at(-1)! })).sort((a, b) => b.score - a.score).slice(0, 40)
      .map(({ corners, ...rest }) => ({ ...shapeOf(corners.map((p) => ({ x: p.x / width, y: p.y / height }))), ...rest }))
      .filter((shape) => !not.some((w) => same(w, shape)))
  }

  return {
    /** One more look. Says which corners lead now, their best score, and if they won. `now` are the best four shapes in this picture. */
    add(picture: Picture, time: number) {
      const tries = look(picture, time), best = tries[0]?.score ?? 0
      const now = tries.slice(0, 15).filter((t, i) => !tries.slice(0, i).some((o) => same(o, t))).slice(0, 4)
      // The better the score, the more of this vote it gets.
      const all = tries.reduce((sum, t) => sum + Math.exp(t.score - best), Math.exp(NOTHING - best))
      nothing = Math.min(MOST, nothing * FADE + Math.exp(NOTHING - best) / all)
      for (const group of groups) group.votes *= FADE
      for (const shape of tries) {
        const votes = Math.exp(shape.score - best) / all
        if (votes < 0.02) continue
        const group = groups.find((g) => alike(g, shape))
        if (!group) groups.push({ ...shape, votes, still: 0 })
        else Object.assign(group, shape.score > group.score ? shape : {}, { votes: group.votes + votes })
      }
      groups = groups.sort((a, b) => b.votes - a.votes).slice(0, 40)
      const first = groups.find((g) => g.score > NOTHING)
      if (!first) return { corners: null, score: 0, writing: 0, won: false, now }
      // Nearly the same shape isn't another opinion.
      const other = groups.find((g) => shared(g.part, first.part) < 0.75), lead = first.votes - Math.max(nothing, other?.votes ?? 0)
      if (best > GOOD) since ??= time
      // One look where it's somewhere else costs as much as two where it's not.
      const there = tries.find((t) => alike(t, first)), isStill = there && apart(there.corners, first.corners, picture) < PLACE
      first.still = Math.max(0, first.still + (isStill ? 1 : -2) * Math.min(500, time - (last ?? time)))
      last = time
      return { corners: first.corners, score: first.score, writing: first.writing, won: (lead > LEAD && (first.score > GOOD || first.still > STILL)) || (lead > 0 && since !== null && time - since > LATE), now }
    },
    /** How good does the page look that we already have, and what looks better than that? */
    compare(picture: Picture, corners: Point[], time: number) {
      const tries = look(picture, time), mine = shapeOf(corners), at = tries.findIndex((t) => same(mine, t))
      return { score: tries[at]?.score ?? 0, writing: tries[at]?.writing ?? 0, better: at === 0 ? null : tries[0] ?? null }
    },
    /** This shape wasn't it, so others get a chance for a while. False when that happened to it before: then it probably is the page, and it just looks odd. */
    against(corners: Point[], time: number): boolean {
      const shape = shapeOf(corners), known = wrong.find((w) => same(w, shape))
      if (known && known.times > 1) return false
      if (known) { known.times++; known.until = time + AGAINST } else wrong.push({ ...shape, until: time + AGAINST, times: 1 })
      return true
    },
    /** Starts a new vote. */
    forget() { groups = []; nothing = 0; since = last = null },
    /** The same, and what was wrong before may be right now. */
    start() { this.forget(); wrong = [] },
  }
}
