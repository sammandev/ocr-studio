import type { Line } from '../src/ocr/types'

const points = (s: string) => [...s.replace(/\r\n?/g, '\n').normalize('NFC')]

export function compare(reference: string, actual: string) {
  const a = points(reference)
  const b = points(actual)
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(prev[j + 1] + 1, next[j] + 1, prev[j] + Number(a[i] !== b[j])))
    }
    prev = next
  }
  return { edits: prev[b.length], characters: a.length }
}

export function cer(reference: string, actual: string): number | null {
  const { edits, characters } = compare(reference, actual)
  return characters ? edits / characters : null
}

type Point = [number, number]
const area = (p: Point[]) => p.reduce((sum, [x, y], i) => {
  const [u, v] = p[(i + 1) % p.length]
  return sum + x * v - y * u
}, 0) / 2

function polygon({ quad }: Line) {
  const p: Point[] = [0, 2, 4, 6].map(i => [quad[i], quad[i + 1]])
  return area(p) < 0 ? p.reverse() : p
}

function overlaps(a: Point[], b: Point[]) {
  if (!area(a) || !area(b)) return false
  // Clip the convex detection against each oriented reference edge.
  let clipped = b
  for (const [i, [x, y]] of a.entries()) {
    const [u, v] = a[(i + 1) % a.length]
    const side = ([px, py]: Point) => (u - x) * (py - y) - (v - y) * (px - x)
    const input = clipped
    clipped = []
    for (const [j, p] of input.entries()) {
      const q = input[(j + 1) % input.length]
      const left = side(p), right = side(q)
      if (left >= 0) clipped.push(p)
      if ((left >= 0) !== (right >= 0)) {
        const t = left / (left - right)
        clipped.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])
      }
    }
  }
  const intersection = area(clipped)
  return intersection / (area(a) + area(b) - intersection) >= 0.5
}

export function missing(reference: Line[], actual: Line[]): number {
  const predictions = actual.map(polygon)
  const edges = reference.map(polygon).map(p => predictions.flatMap((q, i) => overlaps(p, q) ? [i] : []))
  const owners = new Map<number, number>()
  function assign(index: number, seen: Set<number>): boolean {
    for (const candidate of edges[index]) {
      if (seen.has(candidate)) continue
      seen.add(candidate)
      const previous = owners.get(candidate)
      if (previous === undefined || assign(previous, seen)) {
        owners.set(candidate, index)
        return true
      }
    }
    return false
  }
  reference.forEach((_, i) => assign(i, new Set()))
  return reference.length - owners.size
}
