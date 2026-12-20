import type { Layout, Line } from './types'

function project(lines: Line[], rows: boolean) {
  // Project onto the grouping axis: x for columns, y for rows. Within a
  // band use the other axis, tolerating detector jitter between aligned cells.
  return lines.map(line => {
    const [x1, y1, x2, y2, x3, y3, x4, y4] = line.quad
    const left = Math.min(x1, x2, x3, x4)
    const right = Math.max(x1, x2, x3, x4)
    const top = Math.min(y1, y2, y3, y4)
    const bottom = Math.max(y1, y2, y3, y4)
    return {
      line, width: right - left, height: bottom - top,
      start: rows ? top : left, end: rows ? bottom : right,
      position: rows ? left : top,
    }
  })
}

type Band = ReturnType<typeof project>

function groupBands(boxes: Band): Band[] {
  boxes.sort((a, b) => a.start - b.start || a.position - b.position)
  const bands: Band[] = []
  let start = 0
  let end = 0
  for (const box of boxes) {
    // Require at least half of the narrower interval to overlap. Slightly
    // expanded OCR boxes from adjacent rows can otherwise bridge the gap.
    const overlap = Math.min(end, box.end) - box.start
    if (!bands.length || overlap < Math.min(end - start, box.end - box.start) / 2) {
      bands.push([])
      start = box.start
    }
    bands.at(-1)!.push(box)
    end = Math.max(end, box.end)
  }
  for (const band of bands) band.sort((a, b) => a.position - b.position)
  return bands
}

function aligned(a: Band, b: Band): boolean {
  // Match two distinct cell starts, skipping missing cells in either row.
  let matches = 0
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const dx = a[i].position - b[j].position
    if (Math.abs(dx) <= Math.min(a[i].height, b[j].height)) {
      if (++matches === 2) return true
      i++
      j++
    } else if (dx < 0) i++
    else j++
  }
  return false
}

export function defaultLayout(lines: Line[]): Layout {
  const boxes = project(lines, true)
  const tall = boxes.filter(b => b.width > 0 && b.height >= 1.6 * b.width)
  const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
  if (tall.length > lines.length / 2 && tall.some(b => japanese.test(b.line.text))) return 'vertical'

  // Coincident baselines alone are common in multi-column prose.
  const rows = groupBands(boxes).filter(row =>
    row.length >= 2 && row.filter(b => b.width <= 6 * b.height).length >= row.length / 2,
  )
  for (let i = 0; i < rows.length; i++) {
    for (let j = 0; j < i; j++) {
      if (aligned(rows[i], rows[j])) return 'rows'
    }
  }
  return 'columns'
}

export function order(lines: Line[], layout: Layout): Line[] {
  const bands = groupBands(project(lines, layout === 'rows'))
  if (layout === 'vertical') bands.reverse()
  return bands.flatMap(band => band.map(box => box.line))
}
