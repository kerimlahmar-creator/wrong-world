/** The whole whiteboard in Chrome, used the way a student would. Claude, the voice, the microphone and the camera are pretend ones. */
import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { withCamera, type Scene } from './fake-camera.ts'
import { withClaude } from './fake-claude.ts'

const answer = (name: string) => readFileSync(`src/examples/answers/${name}.txt`, 'utf8')
const PHOTO = 'tests/photos/page.jpg'
const LINE = '<read box="143,276,533,334" is="wrong">(x + 3)^2 = x^2 + 3^2</read>'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** Makes this page a phone: a finger instead of a mouse, and a narrow screen. */
async function asPhone(page: Page) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await session.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
}

/** Picks a class on the empty board, and visits its world. */
async function visit(page: Page, subject: string) {
  await button(page, subject).click()
  await button(page, 'Visit this world').click()
}
const check = (page: Page) => button(page, 'Check my work').click()
const calls = (page: Page) => page.evaluate(() => (window as any).calls as { prompt: string; image: number[]; images: number[][]; filled: number[] }[])
const spoken = (page: Page) => page.evaluate(() => (window as any).spoken as string[])
const said = (page: Page) => page.locator('#said p').last()
/** What the sign next to the camera's picture says, and whether it's gray, yellow or green. */
async function reads(page: Page, level: 'wait' | 'fix' | 'good', text: string, sign = '#sign') {
  await expect(page.locator(sign)).toContainText(text, { timeout: 45_000 })
  await expect(page.locator(sign)).toHaveAttribute('data-level', level)
}

/** Skips ahead until the teacher asks something, or is done. */
async function skip(page: Page) {
  await expect(async () => {
    await page.locator('#surface').press('Enter')
    expect(await page.locator('#offers button').count() > 0 || await page.locator('#stop').isHidden()).toBe(true)
  }).toPass({ intervals: [50] })
}
async function show(page: Page, photo = PHOTO) {
  await page.locator('#file').setInputFiles(photo)
  await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page')
}

/** The classes on the empty board, and the names of their lessons. */
const CLASSES = { Physics: 'ramp', Algebra: 'square', Chemistry: 'water', Calculus: 'slope', English: 'backpack' }
const SUBJECTS = Object.keys(CLASSES)

/** The algebra lesson asks to make x zero, and then bigger again. */
async function dragTwice(page: Page) {
  for (const key of ['Home', 'End']) {
    await page.locator('.slider input').press(key)
    await skip(page)
  }
}

test.beforeEach(({ page }) => { page.on('pageerror', (error) => { throw error }) })

test.describe('the empty board', () => {
  /** The sentence, a line of homework and both of its worlds are there, with nothing half drawn. */
  const isWhole = async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Somewhere, your answer is right.' })).toBeVisible()
    await expect(page.locator('#classes [id^=example]')).toHaveText(SUBJECTS)
    await expect(page.locator('#scene figcaption b')).toHaveText(['Your world', 'The real world'])
    await expect(page.locator('#slip path[stroke="#d92f2b"]')).toHaveCount(1) // the ring around the mistake
    await expect(page.locator('#start [clip-path^="url(#reveal"], #start [visibility="hidden"], #start [stroke-dasharray]')).toHaveCount(0)
  }

  // A school laptop, a bigger one, and a screen for the video.
  for (const [width, height] of [[1366, 633], [1440, 760], [1920, 1000]] as const) {
    test(`says what this is and shows every class, all at once at ${width} by ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await isWhole(page)
      for (const subject of SUBJECTS) {
        await button(page, subject).click()
        await expect(button(page, subject)).toHaveAttribute('aria-pressed', 'true')
        for (const part of ['#headline', '#invite', '#slip', '#if', '#visit', '#scene figure >> nth=0', '#scene figure >> nth=1']) await expect(page.locator(part)).toBeInViewport({ ratio: 1 })
        for (const way of ['Use a camera', 'Choose a photo']) await expect(button(page, way)).toBeInViewport({ ratio: 1 })
      }
    })
  }

  test('shows what follows from each mistake, and plays it', async ({ page }) => {
    await page.goto('/')
    const seen = new Set<string>()
    for (const subject of SUBJECTS) {
      await button(page, subject).click()
      seen.add((await page.locator('#if').textContent())!)
      // The two worlds have to differ, or there's nothing to see.
      const [yours, real] = await page.locator('#scene svg').evaluateAll((all) => all.map((svg) => svg.innerHTML))
      expect(yours).not.toBe(real)
    }
    expect(seen.size).toBe(5)
    await button(page, 'Physics').click()
    const place = () => page.locator('.yours .slides').evaluate((e) => e.getBoundingClientRect().left)
    const before = await place()
    await expect.poll(place).not.toBe(before)
  })

  test('is whole again after someone left before it was drawn', async ({ page }) => {
    await page.goto('/')
    await button(page, 'Visit this world').click()
    await expect(page.locator('#start')).toBeHidden()
    await button(page, 'New page').click()
    await isWhole(page)
  })

  test('is there after a reload in the middle of a lesson', async ({ context, page }) => {
    await withClaude(context)
    await page.goto('/')
    await visit(page, 'Algebra')
    await skip(page)
    await page.reload()
    await expect(page.locator('.picture')).toHaveCount(1)
    await button(page, 'New page').click()
    await isWhole(page)
  })

  test('says how to begin when someone presses a marker first', async ({ page }) => {
    await page.goto('/')
    await button(page, 'Check my work').click({ force: true })
    await expect(said(page)).toContainText('Show me a page first')
    await expect(page.locator('#offers button')).toHaveText(['Use a camera', 'Choose a photo'])
  })
})

test.describe('a lesson', () => {
  test('goes from the first look to the right answer, without an account', async ({ page }) => {
    await page.goto('/')
    for (const pen of ['Check my work', 'Explain it']) await expect(button(page, pen)).toHaveAttribute('aria-disabled', 'true')
    await expect(page.locator('#stop')).toBeHidden() // nothing to stop yet
    await visit(page, 'Algebra')
    await expect(page.locator('#stop')).toBeVisible()
    await expect(page.locator('#worlds')).toBeHidden()
    await skip(page)
    // The page opens up, and the lesson is between the first line and the second.
    const top = (id: string) => page.locator(id).evaluate((e) => e.getBoundingClientRect().top)
    await expect(async () => {
      expect(await top('#above')).toBeLessThan(await top('.picture'))
      expect(await top('.slider')).toBeLessThan(await top('#below'))
    }).toPass()
    await expect(page.locator('#above .marks path[stroke="#d92f2b"]')).toHaveCount(1) // the circle

    // Nothing comes after a question before it's answered.
    await expect(page.locator('.ask')).toHaveCount(1)
    await page.waitForTimeout(400)
    await expect(page.locator('.block')).toHaveCount(2)
    await dragTwice(page)

    // A wrong pick is crossed out, and there's another try.
    await expect(page.locator('.choice')).toHaveCount(3)
    await page.locator('.choice').nth(0).click()
    await expect(said(page)).toContainText('one of the strips')
    await expect(page.locator('.choice').nth(0)).toBeDisabled()
    await expect(page.locator('.choice').nth(1)).toBeEnabled()
    await page.locator('.choice').nth(1).click()
    await expect(page.locator('.choice').nth(2)).toBeDisabled()
    await skip(page)
    await expect(page.locator('#above .marks text')).not.toHaveCount(0) // the right version, on their page

    await button(page, 'Explain it').click()
    await skip(page)
    await button(page, 'Skip').click()
    await button(page, 'Show the right answer').click()
    await skip(page)
    await expect(page.locator('#below .marks text')).not.toHaveCount(0)
    await expect(button(page, 'Explain it')).toHaveAttribute('aria-disabled', 'true')

    await button(page, 'Wipe').click()
    await expect(page.locator('.block')).toHaveCount(0)
    await expect(page.locator('.marks path')).toHaveCount(0)
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page') // the page itself stays
  })

  for (const [name, right, width, height] of [['Algebra', 1, 1280, 720], ['Physics', 0, 1366, 633]] as const) {
    test(`shows both worlds next to each other at ${width} by ${height}: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await visit(page, name)
      await skip(page)
      const theirs = page.locator('#above .marks path[stroke="#d92f2b"]')
      for (const part of [theirs, page.locator('.picture'), page.locator('.slider'), page.locator('.ask')]) await expect(part).toBeInViewport({ ratio: 1 })
      if (name === 'Algebra') await dragTwice(page)
      else { await page.locator('.slider input').press('Home'); await skip(page) }

      // The real world is right beside theirs, and the next question goes under both.
      await expect(page.locator('.picture')).toHaveCount(2)
      await expect(page.locator('.ask')).toHaveCount(1) // the first one is wiped off
      await expect(async () => {
        const [yours, real, question] = await Promise.all(['.picture >> nth=0', '.picture >> nth=1', '.ask'].map(async (it) => (await page.locator(it).boundingBox())!))
        expect(real!.x).toBeGreaterThan(yours!.x + yours!.width)
        expect(real!.y).toBeLessThan(yours!.y + yours!.height)
        expect(question!.y).toBeGreaterThan(Math.max(yours!.y + yours!.height, real!.y + real!.height))
      }).toPass()
      // Everything it’s about is in view: their line, both worlds, the slider, the question and the answers.
      await expect(theirs).toBeInViewport({ ratio: 0.5 })
      for (const part of [...await page.locator('.picture').all(), page.locator('.slider'), ...await page.locator('.choice').all()]) await expect(part).toBeInViewport({ ratio: 1 })

      await page.locator('.choice').nth(right).click()
      await expect(page.locator('#above .marks text').first()).toBeInViewport({ ratio: 1, timeout: 10_000 }) // after the sentence about the answer
    })
  }

  test('shows the slider on a phone, right when it asks to drag it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.goto('/')
    await visit(page, 'Physics')
    await skip(page)
    for (const part of ['.ask', '.slider input']) await expect(page.locator(part)).toBeInViewport({ ratio: 1 })
  })

  test('goes back to the student’s page to write there', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    await visit(page, 'Algebra')
    await skip(page)
    await dragTwice(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await button(page, 'Explain it').click()
    await skip(page)
    await expect(page.locator('#above')).not.toBeInViewport()
    await button(page, 'Skip').click()
    await button(page, 'Show the right answer').click()
    await expect(page.locator('#below .marks text').first()).toBeInViewport({ ratio: 1, timeout: 10_000 })
  })

  test('can be paused, and goes on where it was', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'Chemistry')
    await expect(said(page)).toContainText('Counting atoms')
    await button(page, 'Stop').click()
    await expect(button(page, 'Stop')).toBeHidden()
    const lines = await page.locator('#said p').count()
    await page.waitForTimeout(2500)
    await expect(page.locator('#said p')).toHaveCount(lines)
    await button(page, 'Go on').click()
    await expect(page.locator('#said p')).not.toHaveCount(lines)
    await skip(page)
    await expect(page.locator('.choice')).toHaveCount(2)
  })

  test('crosses out a wrong pick for someone who isn’t sure, and says why', async ({ context, page }) => {
    await withClaude(context)
    await page.goto('/')
    await visit(page, 'Physics')
    await skip(page)
    await expect(button(page, 'I’m not sure')).toBeHidden() // there's nothing to pick yet
    await button(page, 'Do it for me').click()
    await expect(button(page, 'Do it for me')).toBeHidden()
    await skip(page)
    const [sin, cos, tan] = [0, 1, 2].map((i) => page.locator('.choice').nth(i)) as [Locator, Locator, Locator]
    await button(page, 'I’m not sure').click()
    await expect(said(page)).toHaveText(/^Not this one\. Cosine of zero is one/)
    await expect(cos).toBeDisabled()
    for (const left of [sin, tan]) await expect(left).toBeEnabled()
    // Crossing out the other one would give the answer away, and asking for help isn't a guess.
    await expect(button(page, 'I’m not sure')).toBeHidden()
    await expect(button(page, 'Show the right answer')).toHaveAttribute('aria-disabled', 'true')

    await page.reload()
    await expect(cos).toBeDisabled()
    await expect(button(page, 'Show the right answer')).toHaveAttribute('aria-disabled', 'true')
  })

  test('keeps the question in view on a phone after a wrong pick', async ({ context, page }) => {
    await page.setViewportSize({ width: 390, height: 664 })
    await withClaude(context, { answers: [`${LINE}\n${answer('square-explain')}`], pause: 1, voice: 30 })
    await page.addInitScript(() => { localStorage.setItem('wrong-world-voice', 'on') }) // that's one more button
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    for (const pick of await page.locator('.choice').all()) await expect(pick).toBeInViewport({ ratio: 1 })
    await page.locator('.choice').first().click()
    await expect(page.locator('.choice').first()).toBeDisabled()
    await page.waitForTimeout(800) // the board gets taller now, because there are fewer buttons
    for (const pick of await page.locator('.choice').all()) await expect(pick).toBeInViewport({ ratio: 1 })
  })

  test('is still there after a reload', async ({ context, page }) => {
    await withClaude(context)
    await page.goto('/')
    await visit(page, 'Calculus')
    await skip(page)
    await button(page, 'Do it for me').click()
    await expect(button(page, 'Do it for me')).toBeHidden()
    await skip(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    const blocks = await page.locator('.block').count()
    await page.reload()
    await expect(page.locator('.block')).toHaveCount(blocks)
    await expect(page.locator('.choice').nth(0)).toBeDisabled()
    await expect(button(page, 'Explain it')).toHaveAttribute('aria-disabled', 'false')
  })

  test('notices a slider that was moved before the question about it', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'Physics')
    await page.locator('.slider input').press('Home')
    await expect(page.locator('.ask')).toHaveCount(0)
    await skip(page)
    await expect(page.locator('.choice')).not.toHaveCount(0) // that's the question after it
  })

  test('says to a screen reader what the teacher wrote on a line', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'Algebra')
    await skip(page)
    await dragTwice(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await expect(page.locator('.line').first()).toHaveAccessibleName('Line 1: see how I read it. The teacher wrote: (x plus 3)(x plus 3)')
  })

  test('leaves room for the board on a phone held sideways', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await page.goto('/')
    await visit(page, 'Physics')
    await skip(page)
    expect((await page.locator('#surface').boundingBox())!.height).toBeGreaterThan(200)
    await expect(page.locator('.slider input')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Wipe')).toBeInViewport({ ratio: 1 })
  })

  test('is all there at once with less motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await visit(page, 'Physics')
    await skip(page)
    const picture = () => page.locator('.picture svg').first().innerHTML()
    const still = await picture()
    await page.waitForTimeout(300)
    expect(await picture()).toBe(still)
    await button(page, 'Play again').click() // but it does move when somebody asks for it
    await expect.poll(picture).not.toBe(still)
    await button(page, 'Do it for me').click()
    await expect(page.locator('.slider output')).toHaveText('0°')
  })
})

