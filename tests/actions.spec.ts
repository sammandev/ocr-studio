import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { download } from './download'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const bad = { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') }

async function capture(page: Page, name: string) {
  if (!process.env.REVIEW_SHOTS) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `.superpowers/sdd/2026-12-20-image-actions/${name}.png`, fullPage: true })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const writes: string[] = []
    Object.assign(window, { writes })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { async writeText(text: string) { writes.push(text) } },
    })
  })
  await page.goto('/')
})

const writes = (page: Page) => page.evaluate(() => (window as typeof window & { writes: string[] }).writes)

test('one image keeps partial downloads available before extraction and after failure', async ({ page }) => {
  await page.getByLabel('Add images').setInputFiles(bad)
  await expect(button(page, 'Copy')).toBeDisabled()
  await expect(button(page, 'Download all TXT')).toHaveCount(0)
  expect(await download(page, 'TXT')).toContain('[SKIPPED: queued]')
  expect(JSON.parse(await download(page, 'JSON')).partial).toBe(true)
  await button(page, 'Start extraction').click()
  await expect(page.getByRole('status')).toContainText('1 error', { timeout: 90_000 })
  expect(await download(page, 'TXT')).toMatch(/PARTIAL.*SKIPPED: failed/s)
  expect(JSON.parse(await download(page, 'JSON')).items[0].state).toBe('failed')
})

test('single copy and TXT match the editor, JSON preserves originals even after clearing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await button(page, 'Start extraction').click()
  const editor = page.getByLabel('Editable text')
  await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
  await expect(button(page, 'Copy all')).toHaveCount(0)
  await expect(button(page, 'Download all JSON')).toHaveCount(0)
  const copy = button(page, 'Copy')
  await expect(copy).toBeEnabled()
  await capture(page, 'actions-single-desktop')
  await copy.click()
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: /copied/i })).toBeAttached()
  await expect(button(page, 'Copied')).toBeVisible()
  const original = JSON.parse(await download(page, 'JSON')).items[0].result
  expect(original.lines[0]).toMatchObject({ text: 'Hello world', quad: expect.any(Array), score: expect.any(Number) })
  await editor.fill('Edited')
  await copy.click()
  expect(await download(page, 'TXT', 'one')).toBe('Edited')
  expect(JSON.parse(await download(page, 'JSON', 'one')).items).toHaveLength(1)
  const edit = '  日本語\nSecond line\u003b\u2014\n'
  await editor.fill(edit)
  await copy.click()
  expect(await download(page, 'TXT')).toBe(edit)
  await editor.fill('')
  await expect(copy).toBeDisabled()
  expect(await writes(page)).toEqual(['Hello world', 'Edited', edit])
  expect(await download(page, 'TXT')).toBe('')
  expect(JSON.parse(await download(page, 'JSON')).items[0]).toMatchObject({ edit: '', result: original })
})

test('filtered duplicate names keep independent downloads and copy all uses every completed edit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 940 })
  const file = { name: 'scan?A.png', mimeType: 'image/png', buffer: await readFile('evaluation/english.png') }
  await page.getByLabel('Add images').setInputFiles([file, file, bad])
  await button(page, 'Start extraction').click()
  await expect(page.getByRole('status')).toContainText('Complete', { timeout: 90_000 })
  const editor = page.getByLabel('Editable text')
  await expect(button(page, 'Copy all')).toBeEnabled()
  for (const [index, edit] of ['Edited', 'Second'].entries()) {
    await page.locator('[data-item-id]').nth(index).click()
    await editor.fill(edit)
    const pending = page.waitForEvent('download')
    expect(await download(page, 'TXT', 'one')).toBe(edit)
    expect((await pending).suggestedFilename()).toBe(`${index + 1}-scan_A.txt`)
    const single = JSON.parse(await download(page, 'JSON', 'one'))
    expect(single.partial).toBe(false)
    expect(single.items).toMatchObject([{ index, edit }])
  }
  await button(page, 'Copy').click()
  await page.getByLabel('Filter files').selectOption('error')
  await expect(page.locator('[data-item-id]')).toHaveCount(1)
  await button(page, 'Copy all').click()
  expect(await writes(page)).toEqual(['Second', 'Edited\n\nSecond'])
  expect(await download(page, 'TXT')).toMatch(/PARTIAL.*#1: scan\?A.png.*Edited.*#2: scan\?A.png.*Second.*SKIPPED: failed/s)
  expect(JSON.parse(await download(page, 'JSON')).items).toHaveLength(3)
  await page.getByLabel('Filter files').selectOption('all')
  await page.locator('[data-item-id]').first().click()
  await editor.fill('')
  await button(page, 'Copy all').click()
  expect((await writes(page)).at(-1)).toBe('Second')
})

test('both action groups fit on a phone and provide selectable text without clipboard access', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByLabel('Add images').setInputFiles(['evaluation/mixed.png', 'evaluation/english.png'])
  await button(page, 'Start extraction').click()
  await expect(page.getByRole('status')).toContainText('Complete', { timeout: 90_000 })
  await expect(button(page, 'Download all JSON')).toBeVisible()
  await capture(page, 'actions-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const label of ['Copy', 'Download TXT', 'Download JSON', 'Copy all', 'Download all TXT', 'Download all JSON']) {
    const action = button(page, label)
    await expect(action).toBeVisible()
    await action.scrollIntoViewIfNeeded()
    await expect(action).toBeInViewport({ ratio: 1 })
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await capture(page, 'actions-phone')
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  await page.getByLabel('Editable text').fill('Edited')
  await button(page, 'Copy all').click()
  const manual = page.getByRole('textbox', { name: 'Copy manually' })
  await expect(manual).toHaveValue('Edited\n\nHello world')
  await expect(manual).toHaveJSProperty('readOnly', true)
  await expect(manual).toBeFocused()
  await expect(manual).toHaveJSProperty('selectionStart', 0)
  await expect(manual).toHaveJSProperty('selectionEnd', 'Edited\n\nHello world'.length)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await capture(page, 'actions-manual-phone')
  await page.keyboard.press('Escape')
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await button(page, 'Copy').click()
  await expect(manual).toHaveValue('Edited')
  await button(page, 'Close').click()
  await expect(manual).toBeHidden()
  expect(await writes(page)).toEqual([])
})
