/**
 * The ramp problem: the numbers, the textbook formulas, and how a block moves.
 *
 * "Along" means down the ramp. "Away" means straight off its surface.
 * Angles are in degrees, everything else is in SI units.
 */

export type Situation = {
  /** Tilt of the ramp in degrees: 0 is flat, 90 is straight up. */
  theta: number
  /** Friction coefficient. The problem gives one number, so it's used for both sticking and sliding. */
  mu: number
  /** Mass of the block in kg. */
  m: number
  g: number
}

/** What the problem says. */
export const GIVEN: Situation = { theta: 30, mu: 0.2, m: 4, g: 9.8 }

/**
 * a: acceleration down the ramp. N: normal force. f: friction.
 * F: the part of gravity along the ramp. Fnet: total force along the ramp. Fg: the weight.
 */
export type Quantity = 'a' | 'N' | 'f' | 'F' | 'Fnet' | 'Fg'

export const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180)
export const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180)
export const tan = (degrees: number) => Math.tan((degrees * Math.PI) / 180)

/** The textbook formula for each quantity, for a block that is sliding down. */
export function textbook(quantity: Quantity, s: Situation): number {
  const weight = s.m * s.g
  const pull = weight * sin(s.theta)
  const normal = weight * cos(s.theta)
  const friction = s.mu * normal
  switch (quantity) {
    case 'Fg': return weight
    case 'F': return pull
    case 'N': return normal
    case 'f': return friction
    case 'Fnet': return pull - friction
    case 'a': return (pull - friction) / s.m
  }
}

/** A block that starts at rest, and speeds up by this much along and away from the ramp (m/s²). */
export type Motion = { along: number; away: number }

/** What a real block does. If the ramp isn't steep enough, friction holds it still. */
export function realMotion(s: Situation): Motion {
  return { along: Math.max(0, textbook('a', s)), away: 0 }
}

/**
 * What a block does in a world where one quantity has the value a student claims.
 * Everything the student didn't claim follows the real laws.
 */
export function claimedMotion(quantity: Quantity, claim: number, s: Situation): Motion {
  const pull = s.g * sin(s.theta)
  const grip = s.mu * s.g * cos(s.theta)

  switch (quantity) {
    case 'a': return { along: benefitOfTheDoubt(claim, s), away: 0 }
    case 'Fnet': return { along: benefitOfTheDoubt(claim / s.m, s), away: 0 }
    case 'f': return { along: benefitOfTheDoubt(pull - claim / s.m, s), away: 0 }
    case 'F': return { along: againstGrip(claim / s.m, grip), away: 0 }
    case 'Fg': return { along: againstGrip((claim / s.m) * sin(s.theta), (s.mu * claim * cos(s.theta)) / s.m), away: 0 }
    case 'N': return {
      along: againstGrip(pull, (s.mu * Math.max(0, claim)) / s.m),
      // The ramp has to push back exactly as hard as the block presses in. Anything else moves the block off it or into it.
      away: claim / s.m - s.g * cos(s.theta),
    }
  }
}

/** Friction fights the pull, but it can't move a block that is standing still. */
function againstGrip(pull: number, grip: number): number {
  return Math.sign(pull) * Math.max(0, Math.abs(pull) - Math.abs(grip))
}

/**
 * The textbook formula only holds while the block slides. On a ramp that's too flat to slide on,
 * it goes negative too, as if friction pushed the block uphill. That isn't the student's mistake,
 * so a line that goes negative in the same place gets a block that stands still.
 */
function benefitOfTheDoubt(along: number, s: Situation): number {
  return along < 0 && textbook('a', s) < 0 ? 0 : along
}