test.describe('Claude', () => {
  test('gets the photo, and its answer is drawn while it arrives', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 60 })
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(page.locator('#waiting')).toBeVisible()
    await expect(page.locator('#above .marks path')).not.toHaveCount(0)
    expect((await calls(page)).length).toBe(1)
    await skip(page)
    await expect(page.locator('.slider')).toBeVisible()

    const { prompt, image } = (await calls(page))[0]!
    const [width, height] = image as [number, number]
    expect(width * height).toBeLessThanOrEqual(1_151_000)
    expect(prompt).toContain(`It is ${width} pixels wide and ${height} pixels tall.`)
    expect(prompt).toContain('pressed "Check my work"')
  })

  test('isn’t the only one who does the math', async ({ context, page }) => {
    const line = (y: number, text: string) => `<read box="143,${y},533,${y + 50}" is="right">${text}</read>`
    const page8 = `${line(276, '5x + 12 = 47')}${line(340, 'x = 8')}`
    await withClaude(context, { answers: [`${page8}<say>All right.</say>`, `${page8}<say>I still think so.</say>`, `${page8.replace('8', '7')}<say>Now it fits.</say>`], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await expect(said(page)).toHaveText('Wait. When I put 8 back in for x, one side is 52, and the other is 47.')
    await button(page, 'Look at that line').click()
    await skip(page)
    // They've looked at it together, so it doesn't come up again.
    await expect(said(page)).toHaveText('I still think so.')
    await expect(button(page, 'Look at that line')).toBeHidden()
    expect((await calls(page))[1]!.prompt).toContain('The student wants to know what\'s off in this line: x = 8')
    await button(page, 'Check my work').click()
    await skip(page)
    await expect(said(page)).toHaveText('I also put 7 back in for x. Both sides are 47.')
  })

  test('shows another way when nothing is wrong', async ({ context, page }) => {
    await withClaude(context, { answers: ['<read box="143,276,533,334" is="right">x^2 - 5x + 6 = 0</read><ask>Next?<choice right="yes">a</choice><choice>b</choice></ask>', '<title>By factoring</title><math>(x - 2)(x - 3) = 0</math>', LINE], pause: 1 })
    await page.goto('/')
    await expect(button(page, 'Show the right answer')).toHaveAttribute('aria-disabled', 'true')
    await show(page)
    await check(page)
    await skip(page)
    // There's no answer to give away, so nobody has to guess first.
    await button(page, 'Show another way').click()
    await expect(page.locator('#said')).toContainText('You got it. Here’s another way.')
    await skip(page)
    expect((await calls(page))[1]!.prompt).toContain('the button said "Show another way"')
    await page.selectOption('#language', 'es')
    await expect(button(page, 'Muestra otra forma')).toBeVisible()
    await page.selectOption('#language', 'en')
    await button(page, 'Check my work').click()
    await skip(page)
    await expect(button(page, 'Show the right answer')).toBeVisible()
    await expect(button(page, 'Show another way')).toBeHidden()
  })

  test('hears what the student wrote on the board, and goes on from there', async ({ context, page }) => {
    await withClaude(context, { answers: [`${LINE}<ask>What does the little 2 mean?</ask>`, '<say>Exactly, two of them.</say><write>Two brackets</write>'], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await page.locator('.reply input').fill('times <itself>')
    await page.keyboard.press('Enter')
    await expect(page.locator('.reply')).toHaveCount(0)
    await expect(page.locator('.ask text[fill="#7a3cc2"]')).not.toHaveCount(0) // their words stay, in their own color
    await expect(said(page)).toHaveText('Exactly, two of them.')
    const [, second] = await calls(page)
    expect(second!.prompt).toContain('What does the little 2 mean?</ask>\n<answer>times &lt;itself></answer>')
    expect(second!.prompt).toContain('"""\ntimes <itself>\n"""')
  })

  test('takes an answer from the field on the tray too', async ({ context, page }) => {
    await withClaude(context, { answers: [`${LINE}<ask>What does the little 2 mean?</ask>`, '<say>Good.</say>'], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await page.locator('#question').fill('multiply it by itself')
    await page.keyboard.press('Enter')
    await expect(said(page)).toHaveText('Good.')
    expect((await calls(page))[1]!.prompt).toContain('The student answered your last question')
    await expect(page.locator('#question')).toHaveValue('')
  })

  test('sees what the student drew on the board', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('water-check'), '<say>I see your circle.</say>'], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await button(page, 'My marker').click()
    const draw = async (id: string) => {
      const spot = page.locator(id).first()
      await spot.scrollIntoViewIfNeeded()
      const { x, y } = (await spot.boundingBox())!
      await page.mouse.move(x + 20, y + 15)
      await page.mouse.down()
      await page.mouse.move(x + 90, y + 25, { steps: 6 })
      await page.mouse.up()
    }
    await draw('.picture')
    await draw('#above .line')
    await expect(page.locator('.picture .mine path')).toHaveCount(1)
    await expect(page.locator('#above .marks path[stroke="#7a3cc2"]')).toHaveCount(1)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.locator('#above .marks path[stroke="#7a3cc2"]')).toHaveCount(0)
    await page.locator('#question').fill('Is this the one?')
    await button(page, 'Ask').click()
    await expect(said(page)).toHaveText('I see your circle.')
    const [first, second] = await calls(page)
    expect(first!.images).toHaveLength(1)
    expect(second!.images).toHaveLength(2)
    expect(second!.prompt).toContain('Everything purple on it was drawn by the student')
  })

  test('knows what it said the last time it checked', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await check(page)
    await expect.poll(async () => (await calls(page)).length).toBe(2)
    expect((await calls(page))[1]!.prompt).toContain('You checked an earlier photo of this page')
    await skip(page)
    await expect(page.locator('.picture')).toHaveCount(1) // the board was wiped first
  })

  test('shows how it read the wrong line, and checks again when that’s not what it says', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await expect(page.locator('#above .marks text', { hasText: 'I read:' })).toBeVisible()
    await button(page, 'You misread it').click()
    await expect(page.locator('#question')).toHaveValue('Line 1 says ')
    await page.keyboard.type('(x + 3)^2 = x^2 + 6x + 9')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await calls(page)).length).toBe(2)
    const [, { prompt }] = await calls(page) as [unknown, { prompt: string }]
    expect(prompt).toContain('You misread their page last time. The student wrote:\n"""\nLine 1 says (x + 3)^2 = x^2 + 6x + 9')
    expect(prompt).toContain('pressed "Check my work"')
    await skip(page)
    await expect(page.locator('.picture')).toHaveCount(1) // the first lesson is gone
    await expect(page.locator('#question')).toHaveValue('')
  })

  test('is asked something in the middle of its answer', async ({ context, page }) => {
    const long = `${LINE}<ask>Which one?<choice right="yes">a</choice><choice say="No.">b</choice></ask>${'<say>And there is more to come.</say>'.repeat(60)}`
    await withClaude(context, { answers: [long, '<say>Good question.</say>'], pause: 80 })
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(page.locator('.choice')).toHaveCount(2)
    await page.locator('#question').fill('What is a?')
    await page.keyboard.press('Enter')
    await expect(said(page)).toHaveText('Good question.')
    expect((await calls(page))[1]!.prompt).toContain('What is a?')
  })

  test('leaves alone what the student types in the meantime', async ({ context, page }) => {
    await withClaude(context, { answers: ['<say>It is a slope.</say><title>Slope</title>'], pause: 300 })
    await page.goto('/')
    const question = page.locator('#question')
    await question.fill('What is a derivative?')
    await page.keyboard.press('Enter')
    await expect(question).toHaveValue('')
    await question.fill('And an integral?')
    await expect(page.locator('.title')).toHaveCount(1)
    await page.waitForTimeout(400)
    await expect(question).toHaveValue('And an integral?')
    // A question that was stopped comes back, so it can be changed.
    await page.keyboard.press('Enter')
    await expect(page.locator('#waiting')).toBeVisible()
    await button(page, 'Stop').click()
    await expect(question).toHaveValue('And an integral?')
  })

  test('says why when its answer breaks off, after what came through', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], breaksAt: 700, pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(async () => {
      await page.locator('#surface').press('Enter')
      await expect(said(page)).toContainText('limit on your Claude plan', { timeout: 50 })
    }).toPass()
    await expect(page.locator('#above .marks path[stroke="#d92f2b"]')).not.toHaveCount(0)
    await button(page, 'Try again').click()
    await skip(page)
    await expect(page.locator('.picture')).toHaveCount(1)
  })

  test('is left alone when the student picks another page', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('ramp-check')], pause: 400 })
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(page.locator('#waiting')).toBeVisible()
    await button(page, 'New page').click()
    await expect(page.locator('#waiting')).toBeHidden()
    await expect(said(page)).toHaveText('Ready for your next page.')
    await expect(page.locator('#headline')).toBeVisible()
  })

  test('waits for a photo that’s still opening', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await page.addInitScript(() => {
      const open = window.createImageBitmap.bind(window) as (...all: unknown[]) => Promise<ImageBitmap>
      Object.assign(window, { createImageBitmap: async (...all: unknown[]) => { await new Promise((done) => setTimeout(done, 700)); return open(...all) } })
    })
    await page.goto('/')
    await page.locator('#file').setInputFiles(PHOTO)
    await button(page, 'Check my work').click({ force: true })
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page')
    await expect(page.locator('#above .marks path')).not.toHaveCount(0)
    expect((await calls(page)).length).toBe(1)
  })

  test('can write a slider after its picture, and a goal between two steps', async ({ context, page }) => {
    await withClaude(context, { answers: [`<sketch title="Box"><rect x="10" y="10" width="[a]" height="40"/></sketch><slider name="a" from="0" to="100" value="50" step="10">width</slider><ask slider="a" from="42" to="44">Make it a little smaller.</ask><title>Smaller</title>`], pause: 1 })
    await page.goto('/')
    await page.locator('#question').fill('Draw a box')
    await page.keyboard.press('Enter')
    await skip(page)
    const width = () => page.locator('.picture svg path').first().evaluate((path: SVGPathElement) => path.getBBox().width)
    const before = await width()
    await expect(page.locator('.row').filter({ has: page.locator('.picture') }).locator('.slider')).toHaveCount(1) // right under its picture
    await button(page, 'Do it for me').click()
    await expect(page.locator('.title')).toHaveCount(1)
    expect(await width()).toBeLessThan(before * 0.9)
    // Letting the teacher do it isn't a guess.
    await expect(page.locator('.slider output, .slider label')).toContainText(['40'])
  })

  test('is offered a page after a question without one', async ({ context, page }) => {
    await withClaude(context, { answers: ['<say>Sure.</say><title>Hello</title>'], pause: 1 })
    await page.goto('/')
    await page.locator('#question').fill('Can you help me?')
    await page.keyboard.press('Enter')
    await skip(page)
    await button(page, 'Check my work').click({ force: true })
    await expect(page.locator('#offers button')).toHaveText(['Use a camera', 'Choose a photo'])
    await show(page)
    await expect(button(page, 'Check my work')).toHaveAttribute('aria-disabled', 'false')
  })

  test('answers a question without a page', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('slope-explain')], pause: 1 })
    await page.goto('/')
    await page.locator('#question').fill('What is the chain rule?')
    await page.keyboard.press('Enter')
    await skip(page)
    await expect(page.locator('.title')).toHaveCount(1)
    const [call] = await calls(page)
    expect(call!.image).toBeUndefined()
    expect(call!.prompt).toContain('What is the chain rule?')
    expect(call!.prompt).toContain('There is no photo of a page yet')
  })

  test('can be stopped while it’s still reading', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('ramp-check')], pause: 400 })
    await page.goto('/')
    await show(page)
    await check(page)
    await button(page, 'Stop').click()
    await expect(page.locator('#waiting')).toBeHidden()
    await expect(button(page, 'Check my work')).toHaveAttribute('aria-disabled', 'false')
    await page.waitForTimeout(600)
    await expect(page.locator('.block')).toHaveCount(0)
  })

  test('has trouble, and trying again works', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], fail: 'rate_limited', pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(said(page)).toContainText('limit on your Claude plan')
    await button(page, 'Try again').click()
    await skip(page)
    await expect(page.locator('.picture')).toHaveCount(1)
  })

  test('isn’t there outside of claude.ai, and the board says where to go', async ({ page }) => {
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(said(page)).toContainText('Open this whiteboard on claude.ai')
  })
})

