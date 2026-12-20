import type { Item } from './types'
import type { Line } from '../ocr/types'

export function recognizedText(lines: readonly Line[]) {
  return lines.map(line => line.text).join('\n')
}

export function serialize(items: readonly Item[], format: 'txt' | 'json'): string {
  // Allow-list record fields: the UI also holds local File references.
  const sorted = items.map(({ id, index, name, state, attempt, result, edit, error }) => ({
    id, index, name: name.split(/[\\/]/).at(-1)!, state, attempt, result, edit, error,
  })).sort((a, b) => a.index - b.index)
  const partial = sorted.some(i => i.state !== 'done' && i.state !== 'empty')
  if (format === 'json') return JSON.stringify({ version: 1, partial, items: sorted }, null, 2)

  const pages = sorted.map(({ index, name, state, edit, result }) => {
    const heading = `Image #${index + 1}: ${name}`
    if (state !== 'done' && state !== 'empty') return `${heading}\n[SKIPPED: ${state}]`
    const text = edit ?? recognizedText(result?.lines ?? [])
    return `${heading}${state === 'empty' ? ' [EMPTY]' : ''}\n${text}`
  })
  return (partial ? '[PARTIAL]\n\n' : '') + pages.join('\n\n')
}
