import { expect, test } from 'vitest'
import { createQueue } from '../src/batch/queue'
import { EngineError, type Item } from '../src/batch/types'
import type { Engine, Result } from '../src/ocr/types'

const image = (name = 'page.png') => new File([], name)
const flush = () => new Promise<void>(resolve => setImmediate(resolve))

function result(text?: string): Result {
  return {
    model: 'test', device: 'wasm', width: 10, height: 10,
    lines: text ? [{ id: '0', text, score: null, quad: [0,0, 1,0, 1,1, 0,1] }] : [],
  }
}

function fixture() {
  const snapshots: Item[] = []
  const items = new Map<string, Item>()
  const calls: { file: File; resolve(value: Result): void; reject(error: Error): void }[] = []
  let active = 0
  let maxActive = 0
  const engine: Engine = {
    recognize(file) {
      maxActive = Math.max(maxActive, ++active)
      return new Promise<Result>((resolve, reject) => {
        calls.push({
          file,
          resolve(value) { active--; resolve(value) },
          reject(error) { active--; reject(error) },
        })
      })
    },
    async dispose() {},
  }
  const queue = createQueue(engine, item => {
    snapshots.push(item)
    items.set(item.id, item)
  })
  return {
    queue, items, snapshots, calls,
    states: () => [...items.values()].map(item => item.state),
    get maxActive() { return maxActive },
  }
}

test('pause drains only active item; resume continues beyond corrupt file', async () => {
  const run = fixture()
  const { queue, states, calls, snapshots } = run
  const files = [image(), image('bad.jpg'), image('blank.webp'), image()]
  queue.add(files)
  expect(calls).toHaveLength(0)
  queue.start()
  queue.start()
  queue.pause()
  calls[0].resolve(result('first'))
  await flush()
  const startedWhilePaused = calls.slice()
  expect(states()).toEqual(['done', 'queued', 'queued', 'queued'])
  queue.start()
  calls[1].reject(new Error('corrupt'))
  await flush()
  calls[2].resolve(result())
  await flush()
  calls[3].resolve(result('last'))
  await flush()
  const { maxActive } = run
  const finalStates = states()
  expect(startedWhilePaused).toHaveLength(1); expect(maxActive).toBe(1);
  expect(finalStates).toEqual(['done','failed','empty','done']);
  expect(snapshots.find(item => item.state === 'failed')?.error).toBe('corrupt')
  expect(snapshots.find(item => item.state === 'empty')?.result).toEqual(result())
  calls.forEach((call, i) => expect(call.file).toBe(files[i]))
})

test('cancel then retry ignores late completion', async () => {
  const run = fixture()
  const { queue, calls, items, states, snapshots } = run
  const file = image()
  queue.add([image(), file, image()])
  queue.start()
  calls[0].resolve(result('keep'))
  await flush()
  const [first, target] = [...items.values()]
  queue.cancel()
  expect(states()).toEqual(['done', 'cancelled', 'cancelled'])
  const offset = snapshots.length
  queue.retry(target.id)
  queue.start()
  expect(states()).toEqual(['done', 'queued', 'cancelled'])
  expect(calls).toHaveLength(2)
  calls[1].resolve(result('old'))
  await flush()
  expect(calls[2].file).toBe(file)
  calls[2].resolve(result('new'))
  await flush()
  const publishedTextsAfterCancel = snapshots.slice(offset).map(item => item.result?.lines[0]?.text)
  const latest = items.get(target.id)!
  expect(publishedTextsAfterCancel).not.toContain('old');
  expect(latest.result?.lines[0].text).toBe('new'); expect(latest.attempt).toBe(2);
  expect(latest.index).toBe(target.index)
  expect(target.state).toBe('running')
  expect(items.get(first.id)).toBe(first)
  expect(states()).toEqual(['done', 'done', 'cancelled'])
  expect(run.maxActive).toBe(1)
})

