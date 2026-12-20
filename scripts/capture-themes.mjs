import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

mkdirSync('.models/theme', { recursive: true })
const base = process.env.BASE ?? 'http://localhost:4173'
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })

async function shoot(name, { width = 1440, height = 900, theme = 'light', prepare } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  const page = await ctx.newPage()
  if (theme === 'dark') await page.addInitScript(() => localStorage.setItem('ocrstudio-theme', 'dark'))
  await page.goto(base, { waitUntil: 'networkidle' })
  if (prepare) await prepare(page)
  await page.waitForTimeout(600)
  await page.screenshot({ path: `.models/theme/${theme}-${name}.png`, fullPage: false })
  console.log(`${theme}-${name}.png`)
  await ctx.close()
}

const sample = async page => {
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.waitForTimeout(2500)
}
const review = async page => {
  await page.getByRole('button', { name: 'Try a sample' }).click()
  await page.getByRole('button', { name: 'Start extraction' }).click().catch(() => {})
  await page.waitForSelector('.done-check', { timeout: 120000 }).catch(() => {})
  await page.waitForTimeout(800)
}

for (const theme of ['light', 'dark']) {
  await shoot('landing', { theme })
  await shoot('processing', { theme, prepare: sample })
  await shoot('review', { theme, prepare: review })
  await shoot('help', { theme, prepare: async page => {
    await page.getByRole('button', { name: 'Help' }).click()
    await page.waitForTimeout(300)
  } })
  await shoot('dragging', { theme, prepare: async page => {
    await page.locator('.drop').dispatchEvent('dragover')
    await page.waitForTimeout(350)
  } })
  await shoot('history', { theme, prepare: async page => {
    await page.getByRole('button', { name: 'History' }).click()
    await page.waitForTimeout(300)
  } })
  await shoot('mobile-landing', { theme, width: 390, height: 844 })
  await shoot('mobile-batch', { theme, width: 390, height: 844, prepare: sample })
}

await browser.close()
console.log('captures done')
