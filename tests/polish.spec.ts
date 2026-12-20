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
