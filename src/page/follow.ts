/**
 * Follows a page on a desk, seen by a phone that leans on something next to it. Every look goes through these steps:
 *
 * 1. Search: which shape in the picture is the page? One look can be wrong, so several looks vote (find.ts and vote.ts).
 * 2. Hold: the page slides around a little while somebody writes on it (hold.ts).
 * 3. Straighten: make it look as if the camera was right above it (straighten.ts).
 * 4. Keep: remember every part of the page that isn't under a hand (keep.ts).
 * 5. Turn: which way is up? (upright.ts)
 */
import type { Point } from '../board/path.ts'
import { onPage, type Picture } from './find.ts'
import { createHold, sharpen, type Hold } from './hold.ts'
import { createKeep, type Keep } from './keep.ts'
import { shapeOf, straighten, type Corners, type Lens } from './straighten.ts'
import { upright } from './upright.ts'
import { apart, createVote, GOOD, meant, type Scored } from './vote.ts'

/** What the camera sees right now. `read` gives its picture with this many pixels on the longer side, or fewer. */
export type Source = { width: number; height: number; lens?: Lens; read(longest: number): Picture }

/** What can be wrong. When it's `far`, most of the writing is too small to read. With `tiny`, some of it is blurry, like at the far end of the page. While it's `paused`, the camera sends no picture (eye.ts). */
export type Trouble = 'paused' | 'dark' | 'lost' | 'hands' | 'cut' | 'empty' | 'far' | 'tiny' | 'arm'

/** Milliseconds between two searches, between two looks at the page, and how long it has to lie still before that. */
const [SEARCH, LOOK, STILL] = [380, 430, 350]
/** Pixels on the longer side of the picture: to search in, and to hold on with. */
const [SMALL, MIDDLE] = [640, 960]
/** The straight page has about this many pixels, because Claude doesn't look at more. */
const PIXELS = 1_150_000
/** From this score on, it's a page for sure. Until then, look around every `COMPARE` milliseconds: is there something good that's `BETTER` by this much? Seeing something this `CLEAR` once is enough. */
const [CERTAIN, BETTER, COMPARE, CLEAR] = [22, 2.5, 1100, 20]
/**
 * When is something a page without having to ask the student? With this many points, or with a good score and this much
 * writing on it. On 80 desks without a page, a white shirt or a window got 18 points and 0.08 at most.
 */
const isSure = (score: number, writing: number) => score > 20.5 || (score > GOOD - 1 && writing > 0.2)
/** A page with more than this much that isn't paper has a hand on it, or it's not the page. After some time without a better idea, look for another one. */
const [ODD, DOUBT] = [0.1, 900]
/** After so long without the page, look for it again. After even longer, it's gone. While the student is still placing the phone, `SOON` is enough. */
const [AGAIN, GONE, SOON] = [1400, 5000, 400]
/** How well the writing fits when a page is in the right place: 0.75 and up. In a wrong place it's mostly under 0.5. */
const FITS = 0.62
/** Paper is brighter than this, out of 255. When only 2 of 100 spots in the picture are, the room is too dark. */
const PAPER = 60
/** With fewer pixels per centimeter than `SHARP`, small letters are blurry. With fewer than `TINY`, there's no use in trying. */
const [SHARP, TINY] = [10, 7]
/** While the student places the phone, all corners should be in the picture, or at most this far outside of it. A side that's closer to the picture's `RIM` than this isn't really one. Both are compared to the picture's longer side. */
const [OUTSIDE, RIM] = [0.04, 0.02]
/** Is some of the page outside of the picture? */
export function isCut(corners: Point[], width: number, height: number): boolean {
  const long = Math.max(width, height), rims = corners.map(({ x, y }) => [x, y, width - x, height - y].map((far) => far / long))
  return rims.some((a, i) => a.some((far, side) => far < -OUTSIDE || (far < RIM && rims[(i + 1) % rims.length]![side]! < RIM)))
}
/** Spots all over a page. */
const GRID = [0.15, 0.32, 0.5, 0.68, 0.85].flatMap((v) => [0.2, 0.5, 0.8].map((u) => ({ u, v })))
/** Corners that somebody put by hand don't move more than this by themselves, compared to the picture's longer side. */
const CLOSE = 0.035

