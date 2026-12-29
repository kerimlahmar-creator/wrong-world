/**
 * The figures on the front page. Every class has two: the world where the student's line is right, and the real one.
 * They're drawn like the figures in a textbook, and the only difference between the two is the mistake.
 * Anything with the class "mark" gets the color of its world: red for the student's, and green for the real one.
 */
type Figure = { says: string; draws: string }
/** All figures are 400 wide. `top` and `height` leave out the empty space above and below. */
type World = { top: number; height: number; yours: Figure; real: Figure }

const round = (n: number) => Math.round(n * 10) / 10
const text = (x: number, y: number, words: string, more = '') => `<text x="${x}" y="${y}" ${more}>${words}</text>`

/* ---------- Physics: a block on flat ground ---------- */

/** Half of a times t squared, for the first three seconds: 0, 1, 4 and 9 steps from the start. */
const SECONDS = [0, 1, 2, 3].map((t) => 16 + 27 * t * t)
const FLOOR = 148
const floor = `<path d="M 12 ${FLOOR} H 388"/><path class="light" d="${Array.from({ length: 24 }, (_, i) => `M ${22 + i * 16} ${FLOOR + 3} l -9 10`).join(' ')}"/>`
const block = (x: number, more: string) => `<rect x="${x}" y="${FLOOR - 89}" width="110" height="88" ${more}/>`
/** Says when the middle of the block was here. */
const time = (x: number, words: string) => `<path d="M ${x + 55} ${FLOOR + 1} v 19"/>${text(x + 55, FLOOR + 38, words)}`

const SLIDE: World = {
  top: 50, height: 144,
  yours: {
    says: 'a = 9.8 cos 0° = 9.8 m/s²',
    draws: `${floor}${SECONDS.map((x, t) => block(x, 'class="mark before"') + time(x, t < 3 ? `${t}` : '3 seconds')).join('')}
      <g class="slides">${block(SECONDS[0]!, 'class="mark shade"')}<path class="mark" d="M ${SECONDS[0]! + 33} ${FLOOR - 45} h 44 m -11 -8 l 11 8 l -11 8"/></g>`,
  },
  real: { says: 'a = 9.8 sin 0° = 0', draws: `${floor}${block(SECONDS[0]!, 'class="mark shade"')}${time(SECONDS[0]!, '0 to 3 seconds')}` },
}

/* ---------- Algebra: a square that is x + 3 wide ---------- */

const [LEFT, TOP, X, THREE] = [108, 28, 122, 66]
const tile = (across: 0 | 1, down: 0 | 1, name: string, look: string) => {
  const [x, width] = across ? [LEFT + X, THREE] : [LEFT, X]
  const [y, height] = down ? [TOP + X, THREE] : [TOP, X]
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" class="${look}"/>${text(x + width / 2, y + height / 2 + 7, name, `class="big ${look}"`)}`
}
const sides = [text(LEFT + X / 2, TOP - 10, 'x'), text(LEFT + X + THREE / 2, TOP - 10, '3'), text(LEFT - 16, TOP + X / 2 + 6, 'x'), text(LEFT - 16, TOP + X + THREE / 2 + 6, '3')].join('')

const HOLES: World = {
  top: 2, height: 218,
  yours: { says: '(x + 3)² = x² + 9', draws: `${sides}${tile(1, 0, '', 'light dashed')}${tile(0, 1, '', 'light dashed')}${tile(0, 0, 'x²', 'mark shade')}${tile(1, 1, '9', 'mark shade')}` },
  real: { says: '(x + 3)² = x² + 6x + 9', draws: `${sides}${tile(0, 0, 'x²', 'shade')}${tile(1, 1, '9', 'shade')}${tile(1, 0, '3x', 'mark shade')}${tile(0, 1, '3x', 'mark shade')}` },
}

/* ---------- Chemistry: hydrogen burns ---------- */

const atom = (x: number, y: number, name: 'H' | 'O', more = '') => `<g ${more}><circle cx="${x}" cy="${y}" r="${name === 'O' ? 27 : 18}" class="${name}"/>${text(x, y + 6, name)}</g>`
const hydrogen = (y: number) => atom(48, y, 'H') + atom(80, y, 'H')
const oxygen = (y: number) => atom(42, y, 'O') + atom(87, y, 'O')
/** The two hydrogens really are this far apart: 104.5 degrees. */
const water = (x: number, y: number) => atom(x - 30, y + 23, 'H') + atom(x + 30, y + 23, 'H') + atom(x, y, 'O')
const turnsInto = '<path d="M 148 104 h 52 m -10 -7 l 10 7 l -10 7"/>'

