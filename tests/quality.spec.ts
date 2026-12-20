import { readFile, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { expect, test } from '@playwright/test'
import references from '../evaluation/references.json' with { type: 'json' }
import { compare, missing } from '../evaluation/metrics'
import { filters } from '../src/ui/flags'
import { recognizedText } from '../src/batch/export'
import type { Item } from '../src/batch/types'
import type { Line } from '../src/ocr/types'
import { download } from './download'

test.use({
  launchOptions: { args: ['--disable-gpu', '--disable-webgpu'] },
  serviceWorkers: 'block',
})

type Totals = { characters: number; edits: number; missed: number; regions: number }

for (const tier of ['small', 'medium']) {
  test(`${tier} reference quality`, async ({ page, baseURL }) => {
    test.skip(tier === 'medium' && process.env.OCR_MEDIUM !== '1', 'Optional, evaluation-only Medium')
    test.setTimeout(300_000)
    const pins = JSON.parse(await readFile('models.lock.json', 'utf8'))[tier]
    if (tier === 'medium') {
      const dir = resolve((await readFile('.models/compare-path.txt', 'utf8')).trim())
      expect(dir.startsWith(resolve('.models') + sep + 'compare-')).toBe(true)
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const path = resolve(dir, '.' + (url.pathname === '/' ? '/index.html' : url.pathname))
        if (url.origin !== baseURL || !path.startsWith(dir + sep)) return route.abort()
        return route.fulfill({ path })
      })
    }
    await page.goto('/')
    await page.getByLabel('Add images').setInputFiles(references.map(p => `evaluation/${p.file}`))
    await page.getByRole('button', { name: 'Start extraction' }).click()
    await expect(page.getByRole('status')).toContainText(`${references.length} of ${references.length}`, { timeout: 250_000 })
    const items: Item[] = JSON.parse(await download(page, 'JSON')).items
    expect(items.map(i => i.name)).toEqual(references.map(p => p.file))
    const groups: Record<string, Totals> = {}
    let falseAlarms = 0, reviewMisses = 0, blankFalsePositives = 0
    const pages = items.map((item, i) => {
      const ref = references[i]
      if (ref.category === 'broken') {
        expect(item.state).toBe('failed')
        return { file: ref.file, state: item.state }
      }
      expect(item.result).toMatchObject({ model: pins.version, device: 'wasm' })
      const lines = item.result!.lines
      const truth = ref.lines.map(({ text, quad }, index): Line =>
        ({ text, quad: quad as Line['quad'], score: null, id: String(index) }))
      const text = recognizedText(lines)
      const counts = compare(recognizedText(truth), text)
      const missed = missing(truth, lines)
      const flagged = filters.uncertain(item)
      if (!truth.length) blankFalsePositives += lines.length
      else {
        if (flagged && !counts.edits) falseAlarms++
        if (!flagged && counts.edits) reviewMisses++
        for (const key of ['total', `language:${ref.language}`, `category:${ref.category}`]) {
          const g = groups[key] ??= { edits: 0, characters: 0, missed: 0, regions: 0 }
          g.edits += counts.edits
          g.characters += counts.characters
          g.missed += missed
          g.regions += truth.length
        }
      }
      return { file: ref.file, text, ...counts, missed, flagged }
    })
    const totals = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { ...v, cer: v.edits / v.characters }]))
    const result = { model: pins.version, totals, blankFalsePositives, reviewMisses, falseAlarms, pages }
    console.log(tier, totals.total, { blankFalsePositives, reviewMisses, falseAlarms })
    await writeFile(`.models/${tier}-quality.json`, JSON.stringify(result, null, 2))
  })
}
