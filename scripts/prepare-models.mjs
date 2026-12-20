import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { load } from 'js-yaml'
import lock from '../models.lock.json' with { type: 'json' }

const medium = process.argv.includes('--medium')
const output = medium ? '.models/medium/ocr' : 'public/ocr'
const sdk = 'node_modules/@paddleocr/paddleocr-js/dist'
await mkdir('.models', { recursive: true })
await mkdir(output, { recursive: true })

function verify(bytes, pin, label) {
  if (bytes.length !== pin.bytes || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
    throw new Error(`Integrity check failed: ${label}`)
  }
  return bytes
}

async function emit(name, data) {
  if (data.length > 24 * 1024 ** 2) throw new Error(`Oversize part: ${name}`)
  await writeFile(`${output}/${name}`, data)
}

async function archive(model) {
  const path = `.models/${model.name}.tar`
  try {
    return verify(await readFile(path), model, path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const response = await fetch(model.url)
  if (!response.ok) throw new Error(`${model.name} download failed (${response.status})`)
  const data = verify(Buffer.from(await response.arrayBuffer()), model, model.url)
  await writeFile(path, data)
  return data
}

async function prepare(model, role) {
  // Medium uses custom asset URLs, not the pinned SDK's built-in catalog.
  if (medium) {
    const name = `PP-OCRv6_medium_${role}`
    const url = `https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/${name}_onnx_infer.tar`
    if (model.name !== name || model.url !== url) throw new Error(`Unexpected Medium asset: ${model.name}`)
  } else if (!entry.includes(model.url)) throw new Error(`Not a pinned SDK asset: ${model.name}`)
  const data = await archive(model)
  // Offsets are valid only for these exact, already authenticated plain tar archives.
  function member(pin, label) {
    return verify(data.subarray(pin.offset, pin.offset + pin.bytes), pin, `${model.name} ${label}`)
  }
  member(model.onnx, 'inference.onnx')
  const config = load(member(model.config, 'inference.yml').toString('utf8'))
  if (config.Global.model_name !== model.name) throw new Error('Mismatched model name')
  if (model.dictionary) {
    member(model.dictionary, 'dictionary')
    const dict = config.PostProcess.character_dict
    if (!Array.isArray(dict) || dict.length !== model.dictionary.characters ||
        dict.length + 2 !== model.dictionary.classes) throw new Error('CTC dictionary mismatch')
  }
  let offset = 0
  for (const part of model.parts) {
    const bytes = verify(data.subarray(offset, offset + part.bytes), part, part.file)
    await emit(part.file, bytes)
    offset += part.bytes
  }
  if (offset !== data.length) throw new Error('Incomplete parts list')
  console.log(`${model.name}: verified ${offset} bytes, ${model.parts.length} part(s)`)
}

// Vite emits the module worker via the SDK's new URL(..., import.meta.url).
const entry = verify(await readFile(`${sdk}/${lock.sdk.entry.file}`), lock.sdk.entry, 'SDK')
verify(await readFile(`${sdk}/${lock.sdk.worker.file}`), lock.sdk.worker, 'worker')
const models = medium ? lock.medium : lock.small
await prepare(models.detector, 'det')
await prepare(models.recognizer, 'rec')
for (const pin of lock.ort.files) {
  const bytes = verify(await readFile(`node_modules/onnxruntime-web/dist/${pin.file}`), pin, pin.file)
  if (!medium) await emit(pin.file, bytes)
}
if (!medium) {
  await copyFile('models.lock.json', `${output}/models.lock.json`)
  await copyFile('THIRD_PARTY.md', `${output}/THIRD_PARTY.md`)
  await copyFile('node_modules/svelte/LICENSE.md', `${output}/svelte-LICENSE.md`)
  await copyFile('node_modules/js-yaml/LICENSE', `${output}/js-yaml-LICENSE.txt`)
}
console.log(`Verified PaddleOCR.js ${lock.sdk.version} worker and ORT ${lock.ort.version}`)
