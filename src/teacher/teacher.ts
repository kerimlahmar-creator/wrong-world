/**
 * Plays Claude's answer the way a teacher would: says a line and draws while talking,
 * then asks something and waits. Nothing after a question shows before the student answered it.
 */
import type { Board } from '../board/board.ts'
import type { Question } from '../board/question.ts'
import { asText } from '../board/markup.ts'
import { isOwn, NOT_SURE, readScript, type Block, type Of } from '../board/script.ts'
import { t } from '../language/language.ts'
import { aloud } from './aloud.ts'
import { isUnsure, pickOf } from './pick.ts'
import type { Offer, Strip } from './strip.ts'
import { SILENCE, timeToSay, type Line, type Voice } from './voice.ts'

/** A lesson, or a part of one. `script` is only what the student has seen so far, with their answers in it. */
export type Shown = { script: string }

/** About how long the marker needs for something, in seconds. */
function timeToDraw(block: Block): number {
  if (block.kind === 'picture') return 1 + block.tag.inside.length * 0.24
  if (['say', 'slider', 'answer', 'world'].includes(block.kind)) return 0
  return 'text' in block && block.kind !== 'read' ? 0.5 + block.text.length * 0.025 : 0.4
}

export function createTeacher({ board, voice, strip, offers, helps, onReply, onWorld, onChange }: {
  board: Board; voice: Voice; strip: Strip
  /** More buttons that go with a question. */
  offers(): Offer[]
  /** False while a student shows what stuck. Then there are no hints. */
  helps(): boolean
  /** Hears the student's own words, for Claude to react to. */
  onReply(text: string): void
  /** Hears which wrong world the student ended up in. */
  onWorld(world: Of<'world'>): void
  onChange(): void
}) {
  let queue: Block[] = []
  let shown: Shown = { script: '' }
  /** Goes up when a lesson is over, so an old one can't go on by accident. */
  let lesson = 0
  let ended = true
  let held = false
  let wake = () => {}
  let last: Line = SILENCE
  /** The next line, handed to the voice early, so there's no hole between two lines. */
  let early: { block: Block; line: Line } | null = null
  let open: Question | null = null
  let finished = () => {}
  let lastSaid = ''
  let since = 0
  /** True when the last line was about something on the student's page. */
  let pointing = false

  const change = () => new Promise<void>((done) => { wake = done })

  function say(text: string, gap = 0): Line {
    return voice.say(aloud(text), gap)
  }

  /** While one line is being said, the voice can get the next one ready. */
  function prepareNext() {
    if (!voice.on || early || held || last === SILENCE) return
    let drawing = board.left
    for (const block of queue) {
      if (block.kind === 'ask') return
      if (block.kind === 'say') {
        const talking = Math.max(0, timeToSay(lastSaid) - (Date.now() - since) / 1000)
        const gap = drawing - talking + 0.35
        if (gap < 2) early = { block, line: say(block.text, Math.max(0.35, gap)) }
        return
      }
      drawing += timeToDraw(block)
    }
  }

  async function teach(mine: number) {
    const over = () => mine !== lesson
    for (;;) {
      while (held || (!queue.length && !ended)) {
        const patience = held ? 0 : window.setTimeout(() => { if (!over() && !voice.talking && !board.drawing) strip.wait('Thinking…') }, 2500)
        await change()
        clearTimeout(patience)
        if (over()) return
      }
      const block = queue[0]
      if (!block) break

      if (block.kind === 'say') {
        if (early?.block !== block) {
          await last.over
          await board.done()
          if (over()) return
          if (held) continue
          early = { block, line: say(block.text) }
        }
        const { line } = early
        const began = await line.began
        if (over()) return
        early = null
        if (!began) continue // stopped before it began, so it's still to come
        queue.shift()
        last = line
        lastSaid = aloud(block.text)
        since = Date.now()
        pointing = block.at !== null
        shown.script += `${block.source}\n`
        strip.show(lastSaid)
        board.add(block)
        prepareNext()
      } else if (block.kind === 'ask') {
        await last.over
        await board.done()
        if (over()) return
        if (held) continue
        queue.shift()
        if (!(await ask(block, over))) return
      } else {
        // The teacher finishes a sentence before going back to the student's page, or wiping off the question it was about.
        const spot = block.kind === 'mark' || block.kind === 'note' || block.kind === 'fix' ? block.box : null
        if ((spot && !pointing && board.isAway(spot)) || (block.kind === 'picture' && board.isFull)) {
          await last.over
          await board.done()
          if (over()) return
          if (held) continue
        }
        queue.shift()
        if (block.kind === 'answer') continue // only the student answers
        shown.script += `${block.source}\n`
        if (block.kind === 'world') onWorld(block)
        else board.add(block)
      }
    }
    await last.over
    await board.done()
    if (!over()) { finished(); onChange() }
  }

  /** False when Claude has to go on from here, because the student said something of their own. */
  async function ask(block: Of<'ask'>, over: () => boolean): Promise<boolean> {
    const question = open = board.add(block)!
    pointing = false
    shown.script += `${block.source}\n`
    if (block.text) { lastSaid = aloud(block.text); last = say(block.text); strip.show(lastSaid) }
    const magnet = block.goal && board.magnet(block.goal.slider)
    const isThere = (value: number) => Boolean(block.goal && magnet?.reaches(block.goal, value))
    let helped = false
    board.onRest = (name, value) => { if (name === block.goal?.slider && isThere(value)) question.skip() }
    const offer = () => strip.offer(
      ...offers(),
      // As long as two wrong picks are left, crossing one out doesn't give the answer away.
      ...(helps() && question.wrong.length > 1 ? [{ label: 'I’m not sure', run: question.unsure }] : []),
      ...(voice.on ? [{ label: 'Say it again', run: () => { last = say(block.text) } }] : []),
      ...(magnet ? [{ label: 'Do it for me', run: () => { helped = true; void magnet.slideTo(block.goal!).then(question.skip) } }] : [{ label: 'Skip', run: question.skip }]),
    )
    offer()
    onChange()
    if (!matchMedia('(pointer: coarse)').matches) question.input?.focus({ preventScroll: true })

    const graded = block.choices.some((choice) => choice.right)
    let reply: string | null = null
    for (;;) {
      // They may have dragged it there before being asked.
      const given = magnet && isThere(magnet.value) ? null : await question.next()
      if (over()) return false
      if (given === null) { shown.script += `<answer>(${magnet && !helped ? 'done' : 'skipped'})</answer>\n`; break }
      shown.script += `<answer>${asText(given)}</answer>\n`
      const unsure = given === NOT_SURE
      const choice = unsure ? question.wrong[0] : block.choices.find(({ text }) => text === given)
      if (!choice) { question.write(given, board.roomFor(question)); strip.show(given, 'student'); reply = given; break }
      const right = choice.right || !graded
      question.judge(choice.text, right)
      if (!graded) {
        // A guess that nothing comes after is something Claude wants to hear.
        while (!queue.length && !ended) { await change(); if (over()) return false }
        if (!queue.length) reply = given
      }
      const words = unsure ? t('Not this one. {why}', { why: choice.say }).trim() : choice.say
      if (words) { lastSaid = aloud(words); voice.stop(); last = say(words); strip.show(lastSaid) }
      if (right) break
      offer()
    }
    question.close()
    open = null
    strip.offer()
    onChange()
    if (reply === null) return true
    queue = []
    onReply(reply)
    return false
  }

  const teacher = {
    /** Starts a new part of the lesson when `ready` is done. Call `cut` first, to drop what the last part still had to say. */
    begin(next: Shown, ready: Promise<void> = Promise.resolve()) {
      shown = next
      ended = held = false
      const mine = ++lesson
      void ready.then(() => { if (mine === lesson) void teach(mine) })
    },
    push(block: Block) { queue.push(block); prepareNext(); wake() },
    /** Call this when the whole answer is in. */
    end() { ended = true; wake() },
    /** Resolves when everything has been said and drawn, or never when something else comes first. */
    done: () => new Promise<void>((done) => { finished = done }),

    /** Drops what's still to come, and finishes what's being drawn. */
    cut() {
      lesson++
      queue = []
      early = null
      last = SILENCE
      open?.close()
      open = null
      finished = () => {}
      held = false
      ended = true
      voice.stop()
      board.finish()
      strip.offer()
      wake()
    },
    /** Quiet for a moment. "Go on" picks it up again, if there's something left to say or draw. */
    hold() {
      if (held) return
      held = open === null && (!ended || queue.length > 0)
      early = null
      voice.stop()
      board.finish()
      onChange()
    },
    goOn() { held = false; onChange(); wake() },
    /** For people who don't want to wait for the marker. */
    skip() { board.finish(); voice.skip() },
    /** Presses a box for someone who says or types what's in it. False when it's not clear which one, or if it's an answer at all. */
    pick(text: string): boolean {
      if (!open?.block.choices.length) return false
      const choice = pickOf(open.block.choices, text)
      if (choice) open.pick(choice)
      else if (isUnsure(text) && helps() && open.wrong.length > 1) open.unsure()
      else return false
      return true
    },
    /** The student's own words, typed or said somewhere else on the page. False when nobody asked. */
    answer(text: string): boolean {
      if (teacher.pick(text)) return true
      if (!open?.input) return false
      open.input.value = text
      open.input.form!.requestSubmit()
      return true
    },

    get busy() { return !ended || queue.length > 0 || open !== null || voice.talking || board.drawing },
    get held() { return held },
    /** True while a question waits for an answer. */
    get asking() { return open !== null },
    get openInput() { return open?.input ?? null },
    /** True while there are boxes to pick from. */
    get hasBoxes() { return Boolean(open?.block.choices.length) },

    /** Puts an earlier lesson back on the board, all at once. */
    restore({ script }: Shown) {
      let question: Question | null = null
      for (const block of readScript(script)) {
        if (block.kind !== 'answer') { const next = board.add(block); if (next) { question?.close(); question = next }; if (block.kind === 'say') strip.show(aloud(block.text)); continue }
        if (!question || (!isOwn(block.text) && block.text !== NOT_SURE)) continue
        const { choices } = question.block
        const choice = block.text === NOT_SURE ? question.wrong[0] : choices.find(({ text }) => text === block.text)
        if (choice) question.judge(choice.text, choice.right || !choices.some(({ right }) => right))
        else question.write(block.text, board.roomFor(question))
      }
      question?.close()
      board.finish()
    },
  }
  return teacher
}

export type Teacher = ReturnType<typeof createTeacher>