test.describe('Claude on a page with more than one mistake', () => {
  /** Two columns. The second and the fourth problem went wrong. */
  const SHEET = 'tests/photos/worksheet.jpg'
  const READ = '<read box="104,149,209,182" is="right">2x = 8</read><read box="504,147,683,183" is="wrong">3x + 2 = 21</read><read box="504,209,624,243" is="carried">3x = 19</read><read box="104,449,208,482" is="right">x = 20</read><read box="504,449,587,482" is="wrong">x = 3</read>'
  const RINGS = '<mark box="550,148,608,182"/><mark box="567,449,589,483"/>'
  const lesson = (name: string, fix: string) => `<world class="Algebra" idea="${name}">${name} is off</world><sketch title="${name}"><line x1="20" y1="20" x2="300" y2="20"/></sketch>${fix}<say>That was the ${name}.</say>`
  const FIRST = `${READ}${RINGS}${lesson('first', '<fix box="550,148,608,182">+ 6</fix>')}`
  const rings = (page: Page) => page.locator('.marks path[stroke="#d92f2b"]')

  test('takes them one after another', async ({ context, page }) => {
    await withClaude(context, { answers: [FIRST, lesson('second', '<fix box="567,449,589,483">-3</fix>')], pause: 1 })
    await page.goto('/')
    await show(page, SHEET)
    await check(page)
    await skip(page)
    // The page opens below the first mistake, and the next column doesn't get torn apart.
    await expect(page.locator('#above .line')).toHaveCount(2)
    await expect(page.locator('#below .line')).toHaveCount(3)
    await expect(page.locator('#above .marks text', { hasText: '6' })).toHaveCount(1)
    await expect(said(page)).toHaveText('That was the first.') // and nothing about the 2x = 8 far above the x = 20
    await button(page, 'Next mistake').click()
    await skip(page)
    await expect(said(page)).toHaveText('That was the second.')
    await expect(page.locator('#above .line')).toHaveCount(5)
    await expect(page.locator('.picture')).toHaveCount(1)
    await expect(page.locator('#above .marks text', { hasText: '6' })).toHaveCount(1) // what's fixed stays fixed
    await expect(button(page, 'Next mistake')).toHaveCount(0)
    await expect(button(page, 'Try one like it')).toBeVisible()

    const [, second] = await calls(page)
    expect(second!.prompt).toContain('pressed "Next mistake"')
    expect(second!.prompt).toContain('on this line: x = 3')
    expect(second!.prompt).toContain('">+ 6</fix>')
    expect(second!.prompt).not.toContain('That was the first.')
    // Each of them is a world of its own.
    await button(page, 'New page').click()
    await button(page, 'Your worlds').click()
    await expect(page.locator('#been li')).toHaveCount(2)
  })

  test('starts with the one the student picks', async ({ context, page }) => {
    const third = [READ.replace('is="right">x = 20', 'is="wrong">x = 20'), '<mark box="150,449,208,482"/>']
    await withClaude(context, { answers: [FIRST.replace(READ, third.join('')).replace(third[1]!, '').replace(RINGS, RINGS + third[1]), lesson('second', '')], pause: 1 })
    await page.goto('/')
    await show(page, SHEET)
    await check(page)
    await skip(page)
    await page.locator('.line').first().click()
    await expect(button(page, 'Show me this world')).toBeHidden() // it's right
    await page.locator('.line').last().click()
    await button(page, 'Show me this world').click()
    await skip(page)
    await expect(said(page)).toHaveText('That was the second.')
    await expect(rings(page)).toHaveCount(3) // around both that are left, and through what the first lesson fixed
    await button(page, 'Next mistake').click()
    await skip(page)
    expect((await calls(page)).map(({ prompt }) => /on this line: (.*)/.exec(prompt)?.[1])).toEqual([undefined, 'x = 3', 'x = 20'])
  })
})

test.describe('another day', () => {
  const rows = (page: Page) => page.locator('#been li')
  /** Lets a night go by, or a few. */
  const sleep = (page: Page, days: number) => page.evaluate((days) => {
    const kept = JSON.parse(localStorage.getItem('wrong-world-been')!) as { last: number; due: number | null }[]
    for (const world of kept) { world.last -= days * 864e5; if (world.due !== null) world.due -= days * 864e5 }
    localStorage.setItem('wrong-world-been', JSON.stringify(kept))
  }, days)
  const WRONG = `${LINE}<mark box="376,276,529,323"/><world again="1" class="Algebra" idea="a square of a sum has two strips">every square has holes in it</world><say>Hm.</say>`

  test('a wrong world comes back, until the student stays out of it', async ({ page }) => {
    await page.goto('/')
    await expect(button(page, 'Your worlds')).toBeHidden() // nothing to remember yet
    await visit(page, 'Physics')
    await skip(page)
    await button(page, 'New page').click()
    await button(page, 'Your worlds').click()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText('Things slide on flat ground')
    await expect(rows(page)).toContainText('Back on ')
    await button(page, 'Algebra').click() // the examples are still there
    await expect(page.locator('#scene')).toBeVisible()
    await expect(rows(page)).toBeHidden()

    // Two days later, the board asks. Which world it was would give the mistake away.
    await sleep(page, 1)
    await page.reload()
    await expect(said(page)).toContainText('Hi!')
    await sleep(page, 1)
    await page.reload()
    await expect(said(page)).toContainText('You ended up in a wrong world in Physics on ')
    await expect(rows(page)).toContainText('A wrong world in Physics')
    await expect(page.locator('body')).not.toContainText('things slide on flat ground', { ignoreCase: true })
    await button(page, 'Try again').click()
    await skip(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await expect(said(page)).toContainText('You stayed out of the world where things slide on flat ground. I’ll bring it back on')
    await button(page, 'Done').click()
    await expect(page.locator('#start')).toBeVisible()
    await expect(said(page)).toContainText('Hi!')

    for (let i = 0; i < 9 && !(await said(page).textContent())!.includes('out for good'); i++) {
      await sleep(page, 40)
      await page.reload()
      await button(page, 'Let’s see').click()
      await skip(page)
      await page.locator('.choice').nth(1).click()
      await skip(page)
      await expect(said(page)).toContainText('You stayed out')
    }
    await button(page, 'Done').click()
    await button(page, 'Your worlds').click()
    await expect(rows(page)).toContainText('You got out')
  })

  test('ending up there again brings it back soon', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'Chemistry')
    await skip(page)
    await sleep(page, 2)
    await page.reload()
    await button(page, 'Let’s see').click()
    await skip(page)
    await page.locator('.choice').nth(0).click()
    await page.locator('.choice').nth(2).click()
    await skip(page)
    await expect(said(page)).toContainText('You ended up in the world where')
    await expect(said(page)).toContainText('again. That’s okay, I’ll bring it back on')
  })

  test('the student’s own worlds go along with a page, and make new problems', async ({ context, page }) => {
    await withClaude(context, { answers: [WRONG, answer('square-again')], pause: 1 }) // it starts with the first answer after a reload too
    await page.goto('/')
    await show(page)
    await check(page)
    await expect(said(page)).toHaveText('Hm.')
    await sleep(page, 3)
    await page.reload()
    await button(page, 'Wipe').click()
    await expect(said(page)).toContainText('Welcome back!')
    await expect(rows(page)).toHaveCount(1)
    await show(page)
    await check(page)
    await expect(said(page)).toHaveText('Hm.')
    await button(page, 'New page').click()
    await button(page, 'Your worlds').click()
    await expect(rows(page)).toHaveCount(1) // the same one, for the second time
    await expect(rows(page)).toContainText('on 2 different days')
    await button(page, 'Try one like it').click()
    await skip(page)
    await expect(page.locator('.choice')).toHaveCount(3)

    const [second, third] = await calls(page)
    expect(second!.prompt).toContain('1. Algebra: the world where every square has holes in it.')
    expect(second!.prompt).toContain('with this line: (x + 3)^2 = x^2 + 3^2.')
    expect(third!.prompt).toContain('This mistake is from another day')
    expect(third!.image).toBeUndefined()
  })

  test('a misread line isn’t a mistake', async ({ context, page }) => {
    await withClaude(context, { answers: [`${WRONG}<ask>Hm?</ask>`, '<read box="143,276,533,334" is="right">(x+3)^2</read><say>All good.</say>'], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await button(page, 'You misread it').click()
    await page.keyboard.type('(x+3)^2 and nothing else')
    await page.keyboard.press('Enter')
    await expect(said(page)).toHaveText('All good.')
    await button(page, 'New page').click()
    await expect(button(page, 'Your worlds')).toBeHidden()
  })

  test('one is asked at a time, and a long list stays short', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => localStorage.setItem('wrong-world-been', JSON.stringify(Array.from({ length: 9 }, (_, i) => (
      { id: `w${i}`, subject: 'Physics', then: `rule ${i} is off`, idea: 'a', line: 'b', example: 'ramp', last: Date.now() - 864e5 * 3, days: 1, stayedOut: 0, due: Date.now() + 864e5 * (i < 3 ? -1 : i) }
    )))))
    await page.reload()
    await expect(rows(page)).toHaveCount(4)
    await expect(rows(page).first()).toContainText('Ready for another try? 2 more after it.')
    await expect(rows(page).nth(1)).toContainText('Rule 3 is off')
    await expect(page.locator('#headline')).toBeInViewport({ ratio: 1 })
    await button(page, 'Show all 7').click()
    await expect(rows(page)).toHaveCount(7)
    await button(page, 'Try again').click()
    await skip(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await button(page, 'Next one').click()
    await skip(page)
    await button(page, 'Skip').click()
    await skip(page)
    await button(page, 'Done').click()
    await expect(rows(page).first()).toContainText('1 more after it') // skipping doesn't count as a try
  })

  test('can all be forgotten', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'English')
    await skip(page)
    await button(page, 'New page').click()
    await button(page, 'Your worlds').click()
    await button(page, 'Forget them').click()
    await expect(button(page, 'Your worlds')).toBeHidden()
    await expect(page.locator('#scene')).toBeVisible()
    await button(page, 'Undo').click()
    await button(page, 'Your worlds').click()
    await expect(rows(page)).toHaveCount(1)
    await button(page, 'Forget them').click()
    await page.reload()
    await expect(button(page, 'Your worlds')).toBeHidden()
  })
})