const VANISH: World = {
  top: 10, height: 212,
  yours: {
    says: 'H₂ + O₂ → H₂O',
    draws: `${hydrogen(62)}${oxygen(134)}${turnsInto}${water(266, 88)}<circle cx="352" cy="96" r="27" class="mark dashed"/>${atom(352, 96, 'O', 'class="vanishes"')}${text(200, 214, 'oxygen: 2 in, 1 out', 'class="mark"')}`,
  },
  real: { says: '2H₂ + O₂ → 2H₂O', draws: `${hydrogen(34)}${hydrogen(82)}${oxygen(146)}${turnsInto}${water(262, 78)}${water(346, 118)}${text(200, 214, 'oxygen: 2 in, 2 out', 'class="mark"')}` },
}

/* ---------- Calculus: a line that should touch the curve ---------- */

/** How many pixels one unit is, and where the middle of the graph is. */
const UNIT = { x: 108, y: 74 }
const MIDDLE = { x: 200, y: 112 }
const steps = (count: number, from: number, to: number) => Array.from({ length: count + 1 }, (_, i) => from + (i / count) * (to - from))
const curve = `<path d="M ${steps(80, -1.7, 1.7).map((x) => `${round(MIDDLE.x + x * UNIT.x)} ${round(MIDDLE.y - Math.sin(2 * x) * UNIT.y)}`).join(' L ')}"/>`
const axes = `<path class="light" d="M 12 ${MIDDLE.y} H 388 M ${MIDDLE.x} 14 V 210"/>`

/** A line that travels along the curve. `steep` is the derivative, so with a wrong one, the line cuts through. */
function tangent(name: string, steep: (x: number) => number): string {
  const at = (x: number) => ({ x: round(MIDDLE.x + x * UNIT.x), y: round(MIDDLE.y - Math.sin(2 * x) * UNIT.y), turn: round((-Math.atan((steep(x) * UNIT.y) / UNIT.x) * 180) / Math.PI) })
  const travel = steps(40, 0, 1).map((t) => {
    const { x, y, turn } = at(1.3 * Math.sin(2 * Math.PI * t))
    return `${round(t * 100)}% { transform: translate(${x}px, ${y}px) rotate(${turn}deg); }`
  })
  const start = at(0)
  return `<style>@keyframes ${name} { ${travel.join(' ')} }</style>
    <g class="travels" style="animation-name: ${name}" transform="translate(${start.x} ${start.y}) rotate(${start.turn})"><path class="mark" d="M -92 0 H 92"/><circle r="5" class="dot"/></g>`
}

const MISS: World = {
  top: 8, height: 208,
  yours: { says: 'y′ = cos 2x', draws: axes + curve + tangent('cuts', (x) => Math.cos(2 * x)) },
  real: { says: 'y′ = 2 cos 2x', draws: axes + curve + tangent('touches', (x) => 2 * Math.cos(2 * x)) },
}

/* ---------- English: who is running? ---------- */

/** These are sentence diagrams. Who does it and what they do stand on one line, and every other word hangs under the word it's about. */
const LINE = 48
const onLine = (x: number, word: string, look = '') => text(x, LINE - 12, word, `class="big ${look}"`)
const hangs = (x: number, y: number, word: string) => `<path d="M ${x} ${y} l 28 54"/><text transform="translate(${x + 14} ${y + 14}) rotate(62.6)" style="text-anchor: start">${word}</text>`
/** "Running down the hallway", hanging under whoever is running. */
const running = (x: number) => `<path class="mark" d="M ${x} ${LINE} l 28 54 h 118"/>${text(x + 92, LINE + 45, 'Running', 'class="big mark"')}
  ${hangs(x + 78, LINE + 54, 'down')}<path d="M ${x + 106} ${LINE + 108} h 118"/>${text(x + 170, LINE + 99, 'hallway', 'class="big"')}${hangs(x + 146, LINE + 108, 'the')}`

const RUN: World = {
  top: 12, height: 204,
  yours: {
    says: 'Running…, my backpack fell off',
    draws: `<path d="M 24 ${LINE} H 376 M 218 22 V 63"/>${onLine(122, 'backpack', 'mark')}${onLine(296, 'fell off')}${hangs(40, LINE, 'my')}${running(100)}`,
  },
  real: {
    says: 'Running…, I dropped my backpack',
    draws: `<path d="M 24 ${LINE} H 376 M 126 22 V 63 M 252 22 V ${LINE}"/>${onLine(76, 'I', 'mark')}${onLine(189, 'dropped')}${onLine(314, 'backpack')}${hangs(292, LINE, 'my')}${running(54)}`,
  },
}

export const WORLDS = { ramp: SLIDE, square: HOLES, water: VANISH, slope: MISS, backpack: RUN }

/** Both figures, next to each other. */
export const figures = ({ top, height, yours, real }: World) => ([['yours', 'Your world', yours], ['real', 'The real world', real]] as const)
  .map(([name, title, { says, draws }]) => `<figure class="${name}"><figcaption><b>${title}</b> ${says}</figcaption><svg viewBox="0 ${top} 400 ${height}" preserveAspectRatio="xMinYMid" aria-hidden="true">${draws}</svg></figure>`)
  .join('')
