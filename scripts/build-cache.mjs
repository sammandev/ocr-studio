import { createHash } from 'node:crypto'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { build } from 'vite'
import lock from '../models.lock.json' with { type: 'json' }

const digest = data => createHash('sha256').update(data).digest('hex')
const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'))
const shell = new Set(['index.html', 'ocr-studio.svg'])
for (const { file, css = [], assets = [] } of Object.values(manifest)) {
  for (const path of [file, ...css, ...assets]) shell.add(path)
}
for (const { file } of lock.ort.files) shell.add(`ocr/${file}`)

const pins = {}
const releaseMeta = /<meta name="ocr-release" content="[0-9a-f]{64}">/
// The original HTML without any previously injected meta keeps re-runs exact.
const originalHtml = (await readFile('dist/index.html', 'utf8')).replace(releaseMeta, '')
for (const path of [...shell].sort()) {
  const data = path === 'index.html' ? Buffer.from(originalHtml) : await readFile(`dist/${path}`)
  pins[path === 'index.html' ? '/' : `/${path}`] = { bytes: data.length, sha256: digest(data) }
}
for (const { file, bytes, sha256 } of [...lock.ort.files, ...lock.small.detector.parts, ...lock.small.recognizer.parts]) {
  const data = await readFile(`dist/ocr/${file}`)
  if (data.length !== bytes || digest(data) !== sha256) throw new Error(`Incorrect pinned asset: ${file}`)
}

const revision = digest(JSON.stringify(pins))
const html = originalHtml.replace('</head>', `<meta name="ocr-release" content="${revision}"></head>`)
await writeFile('dist/index.html', html)
pins['/'] = { bytes: Buffer.byteLength(html), sha256: digest(html) }

// Embed the allowlist in a standalone root worker. A manifest fetch could
// otherwise pair an old worker with a newer release during a rolling update.
await build({
  configFile: false,
  publicDir: false,
  define: {
    __SHELL__: JSON.stringify(pins),
    __RELEASE__: JSON.stringify(revision),
  },
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/sw.ts', formats: ['iife'], name: 'Offline', fileName: () => 'sw.js' },
  },
})

for (const file of await readdir('dist', { recursive: true })) {
  const info = await stat(`dist/${file}`)
  if (info.isFile() && info.size >= 25 * 1024 ** 2) throw new Error(`Static file >= 25 MiB: ${file}`)
}
