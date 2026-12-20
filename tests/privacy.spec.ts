import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import lock from '../models.lock.json' with { type: 'json' }
import { download } from './download'

test('no content sent', async ({ page, context, baseURL }) => {
  const manifest: Record<string, { file: string; css?: string[]; assets?: string[] }> =
    JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'))
  const worker = manifest[`node_modules/@paddleocr/paddleocr-js/dist/${lock.sdk.worker.file}`].file
  const paths = [
    '', 'sw.js', 'ocr-studio.svg',
    ...Object.values(manifest).flatMap(({ file, css = [], assets = [] }) => [file, ...css, ...assets]),
    ...[...lock.ort.files, ...lock.small.detector.parts, ...lock.small.recognizer.parts]
      .map(part => `ocr/${part.file}`),
  ]
  const allowed = new Set(paths.map(path => `${baseURL}/${path}`))
  const filenameMarker = randomUUID()
  const name = `${filenameMarker}.png`
  const edit = `private-${randomUUID()}`
  const markers = [filenameMarker, edit, 'Hello world', 'Hello%20world']
  const unexpectedRequests: string[] = []
  const workers: string[] = []
  const observed = new Set<string>()
  context.on('request', request => {
    const url = request.url()
    observed.add(url)
    const metadata = url + JSON.stringify(request.headers())
    if (!allowed.has(url) || request.method() !== 'GET' || request.postDataBuffer() !== null ||
        markers.some(marker => metadata.includes(marker))) {
      unexpectedRequests.push(`${request.method()} ${url}`)
    }
  })
  await context.route('**/*', route => {
    const request = route.request()
    return allowed.has(request.url()) && request.method() === 'GET' && request.postDataBuffer() === null
      ? route.continue() : route.abort()
  })
  context.on('serviceworker', sw => {
    if (sw.url() !== `${baseURL}/sw.js`) unexpectedRequests.push(sw.url())
  })
  page.on('worker', w => workers.push(w.url()))
  page.on('websocket', ws => unexpectedRequests.push(ws.url()))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      document.documentElement.dataset.blocked = event.violatedDirective
    })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByLabel('Add images').setInputFiles({
    name, mimeType: 'image/png', buffer: await readFile('evaluation/english.png'),
  })
  await button('Start extraction').click()
  const editor = page.getByLabel('Editable text')
  await expect(editor).toHaveValue('Hello world', { timeout: 90_000 })
  await button('Retry').click()
  await expect(editor).toHaveValue('Hello world', { timeout: 20_000 })
  await editor.fill(edit)
  expect(await download(page, 'TXT')).toContain(edit)
  const { items } = JSON.parse(await download(page, 'JSON'))
  expect(items).toMatchObject([{ name, edit, attempt: 2, state: 'done' }])
  await expect(page.getByText(items[0].result.device === 'webgpu' ? 'WebGPU' : 'CPU (WASM)', { exact: true })).toBeVisible()
  const remoteControls = await page.locator('button,a,input,select,[role="button"]').evaluateAll(nodes =>
    nodes.map(node => `${node.textContent} ${node.getAttribute('aria-label')}`)
      .filter(label => /upload|cloud|remote|server|sign in|log in|telemetry|analytics/i.test(label)))
  expect(await page.locator('html').getAttribute('data-blocked')).toBeNull()
  // The service worker also prefetches ORT. Confirm the inference worker
  // itself loaded it, rather than counting shell installation as coverage.
  const workerResources = (await Promise.all(page.workers().map(w => w.evaluate(() =>
    performance.getEntriesByType('resource').map(entry => entry.name),
  )))).flat()
  for (const url of workerResources) {
    if (!allowed.has(url)) unexpectedRequests.push(url)
  }
  for (const { file } of lock.ort.files) expect(workerResources).toContain(`${baseURL}/ocr/${file}`)
  await page.close()
  expect(workers.length).toBeGreaterThan(0)
  expect([...new Set(workers)]).toEqual([`${baseURL}/${worker}`])
  expect(observed.has(`${baseURL}/${worker}`)).toBe(true)
  expect(observed.has(`${baseURL}/ocr/${lock.ort.files[1].file}`)).toBe(true)
  expect(unexpectedRequests).toEqual([])
  expect(remoteControls).toHaveLength(0)
})
