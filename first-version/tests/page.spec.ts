import { expect, test, type Page } from '@playwright/test'

const play = async (page: Page, line: string) => {
  await page.getByLabel('Type one line of your work').fill(line)
  await page.keyboard.press('Enter')
}

let problems: string[]
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()) })
  await page.goto('/')
})
test.afterEach(() => expect(problems).toEqual([]))

test('a mistake plays, the answer stays locked, a fix opens it', async ({ page }) => {
  await play(page, 'a = g cosθ - μ g sinθ')
  await expect(page.locator('#seen')).toHaveText('On flat ground, your block takes off by itself.')
  await expect(page.locator('#yours-ending')).toHaveText('Reaches the end in 0.81 s', { timeout: 8000 })
  await expect(page.locator('#real-ending')).toHaveText('Stays where it is')
  await expect(page.locator('#locked')).toBeVisible()
  await expect(page.locator('#open-answer')).toBeHidden()
  await expect(page.locator('#answer-text')).toBeHidden()
  await expect(page.locator('#real-law')).toHaveText('a = ?')

  // The same line again, written another way, isn't a fix.
  await play(page, 'a = g(cosθ - μ sinθ)')
  await expect(page.locator('#open-answer')).toBeHidden()

  await play(page, 'a = g sinθ')
  await expect(page.locator('#lines li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Show why, and the right answer' }).click()
  await expect(page.locator('#why')).toContainText('Friction is missing')
  await expect(page.locator('#steps')).toContainText('3.20 m/s²')
  await expect(page.locator('#real-law')).toHaveText('a = g sin θ − μg cos θ')
})

test('a right step before the first mistake doesn’t count as a fix', async ({ page }) => {
  await play(page, 'N = mg cosθ')
  await expect(page.locator('#seen')).toHaveText('N is right.')
  await play(page, 'a = g cosθ')
  await expect(page.locator('#locked')).toBeVisible()
  await expect(page.locator('#open-answer')).toBeHidden()
})

test('a right answer makes both worlds match', async ({ page }) => {
  await play(page, 'a = g sin(theta) - mu g cos(theta)')
  await expect(page.locator('#seen')).toHaveText('Your world and the real world match.')
  await expect(page.locator('#yours-ending')).toHaveText('Hits the bottom in 1.41 s', { timeout: 8000 })
  await expect(page.locator('#real-ending')).toHaveText('Hits the bottom in 1.41 s')
  await expect(page.getByRole('button', { name: 'Show why it works' })).toBeVisible()
  await expect(page.locator('#lines .right')).toHaveCount(1)
})

test('sliders change both ramps, and a bare number locks them', async ({ page }) => {
  await play(page, 'a = g sinθ')
  await page.getByLabel('Friction').fill('0')
  await expect(page.locator('#seen')).toContainText('you can’t tell')
  await page.getByRole('button', { name: 'Back to the 30° ramp' }).click()
  await expect(page.locator('#theta-out')).toHaveText('30°')
  await expect(page.locator('#mu-out')).toHaveText('0.2')

  await play(page, 'a = 5.77')
  await expect(page.getByLabel('Tilt')).toBeDisabled()
  await expect(page.locator('#knobs-note')).toBeVisible()
})

test('a line it can’t read says what to fix', async ({ page }) => {
  await play(page, 'a = g sin')
  await expect(page.getByRole('alert')).toHaveText('sin needs an angle after it, like sin θ.')
  await play(page, 'a = g sin θ')
  await expect(page.getByRole('alert')).toBeEmpty()
})

