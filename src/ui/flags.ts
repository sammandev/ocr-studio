import type { Item } from '../batch/types'
import type { Line } from '../ocr/types'

export function uncertain(line: Line) {
  return line.score == null || line.score < 0.80
}

export const filters = {
  all: (_: Item) => true,
  uncertain: (item: Item) => !!item.result?.lines.some(uncertain),
  empty: (item: Item) => item.state === 'empty',
  error: (item: Item) => item.state === 'failed',
}

export const labels = {
  running: 'Processing', queued: 'Queued', done: 'Done', failed: 'Error',
  cancelled: 'Cancelled', empty: 'Empty', 'needs-file': 'Needs file',
}