function isDark({ data }: Picture): boolean {
  let bright = 0
  for (let p = 1; p < data.length; p += 64) if (data[p]! > PAPER) bright++
  return bright < (data.length / 64) * 0.02
}
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const turned = <T>(list: T[], turns: number) => list.map((_, i) => list[(i - turns + 8) % 4]!)

type Hears = {
  /** There's something new on the page, in these squares. */
  onPage(page: Keep, changed: number[]): void
  /** What's wrong right now, or null. Comes with every look. */
  onTrouble(trouble: Trouble | null): void
}

export function createFollow({ onPage: onNew, onTrouble }: Hears) {
  const vote = createVote()
  let hold: Hold | null = null
  let keep: Keep | null = null
  /** The size of the straight page, and of the picture that `hold` uses. */
  let page = { width: 0, height: 0, shape: 1 }
  let size = { width: 1, height: 1 }
  /** Somebody put the corners there by hand, so this is the page for sure. */
  let byHand = false
  /** A guess, shown while the vote isn't over. From 0 to 1, like all corners that leave this file. */
  let guess: Point[] | null = null
  let [searched, tried, looked, movedAt, unsure, oddSince] = [-1e9, -1e9, -1e9, -1e9, 0, 0]
  /** Does it look like paper? Since when is that in doubt? */
  let [proven, doubt] = [false, 0]
  /** The best score our page ever had, when that was compared with everything else, and how often something else was better. */
  let [ours, compared, worse] = [0, -1e9, 0]
  /** What the last looks said. */
  let [settled, flips, inkSeen, armSince] = [false, 0, false, 0]
  /** How much moved next to each side of the page: top, right, bottom, left. */
  let student = [0, 0, 0, 0]
  /** How much of that there was when `upright` was asked last. */
  let asked = 0
  let before: Picture | null = null
  /** The number of this sheet of paper. `view` is a new number whenever something on it isn't where it was, so also after a turn. */
  let [sheet, view, sheets] = [0, 0, 0]
  /** The sheet before this one, in case this one isn't a new page after all. With `loyal`, only that old sheet counts. */
  let older: { keep: Keep; page: typeof page; sheet: number } | null = null
  let loyal = false
  /** It's a page, and nothing that only looks a bit like one. */
  let sure = false
  /** This page could be read before. Until then, the phone isn't in its place yet, so the page may jump. */
  let used = false
  /** Nobody's hand is on the page, and there's nothing new to find out. */
  let calm = false

  /** Starts to remember a page. */
  function remember(width: number, height: number, shape: number, start?: Uint8ClampedArray) {
    page = { width, height, shape }
    keep = createKeep(width, height, start)
    view++
  }

  /** This is another sheet of paper. */
  function newSheet(width: number, height: number, shape: number) {
    if (keep && keep.ink > 3) older = { keep, page, sheet }
    remember(width, height, shape)
    sheet = ++sheets
    inkSeen = false
  }

  /** Pixels of a picture as numbers from 0 to 1. */
  const part = (corners: Point[]) => corners.map((p) => ({ x: p.x / size.width, y: p.y / size.height }))

  /** From now on, the page is here. `corners` are from 0 to 1. */
  function take(corners: Point[], source: Source, fresh: boolean) {
    const scale = Math.min(1, MIDDLE / Math.max(source.width, source.height))
    size = { width: Math.round(source.width * scale), height: Math.round(source.height * scale) }
    let here = corners.map((p) => ({ x: p.x * size.width, y: p.y * size.height })) as Corners
    if (!byHand) here = sharpen(source.read(MIDDLE), here) as Corners
    if (fresh || !keep) {
      const shape = shapeOf(here, size.width, size.height, source.lens), tall = Math.min(1568, Math.sqrt(PIXELS / shape), 1568 / shape)
      newSheet(Math.round(tall * shape), Math.round(tall), shape)
    } else keep.moved()
    hold = createHold(here, page.shape)
    unsure = armSince = 0
    movedAt = -1e9
  }

  /** Points for where the student sits: next to which side of the page? */
  function sides(): number[] {
    const c = hold!.corners, long = [0, 1, 2, 3].map((i) => far(c[i]!, c[(i + 1) % 4]!)), all = student.reduce((sum, n) => sum + n, 0)
    // From an angle, the side that's farther away looks shorter than the one across from it.
    const away = long.map((side, i) => Math.log(long[(i + 2) % 4]! / side)), most = Math.max(...away, 0.01)
    // Nobody puts a phone between themselves and their homework, so they're hardly on the side that's close to the camera. Left and right of the camera, this says nothing.
    return away.map((far, i) => Math.max(-1.4, Math.min(0.7, far * (far < 0 ? 4 : 2))) * (far / most) ** 2 + (3 * student[i]!) / (all + 3))
  }

  /** Where the picture changes outside of the page, there's a student. People are tall, so they sit next to the side that's right below them in the picture. */
  function watchStudent(now: Picture) {
    if (before && before.width === now.width && hold) {
      const k = now.width / size.width, corners = hold.corners.map((p) => ({ x: p.x * k, y: p.y * k })), all = corners.map((p) => p.x), [left, right] = [Math.min(...all), Math.max(...all)]
      for (let x = 4; x < now.width; x += 8) {
        // Next to the page, the closest side counts.
        const at = Math.max(left + 1, Math.min(right - 1, x)), tops = corners.map((a, i) => { const b = corners[(i + 1) % 4]!; return a.x > at !== b.x > at ? a.y + ((b.y - a.y) * (at - a.x)) / (b.x - a.x) : Infinity }), top = Math.min(...tops)
        for (let y = 4; y < (at === x ? top : now.height); y += 8) { const p = 4 * (y * now.width + x) + 1; if (Math.abs(now.data[p]! - before.data[p]!) >= 24) student[tops.indexOf(top)]!++ }
      }
    }
    before = now
  }

  /** How well the writing fits if the page was here. */
  const fits = (picture: Picture, corners: Point[]) => keep!.fits(straighten(picture, corners as Corners, Math.ceil(page.width / keep!.block), Math.ceil(page.height / keep!.block)))

  /** The page isn't where it was. Looks for it nearby, and knows it by its writing. */
  function recover(picture: Picture, strange = false): boolean {
    // While the student is still placing the phone, it's the phone that moves. Then the page also has another size, and only a new search finds that.
    if (!used || keep!.ink < 4) return false
    // Its edges may be under an arm, but the writing is where it was.
    const here = fits(picture, hold!.corners) ?? 0
    if (here > FITS && !strange) return true
    const places = hold!.places(picture), all = places.map((place) => fits(picture, place) ?? 0), most = Math.max(...all)
    if (most < FITS || most < here + 0.1) return false
    hold = createHold(places[all.indexOf(most)]!, page.shape)
    keep!.moved()
    movedAt = -1e9
    unsure = oddSince = 0
    return true
  }

  /** Turns the page by quarters, together with what it remembers. */
  function turn(turns: number) {
    if (!hold || !(turns % 4)) return
    const corners = turned(hold.corners, turns)
    student = turned(student, turns)
    const shape = turns % 2 ? 1 / page.shape : page.shape
    hold = createHold(corners, shape)
    const { width: W, height: H } = page, [width, height] = turns % 2 ? [H, W] : [W, H]
    const from = new Uint32Array(keep!.pixels.buffer), to = new Uint32Array(W * H), way = ((turns % 4) + 4) % 4
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[y * width + x] = way === 1 ? from[(H - 1 - x) * W + y]! : way === 2 ? from[(H - 1 - y) * W + W - 1 - x]! : from[x * W + W - 1 - y]!
    remember(width, height, shape, new Uint8ClampedArray(to.buffer))
  }

  /** The page in gray and small, to see which way its lines go. */
  function gray(scan: Uint8ClampedArray, by: number) {
    const [width, height] = [Math.floor(page.width / by), Math.floor(page.height / by)], light = new Float32Array(width * height)
    for (let y = 0; y < height * by; y++) for (let x = 0; x < width * by; x++) light[Math.floor(y / by) * width + Math.floor(x / by)]! += scan[4 * (y * page.width + x) + 1]! / (by * by)
    return { light, width, height }
  }

  function search(source: Source, time: number) {
    const { corners: found, won, score, writing, now } = vote.add(source.read(SMALL), time)
    guess = found
    if (isOurs(now, source)) return
    if (!found || !won || loyal) return onTrouble('lost')
    if (!keep || keep.ink < 4 || !used) return begin(found, source, score, writing)
    if (isBetter(score)) return replace(found, source, score, writing)
    // While somebody leans over their page, something else can look like one. It takes a while to believe that.
    if (time - unsure > GONE && score > GOOD) begin(found, source, score, writing)
  }

  /** Was our page never one for sure, and is this a lot more like one? When ours was never even good, a good one is enough. */
  const isBetter = (score: number) => !byHand && !loyal && ours <= CERTAIN && score > (ours < GOOD ? GOOD : ours + BETTER)
  /** Takes another shape. What we had was never a page, so there's no need to ask if this is a new one. */
  function replace(corners: Point[], source: Source, best: number, writing: number) {
    const number = sheet
    begin(corners, source, best, writing)
    ;[sheet, older] = [number, null]
  }

  /** Is one of these shapes our page, in another place? Its writing tells. */
  function isOurs(shapes: Scored[], source: Source): boolean {
    if (!keep || keep.ink < 4) return false
    const picture = source.read(MIDDLE), ways = shapes.flatMap((shape) => { const { corners } = shape, here = sharpen(picture, corners.map((p) => ({ x: p.x * size.width, y: p.y * size.height }))); return [0, 1, 2, 3].map((turns) => ({ ...shape, corners: turned(corners, turns), fit: fits(picture, turned(here, turns)) ?? 0 })) })
    const [best] = ways.sort((a, b) => b.fit - a.fit)
    if (!best || best.fit < FITS) return false
    vote.forget()
    // Nobody could read it before, so what's known about it isn't worth much. It's better to start over from here.
    if (used) take(best.corners, source, false)
    else replace(best.corners, source, best.score, best.writing)
    return true
  }

  /** This is the page. */
  function begin(corners: Point[], source: Source, best: number, writing: number) {
    vote.forget()
    ;[student, asked] = [[0, 0, 0, 0], 0]
    ;[settled, flips, proven, used, doubt, ours, worse, sure] = [false, 0, false, false, 0, best, 0, isSure(best, writing)]
    take(corners, source, true)
    // Start with the student on the far side.
    const where = sides()
    turn((6 - where.indexOf(Math.max(...where))) % 4)
  }

  /** While nobody can be sure that this is the page, something else may be a lot better. It was a white shirt until now, for example, and only then somebody put their page there. */
  function compare(source: Source, time: number) {
    if (byHand || loyal || ours > CERTAIN || time - compared < COMPARE) return
    compared = time
    const now = vote.compare(source.read(SMALL), part(hold!.corners), time)
    ours = Math.max(ours, now.score)
    sure ||= isSure(ours, now.writing)
    // Seeing it twice is enough, and once if it's very clear. While an arm lies on the page, there's often no good shape at all, and that says nothing.
    worse = now.better ? worse + (isBetter(now.better.score) ? (now.better.score > CLEAR ? 2 : 1) : 0) : 0
    if (worse > 1) replace(now.better!.corners, source, now.better!.score, now.better!.writing)
  }

  /** The page as seen from right above. */
  function flat(source: Source) {
    const picture = source.read(Infinity), k = picture.width / size.width
    return straighten(picture, hold!.corners.map((p) => ({ x: p.x * k, y: p.y * k })) as Corners, page.width, page.height)
  }

  /** What's wrong with how the camera sees this page? */
  function judge(source: Source, covered: number, unknown: number, time: number): Trouble | null {
    const place = onPage(hold!.corners), k = Math.max(source.width, source.height) / Math.max(size.width, size.height)
    if (!used && isCut(hold!.corners, size.width, size.height)) return 'cut'
    let inView = 0
    for (let v = 0.05; v < 1; v += 0.1) for (let u = 0.05; u < 1; u += 0.1) { const p = place(u, v); if (p.x > 0 && p.y > 0 && p.x < size.width && p.y < size.height) inView++ }
    if (inView < 95) return 'cut'
    if (covered < 0.55) armSince = 0
    else { armSince ||= time; if (time - armSince > 8000) return 'arm' }
    if (!inkSeen && unknown > 0.3) return 'hands'
    // How many pixels does one centimeter get where the writing is, or could be? From a low camera, the far end of the page looks squashed.
    const spots = inkSeen && keep!.written.length > 3 ? keep!.written : GRID
    const tall = page.shape < 1 ? 27.9 : 21.6, sharp = spots.map(({ u, v }) => k * Math.min(far(place(u, v - 0.01), place(u, v + 0.01)) / (0.02 * tall), far(place(u - 0.01, v), place(u + 0.01, v)) / (0.02 * tall * page.shape))).sort((a, b) => a - b)
    if (sharp[sharp.length >> 1]! < TINY) return 'far'
    return !inkSeen ? 'empty' : sharp[Math.floor(sharp.length / 8)]! < SHARP ? 'tiny' : null
  }

  return {
    /** The four corners of the page or of the best guess, from 0 to 1. */
    get corners() { return hold ? part(hold.corners) : guess },
    get found() { return hold !== null },
    get keep() { return keep },
    get sheet() { return sheet },
    get view() { return view },
    get calm() { return calm },
    /** Is this a page for sure? A white shirt, or a window behind the student, never gets this far. */
    get sure() { return byHand || sure },

    look(source: Source, time: number) {
      calm = false
      const picture = source.read(MIDDLE)
      if (isDark(picture)) { guess = null; return onTrouble('dark') }
      if (!hold || (unsure && time - unsure > (used ? AGAIN : SOON) && !byHand)) {
        if (time - searched < SEARCH) return
        searched = time
        const old = hold
        if (hold && time - unsure > GONE) onTrouble('lost')
        search(source, time)
        if (hold === old) return
      }
      compare(source, time)
      // A page that jumps takes its writing along. When it doesn't, that was the edge of an arm.
      const { there, moved } = hold!.look(picture, (corners, moved) => keep!.ink < 4 || (fits(picture, corners) ?? (moved < 5 ? 1 : 0)) > FITS - 0.1)
      watchStudent(picture)
      // Corners that somebody put by hand count even if there's no edge to see, like on a white desk.
      if (!there && !byHand && (time - tried < SEARCH || !((tried = time), recover(picture)))) { unsure ||= time; movedAt = time; return }
      if (moved) { movedAt = time; keep!.moved() }
      if (time - movedAt < STILL || time - looked < LOOK) return
      looked = time

      const { changed, covered, odd, strange, ...now } = keep!.add(flat(source).data, time)
      if (!proven && !byHand) {
        // A page looks like paper everywhere. A shape with some desk in it doesn't.
        if (odd < ODD) proven = true
        else {
          if (time - (doubt ||= time) > DOUBT) { if (vote.against(part(hold!.corners), time)) { guess = part(hold!.corners); hold = keep = null } else proven = true }
          return onTrouble('hands')
        }
      }
      // The writing isn't where it was. Either the page is lying somewhere else, or somebody turned to a new one. That one can have its lines in the same places.
      if (strange) {
        if (recover(picture, true)) return
        if (time - (oddSince ||= time) < (used ? AGAIN : SOON)) return
        // Somebody moved the phone, and nothing depends on this page yet. Then it's quicker to start over.
        if (!used && !byHand) { hold = keep = guess = null; oddSince = 0; vote.forget(); return onTrouble('lost') }
        const elsewhere = vote.add(source.read(SMALL), time).now.filter(({ corners }) => apart(corners, part(hold!.corners), size) > CLOSE)
        if (isOurs(elsewhere, source)) return
        if (loyal) return onTrouble('lost')
        newSheet(page.width, page.height, page.shape)
        settled = false
        flips = oddSince = ours = worse = 0
        return
      }
      oddSince = 0
      unsure = 0
      calm = now.calm
      inkSeen ||= keep!.ink > 3
      const trouble = judge(source, covered, now.unknown, time)
      used ||= trouble === null || trouble === 'tiny'
      onTrouble(trouble)
      // Which way is up? Asks again when there's more to read, or a lot more of the student to see.
      const moves = student.reduce((sum, n) => sum + n, 0)
      if (!settled && keep!.ink > 3 && (changed.length || moves > 2 * asked + 20)) {
        asked = moves
        const { turns, sure } = upright(gray(keep!.scan(), 3), sides())
        if (sure > 2.5) settled = true
        if (turns && sure > 0.4 && flips < 3) { flips++; turn(turns) }
      }
      if (changed.length && inkSeen) onNew(keep!, changed)
    },

    /** That's not a new page, says the student. So it goes back to the one before, and waits until it sees that one again. */
    back() {
      if (!older) return
      ;({ keep, page, sheet } = older)
      view++
      hold = guess = older = null
      loyal = inkSeen = settled = proven = used = sure = true
      vote.start()
    },
    /** Somebody put the corners there by hand. From 0 to 1, clockwise from any corner. */
    set(corners: Point[], source: Source) {
      vote.forget()
      // A finger is never exact, but there's mostly a shape right next to it that is. Whoever has to do it twice knows better.
      const middle = source.read(MIDDLE), shape = byHand ? null : meant(corners, source.read(SMALL)), sharp = shape && sharpen(middle, shape.map((p) => ({ x: p.x * middle.width, y: p.y * middle.height }))).map((p) => ({ x: p.x / middle.width, y: p.y / middle.height }))
      corners = [sharp, shape].find((s) => s && apart(s, corners, middle) < CLOSE) ?? corners
      byHand = used = true
      loyal = false
      ;[student, asked] = [[0, 0, 0, 0], 0]
      ;[settled, flips] = [false, 0]
      take(corners, source, true)
      const where = sides()
      turn((6 - where.indexOf(Math.max(...where))) % 4)
    },
    /** Turns the page by a quarter. A person decided, so it stays that way. */
    turn() { settled = true; turn(1) },
    /** From now on, the page doesn't turn by itself. */
    settle() { settled = used = sure = true },
    /** Starts over. */
    forget() { vote.start(); hold = keep = guess = before = older = null; loyal = byHand = settled = inkSeen = proven = used = sure = calm = false; [searched, tried, looked, movedAt, unsure, oddSince, armSince, flips, doubt] = [-1e9, -1e9, -1e9, -1e9, 0, 0, 0, 0, 0]; [student, asked] = [[0, 0, 0, 0], 0] },
  }
}

export type Follow = ReturnType<typeof createFollow>
