import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { Item } from '../src/batch/types'
import { download } from './download'

async function capture(page: Page, name: string) {
  if (!process.env.REVIEW_SHOTS) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `.superpowers/sdd/2026-12-20-browser-ocr/${name}.png`, fullPage: true })
}

async function webp(page: Page, name: string, blank = false) {
  const data = await page.evaluate(empty => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 192
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 640, 192)
    ctx.fillStyle = 'black'
    ctx.font = '56px Arial'
    if (!empty) ctx.fillText('Hello world', 60, 112)
    return canvas.toDataURL('image/webp', 1).split(',')[1]
  }, blank)
  return { name, mimeType: 'image/webp', buffer: Buffer.from(data, 'base64') }
}

test('review keeps source text and distinct duplicate files', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Choose images' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/[\u2014\u003b]/)
  await capture(page, 'empty')
  await page.getByRole('button', { name: 'Help' }).click()
  await expect(page.getByRole('dialog')).toContainText('Japanese')
  await expect(page.getByRole('dialog')).not.toContainText(/[\u2014\u003b]/)
  await page.keyboard.press('Escape')
  await page.getByLabel('Add images').setInputFiles([
    { name: 'same.png', mimeType: 'image/png', buffer: await readFile('evaluation/mixed.png') },
    { name: 'same.png', mimeType: 'image/png', buffer: await readFile('evaluation/english.png') },
    { name: 'rotated.jpg', mimeType: 'image/jpeg', buffer: await readFile('evaluation/rotated.jpg') },
    await webp(page, 'hello.webp'), await webp(page, 'blank.webp', true),
    { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') },
  ])
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Start extraction').click()
  const status = page.getByRole('status')
  await expect(status).toContainText('Complete', { timeout: 100_000 })
  await expect(status).toContainText('1 error')
  const original = page.getByRole('group', { name: 'Original text' })
  const originalBeforeEdit = await original.innerText()
  expect(originalBeforeEdit).toContain('日本語')
  await original.getByRole('button').nth(1).click()
  await expect(page.locator('polygon').nth(1)).toHaveClass(/selected/)
  await page.locator('polygon').first().click()
  await expect(original.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true')
  await capture(page, 'review')
  await expect(page.locator('body')).not.toContainText(/[\u2014\u003b]/)
  const editor = page.getByLabel('Editable text')
  await page.getByLabel('Reading order').selectOption('rows')
  await expect(page.getByLabel('Order preview', { exact: true })).toContainText('Indonesia')
  await expect(editor).toHaveValue('Hello\n日本語\nIndonesia')
  await button('Apply order').click()
  await editor.fill('')
  const originalAfterEdit = await original.innerText()
  const selectedIds = new Set<string | null>()
  const selected = page.locator('[data-item-id][aria-current="true"]')
  selectedIds.add(await selected.getAttribute('data-item-id'))
  const image = page.getByAltText('Selected original')
  const firstUrl = await image.getAttribute('src')
  await selected.press('ArrowDown')
  await expect(editor).toHaveValue('Hello world')
  expect(await page.evaluate(url => fetch(url!).then(() => false, () => true), firstUrl)).toBe(true)
  selectedIds.add(await selected.getAttribute('data-item-id'))
  expect(originalAfterEdit).toBe(originalBeforeEdit); expect(selectedIds.size).toBe(2)
  await editor.fill('Reviewed ✓')
  page.once('dialog', dialog => dialog.dismiss())
  await button('Retry').click()
  await expect(editor).toHaveValue('Reviewed ✓')
  await selected.press('ArrowDown')
  await expect(selected).toContainText('rotated.jpg')
  await expect.poll(() => image.evaluate(img => {
    const { naturalWidth, naturalHeight } = img as HTMLImageElement
    return [naturalWidth, naturalHeight]
  })).toEqual([640, 192])
  await expect(page.locator('svg[aria-label="Detected lines"]')).toHaveAttribute('viewBox', '0 0 640 192')
  const filter = page.getByLabel('Filter files')
  await filter.selectOption('empty')
  await expect(selected).toContainText('blank.webp')
  await filter.selectOption('error')
  await expect(selected).toContainText('bad.png')
  await button('Retry').click()
  await expect(status).toContainText('Complete', { timeout: 20_000 })
  const json = JSON.parse(await download(page, 'JSON'))
  const items: Item[] = json.items
  expect(json.partial).toBe(true)
  expect(items.map(i => i.state)).toEqual(['done','done','done','done','empty','failed'])
  expect(items[0].result!.lines.map(l => l.text)).toEqual(['Hello','日本語','Indonesia'])
  expect(items[0].edit).toBe('')
  expect(items[1].edit).toBe('Reviewed ✓')
  expect(items[3].result!.lines[0].text).toBe('Hello world')
  expect(items[5].attempt).toBe(2)
  expect(items[5].error).toBeTruthy()
  const txt = await download(page, 'TXT')
  expect(txt).not.toMatch(/[\u2014\u003b]/)
  expect(txt).toMatch(/PARTIAL.*#1.*same.png.*#2.*same.png.*Reviewed ✓.*EMPTY.*SKIPPED/s)
  expect(txt).not.toContain('日本語')
  page.once('dialog', dialog => dialog.dismiss())
  await button('New batch').click()
  await expect(selected).toBeVisible()
})

test('sample is lazy, recovers after model failure and stacks on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let requests = 0
  let workers = 0
  page.on('worker', () => workers++)
  await page.route('**/ocr/det-*', route => ++requests === 1 ? route.fulfill({ status: 503 }) : route.continue())
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Try a sample' })).toBeVisible()
  await capture(page, 'mobile')
  await page.getByRole('button', { name: 'Try a sample' }).click()
  const start = page.getByRole('button', { name: 'Start extraction' })
  await expect(start).toBeEnabled()
  expect(requests).toBe(0)
  await start.click()
  await expect(page.getByRole('alert')).toContainText('503')
  await start.click()
  await expect(page.getByRole('status')).toContainText('Complete', { timeout: 100_000 })
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello\n日本語\nIndonesia')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await capture(page, 'mobile-review')

  const editor = page.getByLabel('Editable text')
  await editor.fill('Corrected')
  await page.getByLabel('Reading order').selectOption('vertical')
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Apply order' }).click()
  await expect(editor).toHaveValue('Corrected')
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add more' }).click()
  await (await picker).setFiles('evaluation/english.png')
  await start.click()
  await expect(page.getByRole('status')).toContainText('Complete · 2 of 2', { timeout: 20_000 })
  await expect(editor).toHaveValue('Corrected')
  expect(workers).toBe(1)
  expect(requests).toBe(2)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'New batch' }).click()
  await expect(page.getByRole('button', { name: 'Choose images' })).toBeVisible()
})

test('large queue virtualizes previews and cancellation preserves queued identities', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles(Array(120).fill('evaluation/english.png'))
  const rows = page.locator('[data-item-id]')
  await expect(rows.first()).toBeVisible()
  expect(await rows.count()).toBeLessThan(15)
  await rows.first().press('End')
  const last = page.locator('[data-item-id][aria-current="true"]')
  await expect(last).toContainText('120')
  const id = await last.getAttribute('data-item-id')
  await page.getByRole('button', { name: 'Start extraction' }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(last).toContainText('Cancelled')
  await expect(last).toHaveAttribute('data-item-id', id!)
  await expect(page.getByRole('status')).toContainText('120 cancelled')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(last).toContainText('Done', { timeout: 100_000 })
  await expect(last).toHaveAttribute('data-item-id', id!)
  await expect(page.getByRole('status')).toContainText('119 cancelled')
})
