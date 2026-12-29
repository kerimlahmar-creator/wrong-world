import '@fontsource-variable/commissioner/wght.css'
import '@fontsource-variable/stix-two-text/wght.css'
import '@fontsource-variable/stix-two-text/wght-italic.css'
import '@fontsource/mynerve/400.css'
import './style.css'
import { createPlayer, waiting } from './draw/player.ts'
import { describeEnding, type Run } from './draw/run.ts'
import { setUpPageView } from './link/page-view.ts'
import { readLine, same, type Reading } from './physics/line.ts'
import { LineError, neat } from './physics/parse.ts'
import { GIVEN, type Situation } from './physics/ramp.ts'
import { tellingScene, whatHappens } from './physics/scene.ts'
import { CHECK, STEPS, whatYouSee, whereTheNumberCameFrom, why } from './words.ts'

const find = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const input = find<HTMLInputElement>('#line')
const knobs = { theta: find<HTMLInputElement>('#theta'), mu: find<HTMLInputElement>('#mu'), m: find<HTMLInputElement>('#m') }

type Played = { reading: Reading; text: string }

const played: Played[] = []
let current: Played | null = null
let situation: Situation = GIVEN
let answerIsOpen = false

const player = createPlayer(find('#yours'), find('#real'), {
  moving(run, seconds) {
    showClock('yours', run, seconds)
    showClock('real', run, seconds)
  },
  done(run) {
    for (const world of ['yours', 'real'] as const) {
      const ending = describeEnding(run[world], run.scene.situation.theta)
      find(`#${world}-ending`).textContent = ending
      find(`#${world}`).setAttribute('aria-label', `${world === 'yours' ? 'Your' : 'The real'} world: the block ${ending.toLowerCase()}.`)
    }
  },
})

function showClock(world: 'yours' | 'real', run: Run, seconds: number) {
  const { kind, time } = run[world]
  find(`#${world}-ending`).textContent = seconds >= time && kind !== 'stays'
    ? describeEnding(run[world], run.scene.situation.theta)
    : `${seconds.toFixed(2)} s`
}

/** Textbooks print letters that stand for something in italics, but not sin, cos or units. */
function typeset(math: string): DocumentFragment {
  const line = document.createDocumentFragment()
  for (const piece of math.split(/(sin|cos| N$| m\/s²$|[a-zA-Zθμ])/)) {
    if (/^[a-zA-Zθμ]$/.test(piece)) line.append(Object.assign(document.createElement('i'), { textContent: piece }))
    else line.append(piece)
  }
  return line
}

/* ---------- Playing a line ---------- */

function submit(typed: string) {
  const error = find('#line-error')
  try {
    const reading = readLine(typed)
    current = { reading, text: neat(typed) }
  } catch (problem) {
    if (!(problem instanceof LineError)) throw problem
    error.textContent = problem.message
    input.setAttribute('aria-invalid', 'true')
    return
  }
  error.textContent = ''
  input.removeAttribute('aria-invalid')
  if (!played.some((line) => line.text === current!.text)) played.push(current)
  find('#sample').hidden = true
  playCurrent()
  listLines()
}

function playCurrent() {
  const { reading, text } = current!
  const scene = tellingScene(reading)
  situation = scene.situation

  find('#yours-law').textContent = text
  find('#yours-law').classList.remove('empty')
  const { seen, ask } = whatYouSee(reading, scene)
  find('#seen').textContent = seen
  find('#ask').textContent = ask
  const guess = whereTheNumberCameFrom(reading)
  find('#guess').textContent = guess ?? ''
  find('#guess').hidden = !guess

  find<HTMLButtonElement>('#again').disabled = false
  find<HTMLButtonElement>('#homework-ramp').disabled = false
  find<HTMLFieldSetElement>('#knobs').disabled = !reading.tiltable
  find('#knobs-note').hidden = reading.tiltable
  showKnobs()
  showAnswer()
  player.play(reading, scene)
}

function listLines() {
  find('#lines').replaceChildren(...played.map((line) => {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = line.reading.right ? 'right' : 'wrong'
    button.innerHTML = line.reading.right
      ? '<svg viewBox="0 0 20 20" role="img" aria-label="Right:"><path d="M3 11.5 7.5 16 17 4.5"/></svg>'
      : '<svg viewBox="0 0 20 20" role="img" aria-label="Wrong:"><path d="M4 4.5 16 16M15.500 4 4.500 16"/></svg>'
    button.append(Object.assign(document.createElement('span'), { textContent: line.text }))
    button.addEventListener('click', () => { current = line; input.value = line.text; playCurrent() })
    item.append(button)
    return item
  }))
}

