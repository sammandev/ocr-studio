import lock from '../../models.lock.json'
import { EngineError } from '../batch/types'
import { defaultLayout, order } from './order'
import type { Assets, Device, Engine, Line } from './types'

// Keep a handle to the pinned SDK worker. Its dispose() normally terminates
// the worker, but itself waits for a reply (which a dead worker can't send).
const workerUrls = import.meta.glob<string>(
  '../../node_modules/@paddleocr/paddleocr-js/dist/assets/worker-entry-*.js',
  { query: '?url', import: 'default', eager: true },
)
const workerUrl = workerUrls[`../../node_modules/@paddleocr/paddleocr-js/dist/${lock.sdk.worker.file}`]

async function bounded<T>(operation: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new EngineError('Local OCR timed out')), ms)
    })])
  } finally {
    clearTimeout(timer)
  }
}

export async function openEngine(assets: Assets, device: Device): Promise<Engine> {
  if (assets.tier !== 'small' || assets.version !== lock.small.version) {
    throw new Error('Unrecognized model revision')
  }
  const { PaddleOCR } = await bounded(import('@paddleocr/paddleocr-js'), 60_000)
  const detector = URL.createObjectURL(assets.detector)
  const recognizer = URL.createObjectURL(assets.recognizer)
  let worker: Worker | undefined
  try {
    const sdk = await bounded(PaddleOCR.create({
      worker: { createWorker() {
        worker = new Worker(workerUrl, { type: 'module' })
        return worker
      } },
      textDetectionModelName: lock.small.detector.name,
      textDetectionModelAsset: { url: detector },
      textRecognitionModelName: lock.small.recognizer.name,
      textRecognitionModelAsset: { url: recognizer },
      ortOptions: { backend: device, numThreads: 1, wasmPaths: new URL('/ocr/', location.origin).href },
    }), 60_000)
    async function dispose() {
      try { await bounded(sdk.dispose(), 1_000) }
      catch { worker?.terminate() }
    }
    const init = sdk.getInitializationSummary()
    if (init?.detProvider !== device || init.recProvider !== device) {
      await dispose()
      throw new EngineError('Unexpected OCR execution provider')
    }
    return {
      async recognize(file) {
        const predictions = await bounded(sdk.predict(file), 120_000)
          .catch(error => {
            // File -> EXIF-oriented ImageBitmap runs on the main thread.
            // The SDK deserializes worker failures as Error, not DOMException.
            if (error instanceof DOMException &&
                ['InvalidStateError', 'EncodingError', 'NotReadableError'].includes(error.name)) {
              throw new Error('Could not decode this image.')
            }
            throw new EngineError('Local OCR worker failed', { cause: error })
          })
        const prediction = predictions?.[0]
        const runtime = prediction?.runtime
        if (runtime?.detProvider !== device || runtime.recProvider !== device) {
          throw new EngineError('Unexpected OCR execution provider')
        }
        const { image, items } = prediction
        if (!image || !Number.isSafeInteger(image.width) || image.width <= 0 ||
            !Number.isSafeInteger(image.height) || image.height <= 0 || !Array.isArray(items)) {
          throw new EngineError('Invalid OCR prediction metadata')
        }
        const { width, height } = image
        const lines = items.map(({ poly, text, score }, index): Line => {
          if (poly.length !== 4) throw new Error('Expected a quadrilateral')
          const quad = poly.flat().map((value, i) =>
            Math.max(0, Math.min(value, (i % 2 ? height : width) - 1)),
          ) as Line['quad']
          return { id: String(index), text, score: Number.isFinite(score) ? score : null, quad }
        })
        return { model: assets.version, device, width, height, lines: order(lines, defaultLayout(lines)) }
      },
      dispose,
    }
  } catch (error) {
    worker?.terminate()
    throw error
  } finally {
    // create() resolves only after both model sessions have been initialized.
    URL.revokeObjectURL(detector)
    URL.revokeObjectURL(recognizer)
  }
}

async function hasHardwareGPU() {
  try {
    const gpu = globalThis.navigator?.gpu
    if (!gpu?.requestAdapter) return false
    const adapter = await bounded(gpu.requestAdapter(), 5_000)
    if (!adapter || ('isFallbackAdapter' in adapter && adapter.isFallbackAdapter)) return false
    const info = adapter.info
    return !info?.isFallbackAdapter && !/swiftshader|llvmpipe|software|basic render|warp\b/i.test(
      `${info?.vendor} ${info?.architecture} ${info?.description}`,
    )
  } catch {
    return false
  }
}

/** The queue serializes calls. Downgrade once per session, never per image. */
export async function openLocal(assets: Assets, notify: (message: string) => void): Promise<Engine> {
  let device: Device = await hasHardwareGPU() ? 'webgpu' : 'wasm'
  let session: Engine | undefined
  let closed = false

  async function reset() {
    const old = session
    session = undefined
    await old?.dispose()
  }

  async function openCPU() {
    if (closed) throw new EngineError('Local OCR closed')
    if (device === 'webgpu') {
      device = 'wasm'
      notify('WebGPU unavailable. Local CPU selected.')
    }
    try {
      session = await openEngine(assets, 'wasm')
    } catch (cause) {
      throw new EngineError('Local CPU could not start. Retry on this device.', { cause })
    }
    if (closed) {
      await reset()
      throw new EngineError('Local OCR closed')
    }
    return session
  }

  if (device === 'webgpu') {
    try { session = await openEngine(assets, device) }
    catch { await openCPU() }
  } else await openCPU()

  return {
    async recognize(file) {
      if (session && device === 'webgpu') {
        try { return await session.recognize(file) }
        catch (error) {
          if (!(error instanceof EngineError)) throw error
          await reset()
        }
      }
      // A failed CPU is reopened only on the next explicit queue start.
      const cpu = session ?? await openCPU()
      try { return await cpu.recognize(file) }
      catch (error) {
        if (!(error instanceof EngineError)) throw error
        await reset()
        throw new EngineError('Local CPU extraction failed. Retry on this device.', { cause: error })
      }
    },
    async dispose() {
      closed = true
      await reset()
    },
  }
}
