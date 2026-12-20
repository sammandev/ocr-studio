import { expect, test } from 'vitest'
import { plainText, serialize } from '../src/batch/export'
import type { Item } from '../src/batch/types'
import type { Result } from '../src/ocr/types'
import { filters } from '../src/ui/flags'

const result: Result = {
  width: 20, height: 30, device: 'wasm', model: 'reference',
  lines: [{ id: '0', text: 'erased original', score: null, quad: [1,2,3,2,3,4,1,4] }],
}
const first: Item = { index: 0, id: '1', attempt: 1, name: 'same.png', state: 'done', result, edit: 'Edited' }

test('plain text joins nonempty completed pages in import order without changing the input', () => {
  const second = { ...first, index: 1, id: '2', edit: 'Second' }
  const failed: Item = { ...first, index: 2, id: '3', state: 'failed' }
  expect(plainText([second, failed, first])).toBe('Edited\n\nSecond')
  expect(plainText([{ ...first, edit: '' }])).toBe('')
  const pages: Item[] = [second, { ...failed, state: 'empty', edit: '' }, first]
  expect(plainText(pages)).toBe('Edited\n\nSecond')
  expect(pages.map(item => item.id)).toEqual(['2', '3', '1'])
})

test('plain text keeps original lines and verbatim edits on blank images', () => {
  expect(plainText([{ ...first, edit: undefined }])).toBe('erased original')
  const edit = '  手動\ncorrection\u003b\u2014\n'
  expect(plainText([{ ...first, state: 'empty', result: { ...result, lines: [] }, edit }])).toBe(edit)
})

test('plain headings preserve the punctuation in filenames and text', () => {
  const name = 'notes\u003b1.png'
  const edit = 'left\u2014right\u003b ok'
  expect(serialize([{ ...first, name, edit }], 'txt')).toBe(`Image #1: ${name}\n${edit}`)
  expect(serialize([{ ...first, edit: '' }], 'txt')).toBe('Image #1: same.png\n')
})

test('partial duplicate-name export retains cleared edit', () => {
  const items: Item[] = [
    { id: '3', index: 2, attempt: 2, name: 'bad.jpg', state: 'failed', error: 'decode failed' },
    { ...first, edit: '' },
    { ...first, id: '2', index: 1, edit: '手動\ncorrection' },
  ]
  const json = JSON.parse(serialize(items, 'json'))
  const txt = serialize(items, 'txt')
  expect(json.version).toBe(1)
  expect(json.items.map((i: Item) => i.id)).toEqual(['1','2','3'])
  expect(json.partial).toBe(true); expect(json.items[0].edit).toBe('')
  expect(txt).toContain('SKIPPED'); expect(txt).not.toContain('erased original')
  expect(json.items[0].result).toEqual(result)
  expect(json.items[2].error).toBe('decode failed')
  expect(txt).toMatch(/PARTIAL.*#1.*same.png.*#2.*same.png.*手動\ncorrection.*#3.*bad.jpg/s)
  expect(items.map(i => i.id)).toEqual(['3','1','2'])
})

test('a blank page is complete; names contain no paths and exports exclude file fields', () => {
  const extra = { ...first, edit: undefined, name: 'C:\\private\\image.jpg', source: 'file bytes' }
  const items: Item[] = [extra, { ...first, id: '2', index: 1, state: 'empty', result: { ...result, lines: [] } }]
  const txt = serialize(items, 'txt')
  const json = serialize(items, 'json')
  expect(JSON.parse(json).partial).toBe(false)
  expect(txt).not.toContain('PARTIAL')
  expect(txt).toMatch(/image.jpg.*erased original.*EMPTY/s)
  expect(txt + json).not.toMatch(/private|file bytes/)
})

test.each(['queued','running','failed','cancelled','needs-file'] as const)('partial: %s', state => {
  const items = [{ ...first, state, result: undefined }]
  expect(plainText([{ ...first, state, edit: 'stale' }])).toBe('')
  expect(JSON.parse(serialize(items, 'json')).partial).toBe(true)
  expect(serialize(items, 'txt')).toMatch(/PARTIAL.*SKIPPED/s)
})

test.each([[null, true], [0.799, true], [0.80, false]] as const)('score %s flags only, never removes text', (score, flagged) => {
  const line = { ...result.lines[0], score, text: 'keep this' }
  const item = { ...first, edit: undefined, result: { ...result, lines: [line] } }
  expect(filters.uncertain(item)).toBe(flagged)
  expect(serialize([item], 'txt')).toContain(line.text)
  expect(JSON.parse(serialize([item], 'json')).items[0].result.lines).toEqual([line])
})
