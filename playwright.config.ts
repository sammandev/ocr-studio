import { existsSync } from 'node:fs'
import { chromium, defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 120_000,
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL ?? (existsSync(chromium.executablePath()) ? undefined : 'chrome'),
  },
  webServer: {
    command: 'vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
  },
})
