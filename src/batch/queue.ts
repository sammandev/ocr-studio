import type { Engine } from '../ocr/types'
import { EngineError, type Item, type Queue } from './types'

export function createQueue(engine: Engine, publish: (item: Item) => void): Queue {
  const items = new Map<string, Item>()
  const files = new Map<string, File>()
  let nextIndex = 0

  // [head, limit) is the work authorized by start(). Later imports and
  // retries stay queued until the next start, even while a call is draining.
  const pending: Item[] = []
  let head = 0
  let limit = 0
  let active: Item | undefined
  let draining = false

  function emit(item: Item) {
    publish(structuredClone(item))
  }

  function enqueue(item: Item, file: File) {
    files.set(item.id, file)
    item.state = 'queued'
    delete item.error
    delete item.result
    pending.push(item)
    emit(item)
  }

  async function drain() {
    if (draining) return
    draining = true
    try {
      while (head < limit) {
        const item = pending[head++]
        active = item
        item.attempt++
        item.state = 'running'
        emit(item)
        if (!active) continue // A subscriber may have cancelled synchronously.

        try {
          const result = await engine.recognize(files.get(item.id)!)
          if (!active) continue
          item.result = result
          item.state = result.lines.length ? 'done' : 'empty'
        } catch (error) {
          if (!active) continue
          if (error instanceof EngineError) limit = head
          item.state = 'failed'
          item.error = error instanceof Error ? error.message : String(error)
        }
        active = undefined
        emit(item)
      }
    } finally {
      draining = false
      if (head === pending.length) {
        pending.length = 0
        head = limit = 0
      }
    }
  }

  return {
    add(inputs) {
      for (const file of inputs) {
        const item: Item = {
          id: crypto.randomUUID(), index: nextIndex++, name: file.name, state: 'queued', attempt: 0,
        }
        items.set(item.id, item)
        enqueue(item, file)
      }
    },
    start() {
      limit = pending.length
      void drain()
    },
    pause() {
      limit = head
    },
    cancel() {
      // Invalidate the callback now, but keep the drain lock until the
      // outstanding promise settles. A retry cannot become active before then.
      const cancelled = pending.slice(head)
      if (active) cancelled.unshift(active)
      active = undefined
      pending.length = 0
      head = limit = 0
      for (const item of cancelled) {
        item.state = 'cancelled'
        emit(item)
      }
    },
    retry(id, file) {
      const item = items.get(id)
      if (!item || item.state === 'running' || item.state === 'queued') return
      const source = file ?? files.get(id)
      if (source) enqueue(item, source)
      else {
        item.state = 'needs-file'
        emit(item)
      }
    },
    restore(records) {
      for (const record of records) {
        if (items.has(record.id)) continue
        const item = structuredClone(record)
        if (item.state === 'running' || item.state === 'queued') item.state = 'needs-file'
        nextIndex = Math.max(nextIndex, item.index + 1)
        items.set(item.id, item)
        emit(item)
      }
    },
  }
}
