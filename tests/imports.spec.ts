import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type Request, type Route } from '@playwright/test'
import { download } from './download'

const link = 'https://images.test/private-name.png?token=private-query'
const cors = { 'Access-Control-Allow-Origin': '*' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const image = { path: 'evaluation/english.png', contentType: 'image/png', headers: cors }

async function intercept(page: Page, respond: (route: Route) => Promise<void>) {
  const requests: Request[] = []
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1:4173\/)/, route => {
    requests.push(route.request())
    return respond(route)
  })
  await page.goto('/')
  await expect(button(page, 'From URL')).toBeVisible()
  await button(page, 'From URL').click()
  return requests
}

async function paste(page: Page, target: string, file = true) {
  const bytes = file ? [...await readFile('evaluation/english.png')] : []
  return page.locator(target).evaluate((element, bytes) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'ordinary text')
    if (bytes.length) clipboardData.items.add(new File([new Uint8Array(bytes)], 'clip.png', { type: 'image/png' }))
    return element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, bytes)
}

test('tab and offline header use the same cached mark', async ({ page, context }) => {
  await page.goto('/')
  const icon = await page.locator('link[rel="icon"]').getAttribute('href')
  expect(icon).toBe('/ocr-studio.svg')
  const mark = page.locator('header img')
  await expect(mark).toHaveAttribute('src', icon!)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  expect(await page.evaluate(async () => !!await caches.match('/ocr-studio.svg'))).toBe(true)
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache')
  await context.setOffline(true)
  await page.reload()
  await expect(mark).toHaveAttribute('src', icon!)
  await expect.poll(() => mark.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
})

test('paste adds images on both screens but leaves dialogs, busy work and the editor alone', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(/Ctrl \+ V/)).toBeVisible()
  expect(await paste(page, 'body', false)).toBe(true)
  await button(page, 'Help').click()
  expect(await paste(page, 'dialog[open]')).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-item-id]')).toHaveCount(0)
  expect(await paste(page, 'body')).toBe(false)
  await expect(page.locator('[data-item-id]')).toContainText('clip.png')
  await button(page, 'Start extraction').click()
  await expect(button(page, 'From URL')).toBeDisabled()
  expect(await paste(page, 'body')).toBe(true)
  const editor = page.getByLabel('Editable text')
  await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
  expect(await paste(page, 'textarea')).toBe(true)
  expect(await paste(page, 'textarea', false)).toBe(true)
  expect(await page.locator('[data-item-id]').count()).toBe(1)
  expect(await paste(page, 'body')).toBe(false)
  await expect(page.locator('[data-item-id]')).toHaveCount(2)
})

test('reject invalid, non-HTTPS and credentialed links without contacting any host', async ({ page }) => {
  const requests = await intercept(page, route => route.abort())
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel('Image URL')
  expect(await paste(page, 'dialog[open] input')).toBe(true)
  for (const value of ['not a URL', 'http://images.test/x', 'https://user:pass@images.test/x']) {
    await input.fill(value)
    await button(page, 'Add image').click()
    await expect(dialog.getByRole('alert')).toContainText(/HTTPS/)
    await expect(dialog.getByRole('alert')).not.toContainText(value)
  }
  expect(requests).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await button(page, 'From URL').click()
  await expect(input).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('[data-item-id]')).toHaveCount(0)
})

test('only submit downloads an image, without cookies, referrer or link metadata', async ({ page, context, baseURL }) => {
  const workers: string[] = []
  page.on('worker', worker => workers.push(worker.url()))
  await context.addCookies([{ name: 'test', value: 'present', url: link, secure: true, sameSite: 'None' }])
  const requests = await intercept(page, route => route.fulfill(image))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(/Add image.*host/)
  await expect(dialog).toContainText(/cookies/i)
  await dialog.getByLabel('Image URL').fill(link)
  expect(requests).toHaveLength(0)
  expect(workers).toHaveLength(0)
  await button(page, 'Add image').click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-item-id]')).toHaveCount(1)
  expect(requests).toHaveLength(1)
  const [request] = requests
  expect(request.url()).toBe(link)
  expect(request.method()).toBe('GET')
  expect(request.postData()).toBeNull()
  expect(request.headers().cookie).toBeUndefined()
  expect(request.headers().referer).toBeUndefined()
  expect((await request.allHeaders()).cookie).toBeUndefined()
  expect(workers).toHaveLength(1)
  expect(workers[0].startsWith(`${baseURL}/assets/image-link.worker-`)).toBe(true)
  await expect.poll(() => page.workers()).toHaveLength(0)
  await button(page, 'From URL').click()
  await dialog.getByLabel('Image URL').fill(link)
  await button(page, 'Add image').click()
  await expect(page.locator('[data-item-id]')).toHaveCount(2)
  const json = await download(page, 'JSON')
  expect(json).not.toMatch(/images\.test|private-name|private-query/)
  const names = JSON.parse(json).items.map((row: { name: string }) => row.name)
  expect(names[0]).toMatch(/\.png$/)
  expect(names[1]).not.toBe(names[0])
  const history = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const open = indexedDB.open('ocr-studio')
      open.onsuccess = () => resolve(open.result)
    })
    const rows = await new Promise<unknown[]>(resolve => {
      const read = db.transaction('items').objectStore('items').getAll()
      read.onsuccess = () => resolve(read.result)
    })
    db.close()
    const urls = []
    for (const key of await caches.keys()) {
      for (const req of await (await caches.open(key)).keys()) urls.push(req.url)
    }
    return { rows, urls }
  })
  expect(history.rows).toHaveLength(2)
  expect(JSON.stringify(history)).not.toMatch(/images\.test|private-name|private-query/)
})

