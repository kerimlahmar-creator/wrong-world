/** A magnet the student drags along a line. The drawings that use its number change right away. */
import { calm } from './screen.ts'
import type { Goal, Slider } from './script.ts'

const show = (n: number) => String(Number(n.toFixed(3))).replace('-', '−')

export function createSlider(slider: Slider, label: Node | string, onInput: (value: number) => void, onRest: (value: number) => void) {
  const box = Object.assign(document.createElement('div'), { className: 'slider' })
  const line = document.createElement('label')
  const name = document.createElement('span')
  const number = document.createElement('output')
  name.append(label, ' = ', number)
  const input = Object.assign(document.createElement('input'), { type: 'range', min: String(slider.from), max: String(slider.to), step: String(slider.step), value: String(slider.value) })
  const ends = [slider.from, slider.to].map((n) => Object.assign(document.createElement('span'), { className: 'end', textContent: show(n) }))
  line.append(name, ends[0]!, input, ends[1]!)
  box.append(line)

  const unit = /^[°%]$/.test(slider.unit) ? slider.unit : ` ${slider.unit}`.trimEnd()
  const update = () => { number.textContent = show(Number(input.value)) + unit; input.setAttribute('aria-valuetext', number.textContent) }
  update()
  input.addEventListener('input', () => { update(); onInput(Number(input.value)) })
  input.addEventListener('change', () => onRest(Number(input.value)))

  return {
    box, name: slider.name, from: slider.from, to: slider.to,
    get value() { return Number(input.value) },
    /** True when a value is where it should go. Half a step off is close enough, because the magnet can't stop in between. */
    reaches: ({ from, to }: Goal, value: number) => value >= from - slider.step / 2 - 1e-9 && value <= to + slider.step / 2 + 1e-9,
    /** Moves the magnet, as if someone dragged it. */
    async slideTo({ from: low, to: high }: Goal) {
      const goal = low <= slider.from ? slider.from : high >= slider.to ? slider.to : (low + high) / 2
      const from = Number(input.value)
      const steps = calm() ? 1 : 28
      for (let i = 1; i <= steps; i++) {
        await new Promise((done) => setTimeout(done, 24))
        input.value = String(from + (goal - from) * (1 - (1 - i / steps) ** 2))
        update()
        onInput(Number(input.value))
      }
      onRest(Number(input.value))
    },
  }
}

export type Magnet = ReturnType<typeof createSlider>
