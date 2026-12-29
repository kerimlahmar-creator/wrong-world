/** Puts the whiteboard together: the student's page, the teacher, and the markers on the tray. */
import './style.css'
import { createBoard, measureIn } from './board/board.ts'
import { createMyMarker } from './board/my-marker.ts'
import { asText } from './board/markup.ts'
import { createReader, isOwn, readScript, type Of } from './board/script.ts'
import { secondLook } from './board/second-look.ts'
import { snapshot } from './board/snapshot.ts'
import { createWriter } from './board/writing.ts'
import { askClaude, AskError, readAlong } from './claude/ask.ts'
import { use } from './claude/claude.ts'
import { setUpMic } from './claude/listen.ts'
import type { Turn, Want } from './claude/prompt.ts'
import { drawPage, EXAMPLES, PAGE, type Example } from './examples/pages.ts'
import { createStart } from './examples/start.ts'
import { language, LANGUAGES, t, translate, type Code } from './language/language.ts'
import { createMemory, firstTry, when, type World } from './memory/memory.ts'
import { setUpPage } from './page/page.ts'
import { whenWanted } from './page/phone.ts'
import { showPhoneView } from './page/phone-view.ts'
import { takePhoto } from './page/photo.ts'
import { createTyping, typedPage } from './page/typed.ts'
import { createCorrection } from './pictures/correction.ts'
import { createFriend } from './pictures/friend.ts'
import { aloud } from './teacher/aloud.ts'
import { mistakesLeft, sameMistake, type Next } from './teacher/several.ts'
import { createStrip } from './teacher/strip.ts'
import { createTeacher } from './teacher/teacher.ts'
import { createVoice, SILENCE, type Line } from './teacher/voice.ts'
import { createWatcher } from './teacher/watcher.ts'

const HAND = 'Mynerve, "Kaiti SC", KaiTi, "Segoe Print", cursive'
const STUDENT = '"Nanum Pen Script", Mynerve, cursive'
const PRINT = '"Commissioner Variable", sans-serif'

/** Claude's answers to the example pages. They were saved, so they come up at once and work without an account. */
const SAVED = import.meta.glob<string>('./examples/answers/**/*.txt', { query: '?raw', import: 'default', eager: true })
const savedAnswer = (example: string | undefined, want: Want) => SAVED[`./examples/answers/${language.now === 'en' ? '' : `${language.now}/`}${example}-${want}.txt`]

/** Said right after a button is pressed, because reading a page takes Claude a few seconds. */
const OPENING: Partial<Record<Want, string>> = { check: 'Let me take a look.', explain: 'Okay, here’s why.', answer: 'Okay, let’s fix it on your page.', again: 'Here’s a new one. No hints this time.' }

/** So many of the student's own worlds go along when Claude checks a page. */
const KNOWN = 12

/** How the student says what a line really says. */
const lineSays = (line: number | string) => t('Line {n} says', { n: line })
const isCorrection = (words: string) => new RegExp(`^${lineSays('\\d+')}\\s*\\S`).test(words)

/** What survives when claude.ai reloads this page. */
type Kept = { question?: string; example?: string; typed?: string | undefined; turns?: Turn[] }

const find = <T extends Element = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!
const enable = (button: Element, on: boolean) => button.setAttribute('aria-disabled', String(!on))
const enabled = (button: Element) => button.getAttribute('aria-disabled') !== 'true'

