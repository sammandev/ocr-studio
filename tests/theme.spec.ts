import { expect, test } from '@playwright/test'

test('dark theme tokens change page colors and light stays unchanged', async ({ page }) => {
  await page.goto('/')
  const lightBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  expect(lightBg).toBe('rgb(250, 249, 246)')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  expect(darkBg).not.toBe(lightBg)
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
  ).not.toBe('rgb(255, 255, 255)')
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