test('cancel invalidates an already settled callback before a new import', async () => {
  const { queue, calls, snapshots, states } = fixture()
  queue.add([image()])
  queue.start()
  // The worker is idle, but the rejection handler has not run yet.
  calls[0].reject(new EngineError('obsolete worker'))
  queue.cancel()
  queue.add([image()])
  queue.start()
  await flush()
  expect(states()).toEqual(['cancelled', 'running'])
  calls[1].resolve(result('fresh'))
  await flush()
  expect(states()).toEqual(['cancelled', 'done'])
  expect(snapshots.some(item => item.error)).toBe(false)
  expect(snapshots.at(-1)?.index).toBe(1)
})

test('engine failure pauses the batch; retry only enqueues the selected item', async () => {
  const { queue, calls, items, states } = fixture()
  queue.add([image(), image()])
  queue.start()
  calls[0].reject(new EngineError('worker stopped'))
  await flush()
  expect(states()).toEqual(['failed', 'queued'])
  const [failed] = [...items.values()]
  expect(failed.error).toBe('worker stopped')
  const replacement = image('replacement.png')
  queue.retry(failed.id, replacement)
  queue.retry(failed.id)
  await flush()
  expect(calls).toHaveLength(1)
  expect(states()).toEqual(['queued', 'queued'])
  expect(items.get(failed.id)?.error).toBeUndefined()
  queue.start()
  calls[1].resolve(result('second'))
  await flush()
  expect(calls[2].file).toBe(replacement)
  calls[2].resolve(result('recovered'))
  await flush()
  expect(states()).toEqual(['done', 'done'])
  expect(calls).toHaveLength(3)
})

test('restore keeps edits, isolates snapshots and reattaches only by ID', async () => {
  const { queue, calls, items, states, snapshots } = fixture()
  const saved: Item[] = [
    { id: 'a', index: 8, name: 'page.png', state: 'done', attempt: 1, result: result('raw'), edit: '' },
    { id: 'b', index: 3, name: 'page.png', state: 'running', attempt: 1, edit: 'mine' },
    { id: 'c', index: 5, name: 'page.png', state: 'queued', attempt: 0 },
  ]
  queue.restore(saved)
  expect(states()).toEqual(['done', 'needs-file', 'needs-file'])
  items.get('a')!.result!.lines[0].quad[0] = 7
  expect(saved[0].result).toEqual(result('raw'))
  saved[1].edit = 'changed outside'
  items.get('b')!.index = -1
  queue.retry('b')
  queue.start()
  expect(calls).toHaveLength(0)
  const reattached = image()
  queue.retry('b', reattached)
  queue.retry('a', image())
  queue.add([image()])
  expect(calls).toHaveLength(0)
  queue.start()
  expect(calls[0].file).toBe(reattached)
  calls[0].resolve(result('updated'))
  await flush()
  calls[1].resolve(result('updated again'))
  await flush()
  calls[2].resolve(result())
  await flush()
  expect(states()).toEqual(['done', 'done', 'needs-file', 'empty'])
  expect(items.get('a')?.edit).toBe('')
  expect(items.get('b')).toMatchObject({ index: 3, attempt: 2, edit: 'mine', result: result('updated') })
  expect(snapshots.at(-1)?.index).toBe(9)
  expect(snapshots.some(item => 'file' in item)).toBe(false)
})

test('one thousand inputs without loss', async () => {
  const snapshots: Item[] = []
  const queue = createQueue({
    async recognize() { return result('ok') },
    async dispose() {},
  }, item => snapshots.push(item))
  queue.add(Array.from({ length: 1000 }, () => image()))
  queue.start()
  await flush()
  const completedIds = snapshots.filter(item => item.state === 'done').map(item => item.id)
  expect(new Set(completedIds).size).toBe(1000);
  expect(completedIds).toEqual(snapshots.slice(0, 1000).map(item => item.id))
  expect(snapshots).toHaveLength(3000)
})
