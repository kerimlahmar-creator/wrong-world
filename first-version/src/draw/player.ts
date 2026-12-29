/** Plays a run in both worlds at once: tilt the ramps, hold for a moment, let go. */
import { ballDrop, placeAt, plan, showsBall, type Run } from './run.ts'
import { drawPencil, type Look } from './pencil.ts'
import { drawSolid } from './solid.ts'
import { setUpStage } from './stage.ts'
import type { Reading } from '../physics/line.ts'
import { GIVEN } from '../physics/ramp.ts'
import { whatHappens, type Scene } from '../physics/scene.ts'

const TILT = 900 // ms
const HOLD = 350
const REDRAW = 130 // how often the pencil lines are drawn again

export type Player = {
  play: (reading: Reading | null, scene: Scene) => void
  /** Shows a new ramp right away, for dragging a slider. */
  pose: (reading: Reading | null, scene: Scene) => void
  redraw: () => void
  slow: boolean
  forces: boolean
}

type Watch = { moving: (run: Run, seconds: number) => void; done: (run: Run) => void }

export function createPlayer(yours: HTMLCanvasElement, real: HTMLCanvasElement, watch: Watch): Player {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')
  let reading: Reading | null = null
  let run = plan({ situation: GIVEN, event: 'match', yours: { along: 0, away: 0 }, real: { along: 0, away: 0 } })
  let theta = GIVEN.theta
  let seconds = 0
  let pin = 1
  let frame = 0
  let sketch = 0

  function draw() {
    const { scene, start } = run
    const look = (world: 'yours' | 'real'): Look => ({
      theta, pin, sketch, reading,
      situation: scene.situation,
      place: placeAt(scene[world], run[world], start, seconds),
      ball: showsBall(scene) && theta >= 85 ? ballDrop(scene.situation.g, start, seconds) : null,
      ballStart: start,
      arrived: run[world].kind === 'arrives' && seconds >= run[world].time,
    })
    drawPencil(setUpStage(yours), look('yours'))
    drawSolid(setUpStage(real), look('real'), player.forces)
  }

  const player: Player = {
    slow: false,
    forces: false,
    redraw: draw,
    pose(nextReading, scene) {
      cancelAnimationFrame(frame)
      reading = nextReading
      run = plan(scene)
      theta = scene.situation.theta
      seconds = 0
      pin = 1
      draw()
    },
    play(nextReading, scene) {
      cancelAnimationFrame(frame)
      reading = nextReading
      run = plan(scene)
      const from = theta
      const to = scene.situation.theta
      const tilt = from === to || still.matches ? 0 : TILT
      let clock = 0 // ms since the start of the tilt
      let last: number | null = null
      let lastSketch = 0
      seconds = 0
      pin = 1

      const step = (now: number) => {
        // A frame that comes late, like after switching tabs, only counts as a short one.
        const passed = Math.min(50, now - (last ?? now))
        last = now
        clock += passed
        if (now - lastSketch > REDRAW && !still.matches) {
          lastSketch = now
          sketch = (sketch + 1) % 6
        }
        const turned = tilt ? Math.min(1, clock / tilt) : 1
        theta = from + (to - from) * (turned * turned * (3 - 2 * turned))
        const since = clock - tilt - HOLD
        pin = Math.max(0, Math.min(1, -since / 110))
        if (since > 0) seconds += (Math.min(passed, since) / 1000) * (player.slow ? 0.25 : 1)
        if (seconds >= run.length) {
          seconds = run.length
          draw()
          watch.moving(run, seconds)
          watch.done(run)
          return
        }
        draw()
        watch.moving(run, seconds)
        frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    },
  }
  return player
}

/** The ramp before anything has been typed: it just sits there, waiting. */
export const waiting = (): Scene => ({ ...whatHappens({ typed: '', quantity: 'a', claim: () => 0, right: true, slips: [], number: null, tiltable: true }, GIVEN) })
