import { expect, test } from 'vitest'
import type { Line } from '../src/ocr/types'
import { cer, missing } from '../evaluation/metrics'

function box(x: number, right: number): Line {
  return { id: `${x}:${right}`, text: 'a', score: null, quad: [x,0,right,0,right,10,x,10] }
}

test('CER counts Unicode code points, punctuation, whitespace and edits, not UTF-16 units', () => {
  expect(cer('中文', '中')).toBe(0.5)
  expect(cer('𠮷!', '𠮷')).toBe(0.5)
  expect(cer('a b', 'acb!')).toBe(2 / 3)
  expect(cer('é\r\nZ', 'e\u0301\nZ')).toBe(0)
  expect(cer('', 'extra')).toBeNull()
})

test('one merged detection cannot match twice; ignore transcription and winding', () => {
  expect(missing([box(0, 10), box(10, 20)], [box(0, 20)])).toBe(1)
  expect(missing([box(0, 10)], [{ ...box(10, 0), text: 'wrong' }])).toBe(0)
  expect(missing([box(0, 10)], [box(0, 21)])).toBe(1)
})

test('augmenting paths fix a greedy assignment, and rotated boxes use polygon area', () => {
  expect(missing([box(0, 10), box(4, 14)], [box(2, 12), box(0, 10)])).toBe(0)
  expect(missing([box(0, 10)], [{ ...box(0, 10), quad: [5,0,10,5,5,10,1,5] }])).toBe(1)
  expect(missing([box(0, 10)], [box(0, 0)])).toBe(1)
})