/* ---------- Changing the ramp ---------- */

function showKnobs() {
  knobs.theta.value = String(situation.theta)
  knobs.mu.value = String(situation.mu)
  knobs.m.value = String(situation.m)
  find('#theta-out').textContent = `${situation.theta}°`
  find('#mu-out').textContent = String(situation.mu)
  find('#m-out').textContent = `${situation.m} kg`
}

function changeRamp(next: Situation, play: boolean) {
  situation = next
  showKnobs()
  const scene = whatHappens(current!.reading, situation)
  const { seen, ask } = whatYouSee(current!.reading, scene)
  find('#seen').textContent = seen
  find('#ask').textContent = ask
  if (play) return player.play(current!.reading, scene)
  player.pose(current!.reading, scene)
  for (const world of ['yours', 'real']) find(`#${world}-ending`).textContent = ''
}

for (const knob of Object.values(knobs)) {
  const read = () => ({ ...GIVEN, theta: Number(knobs.theta.value), mu: Number(knobs.mu.value), m: Number(knobs.m.value) })
  knob.addEventListener('input', () => changeRamp(read(), false))
  knob.addEventListener('change', () => changeRamp(read(), true))
}
find('#again').addEventListener('click', () => changeRamp(situation, true))
find('#homework-ramp').addEventListener('click', () => changeRamp(GIVEN, true))
find<HTMLInputElement>('#slow').addEventListener('change', (event) => { player.slow = (event.target as HTMLInputElement).checked })

/* ---------- The answer, once it's earned ---------- */

/** A right line for the acceleration, or a line after the first mistake that says something different. */
function hasTriedAFix(): boolean {
  if (played.some(({ reading }) => reading.right && reading.quantity === 'a')) return true
  const at = played.findIndex(({ reading }) => !reading.right)
  if (at < 0) return false
  const wrong = played[at]!.reading
  return played.slice(at + 1).some(({ reading }) => reading.quantity !== wrong.quantity || !same(reading.claim, wrong.claim))
}

function showAnswer() {
  const { reading } = current!
  const ready = hasTriedAFix()
  const solved = reading.right && reading.quantity === 'a'
  find('#answer').hidden = !ready && reading.right
  find('#locked').hidden = ready
  find('#open-answer').hidden = !ready || answerIsOpen
  find('#open-answer').textContent = solved ? 'Show why it works' : 'Show why, and the right answer'
  find('#answer-text').hidden = !answerIsOpen
  find('#real-law').replaceChildren(typeset(answerIsOpen || solved ? 'a = g sin θ − μg cos θ' : 'a = ?'))
  player.forces = answerIsOpen
  find('#why').replaceChildren(...why(reading).map((text) => Object.assign(document.createElement('p'), { textContent: text })))
}

find('#open-answer').addEventListener('click', () => {
  answerIsOpen = true
  showAnswer()
  // Back to the start, where the forces on the block are easy to see.
  changeRamp(situation, false)
  find('#answer-text').focus({ preventScroll: true })
  find('#answer').scrollIntoView({ block: 'nearest' })
})
find('#steps').replaceChildren(...STEPS.map(({ say, math }) => {
  const item = document.createElement('li')
  const formula = Object.assign(document.createElement('span'), { className: 'math' })
  formula.append(typeset(math))
  item.append(say, formula)
  return item
}))
find('#check').textContent = CHECK

/* ---------- Typing ---------- */

find<HTMLFormElement>('#line-form').addEventListener('submit', (event) => { event.preventDefault(); submit(input.value) })
for (const key of document.querySelectorAll<HTMLButtonElement>('[data-insert]')) {
  key.addEventListener('click', () => {
    input.setRangeText(key.dataset.insert!, input.selectionStart!, input.selectionEnd!, 'end')
    input.focus()
  })
}
find('#sample button').addEventListener('click', () => { input.value = 'a = g cos θ − μg sin θ'; submit(input.value) })

/* ---------- Start ---------- */

find('#yours-law').classList.add('empty')
find('#real-law').replaceChildren(typeset('a = ?'))
setUpPageView()
await Promise.all([
  document.fonts.load("20px 'Mynerve'", 'aθμ'),
  document.fonts.load("500 20px 'STIX Two Text Variable'", 'aθμ'),
  document.fonts.load("italic 500 20px 'STIX Two Text Variable'", 'a'),
])
player.pose(null, waiting())
new ResizeObserver(() => player.redraw()).observe(find('#yours'))
