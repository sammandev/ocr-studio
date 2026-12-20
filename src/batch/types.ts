import type { Result } from '../ocr/types'

export type State = 'queued' | 'running' | 'done' | 'empty' | 'failed' | 'cancelled' | 'needs-file'

export type Item = {
  id: string
  index: number
  name: string
  state: State
  attempt: number
  result?: Result
  error?: string
  edit?: string
}

export type Queue = {
  add(files: File[]): void
  start(): void
  pause(): void
  cancel(): void
  retry(id: string, file?: File): void
  restore(items: Item[]): void
}

/** Infrastructure failure: pause the batch, unlike a bad individual image. */
export class EngineError extends Error {
  override name = 'EngineError'
}
