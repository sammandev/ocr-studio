import type { Assets, Tier } from './types'
import lock from '../../models.lock.json'

type Pin = { bytes: number; sha256: string }
type Archive = Pin & { parts: (Pin & { file: string })[] }

export async function verify(data: Blob, pin: Pin, label: string) {
  if (data.size !== pin.bytes) throw new Error(`${label} integrity: unexpected length`)
  const hash = await crypto.subtle.digest('SHA-256', await data.arrayBuffer())
  const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  if (hex !== pin.sha256) throw new Error(`${label} integrity: SHA-256 mismatch`)
}

// Independent of the UI release: a shell update can reuse this exact model,
// but cannot see parts from any other pair of archives.
export const modelPrefix = 'ocr-studio-model-'
const { detector, recognizer } = lock.small
export const modelCache = modelPrefix + [
  detector.sha256, recognizer.sha256, recognizer.dictionary.sha256, recognizer.dictionary.offset,
].join('-')

export async function loadAssets(
  tier: Tier,
  progress: (loaded: number, total: number) => void,
): Promise<Assets> {
  if (tier !== 'small') throw new Error(`Unsupported model tier: ${tier}`)
  const model = lock[tier]
  const total = model.detector.bytes + model.recognizer.bytes
  let loaded = 0
  progress(loaded, total)
  let cache: Cache | undefined
  if (import.meta.env.PROD) {
    try { cache = await caches.open(modelCache) } catch { /* storage disabled */ }
  }
  const downloads = new Map<string, Blob>()
  async function read(part: Pin & { file: string }) {
    const url = `/ocr/${part.file}`
    if (cache) {
      try {
        const hit = await cache.match(url)
        if (hit) {
          const data = await hit.blob()
          await verify(data, part, part.file)
          return data
        }
      } catch {
        await cache.delete(url).catch(() => false)
      }
    }
    const response = await fetch(url, { mode: 'same-origin', redirect: 'error', cache: 'no-store' })
    if (!response.ok) throw new Error(`Cannot load ${part.file} (${response.status})`)
    const data = await response.blob()
    await verify(data, part, part.file)
    downloads.set(url, data)
    return data
  }
  async function reconstruct(archive: Archive) {
    const parts: Blob[] = []
    for (const part of archive.parts) {
      const data = await read(part)
      parts.push(data)
      loaded += data.size
      progress(loaded, total)
    }
    const result = new Blob(parts, { type: 'application/x-tar' })
    await verify(result, archive, 'Model archive')
    return result
  }
  const detector = await reconstruct(model.detector)
  const recognizer = await reconstruct(model.recognizer)
  const dict = model.recognizer.dictionary
  await verify(recognizer.slice(dict.offset, dict.offset + dict.bytes), dict, 'Dictionary')
  // Never commit even one new part until both archives and the dictionary pass.
  if (cache) {
    for (const [url, data] of downloads) {
      try { await cache.put(url, new Response(data)) } catch { break } // OCR still works in memory
    }
  }
  return Object.freeze({ tier, version: model.version, detector, recognizer })
}
