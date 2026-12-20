/// <reference lib="webworker" />
import { loadAssets, modelCache, modelPrefix, verify } from './ocr/assets'
import lock from '../models.lock.json'

declare const __SHELL__: Record<string, { bytes: number; sha256: string }>
declare const __RELEASE__: string
const sw = self as unknown as ServiceWorkerGlobalScope
const shell = __SHELL__
const prefix = 'ocr-studio-shell-'
const release = prefix + __RELEASE__
const parts = [...lock.small.detector.parts, ...lock.small.recognizer.parts]

async function asset(cache: Cache | undefined, path: string, repair: boolean) {
  const hit = await cache?.match(path).catch(() => undefined)
  if (hit) {
    try {
      await verify(await hit.clone().blob(), shell[path], path)
      return hit
    } catch {
      await cache?.delete(path).catch(() => false)
    }
  }
  if (!repair) throw new Error('Incomplete cache')
  const response = await fetch(path, { mode: 'same-origin', redirect: 'error', cache: 'no-store' })
  if (!response.ok) throw new Error(`Cannot load ${path}`)
  await verify(await response.clone().blob(), shell[path], path)
  // A quota failure must not prevent the online response reaching the app.
  await cache?.put(path, response.clone()).catch(() => {})
  return response
}

async function checkShell(repair: boolean) {
  const cache = await caches.open(release)
  for (const path of Object.keys(shell)) await asset(cache, path, repair)
  const saved = new Set((await cache.keys()).map(req => new URL(req.url).pathname))
  if (Object.keys(shell).some(path => !saved.has(path))) throw new Error('Shell was not saved')
}

async function checkModels() {
  if (!await caches.has(modelCache)) return 'cold'
  const cache = await caches.open(modelCache)
  for (const part of parts) {
    const hit = await cache.match(`/ocr/${part.file}`)
    if (!hit) return 'incomplete'
    await verify(await hit.blob(), part, part.file)
  }
  return 'ready'
}

sw.addEventListener('install', event => {
  event.waitUntil((async () => {
    await checkShell(true)
    // Don't displace a warm installation with a cold or interrupted update.
    if (sw.registration.active && (await caches.keys()).some(key => key.startsWith(modelPrefix))) {
      if (await checkModels().catch(() => 'incomplete') !== 'ready') {
        await loadAssets('small', () => {})
        if (await checkModels() !== 'ready') throw new Error('Incomplete model update')
      }
    }
  })())
})

// No skipWaiting: let existing tabs finish on their own version.
sw.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await sw.clients.claim()
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== release) await caches.delete(key)
      if (key.startsWith(modelPrefix) && key !== modelCache) await caches.delete(key)
    }
  })())
})

sw.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  const path = url.pathname === '/index.html' ? '/' : url.pathname
  if (request.method !== 'GET' || url.origin !== sw.location.origin || url.search || !Object.hasOwn(shell, path)) return
  event.respondWith(caches.open(release).catch(() => undefined).then(cache => asset(cache, path, true)))
})

sw.addEventListener('message', event => {
  const port = event.ports[0]
  if (!port) return
  if (!Object.hasOwn(shell, event.data?.entry)) return port.postMessage('incomplete')
  event.waitUntil((async () => {
    try {
      await checkShell(event.data.repair === true)
      port.postMessage(await checkModels())
    } catch {
      port.postMessage('incomplete')
    }
  })())
})
