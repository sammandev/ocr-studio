import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createQueue } from '../src/batch/queue'
import { EngineError, type Item } from '../src/batch/types'
import { openLocal } from '../src/ocr/engine'
import type { Assets, Device } from '../src/ocr/types'
import lock from '../models.lock.json'

const create = vi.hoisted(() => vi.fn())
vi.mock('@paddleocr/paddleocr-js', () => ({ PaddleOCR: { create } }))

const assets: Assets = {
  tier: 'small', version: lock.small.version, detector: new Blob(['det']), recognizer: new Blob(['rec']),
}
const one = new File(['data'], 'one')
const two = new File(['data'], 'two')
const devices: Device[] = []
const notify = vi.fn()
const flush = () => new Promise<void>(resolve => setImmediate(resolve))

function provider(device: Device) {
  const runtime = { detProvider: device, recProvider: device }
  return {
    getInitializationSummary: () => runtime,
    predict: vi.fn(async (_file: File) => [{
      image: { width: 8, height: 8 }, runtime,
      items: [{ text: 'hello', score: 1, poly: [[0,0],[7,0],[7,7],[0,7]] }],
    }]),
    dispose: vi.fn(async () => {}),
  }
}

let gpu: ReturnType<typeof provider>
let cpu: ReturnType<typeof provider>
beforeEach(() => {
  vi.stubGlobal('location', { origin: 'http://localhost' })
  vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ info: { vendor: 'nvidia' } }) } })
  devices.length = 0
  notify.mockReset()
  gpu = provider('webgpu')
  cpu = provider('wasm')
  create.mockReset().mockImplementation(async ({ ortOptions, worker }) => {
    if (!worker || ortOptions.wasmPaths !== 'http://localhost/ocr/') throw new Error('not local')
    devices.push(ortOptions.backend)
    return ortOptions.backend === 'webgpu' ? gpu : cpu
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('GPU initialization failure uses the same verified model on CPU', async () => {
  create.mockImplementationOnce(async ({ ortOptions }) => {
    devices.push(ortOptions.backend)
    throw new Error('WebGPU is unavailable')
  })
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(devices).toEqual(['webgpu','wasm'])
  for (const [options] of create.mock.calls) {
    expect(options.textDetectionModelName).toBe(lock.small.detector.name)
    expect(options.textRecognitionModelName).toBe(lock.small.recognizer.name)
  }
  expect(notify).toHaveBeenCalledOnce()
})

test('device lost once, WASM succeeds once', async () => {
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce('one' as ReturnType<typeof crypto.randomUUID>)
  gpu.predict.mockRejectedValueOnce(new Error('GPU device lost'))
  const local = await openLocal(assets, notify)
  const completedIds: string[] = []
  const queue = createQueue(local, item => {
    if (item.state === 'done') completedIds.push(item.id)
  })
  queue.add([one])
  queue.start()
  await flush()
  expect(devices).toEqual(['webgpu','wasm'])
  expect(completedIds).toEqual(['one'])
  expect(gpu.dispose).toHaveBeenCalledOnce()
  expect(gpu.dispose.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[1])
  expect(cpu.predict).toHaveBeenCalledOnce()
  expect(cpu.predict.mock.calls[0][0]).toBe(one)
  expect(notify).toHaveBeenCalledOnce()
  expect((await local.recognize(two)).device).toBe('wasm')
  expect(gpu.predict).toHaveBeenCalledOnce()
  expect(create).toHaveBeenCalledTimes(2)
})

test('a corrupt file is not a provider failure; the next file still uses WebGPU', async () => {
  gpu.predict.mockRejectedValueOnce(new DOMException('cannot decode', 'InvalidStateError'))
  const local = await openLocal(assets, notify)
  await expect(local.recognize(one)).rejects.not.toBeInstanceOf(EngineError)
  expect((await local.recognize(two)).device).toBe('webgpu')
  expect(devices).toEqual(['webgpu'])
  expect(notify).not.toHaveBeenCalled()
})

test.each([
  undefined, { requestAdapter: async () => null }, { requestAdapter: async () => { throw new Error('blocked') } },
  { requestAdapter: async () => ({ isFallbackAdapter: true }) },
  { requestAdapter: async () => ({ info: { isFallbackAdapter: true } }) },
  { requestAdapter: async () => ({ info: { architecture: 'swiftshader' } }) },
])('missing, denied or software GPU starts directly on CPU (%#)', async gpu => {
  vi.stubGlobal('navigator', { gpu })
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(devices).toEqual(['wasm'])
})

test('a mismatched initialization report is disposed before GPU use', async () => {
  gpu.getInitializationSummary = () => ({ detProvider: 'webgpu', recProvider: 'wasm' })
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(gpu.dispose).toHaveBeenCalledOnce()
  expect(gpu.predict).not.toHaveBeenCalled()
})

test('both sessions fail: settle the item, pause, then rebuild only on a local retry', async () => {
  gpu.predict.mockRejectedValueOnce(new Error('device lost'))
  cpu.predict.mockRejectedValueOnce(new Error('worker failed'))
  const local = await openLocal(assets, notify)
  const latest = new Map<string, Item>()
  const queue = createQueue(local, item => latest.set(item.name, item))
  queue.add([one, two])
  queue.start()
  await flush()
  expect([...latest.values()].map(item => item.state)).toEqual(['failed', 'queued'])
  expect(latest.get('one')!.error).toMatch(/retry/i)
  expect(cpu.dispose).toHaveBeenCalledOnce()
  expect(devices).toEqual(['webgpu','wasm'])
  cpu = provider('wasm')
  queue.retry(latest.get('one')!.id)
  queue.start()
  await flush()
  expect(devices).toEqual(['webgpu','wasm','wasm'])
  expect([...latest.values()].map(item => item.state)).toEqual(['done', 'done'])
  expect(latest.get('one')!.attempt).toBe(2)
})

test('both initializations fail without repeated attempts', async () => {
  create.mockRejectedValue(new Error('worker unavailable'))
  await expect(openLocal(assets, notify)).rejects.toBeInstanceOf(EngineError)
  expect(create).toHaveBeenCalledTimes(2)
})

test('failed CPU initialization after device loss rejects the active call; retry stays local', async () => {
  gpu.predict.mockRejectedValueOnce(new Error('device lost'))
  const local = await openLocal(assets, notify)
  create.mockRejectedValueOnce(new Error('CPU unavailable'))
  await expect(local.recognize(one)).rejects.toBeInstanceOf(EngineError)
  expect(create).toHaveBeenCalledTimes(2)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(create).toHaveBeenCalledTimes(3)
  expect(gpu.predict).toHaveBeenCalledOnce()
  expect(cpu.predict).toHaveBeenCalledOnce()
})

test('a worker API error named like a decode error is not a corrupt file', async () => {
  const error = Object.assign(new Error('worker no longer active'), { name: 'InvalidStateError' })
  gpu.predict.mockRejectedValueOnce(error)
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(devices).toEqual(['webgpu','wasm'])
})

test('a missing runtime report cannot be published as a GPU success', async () => {
  gpu.predict.mockResolvedValueOnce([])
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(devices).toEqual(['webgpu','wasm'])
})

test.each([
  ['missing image', { items: [] }],
  ['missing items', { image: { width: 8, height: 8 } }],
  ['zero width', { image: { width: 0, height: 8 }, items: [] }],
  ['non-finite height', { image: { width: 8, height: NaN }, items: [] }],
] as const)('valid GPU runtime but %s triggers local CPU fallback', async (_, metadata) => {
  create.mockResolvedValueOnce({
    ...gpu,
    predict: async () => [{ runtime: gpu.getInitializationSummary(), ...metadata }],
  })
  const local = await openLocal(assets, notify)
  expect((await local.recognize(one)).device).toBe('wasm')
  expect(gpu.dispose).toHaveBeenCalledOnce()
  expect(cpu.predict).toHaveBeenCalledWith(one)
})

test('worker that stops answering predict and dispose cannot hold the queue forever', async () => {
  vi.useFakeTimers()
  gpu.predict.mockImplementationOnce(() => new Promise(() => {}))
  gpu.dispose.mockImplementationOnce(() => new Promise(() => {}))
  const local = await openLocal(assets, notify)
  const result = local.recognize(one)
  await vi.advanceTimersByTimeAsync(180_000)
  expect((await result).device).toBe('wasm')
  expect(gpu.dispose).toHaveBeenCalledOnce()
  expect(cpu.predict).toHaveBeenCalledOnce()
})
