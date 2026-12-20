import { expect, test, type Page } from '@playwright/test'
import { download } from './download'
import type { Item } from '../src/batch/types'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const blobs: string[] = []
    const inspect = (value: unknown) => {
      if (value instanceof Blob) blobs.push(value.type)
      else if (value && typeof value === 'object') Object.values(value).forEach(inspect)
    }
    const records: (Item & { batch: string })[] = []
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name!)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      for (const store of db.objectStoreNames) {
        await new Promise<void>((resolve, reject) => {
          const req = db.transaction(store).objectStore(store).getAll()
          req.onsuccess = () => {
            inspect(req.result)
            records.push(...req.result.filter(row => row.batch && row.id))
            resolve()
          }
          req.onerror = () => reject(req.error)
        })
      }
      db.close()
    }
    const urls = []
    for (const cache of await caches.keys()) {
      for (const request of await (await caches.open(cache)).keys()) urls.push(request.url)
    }
    return { records, blobs, urls }
  })
}

test('offline restart requires source reselection', async ({ page, context }) => {
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await button(page, 'Start extraction').click()
  const editor = page.getByLabel('Editable text')
  await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
  await editor.fill('')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect.poll(async () => (await snapshot(page)).records.length).toBe(2)
  const { blobs: savedBlobs, urls } = await snapshot(page)
  expect(urls.every(url => /^http:\/\/127\.0\.0\.1:4173\/(?:$|assets\/|ocr\/|ocr-studio\.svg$)/.test(url))).toBe(true)
  expect(urls.some(url => url.endsWith('english.png'))).toBe(false)
  const ids = await page.locator('[data-item-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-item-id')))
  const session = await context.newCDPSession(page)
  await session.send('Network.clearBrowserCache')
  await context.setOffline(true)
  await page.reload()
  await expect(button(page, 'Choose images')).toBeVisible()
  await button(page, 'History').click()
  await page.getByRole('button', { name: /Restore batch/ }).click()
  await expect(page.getByRole('status')).toContainText('Partial')
  await expect(editor).toHaveValue('')
  await expect(page.getByRole('group', { name: 'Original text' })).toContainText('Hello world')
  const restored: Item[] = JSON.parse(await download(page, 'JSON')).items
  const restoredStates = restored.map(item => item.state)
  expect(restoredStates).toEqual(['done','needs-file']); expect(savedBlobs).toHaveLength(0)
  expect(restored[0].edit).toBe('')
  expect(restored.map(item => item.id)).toEqual(ids)
  await page.locator('[data-item-id]').last().click()
  const picker = page.waitForEvent('filechooser')
  await button(page, 'Reattach image').click()
  await (await picker).setFiles('evaluation/english.png')
  await button(page, 'Start extraction').click()
  await expect(editor).toHaveValue('Hello world', { timeout: 30_000 })
  const offlineText = await editor.inputValue()
  expect(offlineText).toBe('Hello world')
  const items: Item[] = JSON.parse(await download(page, 'JSON')).items
  expect(items.map(item => item.id)).toEqual(ids)
  expect(items[0].edit).toBe('')

  // Reattaching an edited result is preview-only. Retrying with a pending
  // import must confirm edit loss and must not start either item.
  await page.locator('[data-item-id]').first().click()
  const original = page.waitForEvent('filechooser')
  await button(page, 'Reattach image').click()
  await (await original).setFiles('evaluation/english.png')
  await expect(editor).toHaveValue('')
  await page.getByLabel('Add images').setInputFiles('evaluation/mixed.png')
  page.once('dialog', dialog => dialog.dismiss())
  await button(page, 'Retry').click()
  await expect(editor).toHaveValue('')
  page.once('dialog', dialog => dialog.accept())
  await button(page, 'Retry').click()
  await expect(button(page, 'Start extraction')).toBeEnabled()
  const pending: Item[] = JSON.parse(await download(page, 'JSON')).items
  expect(pending.map(item => item.state)).toEqual(['queued', 'done', 'queued'])
  expect(pending[0].edit).toBeUndefined()
  expect(pending[2].index).toBe(2)
  await expect.poll(async () => (await snapshot(page)).records.find(row => row.id === ids[0])?.state).toBe('queued')
  expect((await snapshot(page)).records.find(row => row.id === ids[0])?.edit).toBeUndefined()
})

test('quota failure preserves export and warns', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
  })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  const saveWarning = page.getByRole('alert').filter({ hasText: /history/i })
  await expect(saveWarning).toBeVisible()
  await button(page, 'Start extraction').click()
  await expect(page.getByLabel('Editable text')).toBeVisible({ timeout: 90_000 })
  await page.getByLabel('Editable text').fill('corrected')
  const exportedEdit = JSON.parse(await download(page, 'JSON')).items[0].edit
  await expect(saveWarning).toBeVisible(); expect(exportedEdit).toBe('corrected')
})