function start(kept: Kept) {
  const surface = find('surface')
  const lesson = find('lesson')
  const question = find<HTMLInputElement>('question')
  const card = find('card')
  const pens: Record<'check' | 'explain' | 'answer', HTMLElement> = { check: find('check'), explain: find('explain'), answer: find('answer') }

  const memory = createMemory()
  const strip = createStrip(find)
  const voice = createVoice(() => controls(), () => teacher.hold())
  const board = createBoard({ surface, above: find('above'), lesson, below: find('below'), marker: find('marker') }, measureIn(HAND))
  const teacher = createTeacher({ board, voice, strip, offers: () => {
    if (isTeaching()) return mic.ready ? [{ label: 'Say it out loud', main: true, run: mic.press }] : []
    // Handwriting is where an AI goes wrong most easily, so there's always a way to say so.
    const { about } = board
    return canMisread() && turns.at(-1)?.want === 'check' && board.lines[about]?.is === 'wrong' ? [{ label: 'You misread it', run: () => correct(about) }] : []
  }, helps: () => turns.at(-1)?.want !== 'again', onReply: (text) => (isTeaching() ? onExplained(text) : void ask('reply', text)), onWorld: remember, onChange: controls })
  const mine = createMyMarker(surface, lesson, board.work, controls)
  const friend = createFriend(find, strip, board.work, HAND)
  const correction = createCorrection(find, strip, board.work, HAND)
  const mic = setUpMic(find('mic'), () => teacher.openInput ?? question, { onStart: () => teacher.hold(), onHeard: (text) => teacher.pick(text), say: (text) => strip.show(text, 'trouble') })
  const page = setUpPage({
    say: (text) => strip.show(text),
    offer: strip.offer,
    onPage(photo, how) {
      if (photo && how === 'more') return board.work.renew(photo)
      if (!looking && how === 'fall') { startOver(); watcher.forget() }
      if (photo) board.work.show(photo, how === 'fall' ? 'fall' : 'swap')
      else { board.work.clear(); empty.show() }
      if (how === 'swap' && !turns.length) {
        if (watcher.seen) board.glance(watcher.seen) // the ticks stay while the student writes on
        watcher.changed()
      }
      controls()
    },
    onFound(fix) {
      const notMine = { label: 'That’s not my page', run: fix }
      if (watcher.on) { strip.show('Got your page. I’m watching.'); strip.offer(notMine); return watcher.now() }
      strip.show('I can see your page. Want me to watch while you work?')
      strip.offer({ label: 'Watch me work', main: true, run: () => watch(true) }, { label: 'No, I’ll ask', run: () => watch(false) }, notMine)
    },
    onChange() { changed = true; controls() },
    onPhoneFound() { if (surface.dataset.page === 'empty' && !turns.length && find('said').childElementCount === 1) { strip.clear(); greet() } },
  })

  /** Looks along while the student is still writing. A lesson on the board comes first. */
  const watcher = createWatcher({
    async look(signal) {
      const { photo } = page
      if (!photo || turns.length || running) return null
      const blocks = readScript(await readAlong({ width: photo.width, height: photo.height, file: await photo.file() }, signal))
      return {
        lines: blocks.filter((block) => block.kind === 'read'),
        marks: blocks.flatMap((block) => (block.kind === 'mark' ? [block.box] : [])),
        hint: blocks.find((block) => block.kind === 'say')?.text ?? '',
      }
    },
    onSeen(seen, { fresh, speak, solved }) {
      if (turns.length || running) return
      board.quotes = true
      board.glance(seen)
      if (speak) say(seen.hint)
      // The hint is about the last wrong line, so that's the one they get to see.
      const line = seen.lines.findLast(({ is }) => is === 'wrong')?.text ?? ''
      if (fresh) strip.offer({ label: 'Show me that world', main: true, run: () => void ask('check', '', { about: { line } }) }, { label: 'I’ll find it', run: () => { strip.offer(); strip.show('Okay. I’m still watching.') } })
      if (solved) { strip.offer(); strip.show('That’s it. Keep going.') }
      controls()
    },
    onTrouble(error) { showWatch(); trouble(error.message, () => watch(true)) },
  })

  /** What's been said and drawn, so Claude can go on from there. */
  let turns: Turn[] = []
  let example: Example | null = null
  /** Set while Claude is answering. */
  let running: AbortController | null = null
  /** True until the first part of Claude's answer is in. */
  let waiting = false
  /** What the student wrote to get the answer that's still to come. */
  let asked = ''
  /** True while the page takes a new photo for a question, and not because the student picked another page. */
  let looking = false
  /** True when the page on the desk is no longer the one on the board. */
  let changed = false
  /** The last part of the lesson that the student was offered something after. */
  let wrapped: Turn | undefined
  /** The wrong world that the lesson on the board is about. */
  let here: World | null = null
  /** The worlds that Claude was told about, because it calls them by their number. */
  let told: readonly World[] = []
  /** Lines that didn't add up when normal code looked at them, and that Claude has looked at again since then. */
  let settled = new Set<string>()
  /** The mistake whose lesson starts over in another language. */
  let repeated: Next | null = null
  /** Asks the last thing once more. */
  let onceMore = () => {}

  /** The examples are always read right, and what was typed goes to Claude letter by letter. */
  const canMisread = () => !example && page.photo?.typed === undefined
  /** True for a part of an example lesson that has been on the board already. There's only one of each. */
  const played = (want: Want) => example !== null && turns.some((turn) => turn.want === want)
  /** The right answer comes after one guess, and a wrong guess is fine too. Skipping isn't one. */
  function tried(): boolean {
    const lesson = turns.map(({ script }) => script).join('')
    const answers = [...lesson.matchAll(/<answer>(.*?)<\/answer>/gs)].map(([, said]) => said!)
    if (answers.some(isOwn)) return true
    // When there was nothing to guess, it's enough to have seen it all and moved what there was to move.
    const questions = lesson.split('<ask').length - 1
    return !teacher.busy && answers.filter((said) => said === '(done)').length === questions
  }

  /** Nothing on the page is wrong. Then there's no right answer to show, but there can be another way to get there. */
  const allRight = () => running === null && board.lines.length > 0 && board.lines.every(({ is }) => is === 'right')

  /** Shows the buttons that make sense right now. */
  function controls() {
    const free = running === null
    const checked = turns.some((turn) => turn.want === 'check')
    enable(pens.check, free && (page.photo !== null || page.live || page.opening !== null))
    enable(pens.explain, free && checked && !played('explain'))
    enable(pens.answer, free && checked && !played('answer') && (allRight() || tried()))
    const [fix, other] = pens.answer.children as unknown as [HTMLElement, HTMLElement]
    fix.hidden = !(other.hidden = !allRight())
    enable(find('send'), free || teacher.asking)
    question.placeholder = teacher.hasBoxes ? t('Say your pick, or ask anything') : mine.used ? t('Ask about what you drew') : question.getAttribute('aria-label')!
    find('voice').hidden = !voice.offered
    find('voice').setAttribute('aria-pressed', String(voice.on))
    find('go-on').hidden = !teacher.held
    find('stop').hidden = teacher.held || !(waiting || voice.talking || (turns.length > 0 && teacher.busy && !teacher.asking))
    surface.toggleAttribute('data-lesson', turns.length > 0 || waiting)
    showWatch()
    const typed = page.photo?.typed !== undefined
    find('edit').hidden = !typed
    find('paper').hidden = board.work.empty || typed
    find('paper').setAttribute('aria-pressed', String(board.work.paper))
    if (!free || teacher.busy) return
    const last = turns.at(-1)
    if (changed) {
      changed = false
      wrapped = last
      strip.show('Your page changed. Want me to look again?')
      strip.offer({ label: 'Look again', main: true, run: () => (watcher.on ? watchAgain() : void ask('check')) })
    } else if (last && last !== wrapped) {
      wrapped = last
      if (last.want === 'again') wrapUp(last)
      else {
        const more = !played('again') && turns.some(({ script }) => script.includes('<read'))
        const [mistake] = left()
        const line = last.want === 'check' && lookTwice()
        const next = [
          ...(line ? [{ label: 'Look at that line', main: true, run: () => { settled.add(line); void ask('check', '', { about: { line } }) } }] : []),
          ...(mistake ? [{ label: 'Next mistake', main: !line, run: () => goTo(mistake) }] : []),
          ...(more ? [{ label: 'Try one like it', main: !mistake && !line, run: () => void ask('again') }] : []),
          ...takeAlong(),
          ...backToWork(),
        ]
        if (next.length) strip.offer(...next)
      }
    }
  }

  /** Normal code works out what it can, so it isn't only Claude's word. Hands back a line that Claude called right, but that doesn't add up. */
  function lookTwice(): string | null {
    const look = secondLook(board.lines, settled)
    if (!look) return null
    if (look.kind === 'fits') { strip.show(t('I also put {value} back in for {letter}. Both sides are {both}.', look)); return null }
    const { line, ...numbers } = look
    const text = look.kind === 'sum' ? t('Wait. One line doesn’t add up for me: one side is {one}, and the other is {other}.', numbers)
      : t('Wait. When I put {value} back in for {letter}, one side is {one}, and the other is {other}.', numbers)
    strip.show(text)
    board.add({ kind: 'say', text, at: line.box, source: '' }) // the marker points at it
    return line.text
  }

  /** A picture for a friend, who has to find the mistake, and a sheet for a teacher. There has to be a wrong world to show. */
  function takeAlong() {
    const [world, riddle] = [here, board.riddle]
    if (!world || !riddle) return []
    const all = { ...riddle, then: t(world.then), idea: t(world.idea) }
    // How they explained it to a friend is a good start for the sheet.
    const explained = turns.filter(({ want }) => want === 'teach').flatMap(({ script }) => readScript(script))
    const said = explained.findLast((block) => block.kind === 'answer' && isOwn(block.text))
    return [
      { label: 'Challenge a friend', run: () => friend.show(all) },
      { label: 'Write my correction', run: () => correction.show(all, said?.kind === 'answer' ? said.text : '') },
    ]
  }

  /* ---------- The student is the teacher ---------- */

  const isTeaching = () => turns.at(-1)?.want === 'teach'
  /** True when Claude can listen. */
  let canAsk = false
  void use('sample').then((sample) => { canAsk = sample !== null })

  /** Teaches something that didn't come from Claude. */
  function teachMyself(turn: Turn, script: string) {
    wrapped = undefined // this part isn't over yet
    teacher.cut()
    teacher.begin(turn)
    readScript(script).forEach(teacher.push)
    teacher.end()
    controls()
  }
  /** The student got out of a wrong world. Now they explain the way out to a friend who's still in it. */
  function swapRoles({ then }: World) {
    const turn: Turn = { want: 'teach', script: '' }
    turns.push(turn)
    board.follow()
    teachMyself(turn, `<title>${t('You’re the teacher now')}</title><ask>${asText(t('A friend is stuck in the world where {then}. What do you tell them?', { then: t(then) }))}</ask>`)
  }
  /** Claude listens as that friend. Without Claude, the student compares it with the idea. */
  function onExplained(words: string) {
    if (canAsk || !here) return void ask('teach', words)
    const idea = t(here.idea)
    teachMyself(turns.at(-1)!, `<say>${t('Here’s how I’d say it. Did yours say that too?')}</say><write color="green">${asText(t('{idea}.', { idea: `${idea[0]!.toUpperCase()}${idea.slice(1)}` }))}</write>`)
  }

  /* ---------- Watching the student work ---------- */

  function showWatch() { find('watch').setAttribute('aria-pressed', String(watcher.on)) }
  /** `on` is what the student wants. */
  function watch(on: boolean) {
    if (on && askAboutVoice(() => watch(true))) return
    watcher.on = on
    strip.offer()
    strip.show(on ? 'I’m watching. Write as usual. I’ll only speak up when a line looks off.' : 'Okay. Press “Check my work” when you’re ready.')
    if (on && turns.length) watchAgain()
    else watcher.now()
    controls()
  }
  /** The lesson goes away, and the student writes on. */
  function watchAgain() {
    startOver()
    strip.clear()
    strip.show('I’m watching. Write as usual.')
    page.release()
    watcher.now()
  }
  const backToWork = () => (watcher.on && page.live ? [{ label: 'Back to my page', run: watchAgain }] : [])

  /* ---------- What the page remembers ---------- */

  /** The student ended up in a wrong world. */
  function remember({ text: then, subject, idea, again }: Of<'world'>) {
    const line = board.lines[board.about]?.text ?? ''
    here = memory.visit({ then, subject, idea, line, ...(example && { example: example.id }) }, told[again - 1])
  }

  /** After a new problem: did they stay out of that world, and when does it come back? */
  function wrapUp({ script, world: id }: Turn) {
    const world = memory.find(id)
    const right = firstTry(script)
    if (world && right !== null) {
      const { due } = memory.score(world, right)
      const then = t(world.then)
      say(!right ? t('You ended up in the world where {then} again. That’s okay, I’ll bring it back {when}.', { then, when: when(due!) })
        : due === null ? t('You stayed out of the world where {then} again. I think you’re out for good.', { then })
        : t('You stayed out of the world where {then}. I’ll bring it back {when}, to see if it sticks.', { then, when: when(due) }))
    }
    const next = memory.due.find((other) => other.id !== id)
    const alone = !turns.some(({ want }) => want === 'check')
    strip.offer(
      ...(alone && next ? [{ label: 'Next one', main: true, run: () => tryAgain(next) }] : []),
      // Somebody who got it right on the first try can explain it to others.
      ...(world && right ? [{ label: 'Let me explain it', main: !alone, run: () => swapRoles(world) }] : []),
      ...(alone ? [{ label: 'Done', main: !next, run: startOverOnSamePage }] : []),
      ...(!alone && !example ? [{ label: 'Try another one', run: () => void ask('again') }] : []),
      ...(!alone ? backToWork() : []),
    )
  }

  /** One new problem about a mistake from another day. */
  function tryAgain(world: World) {
    startOver()
    strip.clear()
    void ask('again', '', { world })
  }

  /* ---------- More than one mistake on a page ---------- */

  const left = () => mistakesLeft(turns.map(({ script }) => script))
  /** The page has been read already, so the next lesson can start right away. */
  function goTo(mistake: Next) {
    card.hidden = true
    void ask('check', '', { about: mistake })
  }

  function clear() {
    board.wipe()
    turns = []
    here = null
    card.hidden = true
    changed = false
  }

  /** Claude's answer isn't needed anymore. */
  function giveUp() {
    running?.abort()
    running = null
    waiting = false
    board.scan(false)
    strip.wait(null)
    teacher.cut()
  }

  /** For a new page, or none at all. */
  function startOver() {
    giveUp()
    clear()
    settled = new Set()
    example = null
    controls()
  }

  function greet() {
    const [world] = memory.due
    if (world) {
      const last = { subject: t(world.subject), when: when(world.last) }
      strip.show(world.subject ? t('Welcome back! You ended up in a wrong world in {subject} {when}. Would you still end up there?', last)
        : t('Welcome back! You ended up in a wrong world {when}. Would you still end up there?', last))
      return strip.offer({ label: 'Let’s see', main: true, run: () => tryAgain(world) }, { label: 'Not now', run: () => strip.offer() })
    }
    strip.show(find('use-phone').hidden ? 'Hi! Show me your page, and we’ll go through it together.' : 'Hi! Lean your phone on something next to your page, and we’ll go through it together.')
  }
  function welcome() {
    empty.show()
    greet()
  }

  /** Something the teacher says that isn't part of a lesson. */
  function say(sentence: string): Line {
    const text = t(sentence)
    strip.show(text)
    return voice.say(aloud(text))
  }

  /* ---------- Asking Claude ---------- */

  function trouble(message: string, retry: () => void) {
    strip.show(message, 'trouble')
    strip.offer({ label: 'Try again', main: true, run: retry })
  }

  /** Nothing to check yet, so it says how to change that. */
  function needPage() {
    say('Show me a page first. Use your phone as a camera, or pick a photo.')
    strip.offer({ label: 'Use a camera', main: true, run: () => find('use-camera').click() }, { label: 'Choose a photo', run: () => find('use-file').click() })
  }

  /** The first time, the student decides if the teacher talks. True when that has to be answered first. */
  function askAboutVoice(then: () => void): boolean {
    if (!voice.offered || voice.chosen !== null) return false
    strip.show('Should I talk out loud, or just write?')
    const pick = (on: boolean) => () => { voice.choose(on); then() }
    strip.offer({ label: 'Talk to me', main: true, run: pick(true) }, { label: 'Just write', run: pick(false) })
    return true
  }

  /**
   * `words` are the student's own: a question, an answer, or what a line really says. `world` is one from another day.
   * `about` is the mistake that a check should be about, when it isn't just the first one.
   */
  async function ask(want: Want, words = '', { world = null, about = null }: { world?: World | null; about?: Next | { line: string } | null } = {}) {
    if (page.opening) await page.opening
    // While Claude is still writing, only the student's own words come in between.
    const answers = want === 'reply' || want === 'teach'
    if (running && !(words && (answers || teacher.asking))) return
    onceMore = () => void ask(want, words, { world, about })
    if (askAboutVoice(onceMore)) return
    const otherWay = allRight()
    watcher.rest()
    running?.abort()
    const now = running = new AbortController()
    const { signal } = now
    teacher.cut()
    mic.stop()
    card.hidden = true
    strip.offer()
    asked = answers ? '' : words // an answer is on the board already
    if (asked) {
      strip.show(asked, 'student')
      if (question.value.trim() === asked) question.value = ''
    }

    try {
      if (want === 'check' && !page.photo && !page.live) return needPage()
      const start = about && 'start' in about ? about.start : ''
      const opening = start && about !== repeated ? 'Okay, on to the next one.' : want === 'answer' && otherWay ? 'You got it. Here’s another way.' : OPENING[want]
      const first = opening ? say(opening) : SILENCE
      waiting = true
      controls()
      const saved = savedAnswer(world ? world.example : example?.id, want)

      let photo = page.photo
      if (!saved && !world && !start && (want === 'check' || !photo)) {
        if (page.byPhone) strip.wait('Taking a photo with your phone…')
        looking = true
        photo = await page.look().finally(() => { looking = false })
      }
      if (signal.aborted) return
      if (want === 'check' && !photo) return needPage()

      // The picture of the board goes along when the student drew something on it.
      const drawn = mine.used ? await snapshot(surface, HAND) : null
      const before = want === 'check' && !start ? turns.find((turn) => turn.want === 'check')?.script : undefined
      if (want === 'check' && words && here) memory.undo() // that line was misread, so they were never in that world
      if (want === 'check' || !turns.length) clear()
      here = world ?? here
      told = world ? [world] : want === 'check' ? memory.all.filter((one) => !one.example).slice(-KNOWN) : []
      const earlier = [...turns]
      const turn: Turn = { want, question: asked || undefined, script: start && `${start}\n`, ...(want === 'again' && here && { world: here.id }) }
      turns.push(turn)
      board.follow()
      board.quotes = canMisread()
      readScript(start).forEach(board.add) // the ticks and rings are still true
      board.finish()
      teacher.begin(turn, first.over)
      if (saved) {
        readScript(saved).forEach(teacher.push)
        teacher.end()
        return
      }

      strip.wait(want === 'check' && !start ? 'Reading your page…' : 'Thinking…')
      if (want === 'check' && !start) board.scan(true)
      const read = createReader((block) => {
        if (waiting) { waiting = false; strip.wait(null); board.scan(false); controls() }
        teacher.push(block)
      })
      const script = await askClaude({
        want, question: words, turns: earlier, before, ...about, been: want === 'teach' && here ? [here] : told, signal, board: drawn,
        photo: photo && { width: photo.width, height: photo.height, typed: photo.typed, file: await photo.file() },
        onText(answer) { if (!signal.aborted) read(answer) },
      })
      if (signal.aborted) return
      read(script, true)
      if (waiting) throw new AskError('Claude answered, but there was nothing to draw. Try again.')
      teacher.end()
    } catch (error) {
      const { message } = error as Error
      if (signal.aborted) return
      board.scan(false)
      const sayWhy = () => { if (message) trouble(message, onceMore) }
      // Whatever came through is still worth seeing first.
      if (!waiting) { teacher.end(); return void teacher.done().then(sayWhy) }
      teacher.cut()
      if (!turns.at(-1)?.script) turns.pop()
      sayWhy()
    } finally {
      if (running === now) { running = null; waiting = false; strip.wait(null); board.scan(false); controls() }
    }
  }

  /** Stops waiting for Claude, or pauses the lesson. */
  function stop() {
    if (!waiting) return teacher.hold()
    giveUp()
    question.value ||= asked
    if (!turns.at(-1)?.script) turns.pop()
    if (!board.lines.length && !turns.length) page.release()
    controls()
  }

  /* ---------- The tray and the strip ---------- */

  for (const want of ['check', 'explain', 'answer'] as const) {
    pens[want].addEventListener('click', () => {
      surface.focus({ preventScroll: true }) // so Enter goes on with the lesson, and doesn't press this again
      if (enabled(pens[want]) || (want === 'check' && page.opening)) void ask(want)
      else if (running) return
      else if (!enabled(pens.check)) { teacher.cut(); needPage() }
      else if (!turns.some((turn) => turn.want === 'check')) strip.show('First press “Check my work”.')
      else if (want === 'answer' && !played('answer') && !tried()) {
        strip.show('Take one guess first, even a wrong one. Then I’ll show you.')
        if (!teacher.busy) strip.offer({ label: 'Show it anyway', run: () => void ask('answer') })
      }
    })
  }
  find('ask').addEventListener('submit', (event) => {
    event.preventDefault()
    const words = question.value.trim()
    if (!words) return question.focus()
    // A line that was read wrong is checked again. And while the teacher waits for an answer, that's what this is.
    if (!example && board.lines.length && isCorrection(words)) void ask('check', words)
    else if (teacher.answer(words)) question.value = ''
    else if (enabled(find('send'))) void ask('ask', words)
  })
  find('wipe').addEventListener('click', () => {
    startOverOnSamePage()
    void page.forgetPhonePhotos()
  })
  function startOverOnSamePage() {
    const same = example
    startOver()
    example = same
    page.release()
    strip.clear()
    if (watcher.on && page.live) { strip.show('All clean. I’m still watching.'); watcher.now() }
    else if (page.photo) strip.show('All clean. Press “Check my work” when you’re ready.')
    else if (!page.live) welcome()
    controls()
  }
  find('stop').addEventListener('click', stop)
  find('go-on').addEventListener('click', () => teacher.goOn())
  find('voice').addEventListener('click', () => voice.choose(!voice.on))
  find('mine').addEventListener('click', () => { mine.on = !mine.on; find('mine').setAttribute('aria-pressed', String(mine.on)) })
  find('watch').addEventListener('click', () => watch(!watcher.on))
  find('paper').addEventListener('click', () => { board.work.paper = !board.work.paper; controls() })

  // A click on the board goes on to the next thing, for people who don't want to wait.
  surface.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('.line, #card')) card.hidden = true
    if (!mine.on && !(event.target as Element).closest('button, input, select, label, a, form')) teacher.skip()
  })
  addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.target === surface || event.target === document.body)) teacher.skip() })

  // A click on a line shows how Claude read it.
  board.onLine = (line, index, { part, x, y, height }) => {
    find('card-text').replaceChildren(board.still(line.text, 420, 24))
    card.hidden = false
    const top = part.offsetTop + y + height + 10
    Object.assign(card.style, { left: `${Math.max(8, Math.min(part.offsetLeft + x, surface.clientWidth - card.offsetWidth - 8))}px`, top: `${top}px` })
    find('misread').onclick = () => correct(index)
    find('misread').hidden = !canMisread()
    const mistake = running ? undefined : left().find((next) => next.line === line.text)
    find('show-world').hidden = !mistake
    find('show-world').onclick = () => { if (mistake) goTo(mistake) }
  }
  /** The student writes what a line really says. */
  function correct(index: number) {
    card.hidden = true
    question.value = `${lineSays(index + 1)} `
    question.focus()
  }

  /* ---------- The student's language ---------- */

  const languages = find<HTMLSelectElement>('language')
  languages.append(...Object.entries(LANGUAGES).map(([code, { name }]) => Object.assign(new Option(name, code), { lang: code })))
  languages.addEventListener('change', () => speak(languages.value as Code))
  function translatePage() {
    languages.value = document.documentElement.lang = language.now
    document.querySelectorAll('main').forEach(translate)
  }
  /** What's on the board already stays the way it is, unless the student wants to start over. */
  function speak(next: Code) {
    language.now = next
    translatePage()
    if (waiting) { stop(); question.value = ''; return onceMore() } // it hasn't said anything yet
    if (surface.dataset.page === 'empty' && !turns.length) { strip.clear(); return welcome() }
    teacher.hold()
    strip.show('Okay, I speak English now.')
    const check = turns.find(({ want }) => want === 'check')
    if (check) {
      const again = () => { giveUp(); repeated = example ? null : sameMistake(check.script); void ask('check', '', { about: repeated }) }
      strip.offer({ label: 'Start over in English', main: true, run: again }, { label: 'Go on from here', run: () => { strip.offer(); teacher.goOn() } })
    }
    controls()
  }

  /* ---------- Example pages ---------- */

  const hand = createWriter(measureIn(STUDENT))
  function open(next: Example) {
    page.give(takePhoto(drawPage(next, hand, { hand: STUDENT, print: PRINT }), PAGE.width, PAGE.height), '', false)
    example = next
  }
  /** Homework that the student types instead of showing it. */
  const typing = createTyping(find, (text) => page.give(typedPage(text, PRINT), 'Got it. Press “Check my work” when you’re ready.', false))
  addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (text.trim() && !page.photo && !(event.target as Element).closest('input, textarea, dialog')) { event.preventDefault(); typing.open(text) }
  })
  const empty = createStart(find, { student: hand, draw: board.draw }, memory, {
    onVisit(next) { open(next); surface.focus({ preventScroll: true }); void ask('check') },
    onTry: tryAgain,
    onForget() {
      const undo = memory.forget()
      empty.show()
      strip.show('Forgotten. I don’t know your mistakes anymore.')
      strip.offer({ label: 'Undo', run: () => { undo(); strip.clear(); welcome() } })
    },
  })
  const before = EXAMPLES.find(({ id }) => id === kept.example)
  if (before) open(before)
  if (kept.typed) typing.put(kept.typed)

  window.claude?.hot?.snapshot?.((): Kept => ({ question: question.value, example: example?.id, typed: page.photo?.typed, turns }))
  question.value = kept.question ?? ''
  board.quotes = canMisread()
  if (kept.turns?.length) {
    for (const turn of kept.turns) { turns.push(turn); if (turn.question) strip.show(turn.question, 'student'); teacher.restore(turn) }
  } else if (!page.photo) welcome()
  translatePage()
  controls()

  // A phone shows this whiteboard like a computer does, until my computer needs a camera.
  if (matchMedia('(pointer: coarse)').matches) void whenWanted(() => {
    if (surface.dataset.page === 'page' || turns.length) return
    if (surface.dataset.page !== 'empty') page.empty() // its own camera was on
    showPhoneView()
  })
}

const fonts = Promise.all([`20px ${HAND}`, `20px ${STUDENT}`, `20px ${PRINT}`, `600 20px ${PRINT}`].map((font) => document.fonts.load(font, 'aθế')))
const boot = (kept: unknown) => void fonts.catch(() => {}).then(() => start((kept ?? {}) as Kept))
const hot = window.claude?.hot
if (hot?.ready) hot.ready(boot)
else boot(hot?.data)
