import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain',
  '.md': 'text/markdown', '.woff2': 'font/woff2', '.mjs': 'text/javascript', '.0': 'application/octet-stream', '.1': 'application/octet-stream',
}

// A second release is the same build with a retitled page and a substituted,
// byte-different worker, served from one switchable loopback origin.
async function updateServer({ breakIntegrity = false } = {}) {
  const html1 = await readFile('dist/index.html')
  const sw1 = await readFile('dist/sw.js', 'utf8')
  const sha1 = digest(html1)
  const release1 = html1.toString().match(/name="ocr-release" content="([0-9a-f]{64})"/)?.[1]
  if (!release1 || !sw1.includes(release1) || !sw1.includes(sha1)) throw new Error('Worker substitutions unavailable')
  const release2 = (release1[0] === 'a' ? 'b' : 'a') + release1.slice(1)
  let text2 = html1.toString().replace('<title>OCR Studio</title>', '<title>OCR Reload</title>')
  if (!text2.includes('OCR Reload')) throw new Error('Title substitution unavailable')
  text2 = text2.replace(`content="${release1}"`, `content="${release2}"`)
  const html2 = Buffer.from(text2)
  let sw2 = sw1.replaceAll(release1, release2)
  if (!breakIntegrity) sw2 = sw2.replaceAll(sha1, digest(html2))
  if (sw2 === sw1) throw new Error('Worker is not a new version')

  let version = 1
  const modelParts: string[] = []
  let sw2fetches = 0
  const server = createServer((req, res) => {
    void (async () => {
      const send = (data: string | Buffer, type: string) => {
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
        res.end(data)
      }
      try {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
        if (path === '/' || path === '/index.html') return send(version === 1 ? html1 : html2, 'text/html')
        if (path === '/sw.js') {
          if (version === 2) sw2fetches++
          return send(version === 1 ? sw1 : sw2, 'text/javascript')
        }
        const file = normalize(join('dist', path)).replaceAll(String.fromCharCode(92), '/')
        if (!file.startsWith('dist/') || file.includes('..')) {
          res.writeHead(403)
          return res.end()
        }
        if (/\/ocr\/(?:det|rec)-/.test(path)) modelParts.push(path)
        send(await readFile(file), MIME[extname(file)] ?? 'application/octet-stream')
      } catch {
        res.writeHead(404)
        res.end()
      }
    })()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    modelParts,
    get sw2fetches() { return sw2fetches },
    switchToV2: () => { version = 2 },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  }
}

async function focus(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

async function controlled(page: Page) {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
}

async function savedEdit(page: Page) {
  return page.evaluate(async () => {
    const edits: (string | undefined)[] = []
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name!)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      for (const store of db.objectStoreNames) {
        await new Promise<void>((resolve, reject) => {
          const req = db.transaction(store).objectStore(store).getAll()
          req.onsuccess = () => { edits.push(...req.result.map((row: { edit?: string }) => row.edit)); resolve() }
          req.onerror = () => reject(req.error)
        })
      }
      db.close()
    }
    return edits
  })
}

test('idle tab updates itself while an open batch is left alone', async ({ page: idle, context }) => {
  const server = await updateServer()
  try {
    await idle.goto(server.url)
    await expect(idle.getByRole('button', { name: 'Choose images' })).toBeVisible()
    await controlled(idle)
    // A harmless look at the help dialog must not disable idle upgrades.
    await idle.getByRole('button', { name: 'Help' }).click()
    await expect(idle.getByRole('dialog')).toBeVisible()
    await idle.keyboard.press('Escape')
    await expect(idle.getByRole('dialog')).toBeHidden()
    const batch = await context.newPage()
    await batch.goto(server.url)
    await batch.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await expect(batch.locator('[data-item-id]')).toHaveCount(1)
    await controlled(batch)
    server.switchToV2()
    await focus(idle)
    await expect(idle).toHaveTitle('OCR Reload', { timeout: 25_000 })
    // The reloaded tab settles on the new release without a reload loop.
    await expect(idle.getByRole('button', { name: 'Choose images' })).toBeVisible()
    await expect(idle).toHaveTitle('OCR Reload')
    // The tab with a queued batch is never reloaded automatically.
    await expect(batch).toHaveTitle('OCR Studio')
    await expect(batch.locator('[data-item-id]')).toHaveCount(1)
    await expect(batch.getByText('Update available')).toBeVisible()
    await expect(batch.getByRole('button', { name: 'Update now', exact: true })).toBeDisabled()
  } finally {
    await server.close()
  }
})