test.describe('the voice', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' })) // drawing takes no time then

  test('asks first, then says every line, and waits after a question', async ({ context, page }) => {
    await withClaude(context, { voice: 60 })
    await page.goto('/')
    await visit(page, 'English')
    await expect(said(page)).toHaveText('Should I talk out loud, or just write?')
    await button(page, 'Talk to me').click()
    await expect(button(page, 'Say it again')).toBeVisible({ timeout: 15_000 })
    const before = await spoken(page)
    expect(before.at(0)).toBe('Let me take a look.')
    expect(before.at(-1)).toBe('In your sentence, who’s running?'.replace('’', "'"))
    await page.waitForTimeout(500)
    expect(await spoken(page)).toHaveLength(before.length)
    await button(page, 'Say it again').click()
    await expect.poll(async () => (await spoken(page)).length).toBe(before.length + 1)
    await page.locator('.choice').nth(1).click()
    await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(before.length + 1)
    // It remembers the choice.
    await page.reload()
    await expect(button(page, 'Voice')).toHaveAttribute('aria-pressed', 'true')
  })

  test('says variables one letter at a time', async ({ context, page }) => {
    await withClaude(context, { voice: 20, answers: ['<say>Look at $mg\\sin\\theta$ again.</say>'], pause: 1 })
    await page.goto('/')
    await page.locator('#question').fill('hi')
    await page.keyboard.press('Enter')
    await button(page, 'Talk to me').click()
    await expect.poll(async () => (await spoken(page)).at(-1)).toBe('Look at m g sine theta again.')
  })

  test('stops the lesson when the student stops the voice', async ({ context, page }) => {
    await withClaude(context, { voice: 900 })
    await page.goto('/')
    await visit(page, 'Calculus')
    await button(page, 'Talk to me').click()
    await page.waitForFunction(() => (window as any).spoken.length > 1)
    await page.evaluate(() => (window as any).stopVoice())
    await expect(button(page, 'Go on')).toBeVisible()
    const lines = (await spoken(page)).length
    await page.waitForTimeout(1200)
    expect(await spoken(page)).toHaveLength(lines)
    await button(page, 'Go on').click()
    await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(lines)
  })

  test('can be off, or run out, and the lesson goes on in writing', async ({ context, page }) => {
    await withClaude(context, { voice: 20 })
    await page.goto('/')
    await visit(page, 'Algebra')
    await button(page, 'Just write').click()
    await skip(page)
    expect(await spoken(page)).toHaveLength(0)
    await button(page, 'Voice').click()
    await page.evaluate(() => { (window as any).mute = 'rate_limited' })
    await button(page, 'Do it for me').click()
    await expect(said(page)).toContainText('make x bigger again', { timeout: 15_000 })
    await button(page, 'Do it for me').click()
    await expect(page.locator('.choice')).toHaveCount(3, { timeout: 15_000 })
    expect(await spoken(page)).toHaveLength(0)
  })

  test('is quiet while the student talks, and goes on after that', async ({ context, page }) => {
    await withClaude(context, { voice: 600, microphone: true })
    await page.goto('/')
    await visit(page, 'Calculus')
    await button(page, 'Talk to me').click()
    await page.waitForFunction(() => (window as any).spoken.length > 1)
    await page.locator('#mic').click()
    const lines = (await spoken(page)).length
    await page.waitForTimeout(1500)
    expect(await spoken(page)).toHaveLength(lines)
    await page.locator('#mic').click()
    await button(page, 'Go on').click()
    await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(lines)
  })

  test('hears which answer the student picks', async ({ context, page }) => {
    await withClaude(context, { microphone: true, answers: ['<say>Good question.</say>'], pause: 1 })
    await page.goto('/')
    await visit(page, 'English')
    await skip(page)
    const field = page.locator('#question')
    await expect(field).toHaveAttribute('placeholder', 'Say your pick, or ask anything')
    await page.locator('#mic').click()
    await page.evaluate(() => (window as any).speak('um is it', ' Um, is it my backpack?'))
    // It's clear what they mean, so there's nothing left to press.
    await expect(page.locator('#mic')).toHaveAttribute('aria-pressed', 'false')
    await expect(field).toHaveValue('')
    await expect(page.locator('#said')).toContainText('Yes. The opening grabs the first thing after the comma.')
    await skip(page)
    // The same works in writing.
    await field.fill('the second one')
    await page.keyboard.press('Enter')
    await expect(said(page)).toContainText('Then the backpack is still the first thing after the comma')
    await expect(button(page, 'still my backpack')).toBeDisabled()
    expect(await calls(page)).toHaveLength(0)
    // Anything else is a question.
    await field.fill('why does the comma matter?')
    await page.keyboard.press('Enter')
    await expect(said(page)).toHaveText('Good question.')
    await expect(field).toHaveAttribute('placeholder', 'Ask anything, or say what to draw')
  })

  test('the microphone writes down what the student says', async ({ context, page }) => {
    await withClaude(context, { microphone: true })
    await page.goto('/')
    const mic = page.locator('#mic')
    await mic.click()
    await expect(mic).toHaveAttribute('aria-pressed', 'true')
    await page.evaluate(() => (window as any).speak('why is it', ' Why is it red?'))
    await expect(page.locator('#question')).toHaveValue('Why is it red?')
    await mic.click()
    await expect(mic).toHaveAttribute('aria-pressed', 'false')
    await page.evaluate(() => { (window as any).noMic = 'not_granted' })
    await mic.click()
    await expect(said(page)).toContainText('You can type instead')
    await expect(mic).toBeHidden()
  })
})

test.describe('the page', () => {
  test('shows how a line was read, and takes a correction', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await page.locator('.line').first().click()
    await expect(page.locator('#card')).toBeVisible()
    await expect(page.locator('#card svg')).toHaveAttribute('aria-label', '(x + 3)^2 = x^2 + 3^2')
    await button(page, 'That’s not what it says').click()
    await expect(page.locator('#card')).toBeHidden()
    await expect(page.locator('#question')).toHaveValue('Line 1 says ')
    await expect(page.locator('#question')).toBeFocused()
  })

  test('only goes up and down, even on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto('/')
    await visit(page, 'Algebra')
    await skip(page)
    const surface = page.locator('#surface')
    expect(await surface.evaluate((s) => s.scrollWidth - s.clientWidth)).toBeGreaterThan(20) // the paper is wider than the screen
    await surface.evaluate((s) => { s.scrollLeft = 80 })
    await expect(surface).toHaveJSProperty('scrollLeft', 0)
  })

  test('can show its paper again', async ({ page }) => {
    await page.goto('/')
    await visit(page, 'Algebra')
    await skip(page)
    const paper = page.locator('#above .paper')
    await expect(paper).toHaveCSS('opacity', '0')
    await button(page, 'Show photo').click()
    await expect(paper).toHaveCSS('opacity', '1')
    await button(page, 'Show photo').click()
    await expect(paper).toHaveCSS('opacity', '0')
  })

  test('gets its paper back when the wrong line was too pale to lift off', async ({ context, page }) => {
    const answers = ['<read box="100,130,420,190" is="right">x + 1 = 4</read><read box="100,250,420,310" is="wrong">x = 5</read><mark box="100,250,420,310"/><title>Here</title>', '<say>I see it.</say>']
    await withClaude(context, { answers, pause: 1 })
    await page.goto('/')
    const url = await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
      const c = canvas.getContext('2d')!
      c.fillStyle = '#d8d4c8'; c.fillRect(0, 0, 900, 600)
      c.font = '64px sans-serif'
      c.fillStyle = '#222'; c.fillText('x + 1 = 4', 100, 182); c.fillText('Name', 640, 182)
      c.fillStyle = '#cfcbc0'; c.fillText('x = 5', 100, 302)
      return canvas.toDataURL('image/png')
    })
    await page.locator('#file').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page')
    await expect(page.locator('#above .paper')).toHaveCSS('opacity', '0')
    await check(page)
    await skip(page)
    await expect(page.locator('#above .paper')).toHaveCSS('opacity', '1')
    await expect(button(page, 'Show photo')).toHaveAttribute('aria-pressed', 'true')
    // What's written next to the paper isn't cut off, and Claude sees the paper too.
    await expect(page.locator('#above .marks text', { hasText: 'I read' })).toBeVisible()
    for (const part of ['#above', '#below']) await expect(page.locator(part)).toHaveCSS('overflow', 'visible')
    await button(page, 'My marker').click()
    const { x, y } = (await page.locator('#above .line').first().boundingBox())!
    await page.mouse.move(x + 20, y + 15)
    await page.mouse.down()
    await page.mouse.move(x + 90, y + 25, { steps: 6 })
    await page.mouse.up()
    await page.locator('#question').fill('What about this?')
    await button(page, 'Ask').click()
    await expect(said(page)).toHaveText('I see it.')
    expect((await calls(page))[1]!.filled[1]).toBeGreaterThan(0.05)
  })

  test('opens up without tearing the question that’s printed next to it', async ({ context, page }) => {
    await withClaude(context, { answers: ['<read box="500,262,800,290" is="wrong">2+2=22</read><read box="500,312,800,340" is="carried">so it is 22</read><mark box="700,262,800,290"/><title>Here</title>'] })
    await page.goto('/')
    const url = await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
      const c = canvas.getContext('2d')!
      c.fillStyle = '#f4f2ec'; c.fillRect(0, 0, 900, 600)
      c.fillStyle = '#222'
      c.font = '84px sans-serif'; c.fillText('“Tag”', 60, 330) // as tall as both lines of work together
      c.font = '38px sans-serif'; c.fillText('2+2=22', 500, 290); c.fillText('so it is 22', 500, 340)
      return canvas.toDataURL('image/png')
    })
    await page.locator('#file').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page')
    await check(page)
    await skip(page)
    /** How much ink there is between two spots on each half of the page. */
    const halves = (from: number, to: number) => page.evaluate(([from, to]) => ['#above .ink', '#below .ink'].map((id) => {
      const { data } = document.querySelector<HTMLCanvasElement>(id)!.getContext('2d')!.getImageData(from!, 0, to! - from!, 600)
      return data.filter((alpha, i) => i % 4 === 3 && alpha > 0).length
    }), [from, to])
    expect((await halves(480, 900)).every((ink) => ink > 500)).toBe(true) // one line of work on each side
    expect((await halves(0, 480)).filter((ink) => ink > 0)).toHaveLength(1) // and all of the question on one
  })

  test('has room for all of its buttons on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')
    await show(page)
    await expect(button(page, 'Turn')).toBeVisible()
    const places = await page.locator('header h1, #tools button:visible').evaluateAll((all) => all.map((e) => ({ left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right, cut: e.scrollWidth > e.clientWidth + 1 })))
    expect(places).toHaveLength(4)
    places.forEach(({ left, right, cut }, i) => {
      expect(cut).toBe(false)
      expect(left).toBeGreaterThanOrEqual(places[i - 1]?.right ?? 0)
      expect(right).toBeLessThanOrEqual(320)
    })
  })

  test('can be turned again after a wipe', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await page.goto('/')
    await show(page)
    await expect(button(page, 'Turn')).toBeVisible()
    await check(page)
    await skip(page)
    await expect(button(page, 'Turn')).toBeHidden() // the lesson is drawn on it
    await button(page, 'Wipe').click()
    await expect(button(page, 'Turn')).toBeVisible()
  })

  test('can be a screenshot in dark mode, or a picture without a background', async ({ page }) => {
    await page.goto('/')
    const files = await page.evaluate(() => [['#16181c', '#eceef2'], ['#0000', '#1b1d20']].map(([back, front]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
      const c = canvas.getContext('2d')!
      c.fillStyle = back!; c.fillRect(0, 0, 900, 600)
      c.fillStyle = front!; c.font = '60px sans-serif'
      c.fillText('2x + 6 = 10', 120, 200); c.fillText('x = 8', 120, 320)
      return canvas.toDataURL('image/png').split(',')[1]!
    }))
    const inks: number[] = []
    for (const file of files) {
      await page.locator('#file').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: Buffer.from(file, 'base64') })
      await expect(said(page)).toContainText('Got it.')
      inks.push(await page.locator('#above .ink').evaluate((canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.filter((alpha, i) => i % 4 === 3 && alpha > 128).length / (canvas.width * canvas.height)))
    }
    // Both are the same letters, and not a blotch.
    expect(inks[0]).toBeGreaterThan(0.005)
    expect(inks[0]).toBeLessThan(0.05)
    expect(Math.abs(inks[0]! - inks[1]!)).toBeLessThan(0.004)
  })

  test('keeps an answer that’s being typed when the board gets smaller', async ({ context, page }) => {
    await withClaude(context, { answers: [`${LINE}<ask>What does the little 2 mean?</ask>`], pause: 1 })
    await page.setViewportSize({ width: 390, height: 780 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    const field = page.locator('.reply input')
    await field.click()
    await page.keyboard.type('times it')
    await page.setViewportSize({ width: 390, height: 430 }) // the keyboard comes up
    await page.waitForTimeout(400)
    await page.setViewportSize({ width: 430, height: 430 })
    await page.waitForTimeout(400)
    await page.keyboard.type('self')
    await expect(field).toHaveValue('times itself')
    await expect(field).toBeFocused()
  })

  test('can be an iPhone photo, which Chrome can’t open by itself', async ({ page }) => {
    await page.goto('/')
    const canDecode = await page.evaluate(async () => (await VideoDecoder.isConfigSupported({ codec: 'hvc1.3.E.L90.B0', codedWidth: 512, codedHeight: 512 })).supported)
    test.skip(!canDecode, 'This computer can’t play the kind of video that’s in there')
    const pages: { ink: number; shape: number }[] = []
    for (const file of [PHOTO, 'tests/photos/page.heic']) {
      await page.locator('#file').setInputFiles(file)
      await expect(said(page)).toContainText('Got it.')
      pages.push(await page.locator('#above .ink').evaluate((canvas: HTMLCanvasElement) => ({
        ink: canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.filter((alpha, i) => i % 4 === 3 && alpha > 128).length / (canvas.width * canvas.height),
        shape: canvas.width / canvas.height,
      })))
      await button(page, 'New page').click()
    }
    // It's the same page, right side up.
    const [jpg, heic] = pages as [typeof pages[0], typeof pages[0]]
    expect(jpg.ink).toBeGreaterThan(0.005)
    expect(heic.ink / jpg.ink).toBeCloseTo(1, 1)
    expect(heic.shape).toBeCloseTo(jpg.shape, 1)
  })

  test('has to be a photo', async ({ page }) => {
    await page.goto('/')
    await page.locator('#file').setInputFiles({ name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('nope') })
    await expect(said(page)).toContainText('HEIC')
    await page.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') })
    await expect(said(page)).toContainText('isn’t a photo')
  })
})

