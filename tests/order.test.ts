import { expect, test } from 'vitest'
import { defaultLayout, order } from '../src/ocr/order'
import type { Line } from '../src/ocr/types'

function box(text: string, x: number, y: number, w = 65, h = 15): Line {
  return { id: text, text, score: null, quad: [x,y, x+w,y, x+w,y+h, x,y+h] }
}

test('tall Japanese lines default to right first but allow a manual override', () => {
  const left = box('あいう', 0, 0, 20, 32)
  const right = box('カナ', 35, 5, 20, 90)
  const lines = [left, right]
  expect(defaultLayout(lines)).toBe('vertical')
  expect(order(lines, defaultLayout(lines))).toEqual([right, left])
  expect(order(lines, 'columns')).toEqual([left, right])
})

test('vertical needs both a tall majority and kana or Han evidence', () => {
  const tall = box('文字', 0, 0, 20, 90)
  const other = box('B', 35, 5, 20, 90)
  const caption = box('C', 0, 110)
  expect(defaultLayout([tall, other, caption])).toBe('vertical')
  expect(defaultLayout([tall, caption])).toBe('columns')
  expect(defaultLayout([other, box('A', 0, 0, 20, 90)])).toBe('columns')
})

test('aligned short cells default to reading across despite detector jitter', () => {
  const lines = [box('D', 155, 35), box('A', 0, 4), box('B', 150, 0), box('C', 2, 36)]
  expect(defaultLayout(lines)).toBe('rows')
  expect(order(lines, defaultLayout(lines)).map(l => l.text)).toEqual(['A','B','C','D'])
  expect(lines[0].text).toBe('D')
})

test('aligned form rows can have long values when half the cells are compact', () => {
  const lines = [box('A', 0, 0, 90), box('B', 150, 0, 220),
    box('C', 15, 35, 90), box('D', 150, 35, 220)]
  expect(defaultLayout(lines)).toBe('rows')
})

test('wide prose columns default to reading down even with identical line offsets', () => {
  const lines = [box('D', 300, 35, 260), box('A', 0, 0, 260),
    box('B', 300, 0, 260), box('C', 0, 35, 260)]
  expect(defaultLayout(lines)).toBe('columns')
  expect(order(lines, defaultLayout(lines)).map(l => l.text)).toEqual(['A','C','B','D'])
})

test('one matching start, sparse objects and empty input do not establish rows', () => {
  const pair = [box('A', 0, 0), box('B', 150, 0)]
  expect(defaultLayout([...pair, box('C', 0, 35), box('D', 166, 35)])).toBe('columns')
  expect(defaultLayout([...pair, box('C', 0, 35), box('D', 150, 70)])).toBe('columns')
  expect(defaultLayout([])).toBe('columns')
  expect(order([], defaultLayout([]))).toEqual([])
})

test('rightmost vertical column first', () => {
  const leftA = box('A', 0, 0, 20, 90)
  const rightB = box('B', 35, 5, 20, 90)
  expect(order([leftA, rightB], 'vertical').map(l => l.text)).toEqual(['B','A'])
})

test('two-column page reads down before across, preserving originals', () => {
  const input = [box('D', 150, 35), box('A', 0, 4), box('C', 150, 0), box('B', 2, 36)]
  expect(order(input, 'columns').map(l => l.text)).toEqual(['A','B','C','D'])
  expect(input[0].text).toBe('D')
})

test('form label precedes slightly higher value', () => {
  const input = [box('123', 140, 3), box('Phone', 0, 6)]
  expect(order(input, 'rows').map(l => l.text)).toEqual(['Phone','123'])
})

test('table reads across each row', () => {
  const input = [box('D', 150, 35), box('A', 0, 4), box('B', 150, 0), box('C', 2, 36)]
  expect(order(input, 'rows').map(l => l.text)).toEqual(['A','B','C','D'])
})

test('slight overlap at the edge of detector boxes does not merge table rows', () => {
  const cells = [box('D', 150, 17), box('A', 0, 2), box('B', 150, 0), box('C', 0, 16)]
  expect(order(cells, 'rows').map(l => l.text)).toEqual(['A','B','C','D'])
})

test('rotated JPEG: read in oriented pixel coordinates after EXIF 6', () => {
  // Encoded 192 × 640; the decoder rotated 90 degrees clockwise to 640 × 192.
  const first = box('first', 495, 10)
  const second = box('second', 496, 102)
  expect(order([second, first], 'columns')).toEqual([first, second])
})