test('working tab keeps edits, applies Update now and preserves offline OCR', async ({ page, context }) => {
  const server = await updateServer()
  try {
    await page.goto(server.url)
    await controlled(page)
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await page.getByRole('button', { name: 'Start extraction' }).click()
    const editor = page.getByLabel('Editable text')
    await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
    await editor.fill('corrected live edit')
    await expect.poll(() => savedEdit(page)).toContain('corrected live edit')
    await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 30_000 })
    const partsBefore = server.modelParts.length
    // A newly queued image makes the update unsafe to apply until work finishes.
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    server.switchToV2()
    await focus(page)
    await expect(page.getByText('Update available')).toBeVisible({ timeout: 25_000 })
    const updateNow = page.getByRole('button', { name: 'Update now', exact: true })
    await expect(updateNow).toBeDisabled()
    await page.getByRole('button', { name: 'Start extraction' }).click()
    await expect(page.getByRole('status')).toContainText('Complete', { timeout: 90_000 })
    await expect(editor).toHaveValue('corrected live edit')
    await expect(updateNow).toBeEnabled()
    page.once('dialog', dialog => void dialog.dismiss())
    await updateNow.click()
    await expect(editor).toHaveValue('corrected live edit')
    page.once('dialog', dialog => void dialog.accept())
    await updateNow.click()
    await expect(page).toHaveTitle('OCR Reload', { timeout: 25_000 })
    await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 30_000 })
    // Warm model parts survive the update untouched: none are fetched again.
    expect(server.modelParts.length).toBe(partsBefore)
    await context.setOffline(true)
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await page.getByRole('button', { name: 'Start extraction' }).click()
    await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
    await page.getByRole('button', { name: 'History', exact: true }).click()
    await page.getByRole('button', { name: /Restore batch/ }).first().click()
    await expect(editor).toHaveValue('corrected live edit')
  } finally {
    await server.close()
  }
})

test('a failed history save keeps the update blocked after cancellation', async ({ page }) => {
  const server = await updateServer()
  try {
    await page.addInitScript(() => {
      for (const name of ['indexedDB', 'caches']) {
        Object.defineProperty(window, name, { get() { throw new DOMException('denied', 'SecurityError') } })
      }
    })
    await page.goto(server.url)
    await controlled(page)
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await expect(page.getByRole('alert')).toContainText('History could not be saved')
    await page.getByRole('button', { name: 'Cancel' }).click()
    server.switchToV2()
    await focus(page)
    await expect(page.getByText('Update available')).toBeVisible({ timeout: 25_000 })
    await expect(page.getByText('Export or copy your text first')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Update now', exact: true })).toBeDisabled()
    await expect(page.getByRole('alert')).toContainText('History could not be saved')
  } finally {
    await server.close()
  }
})

test('a candidate failing integrity never activates or offers an update', async ({ page, context }) => {
  const server = await updateServer({ breakIntegrity: true })
  try {
    await page.goto(server.url)
    await controlled(page)
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await page.getByRole('button', { name: 'Start extraction' }).click()
    const editor = page.getByLabel('Editable text')
    await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
    // Listen for the candidate before triggering the check, so a fast install
    // and failure cannot race the listener registration.
    await page.evaluate(() => {
      const mark = window as unknown as { candidateRedundant?: boolean }
      mark.candidateRedundant = false
      void navigator.serviceWorker.getRegistration().then(reg => {
        reg?.addEventListener('updatefound', () => {
          const worker = reg.installing
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'redundant') mark.candidateRedundant = true
          })
        })
      })
    })
    server.switchToV2()
    await focus(page)
    // The browser fetches the candidate worker, tries it and discards it.
    await expect.poll(() => server.sw2fetches, { timeout: 25_000 }).toBeGreaterThan(0)
    await expect.poll(() => page.evaluate(() => (window as unknown as { candidateRedundant?: boolean }).candidateRedundant)).toBe(true)
    await expect(page.getByText('Update available')).not.toBeVisible()
    await expect(page.getByText('Offline ready', { exact: true })).toBeVisible()
    await context.setOffline(true)
    await page.reload()
    await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
    await page.getByRole('button', { name: 'Start extraction' }).click()
    await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
  } finally {
    await server.close()
  }
})