/** Puts something in front of the pretend camera. */
const see = (page: Page, scene: Scene) => page.evaluate((scene) => (window as any).look(scene), scene)
/** The page gets onto the board. First the camera has to find it, and then the sign says so for a moment. On a busy computer, that takes longer. */
const lands = (page: Page) => expect(page.locator('#surface')).toHaveAttribute('data-page', 'page', { timeout: 45_000 })
/** How much ink there is on the board. */
const ink = (page: Page) => page.locator('#above .ink').evaluate((canvas: HTMLCanvasElement) => {
  if (!canvas.width) return 0
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return data.filter((alpha, i) => i % 4 === 3 && alpha > 128).length
})

test.describe('the camera', () => {
  const paper = `data:image/jpeg;base64,${readFileSync(PHOTO).toString('base64')}`

  test('puts the writing on the board, and new lines as they’re written', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await withCamera(page)
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    expect(await page.evaluate(() => (window as any).opened)).toEqual(['FaceTime HD Camera', 'iPhone Camera']) // the phone is the better one
    await expect(said(page)).toHaveText('That’s what your iPhone sees. Stand it next to your page, and zoom it out to 0.5×.')
    await see(page, { page: paper })
    await lands(page)
    const first = await ink(page)
    expect(first).toBeGreaterThan(1000)

    // A hand on the page isn't writing, and what's under it isn't gone.
    await see(page, { page: paper, hand: true })
    await page.waitForTimeout(1500)
    expect(Math.abs(await ink(page) / first - 1)).toBeLessThan(0.01)
    await see(page, { page: paper, more: 'x + 6x + 9' })
    await expect.poll(() => ink(page)).toBeGreaterThan(first * 1.05)

    // Once it's checked, the board stays as it is, and the teacher offers to look again.
    await check(page)
    await skip(page)
    const [width, height] = (await calls(page))[0]!.image as [number, number]
    expect(width / height).toBeCloseTo(900 / 1160, 1) // straightened, without the desk
    await see(page, { page: paper })
    await page.waitForTimeout(1500)
    await expect(button(page, 'Look again')).toBeHidden() // not in the middle of a question
    await dragTwice(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await expect(button(page, 'Look again')).toBeVisible()
    await button(page, 'New page').click()
    await expect(page.locator('#worlds')).toBeVisible()
  })

  test('says how to aim it, one thing at a time', async ({ page }) => {
    // An old webcam, that gives small pictures.
    await withCamera(page, ['Webcam'], [640, 480])
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await reads(page, 'wait', 'Looking for your page…')
    await reads(page, 'wait', 'I can’t find your page yet. Point the camera at it from up close.')
    await see(page, { light: 0.1 })
    await reads(page, 'fix', 'It’s too dark here. Turn on a lamp.')
    // A line around the page shows what it has found. It's only green when it can read that.
    const line = () => page.locator('#camera-picture').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let [green, yellow] = [0, 0]
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
        if (g > 140 && r < 90 && b < 140) green++
        if (r > 200 && g > 140 && b < 90) yellow++
      }
      return green > 200 ? 'green' : yellow > 200 ? 'yellow' : 'none'
    })
    await expect.poll(line).toBe('none')
    await see(page, { page: paper, size: 0.2 })
    await reads(page, 'fix', 'Your page is too far away to read. Move the camera closer, or stand it on a few books.')
    await expect.poll(line).toBe('yellow')
    // Half of the page isn't in the picture.
    await see(page, { page: paper, size: 0.45, left: 450 })
    await reads(page, 'fix', 'I only see part of your page. Slide the camera back until all four corners show.')
    await expect(button(page, 'Use it anyway')).toBeVisible()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    await see(page, { page: paper, size: 0.45 })
    await reads(page, 'good', 'I can read your page. Leave the camera where it is.')
    await expect.poll(line).toBe('green')
    await expect(page.locator('#sign-offers button')).toHaveCount(0)
    await lands(page)
    await expect(said(page)).toContainText('I can see your page.')
  })

  test('keeps the buttons on top apart on a small phone', async ({ page }) => {
    const spread = () => page.evaluate(() => {
      const boxes = [...document.querySelectorAll('header h1, #cameras, #tools button')].map((e) => e.getBoundingClientRect()).filter(({ width }) => width > 0).sort((a, b) => a.left - b.left)
      return boxes.every((box, i) => i === 0 || box.left >= boxes[i - 1]!.right) && boxes.at(-1)!.right <= innerWidth
    })
    await page.setViewportSize({ width: 360, height: 740 })
    await withCamera(page)
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    expect(await spread()).toBe(true)
    await see(page, { page: paper })
    await lands(page)
    expect(await spread()).toBe(true)
  })

  test('watches while the student writes, and only speaks up about a mistake', async ({ context, page }) => {
    test.slow()
    const first = '<read box="143,276,533,334" is="right">(x + 3)^2</read>'
    const wrong = `${first}<read box="120,480,420,560" is="wrong">x + 6x + 9</read><mark box="120,480,420,560"/><say>Look at line two again. What does it say when x is zero?</say>`
    await withClaude(context, { answers: [first, wrong, first, answer('square-check'), first], pause: 1 })
    await withCamera(page)
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await see(page, { page: paper })
    await lands(page)
    await expect(said(page)).toContainText('Want me to watch while you work?')
    await button(page, 'Watch me work').first().click()
    await expect(button(page, 'Watch me work')).toHaveAttribute('aria-pressed', 'true')
    const ticks = page.locator('#above .marks path[stroke="#14834a"]')
    const ring = page.locator('#above .marks path[stroke="#d92f2b"]')
    await expect(ticks).toHaveCount(1)
    await expect(said(page)).toContainText('I’m watching.') // a right line isn't worth a word
    expect((await calls(page))[0]!.prompt).toContain('They\'re still working')

    await see(page, { page: paper, more: 'x + 6x + 9' })
    await expect(ring).toHaveCount(1, { timeout: 30_000 })
    await expect(said(page)).toHaveText('Look at line two again. What does it say when x is zero?')
    await expect(button(page, 'Show me that world')).toBeVisible()
    await expect(page.locator('.line')).toHaveCount(2)

    // The student finds it without help.
    await see(page, { page: paper })
    await expect(said(page)).toHaveText('That’s it. Keep going.', { timeout: 30_000 })
    await expect(ring).toHaveCount(0)
    await expect(ticks).toHaveCount(1)
    await expect(page.locator('#offers button')).toHaveCount(0)

    // A lesson comes first. After that, it goes on watching.
    await check(page)
    await skip(page)
    await see(page, { page: paper, more: 'x + 6x + 9' })
    await dragTwice(page)
    await page.locator('.choice').nth(1).click()
    await skip(page)
    await expect(said(page)).toHaveText('Your page changed. Want me to look again?')
    expect((await calls(page)).length).toBe(4)
    await button(page, 'Look again').click()
    await expect.poll(async () => (await calls(page)).length).toBe(5)
    await expect(page.locator('.block')).toHaveCount(0)
    await expect(ticks).toHaveCount(1)
    await button(page, 'Watch me work').click()
    await expect(said(page)).toContainText('Okay. Press “Check my work”')
  })

  test('can be unplugged without losing the page', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await withCamera(page, ['Webcam'])
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await see(page, { page: paper })
    await lands(page)
    await check(page)
    await skip(page)
    await page.evaluate(() => (window as any).unplug())
    await expect(said(page)).toHaveText('The camera stopped. Your page stays here.')
    await expect(page.locator('.picture')).toHaveCount(1)
    await expect(page.locator('#corner')).toBeHidden()
    await expect(button(page, 'Check my work')).toHaveAttribute('aria-disabled', 'false')
    // The lesson goes on where it was.
    await dragTwice(page)
    await expect(page.locator('.choice')).toHaveCount(3)
  })

  test('doesn’t come on after the student moved on', async ({ page }) => {
    await withCamera(page)
    await page.addInitScript(() => {
      const open = navigator.mediaDevices.getUserMedia
      navigator.mediaDevices.getUserMedia = async (wanted) => { await new Promise((done) => setTimeout(done, 600)); const stream = await open(wanted); ((window as any).streams ??= []).push(stream); return stream }
    })
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await visit(page, 'Algebra')
    await page.waitForFunction(() => (window as any).streams?.length > 1) // it looked for the phone too
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => (window as any).streams.every((stream: MediaStream) => stream.getTracks().every((track) => track.readyState === 'ended')))).toBe(true)
    await lands(page)
    await expect(page.locator('#corner')).toBeHidden()
  })

  test('has a code that opens the browser on a phone, and not the Claude app', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    // Reads the code the way a phone does.
    const says = await page.locator('#code svg').evaluate(async (svg) => {
      const image = new Image(600, 600)
      image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 640 })
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 640, 640)
      ctx.drawImage(image, 20, 20, 600, 600)
      return (await new (window as any).BarcodeDetector({ formats: ['qr_code'] }).detect(canvas))[0]?.rawValue
    })
    expect(says).toMatch(/^https:\/\/claude\.ai\/artifact\/\w+#no_universal_links$/)
  })

  test('leaves a phone alone until the computer needs it', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, [])
    await page.goto('/')
    const phone = await context.newPage()
    await asPhone(phone)
    await phone.goto('/')
    await expect(button(phone, 'Use a camera')).toBeVisible()
    await expect(button(phone, 'Use my phone')).toBeHidden()
    await phone.waitForTimeout(400)
    await expect(phone.locator('#phone-view')).toBeHidden()

    await button(page, 'Use my phone').click()
    await expect(phone.locator('#phone-view')).toBeVisible()
    await expect(phone.locator('#room')).toBeHidden()

    await button(page, 'Cancel').click()
    await phone.reload()
    await expect(button(phone, 'Use a camera')).toBeVisible()
    await phone.waitForTimeout(400)
    await expect(phone.locator('#phone-view')).toBeHidden()
  })

  test('can be a phone, which shows the page on the computer', async ({ context, page }) => {
    const files = await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    await expect(page.locator('#code svg')).toBeVisible()

    const phone = await context.newPage()
    await withCamera(phone, ['Back Camera'])
    await asPhone(phone)
    await phone.goto('/')
    await see(phone, { page: paper })
    await button(phone, 'Turn on the camera').click()
    await expect(phone.locator('#phone-note')).toContainText('Connected')
    await expect(said(page)).toContainText('Your phone is connected')

    await check(page)
    await skip(page)
    await expect(page.locator('.picture')).toHaveCount(1)
    await expect(phone.locator('#phone-note')).toHaveText('Your page is on your computer. Leave this open.')
    expect(files.size).toBeGreaterThan(0)

    // A phone that fell asleep and came back doesn't start everything over.
    await phone.reload()
    await expect(said(page)).toHaveText('Your phone disconnected. Open its page again.')
    await see(phone, { page: paper })
    await button(phone, 'Turn on the camera').click()
    await expect(said(page)).toHaveText('Your phone is connected again.')
    await expect(page.locator('.picture')).toHaveCount(1)

    await page.reload() // Wipe still knows about the photo after this
    await expect(button(page, 'Voice')).toBeHidden()
    await button(page, 'Wipe').click()
    await expect.poll(() => files.size).toBe(0)
  })

  test('is still a phone when it can only send a photo', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('square-check')], pause: 1 })
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    const phone = await context.newPage()
    await phone.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError') } })
    await asPhone(phone)
    await phone.goto('/')
    await button(phone, 'Turn on the camera').click()
    await expect(button(phone, 'Take a photo and send it')).toBeVisible()
    await phone.locator('#phone-file').setInputFiles(PHOTO)
    await expect(phone.locator('#phone-note')).toHaveText('Your page is on your computer. Leave this open.')
    await expect(said(page)).toContainText('That’s from your phone')
    expect(await ink(page)).toBeGreaterThan(1000)
    await phone.close()
  })
})

