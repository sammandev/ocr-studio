import { expect, test } from '@playwright/test'

test('landing entrance animates and respects reduced motion', async ({ page }) => {
  await page.goto('/')
  const drop = page.locator('.drop')
  await expect(drop).toBeVisible()
  const name = await drop.evaluate(el => getComputedStyle(el).animationName)
  expect(name).not.toBe('none')
})

test('reduced motion disables entrance animation', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto('/')
  const drop = page.locator('.drop')
  const name = await drop.evaluate(el => getComputedStyle(el).animationName)
  expect(name).toBe('none')
  await context.close()
})

test('dragging over the drop zone shows the scan beam', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.scanbeam')).toHaveCount(0)
  await page.locator('.drop').dispatchEvent('dragover')
  await expect(page.locator('.scanbeam')).toBeVisible()
  const tilt = await page.locator('.illustration').evaluate(el => getComputedStyle(el).transform)
  expect(tilt).not.toBe('none')
})

test('finishing an image pops a check and running rows shimmer', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.locator('.file.processing').first()).toBeAttached({ timeout: 15000 })
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(page.locator('.done-check').first()).toBeVisible()
})

test('copy button confirms in place then reverts', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { async writeText() { /* record only */ } },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  const copy = page.getByRole('button', { name: 'Copy', exact: true })
  await copy.click()
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  await expect(copy).toBeVisible({ timeout: 5000 })
})

test('model loading shows the animated scanner with reassurance', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  const scanner = page.locator('.scanner')
  await expect(scanner).toBeVisible({ timeout: 15000 })
  await expect(scanner).toContainText(/once|offline/i)
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(scanner).toHaveCount(0)
})

test('processing an image sweeps a scanline over its preview', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await expect(page.locator('.scanline')).toBeVisible({ timeout: 15000 })
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia', { timeout: 90000 })
  await expect(page.locator('.scanline')).toHaveCount(0)
})

test('dragging lifts the drop card itself', async ({ page }) => {
  await page.goto('/')
  const drop = page.locator('.drop')
  await expect(drop).toBeVisible()
  await page.waitForTimeout(900)
  const before = await drop.evaluate(el => el.getBoundingClientRect().top)
  await drop.dispatchEvent('dragover')
  await page.waitForTimeout(400)
  const during = await drop.evaluate(el => el.getBoundingClientRect().top)
  expect(during).toBeLessThan(before - 1)
})

test('hovering a file row lifts it after the entrance settles', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  const row = page.locator('.file').first()
  await expect(row).toBeVisible()
  await page.waitForTimeout(900)
  await page.mouse.move(0, 0)
  const before = await row.evaluate(el => el.getBoundingClientRect().top)
  await row.hover()
  await page.waitForTimeout(300)
  const during = await row.evaluate(el => el.getBoundingClientRect().top)
  expect(during).toBeLessThan(before)
})

test('rows carry no entrance animation after the entrance window', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  const row = page.locator('.file').first()
  await expect(row).toBeVisible()
  await page.waitForTimeout(800)
  const name = await row.evaluate(el => getComputedStyle(el).animationName)
  expect(name).toBe('none')
})
