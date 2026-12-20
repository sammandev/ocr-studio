import { createHash } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const pin = (s: string) => ({ bytes: s.length, sha256: hash(s) })
const onProgress = vi.fn()

async function fixture() {
  const files: Record<string, string> = {
    '/ocr/d.0': 'DET',
    '/ocr/r.0': 'REC',
    '/ocr/r.1': 'abc',
  }
  const detector = { ...pin('DET'), parts: [{ file: 'd.0', ...pin('DET') }] }
  const recognizer = {
    ...pin('RECabc'),
    parts: [{ file: 'r.0', ...pin('REC') }, { file: 'r.1', ...pin('abc') }],
    dictionary: { offset: 3, ...pin('abc') },
  }
  const small = { detector, recognizer, version: 'fixture' }
  vi.doMock('../models.lock.json', () => ({ default: { small } }))
  vi.stubGlobal('fetch', async (url: string) => new Response(files[url]))
  const { loadAssets } = await import('../src/ocr/assets')
  return { loadAssets, files, recognizer }
}

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('../models.lock.json')
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  onProgress.mockClear()
})

test('reconstruct both archives and report verified bytes', async () => {
  const { loadAssets } = await fixture()
  const assets = await loadAssets('small', onProgress)
  expect(await assets.detector.text()).toBe('DET')
  expect(await assets.recognizer.text()).toBe('RECabc')
  expect(onProgress).toHaveBeenLastCalledWith(9, 9)
})

test.each(['stale', 'truncated', 'wrong full hash', 'wrong dictionary'])(
  'reject changed archive and wrong dictionary before inference: %s', async fault => {
    const put = vi.fn()
    vi.stubEnv('PROD', true)
    vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put }) })
    const { loadAssets, files, recognizer } = await fixture()
    if (fault === 'stale') files['/ocr/r.0'] = 'OLD'
    if (fault === 'truncated') files['/ocr/r.1'] = 'ab'
    if (fault === 'wrong full hash') recognizer.sha256 = hash('abcREC')
    if (fault === 'wrong dictionary') recognizer.dictionary.sha256 = hash('xyz')
    await expect(loadAssets('small', onProgress)).rejects.toThrow(/integrity|dictionary/i)
    expect(put).not.toHaveBeenCalled()
  },
)