/** What a phone sees that leans on something across the desk: a student in a white shirt, who writes on a white sheet. */
test.describe('the camera next to the page', () => {
  const desk = (name: string) => ({ desk: `data:image/jpeg;base64,${readFileSync(`tests/photos/desk/${name}.jpg`).toString('base64')}` })
  /** The corners of the sheet in all of these pictures, from 0 to 1. */
  const CORNERS = [[0.273, 0.371], [0.619, 0.363], [0.925, 0.503], [0.153, 0.55]] as const
  const SIZE = [1080, 1920]
  /** The student writes a line. The hand goes along with the pen, and it never leaves the page. */
  async function write(page: Page, times = 2) {
    for (let k = 0; k < 6 * times; k++) { await see(page, desk(`writing-${(k % 6) + 1}`)); await page.waitForTimeout(430) }
  }
  /** How much of the ink is on the upper part of the sheet. These pages have three lines at most, so that's all of it, unless the page is upside down. */
  const above = (page: Page) => page.locator('#above .ink').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let [upper, all] = [0, 0]
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) { all++; if (i < data.length * 0.3) upper++ }
    return upper / all
  })
  async function start(page: Page) {
    await withCamera(page, ['iPhone Camera'], SIZE)
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
  }

  test('shows how to set up a phone, and turns green when it can read the page', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    const drawing = (page: Page, part: string) => page.locator(`${part} .setup-drawing svg`)
    await expect(drawing(page, '#link')).toBeVisible()
    await expect(page.locator('#link .setup-steps li')).toHaveText([/^Lean it on something/, /^Get all four corners in/, /^Let go, and wait for green/])

    // The phone shows the same thing before its camera is on.
    const phone = await context.newPage()
    await withCamera(phone, ['Back Camera'], SIZE)
    await phone.addInitScript(() => {
      const make = AudioContext.prototype.createOscillator
      AudioContext.prototype.createOscillator = function () { (window as any).rang = true; return make.call(this) }
    })
    await asPhone(phone)
    await phone.goto('/')
    await expect(drawing(phone, '#phone-setup')).toBeVisible()
    await expect(phone.locator('#phone-setup li')).toHaveCount(3)
    await button(phone, 'Turn on the camera').click()
    await expect(phone.locator('#phone-setup')).toBeHidden()

    // Both say the same, because the student only sees one of them once the phone leans on something.
    const both = async (level: 'wait' | 'fix' | 'good', text: string) => {
      await Promise.all([reads(page, level, text), reads(phone, level, text, '#phone-sign')])
      await expect(phone.locator('#phone-view')).toHaveAttribute('data-level', level)
    }
    await both('wait', 'Looking for your page…')
    await expect(page.locator('#link')).toBeHidden()
    await see(phone, { ...desk('two-lines'), close: true })
    await both('fix', 'I only see part of your page.')
    await expect(button(page, 'Mark the corners')).toBeVisible()
    expect(await phone.evaluate(() => (window as any).rang)).toBeUndefined()
    await see(phone, desk('two-lines'))
    await both('good', 'I can read your page.')
    expect(await phone.evaluate(() => (window as any).rang)).toBe(true) // for somebody who can't see either one right now
    await lands(page)
    await expect(page.locator('#corner')).toHaveAttribute('data-level', 'good')
    // Later, a small picture still shows how it's going.
    await see(phone, desk('no-page'))
    await expect(page.locator('#corner')).not.toHaveAttribute('data-level', 'good', { timeout: 45_000 })
  })

  test('asks about something that’s only a bit like a page, such as a white shirt', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    const phone = await context.newPage()
    await withCamera(phone, ['Back Camera'], SIZE)
    await asPhone(phone)
    await phone.goto('/')
    await see(phone, desk('white-shirt'))
    await button(phone, 'Turn on the camera').click()
    await reads(page, 'fix', 'Is this your page?')
    await reads(phone, 'fix', 'Is this your page? Answer on your computer.', '#phone-sign')
    await expect(phone.locator('#phone-note')).toHaveText('Connected to your computer.') // and not that the page is on the computer
    await expect(button(page, 'Yes, it is')).toBeVisible()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    // And then somebody puts their page there.
    await see(phone, desk('two-lines'))
    await lands(page)
    expect(await above(page)).toBeGreaterThan(0.99)
  })

  test('can be an iPhone next to a Mac, without a code and without signing in on it', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, ['FaceTime HD Camera', 'Sam’s iPhone Camera'], [1440, 1080])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    expect(await page.evaluate(() => (window as any).opened)).toEqual(['Sam’s iPhone Camera']) // nobody wants to see their own face for a moment
    await expect(page.locator('#beside .setup-steps li')).toHaveText([/^Lean it on something/, /^Zoom out to 0.5×/, /^Let go, and wait for green/])
    await expect(page.locator('#beside .setup-steps')).toBeVisible()

    // From so close, its normal lens only sees the student.
    await see(page, desk('iphone-near'))
    await reads(page, 'wait', 'I can’t find your page yet. Zoom out to 0.5×, and move it until all four corners show.')
    await see(page, desk('iphone'))
    await reads(page, 'good', 'I can read your page.')
    await lands(page)
    expect(await ink(page)).toBeGreaterThan(1000)
    expect(await above(page)).toBeGreaterThan(0.99)

    // Somebody picks up their phone to answer a message. Then its picture stops, or it's no camera at all until it's back.
    for (const [away, back] of [['pause(true)', 'pause(false)'], ['unplug()', 'plug("Sam’s iPhone Camera")']]) {
      await page.evaluate(`window.${away}`)
      await expect(said(page)).toHaveText('There’s no picture right now. Lock your iPhone, and leave it locked.')
      await page.evaluate(`window.${back}`)
      await expect(said(page)).toHaveText('I can see your page again.')
    }
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'page')
    expect(await page.evaluate(() => (window as any).on())).toBe(1)
  })

  test('finds the iPhone when the browser doesn’t tell the names of the cameras yet', async ({ page }) => {
    await withCamera(page, ['FaceTime HD Camera', 'Sam’s iPhone Camera'], [1440, 1080], { hides: 'names' })
    await page.goto('/')
    await button(page, 'Use my phone').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    await expect(page.locator('#aim')).toHaveAttribute('data-through', 'iphone')
    expect(await page.evaluate(() => (window as any).opened)).toEqual(['FaceTime HD Camera', 'Sam’s iPhone Camera'])
    expect(await page.evaluate(() => (window as any).on())).toBe(1)
  })

  test('waits for an iPhone that isn’t there yet, and has the code for other phones', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, ['FaceTime HD Camera'], [1440, 1080], { hides: 'all' })
    await page.goto('/')
    await page.evaluate(() => { (window as any).refuses = 'NotAllowedError' })
    await button(page, 'Use my phone').click()
    await expect(said(page)).toContainText('No camera yet.')
    await expect(page.locator('#iphone')).toBeVisible()
    await expect(page.locator('#code svg')).toBeVisible()
    await expect(page.locator('#android')).toBeHidden()

    await page.evaluate(() => { (window as any).refuses = undefined })
    await button(page, 'Look again').click()
    await expect(said(page)).toHaveText('I don’t see your phone yet. As soon as I do, I’ll go on.')
    expect(await page.evaluate(() => (window as any).on())).toBe(0)
    await page.evaluate(() => (window as any).plug('Sam’s iPhone Camera'))
    await expect(page.locator('#aim')).toHaveAttribute('data-through', 'iphone')
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')

    // That was somebody else's iPhone.
    await button(page, 'Use another phone').click()
    await expect(page.locator('#code svg')).toBeVisible()
    await expect(page.locator('#iphone')).toBeHidden()
    expect(await page.evaluate(() => (window as any).on())).toBe(0)
    await page.evaluate(() => (window as any).plug('Kim’s iPhone Camera'))
    await page.waitForTimeout(300)
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'link')
  })

  test('shows the code right away when it isn’t a Mac, and leaves its camera alone', async ({ context, page }) => {
    await withClaude(context)
    await withCamera(page, ['Webcam'], [1440, 1080], { mac: false, hides: 'names' })
    await page.goto('/')
    await button(page, 'Use my phone').click()
    await expect(page.locator('#code svg')).toBeVisible()
    await expect(page.locator('#iphone')).toBeHidden()
    expect(await page.evaluate(() => (window as any).opened)).toEqual([])
    // Some Android phones can be a webcam too.
    await expect(page.locator('#android')).toBeVisible()
    await page.evaluate(() => (window as any).plug('Android Webcam'))
    await button(page, 'Look again').click()
    await expect(page.locator('#aim')).toHaveAttribute('data-through', 'phone')
    await expect(page.locator('#beside .setup-steps')).toBeHidden()
  })

  test('can go on with what it sees, when the student wants to', async ({ page }) => {
    await start(page)
    await see(page, { ...desk('three-lines'), close: true })
    await reads(page, 'fix', 'I only see part of your page.')
    await button(page, 'Use it anyway').click()
    await lands(page)
    expect(await ink(page)).toBeGreaterThan(1000)
  })

  test('takes it when the student says that’s their page', async ({ page }) => {
    await start(page)
    await see(page, desk('white-shirt'))
    await reads(page, 'fix', 'Is this your page?')
    await button(page, 'Yes, it is').click()
    await lands(page)
  })

  test('finds the page and not the white shirt, and turns it the right way up', async ({ page }) => {
    await start(page)
    await see(page, desk('no-page'))
    await page.waitForTimeout(4000)
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    await see(page, desk('two-lines'))
    await lands(page)
    expect(await ink(page)).toBeGreaterThan(1000)
    expect(await above(page)).toBeGreaterThan(0.99)
  })

  test('adds what’s new while the hand is still on the page', async ({ page }) => {
    await start(page)
    await see(page, desk('two-lines'))
    await lands(page)
    const before = await ink(page)
    // A busy computer looks less often, so give it up to four rounds.
    for (let round = 0; round < 4 && (await ink(page)) <= before * 1.01; round++) await write(page, 1)
    const during = await ink(page)
    expect(during).toBeGreaterThan(before * 1.01)
    await see(page, desk('three-lines'))
    await expect.poll(() => ink(page)).toBeGreaterThan(during)
    // The hand and the sleeves never got on the board.
    expect(await above(page)).toBeGreaterThan(0.99)
  })

  test('asks before it takes another sheet, and goes back to the old one', async ({ page }) => {
    await start(page)
    await see(page, desk('three-lines'))
    await lands(page)
    const mine = await ink(page)
    await see(page, desk('other-page'))
    await expect(said(page)).toHaveText('Is that a new page?', { timeout: 45_000 })
    expect(await ink(page)).toBe(mine)
    await button(page, 'No, keep this one').click()
    await see(page, desk('three-lines'))
    await page.waitForTimeout(3000)
    await expect(page.locator('#offers button')).toHaveCount(0)
    expect(Math.abs(await ink(page) / mine - 1)).toBeLessThan(0.05)
  })

  test('can be told where the page is', async ({ page }) => {
    await start(page)
    await see(page, desk('two-lines'))
    await lands(page)
    await expect(said(page)).toHaveText('I can see your page. Want me to watch while you work?')
    await button(page, 'That’s not my page').click()
    await expect(page.locator('#surface')).toHaveAttribute('data-page', 'aim')
    await expect(said(page)).toHaveText('Drag the dots onto the four corners of your page.')
    await expect(page.locator('.dot:visible')).toHaveCount(4)
    // The dots start on what it found, so they don't have far to go.
    await expect.poll(() => page.evaluate((corners) => {
      const middle = (of: Element) => { const { x, y, width, height } = of.getBoundingClientRect(); return [x + width / 2, y + height / 2] as const }
      const frame = document.querySelector('#frame')!, { width, height } = frame.getBoundingClientRect(), [left, top] = middle(frame), dots = [...document.querySelectorAll('.dot')].map(middle)
      return Math.max(...corners.map(([x, y]) => Math.min(...dots.map((dot) => Math.hypot(left + ((x - 0.5) * width) / 1.24 - dot[0], top + ((y - 0.5) * height) / 1.24 - dot[1]))))) / width
    }, CORNERS)).toBeLessThan(0.02)
    // Far away from the page, and then back. Nobody hits a corner exactly.
    const dot = page.locator('.dot').first()
    await dot.hover() // this waits until the picture has grown to its full size
    const box = (await dot.boundingBox())!, from = [box.x + box.width / 2, box.y + box.height / 2] as const
    await page.mouse.down()
    await page.mouse.move(from[0] + 60, from[1] - 80, { steps: 4 })
    await page.mouse.move(from[0] + 6, from[1] - 5, { steps: 4 })
    await page.mouse.up()
    await button(page, 'Done').click()
    await lands(page)
    expect(await above(page)).toBeGreaterThan(0.99)
  })

  test('can be a phone, and the computer shows new lines right away', async ({ context, page }) => {
    await withClaude(context, { answers: [answer('ramp-check')], pause: 1 })
    await withCamera(page, [])
    await page.goto('/')
    await button(page, 'Use my phone').click()
    const phone = await context.newPage()
    await withCamera(phone, ['Back Camera'], SIZE)
    await asPhone(phone)
    await phone.goto('/')
    await see(phone, desk('two-lines'))
    await button(phone, 'Turn on the camera').click()
    await lands(page)
    await expect(phone.locator('#phone-note')).toHaveText('Your page is on your computer. Leave this open.')
    const before = await ink(page)
    expect(await above(page)).toBeGreaterThan(0.99)
    for (let round = 0; round < 5 && (await ink(page)) <= before * 1.05; round++) await write(phone, 1)
    await expect.poll(() => ink(page)).toBeGreaterThan(before * 1.05) // and the hand is still on the page

    // What goes to Claude is the page as seen from right above.
    await check(page)
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    const [width, height] = (await calls(page))[0]!.image as [number, number]
    expect(width / height).toBeCloseTo(8.5 / 11, 1)
  })
})

