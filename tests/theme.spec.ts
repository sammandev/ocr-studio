import { expect, test } from '@playwright/test'

test('dark theme tokens change page colors and light stays unchanged', async ({ page }) => {
  await page.goto('/')
  const lightBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  expect(lightBg).toBe('rgb(250, 249, 246)')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  expect(darkBg).toBe('rgb(16, 26, 23)')
  const darkInk = await page.evaluate(() => getComputedStyle(document.documentElement).color)
  const [r, g, b] = darkInk.match(/\d+/g)!.map(Number)
  expect((r + g + b) / 3).toBeGreaterThan(170)
})

test('dark surfaces and input borders follow the theme', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  // .drop transitions its background over .25s, so poll until the flip lands
  await expect.poll(async () =>
    page.locator('.drop').evaluate(el => getComputedStyle(el).backgroundColor)
  ).toBe('rgb(24, 36, 32)')
  const border = await page.getByRole('button', { name: 'From URL' }).evaluate(el => getComputedStyle(el).borderColor)
  expect(border).not.toBe('rgb(212, 217, 210)')
})

test('saved dark theme applies before the app module runs', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ocrstudio-theme', 'dark'))
  await page.goto('/')
  const theme = await page.evaluate(() => document.documentElement.dataset.theme)
  expect(theme).toBe('dark')
})

test('denied storage does not crash the page', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new Error('denied') },
    })
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Try a sample' })).toBeVisible()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.waitForTimeout(500)
  expect(errors).toEqual([])
})

test('toggle switches themes, persists across reloads, and labels itself', async ({ page }) => {
  await page.goto('/')
  const toggle = page.getByRole('button', { name: 'Switch to dark mode' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  expect(await page.evaluate(() => localStorage.getItem('ocrstudio-theme'))).toBe('dark')
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible()
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeFalsy()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible()
})

function luminance(rgb: string) {
  const [r, g, b] = rgb.match(/\d+/g)!.map(Number).map(v => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test('body text contrast is at least 4.5 in both themes', async ({ page }) => {
  await page.goto('/')
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => {
      if (t === 'dark') document.documentElement.dataset.theme = 'dark'
      else delete document.documentElement.dataset.theme
    }, theme)
    const [ink, bg] = await page.evaluate(() => [
      getComputedStyle(document.querySelector('main p')!).color,
      getComputedStyle(document.documentElement).backgroundColor,
    ])
    const ratio = (Math.max(luminance(ink), luminance(bg)) + 0.05) / (Math.min(luminance(ink), luminance(bg)) + 0.05)
    expect(ratio, `${theme} theme contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
  }
})

test('pine text and dialogs stay readable in dark mode', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  // buttons transition color over .15s, so poll until the flip lands
  await expect.poll(async () =>
    page.locator('.sample').evaluate(el => getComputedStyle(el).color)
  ).not.toBe('rgb(22, 70, 61)')
  await page.getByRole('button', { name: 'Help' }).click()
  const dialogBg = await page.locator('dialog[open]').evaluate(el => getComputedStyle(el).backgroundColor)
  expect(dialogBg).not.toBe('rgb(255, 255, 255)')
})
