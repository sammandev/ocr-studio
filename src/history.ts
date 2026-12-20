import type { Item } from './batch/types'

type RecordRow = Item & { batch: string }
let opening: Promise<IDBDatabase> | undefined
// A clear in another tab invalidates even a future update from an old batch.
const generations = new Map<string, number>()

function database() {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ocr-studio', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        const items = db.createObjectStore('items', { keyPath: ['batch', 'id'] })
        items.createIndex('batch', 'batch')
        db.createObjectStore('meta')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); opening = undefined }
        db.onclose = () => { opening = undefined }
        resolve(db)
      }
    })
    opening.catch(() => { opening = undefined })
  }
  return opening
}

// All operations await the same connection, then create overlapping transactions
// in call order. IndexedDB serializes writers (including clear) across tabs.
async function transaction<T>(
  mode: IDBTransactionMode,
  run: (items: IDBObjectStore, meta: IDBObjectStore, generation: number) => IDBRequest<T>,
): Promise<T> {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(['items', 'meta'], mode)
    const meta = tx.objectStore('meta')
    const generation = meta.get('generation')
    tx.onabort = () => reject(tx.error ?? new Error('History write aborted'))
    generation.onsuccess = () => {
      try {
        const request = run(tx.objectStore('items'), meta, generation.result ?? 0)
        tx.oncomplete = () => resolve(request.result)
      } catch (error) {
        tx.abort()
        reject(error)
      }
    }
  })
}

export async function save(batch: string, item: Item): Promise<void> {
  const { id, index, name, state, attempt, result, edit, error } = item
  const row: RecordRow = { batch, id, index, name, state, attempt, result, edit, error }
  await transaction('readwrite', (items, _, generation) => {
    if (generations.has(batch) && generations.get(batch) !== generation) {
      throw new Error('History cleared')
    }
    generations.set(batch, generation)
    return items.put(row)
  })
}

export async function restore(batch: string): Promise<Item[]> {
  const rows: RecordRow[] = await transaction('readonly', (items, _, generation) => {
    generations.set(batch, generation)
    return items.index('batch').getAll(batch)
  })
  return rows.map(({ batch: _, ...item }) => {
    if (item.state === 'queued' || item.state === 'running') item.state = 'needs-file'
    return item
  }).sort((a, b) => a.index - b.index)
}

export async function listBatches(): Promise<string[]> {
  const keys = await transaction('readonly', items => items.getAllKeys())
  return [...new Set(keys.map(key => (key as string[])[0]))].reverse()
}

export async function clearHistory(): Promise<void> {
  await transaction('readwrite', (items, meta, generation) => {
    meta.put(generation + 1, 'generation')
    return items.clear()
  })
}
