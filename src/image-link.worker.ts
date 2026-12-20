/// <reference lib="webworker" />

export type ImageReply = { file: File } | { error: string }

const worker = self as unknown as DedicatedWorkerGlobalScope
const limit = 25 * 1024 ** 2
const invalid = { error: 'Enter an HTTPS image URL without a username or password.' }
const unsupported = { error: 'Choose a valid PNG, JPEG or WebP link, or copy and paste the image.' }
const oversized = { error: 'The image exceeds 25 MiB. Choose a smaller image.' }
const blocked = { error: 'Could not download this image. The host may block access. Copy and paste the image instead.' }

function matches(type: string, header: Uint8Array) {
  const bytes = String.fromCharCode(...header)
  if (type === 'image/png') return bytes.startsWith('\x89PNG\r\n\x1a\n')
  if (type === 'image/jpeg') return bytes.startsWith('\xff\xd8\xff')
  return bytes.startsWith('RIFF') && bytes.slice(8) === 'WEBP'
}

async function download(value: string): Promise<ImageReply> {
  if (!/^https:\/\//i.test(value) || !URL.canParse(value)) return invalid
  const url = new URL(value)
  if (url.username || url.password) return invalid
  const response = await fetch(url, {
    method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer',
  })
  if (!response.ok || !response.body) return blocked
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!type || !/^image\/(png|jpeg|webp)$/.test(type)) return unsupported
  if (Number(response.headers.get('content-length')) > limit) return oversized

  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      void reader.cancel()
      return oversized
    }
    chunks.push(value)
  }

  const extension = type === 'image/jpeg' ? 'jpg' : type.slice(6)
  const file = new File(chunks, `image-${crypto.randomUUID().slice(0, 8)}.${extension}`, { type })
  if (!matches(type, new Uint8Array(await file.slice(0, 12).arrayBuffer()))) return unsupported
  try {
    const bitmap = await createImageBitmap(file)
    bitmap.close()
    return { file }
  } catch {
    return unsupported
  }
}

worker.onmessage = async ({ data }: MessageEvent<string>) => {
  // Never forward fetch exceptions, which can include the original URL.
  worker.postMessage(await download(data).catch(() => blocked))
}
