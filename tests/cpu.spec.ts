import { expect, test, type Page } from '@playwright/test'
import clean from '../evaluation/clean.json' with { type: 'json' }
import type { Item } from '../src/batch/types'
import { download } from './download'

test.use({ launchOptions: { args: ['--disable-gpu', '--disable-webgpu'] } })

async function extract(page: Page, files: string[]) {
  const external: string[] = []
  const workers: string[] = []
  page.on('worker', worker => workers.push(worker.url()))
  page.on('pageerror', error => console.error(error))
  page.on('console', msg => {
    if (['warning', 'error'].includes(msg.type())) console.log(msg.text())
  })
  await page.context().route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === 'http://127.0.0.1:4173' && request.method() === 'GET' &&
        !request.postData() && !url.search && /^\/(?:$|sw\.js$|assets\/|ocr\/|favicon\.ico$|ocr-studio\.svg$)/.test(url.pathname)) {
      return route.continue()
    }
    external.push(url.href)
    return route.abort()
  })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles(files.map(name => `evaluation/${name}`))
  await page.getByRole('button', { name: 'Start extraction' }).click()
  const status = page.getByRole('status')
  await expect(status).toContainText('Complete', { timeout: 100_000 })
  await expect(page.getByText('CPU (WASM)', { exact: true })).toBeVisible()
  const { partial, items }: { partial: boolean; items: Item[] } = JSON.parse(await download(page, 'JSON'))
  expect(partial).toBe(false)
  expect(external).toEqual([])
  expect(workers).toHaveLength(1)
  expect(workers[0]).toMatch(/^http:\/\/127\.0\.0\.1:4173\/.*worker-entry/)
  expect(items).toHaveLength(files.length)
  const pages: string[][] = []
  for (const item of items) {
    expect(item.state).toBe('done')
    const { device, width, height, lines } = item.result!
    expect(device).toBe('wasm')
    expect(width).toBe(640)
    expect(height).toBe(files[pages.length] === 'mixed.png' ? 416 : 192)
    pages.push(lines.map(line => line.text))
    for (const { quad, score } of lines) {
      expect(quad).toHaveLength(8)
      let doubleArea = 0
      for (let i = 0; i < 8; i += 2) {
        expect(quad[i]).toBeGreaterThanOrEqual(0)
        expect(quad[i]).toBeLessThan(width)
        expect(quad[i+1]).toBeGreaterThanOrEqual(0)
        expect(quad[i+1]).toBeLessThan(height)
        doubleArea += quad[i]*quad[(i+3)%8] - quad[i+1]*quad[(i+2)%8]
      }
      expect(Math.abs(doubleArea)).toBeGreaterThan(0)
      expect(score).toBeGreaterThan(0)
    }
  }
  return pages
}

test('clean printed CPU references', async ({ page }) => {
  const actualPages = await extract(page, clean.map(p => p.file))
  expect(actualPages).toEqual([['Hello world'], ['简体中文'], ['繁體中文'], ['こんにちは'], ['Selamat pagi'], ['Hello', '日本語', 'Indonesia']])
})

test('EXIF-rotated JPEG uses oriented pixels', async ({ page }) => {
  expect(await extract(page, ['rotated.jpg'])).toEqual([['Hello world']])
})
