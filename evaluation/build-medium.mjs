import { copyFile, mkdtemp, writeFile } from 'node:fs/promises'
import { build } from 'vite'
import lock from '../models.lock.json' with { type: 'json' }

// Keep evaluation weights out of the production build and its service worker.
// This isolated build reuses the same code path with a different pinned pair.
if (!lock.medium) throw new Error('Missing Medium pins')
const outDir = await mkdtemp('.models/compare-')
await build({
  publicDir: '.models/medium',
  build: { outDir, emptyOutDir: false },
  plugins: [{
    name: 'medium-pair-for-evaluation',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/models.lock.json')) return JSON.stringify({ ...lock, small: lock.medium })
    },
  }],
})
for (const { file } of lock.ort.files) await copyFile(`public/ocr/${file}`, `${outDir}/ocr/${file}`)
await writeFile('.models/compare-path.txt', outDir)