test.describe('typed homework', () => {
  const ESSAY = 'Prompt: How did reading change him?\n\nBorn into slavery, reading was forbidden for Frederick Douglass.'
  const box = (page: Page) => page.getByLabel('Your work', { exact: true })

  test('stands on the board like a page, and can be changed', async ({ context, page }) => {
    await withClaude(context, { answers: ['<read box="50,150,850,240" is="right">Born into slavery, reading was forbidden for Frederick Douglass.</read><say>Hello.</say>'], pause: 1 })
    await page.goto('/')
    await button(page, 'Type it').click()
    await box(page).fill(ESSAY)
    await button(page, 'Put it on the board').click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await expect(said(page)).toContainText('Got it')
    // The letters stand on the board, and there's no paper to show.
    await expect.poll(() => page.locator('#above .ink').evaluate((ink: HTMLCanvasElement) => ink.getContext('2d')!.getImageData(0, 0, ink.width, ink.height).data.filter((light, i) => i % 4 === 3 && light > 200).length)).toBeGreaterThan(2000)
    await expect(button(page, 'Show photo')).toBeHidden()
    await check(page)
    await skip(page)
    const [call] = await calls(page)
    expect(call!.prompt).toContain(`"""\n${ESSAY}\n"""`)
    expect(call!.image[0]).toBe(900)

    await button(page, 'Edit').click()
    await expect(box(page)).toHaveValue(ESSAY)
    await box(page).fill(`${ESSAY} He read anyway.`)
    await button(page, 'Put it on the board').click()
    await expect(page.locator('#lesson > *')).toHaveCount(0)
    await check(page)
    await expect.poll(async () => (await calls(page)).length).toBe(2)
    expect((await calls(page))[1]!.prompt).toContain('He read anyway.')
    await button(page, 'New page').click()
    await expect(button(page, 'Edit')).toBeHidden()
  })

  test('can be pasted anywhere on the empty board, but not too much of it', async ({ page }) => {
    await page.goto('/')
    const paste = (text: string) => page.evaluate((words) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', words)
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, text)
    await paste('for s in scores:\n    total = s')
    await expect(box(page)).toHaveValue('for s in scores:\n    total = s')
    await expect(box(page)).toHaveClass('program')
    await button(page, 'Close').click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)

    await paste('word '.repeat(700))
    const note = page.getByText('That’s too much for one page.')
    await expect(note).toBeVisible()
    await button(page, 'Put it on the board').click()
    await expect(note).toBeVisible()
    await box(page).fill('Just one sentence.')
    await expect(note).toBeHidden()
    await button(page, 'Put it on the board').click()
    await lands(page)
    await paste('Something else.')
    await expect(page.locator('dialog[open]')).toHaveCount(0)
  })

  test('is still there after claude.ai reloads the page', async ({ context, page }) => {
    await withClaude(context, { answers: ['<read box="50,150,850,240" is="right">Born</read><title>Look at the start</title>'], pause: 1 })
    await page.goto('/')
    await button(page, 'Type it').click()
    await box(page).fill(ESSAY)
    await button(page, 'Put it on the board').click()
    await check(page)
    const title = page.getByRole('img', { name: 'Look at the start' })
    await expect(title).toBeVisible()
    await page.reload()
    await expect(title).toBeVisible()
    await button(page, 'Edit').click()
    await expect(box(page)).toHaveValue(ESSAY)
  })
})

test.describe('the student is the teacher', () => {
  const RIGHT = 'mg cos theta'
  /** Goes through a whole lesson, and picks an answer to the new problem after it. */
  async function solve(page: Page, pick: string) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await visit(page, 'Physics')
    await expect(async () => {
      await skip(page)
      if (!await button(page, 'Try one like it').count()) await page.locator('#offers button').last().click()
      await expect(button(page, 'Try one like it')).toBeVisible({ timeout: 100 })
    }).toPass({ intervals: [50] })
    await button(page, 'Try one like it').click()
    await skip(page)
    await button(page, pick).click()
    await skip(page)
  }
  /** Writes something on the board, and sends it. */
  async function tell(page: Page, words: string) {
    await page.getByLabel('Your answer').fill(words)
    await button(page, 'Answer').click()
  }

  test('explains the way out, and compares it with the idea', async ({ page }) => {
    await solve(page, RIGHT)
    await button(page, 'Let me explain it').click()
    await expect(said(page)).toHaveText('A friend is stuck in the world where things slide on flat ground. What do you tell them?')
    await expect(page.getByLabel('Your answer')).toBeInViewport({ ratio: 1 })
    await tell(page, 'gravity only pulls it along the ramp')
    await expect(said(page)).toHaveText('Here’s how I’d say it. Did yours say that too?')
    for (const words of ['gravity only pulls it along the ramp', 'Only the part of gravity along the ramp speeds the block up.']) await expect(page.getByRole('img', { name: words, exact: true })).toBeInViewport({ ratio: 1 })
    await skip(page)
    await expect(button(page, 'Challenge a friend')).toBeVisible()
  })

  test('hears back from a friend, who asks when the why is missing', async ({ context, page }) => {
    await withClaude(context, { pause: 1, microphone: true, answers: [
      '<underline>use sin</underline><say>That’s the right one.</say><ask>Your friend asks: But the ramp is right next to the angle, isn’t it?</ask>',
      '<underline>on flat ground cos is 1, so it would slide away</underline><say>Now your friend gets it.</say>'] })
    await solve(page, RIGHT)
    await button(page, 'Let me explain it').click()
    await skip(page)
    await button(page, 'Say it out loud').click()
    await page.evaluate(() => (window as any).speak('just use', 'just use sin, not cos'))
    await expect(page.getByLabel('Your answer')).toHaveValue('just use sin, not cos')
    await button(page, 'Answer').click()
    await expect(said(page)).toContainText('Your friend asks:')

    const [first] = await calls(page)
    expect(first!.prompt).toContain('This is what they tell the friend:\n"""\njust use sin, not cos\n"""')
    expect(first!.prompt).toContain('The friend is in the world where things slide on flat ground.')
    /** How much of an answer each of the green lines under it covers. */
    const lines = (words: string) => page.getByRole('img', { name: words, exact: true }).evaluate((svg) => {
      const whole = Math.max(...[...svg.querySelectorAll('text')].map((text) => text.getBoundingClientRect().width))
      return [...svg.querySelectorAll('path[stroke="#14834a"]')].map((line) => line.getBoundingClientRect().width / whole)
    })
    const [under, ...more] = await lines('just use sin, not cos')
    expect(more).toEqual([])
    expect(under).toBeGreaterThan(0.2)
    expect(under).toBeLessThan(0.5)

    const why = 'look, on flat ground cos is 1, so it would slide away by itself'
    await tell(page, why)
    await expect(said(page)).toHaveText('Now your friend gets it.')
    expect((await lines(why)).length).toBeGreaterThan(0)
    expect((await calls(page))[1]!.prompt).toContain('<answer>just use sin, not cos</answer>')
    // How they said it is a good start for the correction.
    await button(page, 'Write my correction').click()
    await expect(page.getByLabel('What went wrong, in your own words')).toHaveValue(why)
    await button(page, 'Close').click()
    await expect(button(page, 'Challenge a friend')).toBeVisible()
    await expect(page.getByLabel('Your answer')).toHaveCount(0)
  })

  test('is only for somebody who got it right on the first try', async ({ page }) => {
    await solve(page, 'mg')
    await button(page, RIGHT).click()
    await skip(page)
    await expect(said(page)).toContainText('I’ll bring it back')
    await expect(button(page, 'Let me explain it')).toHaveCount(0)
  })
})

/** Goes through the whole physics lesson, and presses a button after it. */
async function afterPhysics(page: Page, name: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await visit(page, 'Physics')
  await expect(async () => {
    await skip(page)
    if (!await button(page, name).count()) await page.locator('#offers button').last().click()
    await expect(button(page, name)).toBeVisible({ timeout: 100 })
  }).toPass({ intervals: [50] })
  await button(page, name).click()
}
const saved = (page: Page) => page.evaluate(() => (window as any).saved as { filename: string; width: number; height: number }[])

test.describe('a correction for a teacher', () => {
  const [WHY, RIGHT] = ['What went wrong, in your own words', 'The right way']
  /** How many pixels of the lower half have one color. The upper half has the student's line and their world. */
  const count = (page: Page, color: 'purple' | 'line') => page.locator('#correction canvas').evaluate((canvas: HTMLCanvasElement, color) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 700, canvas.width, 800)
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (color === 'purple' ? data[i]! < 150 && data[i + 1]! < 90 && data[i + 2]! > 170 : data[i] === 0xaa && data[i + 1] === 0xb3) count++
    return count
  }, color)

  test('has the wrong line and its world on it, and the student writes the rest', async ({ context, page }) => {
    await withClaude(context, { downloads: true })
    await afterPhysics(page, 'Write my correction')
    const sheet = page.getByRole('dialog', { name: 'Write your correction' }).getByRole('img')
    await expect(sheet).toHaveAccessibleName('My correction In my world, things slide on flat ground.')
    await expect(sheet).toBeInViewport({ ratio: 1 })
    expect(await count(page, 'line')).toBeGreaterThan(5 * 1000 * 2) // lines to write on by hand
    expect(await count(page, 'purple')).toBe(0) // nothing is filled in

    await page.getByLabel(WHY).fill('I took the wrong part of gravity.')
    await page.getByLabel(RIGHT).fill('mg sin θ = ma')
    await expect(sheet).toHaveAccessibleName('My correction In my world, things slide on flat ground. I took the wrong part of gravity. mg sin θ = ma')
    expect(await count(page, 'line')).toBe(0)
    expect(await count(page, 'purple')).toBeGreaterThan(3000)

    // It's all still there after a look at the board.
    await button(page, 'Close').click()
    await button(page, 'Write my correction').click()
    await expect(page.getByLabel(WHY)).toHaveValue('I took the wrong part of gravity.')
    await button(page, 'Save the sheet').click()
    await expect(said(page)).toHaveText('Saved. It’s ready to hand in.')
    expect(await saved(page)).toEqual([{ filename: 'my-correction.png', width: 1275, height: 1650 }])
  })

  test('has room for a lot of words', async ({ page }) => {
    await afterPhysics(page, 'Write my correction')
    await page.getByLabel(WHY).fill('gravity '.repeat(62))
    await page.getByLabel(RIGHT).fill('x = 1\n'.repeat(40))
    // Nothing runs into the logo at the bottom.
    await expect.poll(() => count(page, 'purple')).toBeGreaterThan(20_000)
    expect(await page.locator('#correction canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 1530, canvas.width, 120)
      return data.some((_, i) => i % 4 === 0 && data[i]! < 150 && data[i + 1]! < 90 && data[i + 2]! > 170)
    })).toBe(false)
  })
})

