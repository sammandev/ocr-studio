import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

test('inline boot script hash is pinned in the CSP', () => {
  const html = readFileSync('index.html', 'utf8')
  const scripts = html.match(/<script>[\s\S]*?<\/script>/g) ?? []
  expect(scripts).toHaveLength(1)
  const script = scripts[0].replace('<script>', '').replace('</script>', '')
  expect(script).toContain('ocrstudio-theme')
  const hash = createHash('sha256').update(script!).digest('base64')
  expect(html).toContain(`'sha256-${hash}'`)
})