test('JPEG and WebP responses are named by verified type, not URL extension', async ({ page }) => {
  const webp = await page.evaluate(() => document.createElement('canvas').toDataURL('image/webp').split(',')[1])
  await intercept(page, route => route.request().url() === link
    ? route.fulfill({ path: 'evaluation/rotated.jpg', contentType: 'image/jpeg', headers: cors })
    : route.fulfill({ body: Buffer.from(webp, 'base64'), contentType: 'image/webp', headers: cors }))
  await page.getByLabel('Image URL').fill(link)
  await button(page, 'Add image').click()
  await expect(page.locator('[data-item-id]')).toContainText('.jpg')
  await button(page, 'From URL').click()
  await page.getByLabel('Image URL').fill(link + '2')
  await button(page, 'Add image').click()
  await expect(page.locator('[data-item-id]').last()).toContainText('.webp')
})

test('blocked, redirected, mislabeled and corrupt images keep errors in the dialog and allow retry', async ({ page }) => {
  const responses = [
    { ...image, headers: { 'Access-Control-Allow-Origin': 'https://elsewhere.test' } },
    { status: 302, headers: { ...cors, Location: 'https://elsewhere.test/' } },
    { ...image, contentType: 'text/html' },
    { ...image, contentType: 'image/jpeg' },
    { body: Buffer.from('89504e470d0a1a0a', 'hex'), contentType: 'image/png', headers: cors },
  ]
  const requests = await intercept(page, route => route.fulfill(responses.shift() ?? image))
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Image URL').fill(link)
  for (let i = 1; i <= 5; i++) {
    await button(page, 'Add image').click()
    const alert = dialog.getByRole('alert')
    await expect(alert).toContainText(/paste/i)
    await expect(alert).not.toContainText(/images\.test|private-name|private-query/)
    expect(requests).toHaveLength(i)
    await expect(page.locator('[data-item-id]')).toHaveCount(0)
  }
  await button(page, 'Add image').click()
  await expect(page.locator('[data-item-id]')).toHaveCount(1)
})

test('cancel terminates the pending download and discards a late response', async ({ page }) => {
  let finish!: () => void
  const held = new Promise<void>(resolve => { finish = resolve })
  const requests = await intercept(page, async route => {
    await held
    await route.fulfill(image)
  })
  await page.getByLabel('Image URL').fill(link)
  await button(page, 'Add image').click()
  await expect.poll(() => requests.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => page.workers()).toHaveLength(0)
  finish()
  await button(page, 'From URL').click()
  await expect(page.getByLabel('Image URL')).toHaveValue('')
  await expect(page.locator('[data-item-id]')).toHaveCount(0)
})

test('limit applies to streamed bytes even with an understated Content-Length', async ({ page }) => {
  const body = Buffer.alloc(25 * 1024 ** 2 + 1)
  await intercept(page, route => route.fulfill({
    body, contentType: 'image/png', headers: { ...cors, 'Content-Length': '1024' },
  }))
  await page.getByLabel('Image URL').fill(link)
  await button(page, 'Add image').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('25 MiB', { timeout: 15_000 })
  await expect(page.locator('[data-item-id]')).toHaveCount(0)
})

test('30 second deadline terminates a stalled download', async ({ page }) => {
  await page.clock.install()
  const requests = await intercept(page, async () => {})
  await page.getByLabel('Image URL').fill(link)
  await button(page, 'Add image').click()
  await expect.poll(() => requests.length).toBe(1)
  await page.clock.fastForward(30_000)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/timed out/i)
  await expect.poll(() => page.workers()).toHaveLength(0)
  await expect(page.locator('[data-item-id]')).toHaveCount(0)
})
