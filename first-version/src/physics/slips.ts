/**
 * The classic slips on a ramp problem, as formulas.
 *
 * A wrong line is compared with every mix of these slips, so "swapped sin and cos" and
 * "forgot friction" are recognised even when they happen in the same line.
 */
import { cos, sin, tan, type Quantity, type Situation } from './ramp.ts'

export type SlipId =
  // the pull of gravity along the ramp, which should be g sin θ
  | 'pull-cos' | 'pull-all' | 'pull-tan' | 'pull-over' | 'pull-missing'
  // friction, which should be μ times mg cos θ, pointing up the ramp
  | 'friction-sign' | 'friction-sin' | 'friction-flat' | 'friction-missing' | 'friction-bare' | 'friction-heavy' | 'friction-no-mu' | 'friction-balance'
  // the normal force, which should be mg cos θ
  | 'normal-flat' | 'normal-sin' | 'normal-tan' | 'normal-over'
  // the whole line
  | 'is-force' | 'is-acceleration' | 'per-mass' | 'no-mass' | 'no-g' | 'backwards' | 'radians'

export type SlipFormula = {
  slips: SlipId[]
  /** The formula the way a student would write it. */
  text: string
  formula: (s: Situation) => number
}

const part = (slips: SlipId[], text: string, formula: SlipFormula['formula']): SlipFormula => ({ slips, text, formula })

/** Gravity's part of the acceleration. */
const PULLS = [
  part([], 'g sin θ', (s) => s.g * sin(s.theta)),
  part(['pull-cos'], 'g cos θ', (s) => s.g * cos(s.theta)),
  part(['pull-all'], 'g', (s) => s.g),
  part(['pull-tan'], 'g tan θ', (s) => s.g * tan(s.theta)),
  part(['pull-over'], 'g/sin θ', (s) => s.g / sin(s.theta)),
  part(['pull-missing'], '', () => 0),
]

/** Friction's part of the acceleration. Minus means up the ramp, where it belongs. */
const FRICTIONS = [
  part([], ' − μg cos θ', (s) => -s.mu * s.g * cos(s.theta)),
  part(['friction-missing'], '', () => 0),
  part(['friction-sign'], ' + μg cos θ', (s) => s.mu * s.g * cos(s.theta)),
  part(['friction-flat'], ' − μg', (s) => -s.mu * s.g),
  part(['friction-sin'], ' − μg sin θ', (s) => -s.mu * s.g * sin(s.theta)),
  part(['friction-flat', 'friction-sign'], ' + μg', (s) => s.mu * s.g),
  part(['friction-sin', 'friction-sign'], ' + μg sin θ', (s) => s.mu * s.g * sin(s.theta)),
  part(['friction-heavy'], ' − μmg cos θ', (s) => -s.mu * s.m * s.g * cos(s.theta)),
  part(['friction-heavy', 'friction-flat'], ' − μmg', (s) => -s.mu * s.m * s.g),
  part(['friction-heavy', 'friction-sin'], ' − μmg sin θ', (s) => -s.mu * s.m * s.g * sin(s.theta)),
  part(['friction-heavy', 'friction-sign'], ' + μmg cos θ', (s) => s.mu * s.m * s.g * cos(s.theta)),
  part(['friction-no-mu'], ' − g cos θ', (s) => -s.g * cos(s.theta)),
  part(['friction-bare'], ' − μ', (s) => -s.mu),
  part(['friction-bare', 'friction-sign'], ' + μ', (s) => s.mu),
]

/** The weight, and how much of it presses into the ramp. */
const WEIGHTS = [
  part([], 'mg', (s) => s.m * s.g),
  part(['no-mass'], 'g', (s) => s.g),
  part(['no-g'], 'm', (s) => s.m),
]
const PRESSES = [
  part([], ' cos θ', (s) => cos(s.theta)),
  part(['normal-flat'], '', () => 1),
  part(['normal-sin'], ' sin θ', (s) => sin(s.theta)),
  part(['normal-tan'], ' tan θ', (s) => tan(s.theta)),
  part(['normal-over'], '/cos θ', (s) => 1 / cos(s.theta)),
  part(['normal-over'], '/sin θ', (s) => 1 / sin(s.theta)),
]

function pairs(first: SlipFormula[], second: SlipFormula[], join: (x: number, y: number) => number): SlipFormula[] {
  return first.flatMap((x) => second.map((y) =>
    part([...x.slips, ...y.slips], (x.text + y.text).trim(), (s) => join(x.formula(s), y.formula(s)))))
}

const accelerations = pairs(PULLS, FRICTIONS, (pull, friction) => pull + friction)
const normals = pairs(WEIGHTS, PRESSES, (weight, press) => weight * press)

/** Accelerations turned into forces, by putting an m next to every g. */
const timesMass = (list: SlipFormula[], slips: SlipId[] = []) =>
  list.map((x) => part([...x.slips, ...slips], x.text.replaceAll('g', 'mg'), (s) => s.m * x.formula(s)))

const withSlip = (list: SlipFormula[], slip: SlipId) => list.map((x) => ({ ...x, slips: [...x.slips, slip] }))

function build(quantity: Quantity): SlipFormula[] {
  switch (quantity) {
    case 'a': return [
      ...accelerations,
      ...timesMass(accelerations, ['is-force']),
      ...accelerations.map((x) => part([...x.slips, 'per-mass'], `(${x.text})/m`, (s) => x.formula(s) / s.m)),
    ]
    case 'Fnet': return [...timesMass(accelerations), ...withSlip(accelerations, 'is-acceleration')]
    case 'F': return [...timesMass(PULLS), ...withSlip(PULLS, 'no-mass')]
    case 'N': return normals
    case 'Fg': return WEIGHTS
    case 'f': {
      // Friction is μN, so a wrong N hides inside it.
      const inside = (id: SlipId): SlipId => (id === 'normal-flat' ? 'friction-flat' : id === 'normal-sin' ? 'friction-sin' : id)
      const forces = normals.map((n) => ({ ...n, slips: n.slips.map(inside) }))
      return [
        ...forces.map((n) => part(n.slips, `μ${n.text}`, (s) => s.mu * n.formula(s))),
        ...withSlip(forces, 'friction-no-mu'),
        part(['friction-balance'], 'mg sin θ', (s) => s.m * s.g * sin(s.theta)),
        part(['friction-bare'], 'μ', (s) => s.mu),
      ]
    }
  }
}

const catalogue = new Map<Quantity, SlipFormula[]>()

/** Every mix of slips for one quantity, simplest first. The first one has no slips at all. */
export function slipsFor(quantity: Quantity): SlipFormula[] {
  let list = catalogue.get(quantity)
  if (!list) {
    const forwards = build(quantity)
    const flipped = forwards.map((x) => part([...x.slips, 'backwards'], `−(${x.text})`, (s) => -x.formula(s)))
    list = [...forwards, ...flipped].sort((x, y) => x.slips.length - y.slips.length)
    catalogue.set(quantity, list)
  }
  return list
}
