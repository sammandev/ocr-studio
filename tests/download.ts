import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'

export async function download(page: Page, format: 'JSON' | 'TXT', scope?: 'one' | 'all') {
  const batch = page.getByRole('button', { name: `Download all ${format}`, exact: true })
  const single = page.getByRole('button', { name: `Download ${format}`, exact: true })
  const all = scope ? scope === 'all' : await batch.isVisible()
  const waiting = page.waitForEvent('download')
  await (all ? batch : single).click()
  return readFile(await (await waiting).path(), 'utf8')
}
