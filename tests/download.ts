import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'

export async function download(page: Page, format: 'JSON' | 'TXT') {
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: `Export ${format}` }).click()
  return readFile(await (await waiting).path(), 'utf8')
}