test.describe('a card for a friend', () => {
  const card = (page: Page) => page.getByRole('dialog', { name: 'Can a friend find your mistake?' })
  async function openCard(page: Page) {
    await afterPhysics(page, 'Challenge a friend')
    await expect(card(page)).toBeVisible()
  }

  test('has the wrong world and the student’s lines on it, and can be saved', async ({ context, page }) => {
    await withClaude(context, { downloads: true })
    await openCard(page)
    const picture = card(page).getByRole('img', { name: 'In my world, things slide on flat ground. Which line got me here?' })
    await expect(picture).toBeInViewport({ ratio: 1 })
    /** How much of a band of the card is ink of one color. */
    const ink = (from: number, to: number, color: 'red' | 'black') => picture.evaluate((canvas: HTMLCanvasElement, { from, to, color }) => {
      const [top, height] = [Math.round(from * canvas.height), Math.round((to - from) * canvas.height)]
      const { data } = canvas.getContext('2d')!.getImageData(0, top, canvas.width, height)
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (color === 'red' ? data[i]! > 180 && data[i + 1]! < 90 : data[i]! < 70 && data[i + 1]! < 70) count++
      return count
    }, { from, to, color })
    expect(await ink(0, 0.3, 'red')).toBeGreaterThan(5000) // the sentence and the world
    expect(await ink(0.35, 0.78, 'black')).toBeGreaterThan(5000) // the student's lines
    expect(await ink(0.35, 0.78, 'red')).toBe(0) // without the ring, because that gives it away
    await button(page, 'Save the picture').click()
    await expect(card(page)).toBeHidden()
    await expect(said(page)).toHaveText('Saved. Now see if they can find it.')
    expect(await saved(page)).toEqual([{ filename: 'my-wrong-world.png', width: 1080, height: expect.any(Number) }])
    await expect(button(page, 'Try one like it')).toBeVisible() // the lesson goes on from where it was
  })

  test('stays open when the student changes their mind, and closes', async ({ context, page }) => {
    await withClaude(context, { downloads: true })
    await openCard(page)
    await page.evaluate(() => { (window as any).noSave = 'declined' })
    await button(page, 'Save the picture').click()
    await expect(button(page, 'Save the picture')).toBeVisible()
    expect(await saved(page)).toEqual([])
    await button(page, 'Close').click()
    await expect(card(page)).toBeHidden()
    await button(page, 'Challenge a friend').click()
    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()
  })

  test('says what to do when nothing can be saved here', async ({ context, page }) => {
    await withClaude(context)
    await openCard(page)
    await button(page, 'Save the picture').click()
    await expect(card(page)).toContainText('It can’t be saved from here. Take a screenshot of it instead.')
    await expect(button(page, 'Save the picture')).toBeHidden()
  })

  test('is saved by the browser when the page isn’t on claude.ai', async ({ page }) => {
    await openCard(page)
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Save the picture').click()])
    expect(download.suggestedFilename()).toBe('my-wrong-world.png')
  })

  test('is only offered when there’s a wrong world to show', async ({ context, page }) => {
    await withClaude(context, { answers: ['<read box="143,276,533,334" is="right">x + 3</read><say>All of it is right.</say>', `${LINE}<mark box="331,276,533,334"/><world class="Algebra" idea="a square has more parts">squares have holes</world><say>Look.</say>`], pause: 1 })
    await page.goto('/')
    await show(page)
    for (const last of ['All of it is right.', 'Look.']) { // the second one has a world, but no drawing of it
      await check(page)
      await expect(said(page)).toHaveText(last)
      await expect(button(page, 'Try one like it')).toBeVisible()
      await expect(button(page, 'Challenge a friend')).toHaveCount(0)
    }
  })
})

for (const name of SUBJECTS) {
  test(`${name} can be taught to the end`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await visit(page, name)
    /** Passes every question, until there's nothing left to do but try a new problem. */
    const toTheEnd = async () => {
      for (;;) {
        await skip(page)
        const offers = page.locator('#offers button')
        if (!await offers.count() || await button(page, 'Challenge a friend').count()) break
        const pass = button(page, (await offers.last().textContent())!)
        await pass.click()
        await expect(pass).toBeHidden()
      }
    }
    await toTheEnd()
    await button(page, 'Explain it').click()
    await toTheEnd()
    // Somebody who only skipped is asked for one guess first.
    await button(page, 'Show the right answer').click({ force: true })
    await expect(said(page)).toContainText('Take one guess first')
    await button(page, 'Show it anyway').click()
    await toTheEnd()
    await button(page, 'Try one like it').click()
    await toTheEnd()
    await expect(page.locator('#offers button')).toHaveCount(0) // there's one new problem in each example
    await expect(button(page, 'Show the right answer')).toHaveAttribute('aria-disabled', 'true')
  })
}

for (const [width, height] of [[360, 740], [700, 800], [880, 660], [1360, 860]] as const) {
  test(`everything fits on a screen of ${width} by ${height}`, async ({ context, page }) => {
    await withClaude(context)
    await page.setViewportSize({ width, height })
    // Every lesson with all of its parts, as if the page had just been reloaded.
    const lessons = Object.values(CLASSES).map((example) => ({ example, turns: ['check', 'explain', 'answer', 'again'].map((want) => ({ want, script: answer(`${example}-${want}`) })) }))
    await page.addInitScript((lessons) => sessionStorage.setItem('kept', JSON.stringify(lessons[Number(location.search.slice(1))])), lessons)
    for (const [i, { example }] of lessons.entries()) {
      await page.goto(`/?${i}`)
      await expect(page.locator('.block').nth(4)).toBeVisible()
      expect(await page.evaluate(() => {
        const surface = document.querySelector('#surface')!
        const left = surface.getBoundingClientRect().left
        return [...surface.querySelectorAll('.block svg *, .choice, .slider, .marks *, .line')]
          .map((e) => ({ what: `${e.tagName} ${e.textContent}`, box: e.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && (box.left < left || box.right > left + surface.clientWidth)).map(({ what }) => what)
      }), example).toEqual([])
      // The eraser never gets a row to itself.
      expect(await page.evaluate(() => {
        const wipe = document.querySelector('#wipe')!
        const middle = (e: Element) => { const { top, bottom } = e.getBoundingClientRect(); return (top + bottom) / 2 }
        return [...document.querySelector('#tray')!.children].some((e) => e !== wipe && Math.abs(middle(e) - middle(wipe)) < 10)
      })).toBe(true)
    }
  })
}

test.describe('another language', () => {
  const WRONG = `${LINE}<mark box="376,276,529,323"/><world class="Algebra" idea="a square of a sum has two strips">every square has two holes in it</world>`
  const pick = (page: Page, code: string) => page.locator('#language').selectOption(code)

  test.describe('in a browser that’s in Spanish', () => {
    test.use({ locale: 'es-MX' })
    test('is there from the first word to the end of a lesson', async ({ context, page }) => {
      await withClaude(context, { answers: [], pause: 1, voice: 1 })
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('lang', 'es')
      await expect(page.getByRole('heading', { name: 'En algún mundo, tu respuesta es correcta.' })).toBeVisible()
      await button(page, 'Álgebra').click()
      await expect(page.locator('#if')).toHaveText('Si esto fuera correcto, cada cuadrado tendría dos huecos.')
      await button(page, 'Visitar este mundo').click()
      await button(page, 'Háblame').click()
      await skip(page)
      await dragTwice(page)
      await page.locator('.choice').nth(1).click()
      await skip(page)
      await expect(button(page, 'Probar uno parecido')).toBeVisible()
      expect((await spoken(page)).join(' ')).toContain('Armemos tu respuesta')
      expect(new Set(await page.evaluate(() => (window as any).tongues))).toEqual(new Set(['es']))

      // The world it was in is remembered, and shown in Spanish.
      await button(page, 'Otra hoja').click()
      await button(page, 'Tus mundos').click()
      await expect(page.locator('#been li')).toContainText('Cada cuadrado tiene dos huecos')
      // Nothing is left in English, except for the name.
      await expect(page.locator('#whiteboard, main').first()).not.toContainText(/\b(the|your|with|this|Show|Check|Start|World you)\b/)
    })
  })

  test('is on the sign of the camera too, also when it’s picked while that’s on', async ({ page }) => {
    await withCamera(page)
    await page.goto('/')
    await button(page, 'Use a camera').click()
    await expect(page.locator('#sign')).toContainText('All four corners have to be in the picture.')
    await pick(page, 'es')
    await expect(page.locator('#sign')).toContainText('Las cuatro esquinas tienen que salir en la imagen.')
    await expect(page.locator('#sign')).toContainText('Aún no encuentro tu hoja.')
    await pick(page, 'en')
    await expect(page.locator('#sign')).toContainText('I can’t find your page yet.')
  })

  test('starts the same lesson over, and is still there the next day', async ({ context, page }) => {
    await withClaude(context, { answers: [`${WRONG}<say>Hm.</say><ask>Which one?<choice right="yes">a</choice><choice>b</choice></ask>`, `${WRONG}<say>A ver.</say>`], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await pick(page, 'es')
    await expect(said(page)).toHaveText('Listo, ahora hablo español.')
    await expect(button(page, 'Revisa mi tarea')).toBeVisible()
    await button(page, 'Empezar de nuevo en español').click()
    await expect(said(page)).toHaveText('A ver.')
    await expect(page.locator('.choice')).toHaveCount(0) // the old lesson is gone
    const [first, second] = await calls(page)
    expect(first!.prompt).not.toContain('Spanish')
    expect(second!.prompt).toContain('This student understands Spanish best.')
    expect(second!.prompt).toContain('(x + 3)^2 = x^2 + 3^2')

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    await pick(page, 'en')
    await expect(button(page, 'Check my work')).toBeVisible()
  })

  test('can wait until after the question', async ({ context, page }) => {
    await withClaude(context, { answers: [`${WRONG}<ask>Which one?<choice right="yes" say="Yes, that one.">a</choice><choice>b</choice></ask><say>Now fix it.</say>`], pause: 1 })
    await page.goto('/')
    await show(page)
    await check(page)
    await skip(page)
    await pick(page, 'vi')
    await button(page, 'Tiếp tục từ đây').click()
    await page.locator('.choice').first().click()
    await skip(page)
    await expect(said(page)).toHaveText('Now fix it.') // what Claude wrote before stays the way it is
    await expect(button(page, 'Kiểm tra bài em')).toBeVisible()
    expect(await calls(page)).toHaveLength(1)
  })

  for (const code of ['zh', 'vi', 'pt']) {
    test(`has a lesson for every class, on every screen: ${code}`, async ({ page }) => {
      await page.goto('/')
      await pick(page, code)
      for (const [width, height] of [[1440, 760], [390, 844]] as const) {
        await page.setViewportSize({ width, height })
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
        for (const part of await page.locator('header button:visible, header select, #ways button:visible, #send').all()) {
          expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth), await part.textContent() ?? '').toBeLessThanOrEqual(1)
        }
      }
      await page.setViewportSize({ width: 1440, height: 760 })
      await page.locator('#example-water').click()
      await page.locator('#visit').click()
      await skip(page)
      await page.locator('.choice').first().click()
      await skip(page)
      await expect(page.locator('#surface')).toContainText('H')
      await expect(said(page)).not.toContainText(/\b(the|your|and)\b/)
    })
  }
})