test('a phone can show the page on the computer', async ({ page, browser }) => {
  const opened = page.waitForResponse('**/link/new')
  await page.getByRole('button', { name: 'Connect your phone' }).click()
  const { url } = await (await opened).json()
  expect(url).toMatch(/^https:\/\/[\d.]+:\d+\/phone\.html#[\w-]{22}$/)

  // Read the code off the screen, the way a phone would.
  const scanned = await page.evaluate(async () => {
    const svg = document.querySelector('#code svg')!
    const picture = new Image()
    picture.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
    await picture.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 600 })
    canvas.getContext('2d')!.drawImage(picture, 0, 0, 600, 600)
    const Detector = (window as never as { BarcodeDetector?: new (o: object) => { detect: (c: object) => Promise<{ rawValue: string }[]> } }).BarcodeDetector
    return Detector ? (await new Detector({ formats: ['qr_code'] }).detect(canvas))[0]?.rawValue : 'no reader'
  })
  if (scanned !== 'no reader') expect(scanned).toBe(url)

  const pocket = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await pocket.newPage()
  await phone.goto(url)
  await phone.getByRole('button', { name: 'Turn on the camera' }).tap()
  await expect(phone.getByRole('status')).toContainText('Your computer can see your page')

  const photo = page.locator('#page-photo')
  await expect(photo).toBeVisible()
  const look = () => photo.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.3))
  const first = await look()
  await expect.poll(look).not.toBe(first) // it's live, not one still photo

  // Straighten: move a corner, then look at the page flat, in the shape of letter paper.
  await page.getByRole('button', { name: 'Straighten' }).click()
  const corner = page.getByRole('button', { name: /^Top left corner/ })
  const from = (await corner.boundingBox())!
  await corner.press('ArrowRight')
  expect((await corner.boundingBox())!.x).toBeGreaterThan(from.x)
  await page.getByRole('button', { name: 'Done' }).click()
  const frame = (await page.locator('#page-frame').boundingBox())!
  expect(frame.height / frame.width).toBeCloseTo(11 / 8.5, 1)

  // Bigger: the whole page still fits on the screen, and so do its buttons.
  await page.getByRole('button', { name: 'Bigger' }).click()
  const big = (await page.locator('#page-frame').boundingBox())!
  expect(big.y + big.height).toBeLessThanOrEqual(860)
  expect(big.height).toBeGreaterThan(frame.height)
  await page.keyboard.press('Escape')

  // The phone's camera goes off, and the computer notices. Then it comes back.
  await phone.getByRole('button', { name: 'Stop' }).tap()
  await expect(page.locator('#page-help')).toContainText('Your phone stopped sending', { timeout: 10_000 })
  await phone.getByRole('button', { name: 'Turn on the camera' }).tap()
  await expect(page.locator('#page-help')).toBeHidden()

  // Stopping on the computer turns off the phone's camera too.
  await page.locator('#stop-page').click()
  await expect(page.getByRole('button', { name: 'Connect your phone' })).toBeVisible()
  await expect(phone.getByRole('status')).toContainText('This link has ended')
  expect(await phone.evaluate(() => document.querySelector('video')!.srcObject)).toBeNull()
  await pocket.close()
})

test('only this computer can see photos, and only with the code', async ({ page, request }) => {
  const opened = page.waitForResponse('**/link/new')
  await page.getByRole('button', { name: 'Connect your phone' }).click()
  const { url, room } = await (await opened).json()
  const { origin } = new URL(url)
  expect((await request.post('/link/new')).status()).toBe(403) // another website can't open a link
  expect((await request.post(`${origin}/link/new`, { headers: { 'X-Wrong-World': '1' } })).status()).toBe(404)
  expect((await request.get(`${origin}/link/${room}/photo`)).status()).toBe(405) // the phone's door only takes photos in
  expect((await request.get(`${origin}/index.html`)).status()).toBe(404)
  expect((await request.post(`${origin}/link/${room}/photo`, { data: 'not a photo' })).status()).toBe(415)
  expect((await request.post(`${origin}/link/wrong-code/photo`, { data: 'x' })).status()).toBe(404)
})

for (const [name, width] of [['phone', 375], ['tablet', 820], ['laptop', 1280]] as const) {
  test(`fits a ${name} without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await play(page, 'a = mg sinθ - μ mg cosθ + 0.2(9.8)cos(30)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
