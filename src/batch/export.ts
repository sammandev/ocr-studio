import type { Item } from './types'
import type { Line } from '../ocr/types'

export function recognizedText(lines: readonly Line[]) {
  return lines.map(line => line.text).join('\n')
}

export function complete({ state }: Pick<Item, 'state'>) {
  return state === 'done' || state === 'empty'
}

export function plainText(items: readonly Item[]): string {
  return items.filter(complete)
    .sort((a, b) => a.index - b.index)
    .map(item => item.edit ?? recognizedText(item.result?.lines ?? []))
    .filter(text => text.length > 0)
    .join('\n\n')
}

export function serialize(items: readonly Item[], format: 'txt' | 'json'): string {
  // Allow-list record fields: the UI also holds local File references.
  const sorted = items.map(({ id, index, name, state, attempt, result, edit, error }) => ({
    id, index, name: name.split(/[\\/]/).at(-1)!, state, attempt, result, edit, error,
  })).sort((a, b) => a.index - b.index)
  const partial = sorted.some(item => !complete(item))
  if (format === 'json') return JSON.stringify({ version: 1, partial, items: sorted }, null, 2)

  const pages = sorted.map(({ index, name, state, edit, result }) => {
    const heading = `Image #${index + 1}: ${name}`
    if (!complete({ state })) return `${heading}\n[SKIPPED: ${state}]`
    const text = edit ?? recognizedText(result?.lines ?? [])
    return `${heading}${state === 'empty' ? ' [EMPTY]' : ''}\n${text}`
  })
  return (partial ? '[PARTIAL]\n\n' : '') + pages.join('\n\n')
}