test('clear wins over pending saves', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put
      const req = put.apply(this, args)
      document.body.dataset.pending = 'yes'
      // Keep the transaction open across the clear action, then let it commit.
      const hold = () => {
        if (document.body.dataset.pending) this.count().onsuccess = hold
      }
      hold()
      return req
    }
  })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles(['evaluation/english.png', 'evaluation/mixed.png'])
  await expect(button(page, 'History')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-pending', 'yes')
  await button(page, 'History').click()
  page.on('dialog', dialog => dialog.accept())
  await button(page, 'Clear history').click()
  await page.evaluate(() => delete document.body.dataset.pending)
  await expect(page.getByText('No saved batches.')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, 'Cancel').click()
  await button(page, 'History').click()
  await expect(page.getByText('No saved batches.')).toBeVisible()
  const batchesAfterClear = (await snapshot(page)).records.map(row => row.batch)
  expect(batchesAfterClear).toEqual([])
})

test('denied browser storage leaves in-memory work usable', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['indexedDB', 'caches']) {
      Object.defineProperty(window, name, { get() { throw new DOMException('denied', 'SecurityError') } })
    }
  })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await expect(page.getByRole('alert')).toContainText('History could not be saved')
  await button(page, 'Start extraction').click()
  await expect(page.getByLabel('Editable text')).toHaveValue('Hello world', { timeout: 90_000 })
  await expect(button(page, 'Retry offline download')).toBeVisible()
  await expect(page.getByText('Offline ready', { exact: true })).toHaveCount(0)
  expect(await download(page, 'TXT')).toContain('Hello world')
})

test('partial storage preserves indices and clearing in another tab blocks late writes', async ({ page, context }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (args[0].index === 0) throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles(['evaluation/mixed.png', 'evaluation/english.png'])
  await expect(page.getByRole('alert')).toContainText('History could not be saved')
  await expect.poll(async () => (await snapshot(page)).records.map(row => row.index)).toEqual([1])
  const second = await context.newPage()
  await second.goto('/')
  await button(second, 'History').click()
  await second.getByRole('button', { name: /Restore batch/ }).click()
  await expect(second.locator('[data-item-id]')).toHaveCount(1)
  await second.getByLabel('Add images').setInputFiles('evaluation/mixed.png')
  const partial: Item[] = JSON.parse(await download(second, 'JSON')).items
  expect(partial.map(row => [row.index, row.state])).toEqual([[1, 'needs-file'], [2, 'queued']])
  await button(page, 'History').click()
  page.once('dialog', dialog => dialog.accept())
  await button(page, 'Clear history').click()
  await expect(page.getByText('No saved batches.')).toBeVisible()
  await button(second, 'Cancel').click()
  await expect(second.getByRole('alert')).toContainText('History could not be saved')
  expect((await snapshot(second)).records).toEqual([])
})

test('a pending restore cannot replace a newly imported batch', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await expect.poll(async () => (await snapshot(page)).records.length).toBe(1)
  await page.reload()
  await button(page, 'History').click()
  await page.evaluate(() => {
    const getAll = IDBIndex.prototype.getAll
    IDBIndex.prototype.getAll = function (...args) {
      const request = getAll.apply(this, args)
      document.body.dataset.restoring = 'yes'
      const hold = () => {
        if (document.body.dataset.restoring) this.count().onsuccess = hold
      }
      hold()
      return request
    }
  })
  await page.getByRole('button', { name: /Restore batch/ }).click()
  await expect(page.locator('body')).toHaveAttribute('data-restoring', 'yes')
  // Simulate a file selection completing while the history read is pending.
  await page.getByLabel('Add images').setInputFiles('evaluation/mixed.png')
  await page.evaluate(() => delete document.body.dataset.restoring)
  await expect(button(page, 'Close history')).toBeEnabled()
  await button(page, 'Close history').click()
  await expect(page.locator('[data-item-id]')).toContainText('mixed.png')
})

test('reject a truncated model before caching, then repair evicted files', async ({ page }) => {
  await page.route('**/ocr/rec-*.1', route => route.fulfill({ body: 'truncated' }), { times: 1 })
  await page.goto('/')
  await page.getByLabel('Add images').setInputFiles('evaluation/english.png')
  await button(page, 'Start extraction').click()
  await expect(page.getByRole('alert')).toContainText('integrity', { timeout: 15_000 })
  expect((await snapshot(page)).urls.filter(url => /\/ocr\/(det|rec)-/.test(url))).toEqual([])
  await expect(page.getByText('Offline ready', { exact: true })).toHaveCount(0)
  await button(page, 'Retry offline download').click()
  await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 15_000 })
  const removed = await page.evaluate(async () => {
    const deleted = []
    for (const key of await caches.keys()) {
      const cache = await caches.open(key)
      for (const req of await cache.keys()) {
        if (/\/ocr\/det-|worker-entry/.test(req.url) && await cache.delete(req)) deleted.push(req.url)
      }
    }
    return deleted
  })
  expect(removed).toHaveLength(2)
  await page.reload()
  await expect(button(page, 'Retry offline download')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Offline ready', { exact: true })).toHaveCount(0)
  await button(page, 'Retry offline download').click()
  await expect(page.getByText('Offline ready', { exact: true })).toBeVisible({ timeout: 15_000 })
  expect((await snapshot(page)).urls).toEqual(expect.arrayContaining(removed))
})
