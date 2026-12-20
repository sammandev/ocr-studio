import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import type { Item } from '../src/batch/types'
import { download } from './download'

const paths = Array.from({ length: 1000 }, (_, i) => `.models/workload/page-${String(i).padStart(4, '0')}.jpg`)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const exported = async (page: Page): Promise<Item[]> => JSON.parse(await download(page, 'JSON')).items

async function monitor(browser: Browser) {
  const cdp = await browser.newBrowserCDPSession()
  const processIds = async () => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    return [...new Set(processInfo.map(p => p.id).filter(id => id > 0))]
  }
  const ids = await processIds()
  expect(ids.length).toBeGreaterThan(1)
  // Sample only the dedicated browser. Do not include unrelated Chrome processes.
  const sampler = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    while ($null -ne ($line = [Console]::ReadLine())) {
      $procs = Get-Process -Id ([int[]]($line.Split(','))) -ErrorAction SilentlyContinue
      [Console]::WriteLine([long](($procs | Measure-Object WorkingSet64 -Sum).Sum))
    }`])
  let output = ''
  sampler.stdout.on('data', bytes => output += bytes)
  const closed = new Promise(resolve => sampler.on('close', resolve))
  sampler.stdin.write(ids.join(',') + '\n')
  const timer = setInterval(async () => {
    const current = await processIds().catch(() => [])
    if (current.length && sampler.stdin.writable) sampler.stdin.write(current.join(',') + '\n')
  }, 500)
  return async () => {
    clearInterval(timer)
    sampler.stdin.end()
    expect(await closed).toBe(0)
    const samples = output.trim().split(/\s+/).map(Number)
    expect(samples.length).toBeGreaterThan(1)
    expect(Math.min(...samples)).toBeGreaterThan(0)
    return { peakWorkingSetBytes: Math.max(...samples), samples: samples.length }
  }
}

test('separate cancellation and retry preserve progress', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles(Array(20).fill('evaluation/english.png'))
  await button(page, 'Start extraction').click()
  const status = page.getByRole('status')
  await expect(status).toContainText(/Processing.*[1-9]\d* of 20/, { timeout: 90_000 })
  await button(page, 'Cancel').click()
  const partial = await exported(page)
  expect(partial[0].state).toBe('done')
  expect(partial.at(-1)?.state).toBe('cancelled')
  await page.locator('[data-item-id]').first().press('End')
  await button(page, 'Retry').click()
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello world', { timeout: 30_000 })
  const after = await exported(page)
  expect(after.slice(0, -1)).toEqual(partial.slice(0, -1))
  expect(after.at(-1)).toMatchObject({ id: partial.at(-1)!.id, state: 'done' })
})

for (const device of ['wasm', 'webgpu'] as const) {
  test(`${device}: 1000 local 2 MP JPEGs`, async ({ baseURL }) => {
    test.skip(process.env.OCR_BENCH !== '1', 'Opt-in Windows benchmark. See evaluation/README.md.')
    test.setTimeout(3_600_000)
    const browser = await chromium.launch({
      channel: process.env.PW_CHANNEL ?? 'chrome',
      args: device === 'wasm' ? ['--disable-gpu', '--disable-webgpu'] : [],
    })
    try {
      const page = await browser.newPage({ baseURL })
      await page.goto('/')
      const input = page.getByLabel('Add images')
      await input.setInputFiles('evaluation/english.png')
      const start = button(page, 'Start extraction')
      const coldStart = Date.now()
      await start.click()
      await expect(page.getByLabel('Editable text')).toHaveValue('Hello world', { timeout: 100_000 })
      const coldMs = Date.now() - coldStart
      const transfer = await page.evaluate(() => performance.getEntriesByType('resource')
        .filter(r => /\/ocr\/(det|rec)-/.test(r.name))
        .map(r => ({ file: new URL(r.name).pathname, ms: r.duration })))
      expect(transfer.length).toBeGreaterThan(0)
      const probe = (await exported(page))[0]
      test.skip(device === 'webgpu' && probe.result?.device !== device, 'Hardware WebGPU not available')
      expect(probe.result?.device).toBe(device)
      await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 30_000 })
      await button(page, 'New batch').click()
      await input.setInputFiles(paths)
      const initial = await exported(page)
      expect(initial.map(i => i.name)).toEqual(paths.map(p => p.split('/').at(-1)))
      const importedIds = initial.map(i => i.id)
      const stop = await monitor(browser)
      const status = page.getByRole('status')
      let firstMs, elapsedMs, memory
      try {
        await start.evaluate(node => {
          node.addEventListener('click', () => performance.mark('batch-start'), { once: true })
          const status = document.querySelector('[role=status]')!
          const observer = new MutationObserver(() => {
            const count = Number(/(\d+) of 1000/.exec(status.textContent ?? '')?.[1])
            if (count === 1 && !performance.getEntriesByName('first').length) performance.mark('first')
            if (count === 1000) {
              performance.mark('last')
              observer.disconnect()
            }
          })
          observer.observe(status, { childList: true, subtree: true, characterData: true })
        })
        await start.click()
        await expect(status).toContainText(/Complete|Paused/, { timeout: 3_500_000 })
        await expect(status).toContainText('1000 of 1000')
        ;[firstMs, elapsedMs] = await page.evaluate(() =>
          ['first', 'last'].map(end => performance.measure(end + '-elapsed', 'batch-start', end).duration))
      } finally {
        memory = await stop()
      }
      const items = await exported(page)
      const exportedIds = items.map(i => i.id)
      expect(new Set(exportedIds).size).toBe(1000)
      expect(exportedIds).toEqual(importedIds)
      expect(items.filter(i => i.state !== 'done' || i.result?.device !== device ||
        i.result.width !== 1920 || i.result.height !== 1080 || !i.result.lines.length)).toEqual([])
      const report = {
        device, browser: browser.version(), cpu: cpus()[0].model, totalMemoryBytes: totalmem(),
        model: probe.result!.model, coldMs, transfer, count: items.length, firstMs, elapsedMs,
        imagesPerSecond: items.length * 1000 / elapsedMs, ...memory,
      }
      console.log(report)
      await writeFile(`.models/${device}-run.json`, JSON.stringify(report, null, 2))
    } finally {
      await browser.close()
    }
  })
}
