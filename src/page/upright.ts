/**
 * Which way is up? A camera across the desk sees the page upside down, and one next to it sees the page on its side.
 *
 * Words are wider than tall, and writing goes in rows. People start their lines at the same margin but end them anywhere, and
 * they start at the top of the page. Most homework is taller than wide, too. The best clue isn't on the page at all: whoever
 * writes on it sits at the bottom.
 */
export type Gray = { light: Float32Array; width: number; height: number }

/** Fitted on 45 pages, each turned four ways, and once more with only their first lines. */
const [ROWS, WORDS, MARGIN, TOP] = [1.5, 2.1, 1, 2.3]
/** This one came later, together with how `follow.ts` looks for the student. It was picked on 380 pretend desks with real notes. */
const TALL = 1.2

/**
 * How many quarters the page has to be turned clockwise, and how sure that is.
 * `student` has points for each side of the page (top, right, bottom and left): the more, the more it looks like they sit there.
 */
export function upright(page: Gray, student: number[] = [0, 0, 0, 0]): { turns: number; sure: number } {
  const ink = inkOf(page)
  const points = [0, 1, 2, 3].map((turns) => {
    const page = rotate(ink, turns), [rows, words, margin, top] = cluesOf(page), tall = between(-1, 8 * Math.log(page.height / page.width), 1)
    // After turning, the bottom is the side that used to be this one.
    return ROWS * rows + WORDS * words + MARGIN * margin + TOP * top + TALL * tall + student[(6 - turns) % 4]!
  })
  const order = [0, 1, 2, 3].sort((a, b) => points[b]! - points[a]!)
  return { turns: order[0]!, sure: points[order[0]!]! - points[order[1]!]! }
}

/** How much darker than the paper every spot is, from 0 to 1. */
function inkOf({ light, width: W, height: H }: Gray): Gray {
  const T = 12, cw = Math.ceil(W / T), ch = Math.ceil(H / T), paper = new Float32Array(cw * ch)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = Math.floor(y / T) * cw + Math.floor(x / T); if (light[y * W + x]! > paper[c]!) paper[c] = light[y * W + x]! }
  const ink = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [cx, cy] = [Math.floor(x / T), Math.floor(y / T)]
    let [sum, n] = [0, 0]
    for (let j = Math.max(0, cy - 1); j <= Math.min(ch - 1, cy + 1); j++) for (let i = Math.max(0, cx - 1); i <= Math.min(cw - 1, cx + 1); i++) { sum += paper[j * cw + i]!; n++ }
    const dark = 1 - light[y * W + x]! / (sum / n)
    if (dark > 0.14) ink[y * W + x] = Math.min(1, dark * 1.6)
  }
  return { light: ink, width: W, height: H }
}

/** Turned by quarters, clockwise. */
function rotate({ light, width: W, height: H }: Gray, turns: number): Gray {
  if (!turns) return { light, width: W, height: H }
  const [w, h] = turns % 2 ? [H, W] : [W, H], out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = turns === 1 ? light[(H - 1 - x) * W + y]! : turns === 2 ? light[(H - 1 - y) * W + W - 1 - x]! : light[x * W + W - 1 - y]!
  return { light: out, width: w, height: h }
}

const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n))

/** How much wider than tall the words are: letters that are close together make one blob, and those are long. From -1 to 1. */
function wordsOf({ light: ink, width: W, height: H }: Gray, m: number): number {
  const CELL = 3, w = Math.floor(W / CELL), h = Math.floor(H / CELL), full = new Float32Array(w * h), near = new Uint8Array(w * h)
  for (let y = m; y < H - m; y++) for (let x = m; x < W - m; x++) { const c = Math.floor(y / CELL) * w + Math.floor(x / CELL); if (c < full.length && x < w * CELL) full[c]! += ink[y * W + x]! }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (full[y * w + x]! > 0.4) for (const j of [-w, 0, w]) for (const i of [-1, 0, 1]) near[y * w + x + i + j] = 1
  let [sum, all] = [0, 0]
  for (let start = 0; start < near.length; start++) {
    if (near[start] !== 1) continue
    let [left, right, top, bottom, mass] = [w, 0, h, 0, 0]
    const list = [start]
    near[start] = 2
    while (list.length) {
      const c = list.pop()!, x = c % w, y = Math.floor(c / w)
      mass += full[c]!
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
      for (const n of [x ? c - 1 : c, x < w - 1 ? c + 1 : c, c - w, c + w]) if (near[n] === 1) { near[n] = 2; list.push(n) }
    }
    sum += mass * between(-1, Math.log((right - left + 1) / (bottom - top + 1)), 1)
    all += mass
  }
  return all ? sum / all : 0
}

function cluesOf(page: Gray): [rows: number, words: number, margin: number, top: number] {
  const { light: ink, width: W, height: H } = page, m = Math.round(Math.max(W, H) * 0.035), down = new Float32Array(H), across = new Float32Array(W)
  let all = 0
  for (let y = m; y < H - m; y++) for (let x = m; x < W - m; x++) { const v = ink[y * W + x]!; down[y]! += v; across[x]! += v; all += v }
  if (all < 40) return [0, 0, 0, 0]
  // Rows of writing have gaps between them, so their ink goes up and down. Across the rows it doesn't.
  const rough = (ink: Float32Array) => { let sum = 0; for (let i = 3; i < ink.length; i++) sum += Math.abs(ink[i]! - ink[i - 3]!); return sum }
  const [r, c] = [rough(down), rough(across)], rows = (r - c) / (r + c)

  const soft = down.map((_, i) => ((down[i - 1] ?? 0) + down[i]! + (down[i + 1] ?? 0)) / 3), most = [...soft].sort((a, b) => b - a)[Math.floor(H * 0.03)]!
  let lines: { top: number; bottom: number; ink: number }[] = []
  for (let y = 0, from = -1, sum = 0; y <= H; y++) {
    const isInk = y < H && soft[y]! > most * 0.12
    if (isInk) { if (from < 0) [from, sum] = [y, 0]; sum += down[y]! }
    else if (from >= 0) { if (y - from > 5) lines.push({ top: from, bottom: y, ink: sum }); from = -1 }
  }
  // Some dirt isn't a line of writing.
  const usual = lines.map((line) => line.ink).sort((a, b) => b - a)[Math.floor(lines.length / 4)] ?? 0
  lines = lines.filter((line) => line.ink > usual * 0.12)
  const [starts, ends]: [number[], number[]] = [[], []]
  for (const { top, bottom } of lines) {
    const spots: number[] = []
    for (let x = m; x < W - m; x++) { let v = 0; for (let y = top; y < bottom; y++) v += ink[y * W + x]!; if (v > 0.5) spots.push(x) }
    if (spots.length < W * 0.04) continue
    starts.push(spots[Math.floor(spots.length * 0.02)]! / W)
    ends.push(spots[Math.floor(spots.length * 0.98)]! / W)
  }
  const spread = (list: number[]) => { const mid = [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0; return list.reduce((sum, v) => sum + Math.min(0.3, Math.abs(v - mid)), 0) / (list.length || 1) }
  const margin = starts.length > 2 ? between(-1, (spread(ends) - spread(starts)) * 8, 1) : 0
  const [first, last] = [lines[0]?.top ?? 0, lines.at(-1)?.bottom ?? H]
  return [rows, wordsOf(page, m), margin, between(-1, ((H - last - first) / H) * 3, 1)]
}
