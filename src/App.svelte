<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { loadAssets } from './ocr/assets'
  import { openLocal } from './ocr/engine'
  import type { Engine } from './ocr/types'
  import { createQueue } from './batch/queue'
  import { EngineError, type Item, type Queue } from './batch/types'
  import { serialize } from './batch/export'
  import { save, clearHistory } from './history'
  import History from './ui/History.svelte'
  import FileList from './ui/FileList.svelte'
  import Review from './ui/Review.svelte'
  import Import from './ui/Import.svelte'
  import ImageLink from './ui/ImageLink.svelte'
  import Icon from './ui/Icon.svelte'
  import { filters } from './ui/flags'
  import './app.css'

  let { checkOffline }: {
    checkOffline: (repair?: boolean) => Promise<'ready' | 'cold' | 'incomplete'>
  } = $props()
  let input: HTMLInputElement
  let attachment: HTMLInputElement
  let attachId = ''
  let help: HTMLDialogElement
  let batch = $state('')
  let saving = $state(0)
  let saveFailed = $state(false)
  let cleared = $state(false)
  const records = new SvelteMap<string, Item>()
  const items = $derived([...records.values()])
  const files = new SvelteMap<string, File>()
  const edits = new SvelteMap<string, string>()
  let selectedId = $state('')
  let filter = $state<keyof typeof filters>('all')
  const visible = $derived(items.filter(filters[filter]))
  const selected = $derived(visible.find(i => i.id === selectedId) ?? visible[0])
  const counts = $derived.by(() => {
    const tally = { queued: 0, running: 0, done: 0, empty: 0, failed: 0, cancelled: 0, 'needs-file': 0 }
    for (const item of items) tally[item.state]++
    return tally
  })
  const queued = $derived(counts.queued > 0)
  const running = $derived(counts.running > 0)
  const processed = $derived(counts.done + counts.empty + counts.failed)

  let engine: Engine | undefined
  let loading = $state(false)
  let progress = $state(0)
  let failure = $state('')
  let notice = $state('')
  let importError = $state('')
  let paused = $state(false)
  let inFlight = $state(false)
  let destroyed = false
  let availability = $state<'ready' | 'cold' | 'incomplete'>('cold')
  let checking = $state(false)
  let checkId = 0

  async function refreshOffline(repair = false) {
    if (!import.meta.env.PROD) return
    const id = ++checkId
    checking = true
    try {
      if (repair) await loadAssets('small', () => {})
      const result = await checkOffline(repair)
      if (id !== checkId) return
      availability = result === 'cold' && (engine || repair || availability === 'ready') ? 'incomplete' : result
    } catch {
      if (id === checkId) availability = 'incomplete'
    } finally {
      if (id === checkId) checking = false
    }
  }

  onMount(() => { void refreshOffline() })

  // Initialization precedes queue.start(), so download errors leave all files queued.
  const worker: Engine = {
    async recognize(file) {
      inFlight = true
      try {
        return await engine!.recognize(file)
      } catch (error) {
        if (error instanceof EngineError && running) {
          paused = queued
          failure = error.message
        }
        throw error
      } finally {
        inFlight = false
      }
    },
    async dispose() { await engine?.dispose() },
  }
  async function persist(item: Item) {
    if (cleared) return
    const target = batch
    saving++
    try {
      await save(target, withEdit(item))
    } catch {
      if (target === batch && !cleared) saveFailed = true
    } finally {
      saving--
    }
  }

  function edit(item: Item, text: string) {
    edits.set(item.id, text)
    void persist(item)
  }

  let restoring = false
  function publish(item: Item) {
    records.set(item.id, item)
    if (!restoring) void persist(item)
  }

  function makeQueue(): Queue {
    const instance: Queue = createQueue(worker, item => {
      if (instance === queue) publish(item)
    })
    return instance
  }
  let queue: Queue = makeQueue()

  onDestroy(() => {
    destroyed = true
    queue.cancel()
    void worker.dispose()
  })

  function add(inputs: File[]) {
    const valid = inputs.filter(file => /^image\/(png|jpeg|webp)$/.test(file.type))
    importError = inputs.length === valid.length ? '' : 'Unsupported files skipped. Choose PNG, JPEG or WebP.'
    if (!valid.length) return
    filter = 'all'
    if (!batch) batch = `${new Date().toISOString()}_${crypto.randomUUID()}`
    // add publishes synchronously in import order. The record count, unlike
    // the original import index, stays dense after a partial restore.
    const offset = records.size
    queue.add(valid)
    valid.forEach((file, i) => files.set(items[offset + i].id, file))
  }

  function paste(event: ClipboardEvent) {
    if (busy || event.defaultPrevented || document.querySelector('dialog[open]')) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return
    const pasted = Array.from(event.clipboardData?.files ?? [])
    if (!pasted.some(file => file.type.startsWith('image/'))) return
    event.preventDefault()
    add(pasted)
  }

  async function start() {
    paused = false
    if (loading) return
    failure = ''
    if (!engine) {
      notice = ''
      loading = true
      try {
        const assets = await loadAssets('small', (loaded, total) => {
          progress = Math.floor(100 * loaded / total)
        })
        engine = await openLocal(assets, message => notice = message)
      } catch (error) {
        failure = error instanceof EngineError ? error.message
          : `Could not load the local model: ${error instanceof Error ? error.message : 'Unknown error'}. Check your connection and browser cache, then start again.`
        return
      } finally {
        loading = false
        void refreshOffline()
      }
    }
    if (destroyed) await worker.dispose()
    else if (!paused && queued) queue.start()
  }

  function pause() {
    paused = true
    queue.pause()
  }

  function cancel() {
    paused = false
    failure = ''
    queue.cancel()
  }

  function retry(item: Item) {
    if (!files.has(item.id)) return
    if (edits.has(item.id) && !confirm('Retry this image and discard its edits?')) return
    const autoStart = !queued && !paused
    edits.delete(item.id)
    filter = 'all'
    selectedId = item.id
    queue.retry(item.id, files.get(item.id))
    if (autoStart) void start()
  }

  function reattach() {
    const item = records.get(attachId)
    const file = attachment.files?.[0]
    attachment.value = ''
    if (!file || !item || item.id !== selected?.id) return
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      importError = 'Choose a PNG, JPEG or WebP image.'
      return
    }
    if (item.name !== file.name && !confirm(`Use ${file.name} as the source for #${item.index + 1} · ${item.name}?`)) return
    importError = ''
    files.set(item.id, file)
    if (!item.result) queue.retry(item.id, file)
  }

  function leaveBatch() {
    return !(edits.size || saveFailed || cleared || saving) ||
      confirm('Leave this batch? Unsaved changes will be lost. Export first to keep them.')
  }

  function replaceBatch(id = '', rows: Item[] = []) {
    // Do not publish cancellation for the batch we are leaving. Its queued
    // items should reopen as needs-file rather than cancelled.
    queue = makeQueue()
    records.clear()
    files.clear()
    edits.clear()
    batch = id
    cleared = saveFailed = false
    filter = 'all'
    failure = notice = importError = selectedId = ''
    paused = false
    // Keep edits out of the queue's copy so a retry cannot resurrect one.
    restoring = true
    try {
      queue.restore(rows.map(({ edit, ...item }) => {
        if (edit !== undefined) edits.set(item.id, edit)
        return item
      }))
    } finally {
      restoring = false
    }
  }

  function clear() {
    cleared = !!batch
    return clearHistory()
  }

  function withEdit(item: Item): Item {
    return edits.has(item.id) ? { ...item, edit: edits.get(item.id) } : item
  }

  function download(format: 'txt' | 'json') {
    const content = serialize(items.map(withEdit), format)
    const type = format === 'json' ? 'application/json' : 'text/plain'
    const href = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
    const link = document.createElement('a')
    link.href = href
    link.download = `ocr-studio.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  const busy = $derived(loading || running || inFlight)
  const status = $derived.by(() => {
    if (!queued && !running) return counts.cancelled || counts['needs-file'] ? 'Partial' : 'Complete'
    if (paused) return running ? 'Pausing after this image' : 'Paused'
    if (loading) return progress === 100 ? 'Preparing model' : `Loading model ${progress}%`
    if (running) return 'Processing'
    return inFlight ? 'Waiting' : 'Ready'
  })
</script>

<svelte:window onpaste={paste} onbeforeunload={event => { if (saving || saveFailed || cleared) event.preventDefault() }}
  onoffline={() => refreshOffline()} onfocus={() => { if (!checking && !loading) void refreshOffline() }}/>

<History {busy} {batch} {leaveBatch} {replaceBatch} {clear}>
  {#snippet header(trigger)}
    <header>
      <div class="brand"><img src="/ocr-studio.svg" alt="" width="34" height="34"/>OCR Studio</div>
      <div class="utility">
        <span><Icon name="shield" size={17}/> {availability === 'ready' ? 'Offline ready' : 'This device'}</span>
        {@render trigger()}
        <button class="plain" onclick={() => help.showModal()}><Icon name="help"/> Help</button>
      </div>
    </header>
  {/snippet}
</History>
<dialog bind:this={help} aria-label="OCR Studio help">
  <div class="split">
    <h2>Using OCR Studio</h2>
    <button class="plain" aria-label="Close help" onclick={() => help.close()}><Icon name="close"/></button>
  </div>
  <h3>Extract</h3>
  <p>Choose or paste PNG, JPEG or WebP images, then start extraction. Keep this tab open. Printed English, Simplified and Traditional Chinese, Japanese and Indonesian can appear together.</p>
  <h3>Review &amp; export</h3>
  <p>Use ↑ and ↓ in the file list. Select a line to locate it in the original. Check uncertain lines (missing scores or below 80%) and correct mistakes or reading order in the editor.</p>
  <p>TXT uses your edits. JSON also keeps the original lines, positions and scores. Both export the whole batch, even when filtered.</p>
  <h3>Privacy</h3>
  <p>From URL contacts the image host only when you select Add image. The link isn’t saved.</p>
  <p>Recognition runs on this device. Your images, filenames and text are not uploaded. Filenames, text and edits stay in this browser until cleared in History. Export before closing this tab.</p>
  <p>The browser downloads the model on first use. Wait for Offline ready before disconnecting. Clearing site data also removes offline files.</p>
  {#if import.meta.env.PROD && availability !== 'ready'}
    <p><button disabled={checking || loading} onclick={() => refreshOffline(true)}>Download offline files</button></p>
  {/if}
</dialog>

<input hidden type="file" multiple aria-label="Add images" accept="image/png,image/jpeg,image/webp"
  bind:this={input} onchange={() => { add(Array.from(input.files ?? [])); input.value = '' }}/>
<input hidden type="file" aria-label="Select original" accept="image/png,image/jpeg,image/webp"
  bind:this={attachment} onchange={reattach}/>
<div class={['workspace', { batch: items.length > 0 }]}>
  {#if availability === 'incomplete' && !loading}
    <p>Offline files unavailable. Check your connection and browser storage.
      <button class="plain" disabled={checking} onclick={() => refreshOffline(true)}>Retry offline download</button>
    </p>
  {/if}
  {#if cleared || saveFailed}
    <p role="alert">{cleared ? 'History saving is off for this batch.' : 'History could not be saved. Check browser storage.'} Export before closing this tab.</p>
  {/if}
  {#if importError}<p role="alert">{importError}</p>{/if}
  {#if !items.length}
    <Import choose={() => input.click()} {add}/>
    <p class="retention">Filenames, text and edits stay in this browser until cleared in History. Images aren’t saved.</p>
  {:else}
    <div class="split title">
      <h1>Extract text</h1>
      <button class="plain" disabled={busy} onclick={() => { if (leaveBatch()) replaceBatch() }}>New batch</button>
      <div class="actions">
        <small class="paste-hint">Paste <kbd>Ctrl + V</kbd></small>
        <button disabled={busy} onclick={() => input.click()}><Icon name="plus"/> Add more</button>
        <ImageLink {add} disabled={busy}/>
      </div>
    </div>
    <div class="bar">
      <div>
        <p role="status">
          {status} · {processed} of {items.length}
          {#if counts.failed} · {counts.failed} {counts.failed === 1 ? 'error' : 'errors'}{/if}
          {#if counts.cancelled} · {counts.cancelled} cancelled{/if}
          {#if counts['needs-file']} · {counts['needs-file']} need a file{/if}
          {#if notice}<small> · {notice}</small>{/if}
        </p>
        {#if running || queued}
          <progress max={loading ? 100 : items.length} value={loading ? progress : processed} aria-label={loading ? 'Model loading' : 'Batch progress'}></progress>
          <small>Keep this tab open.</small>
        {:else}
          <small>{counts.failed || counts.cancelled || counts['needs-file'] ? 'Partial export' : 'Ready to export'} · All files in import order</small>
        {/if}
      </div>
      <div class="actions">
        {#if queued || running}
          {#if paused}
            <button class="primary" onclick={start}>Resume</button>
          {:else if loading || running || inFlight}
            <button onclick={pause}><Icon name="pause"/> Pause</button>
          {:else}
            <button class="primary" onclick={start}>Start extraction <Icon name="arrow"/></button>
          {/if}
          <button class="plain" onclick={cancel}>Cancel</button>
        {/if}
        <button class={{ primary: !queued && !running }} onclick={() => download('txt')}><Icon name="download"/> Export TXT</button>
        <button onclick={() => download('json')}><Icon name="download"/> Export JSON</button>
      </div>
    </div>
    {#if failure && selected?.error !== failure}<p role="alert">{failure}</p>{/if}
    <div class="panels">
      <FileList items={visible} {files} {filter} {edits} selectedId={selected?.id}
        select={id => selectedId = id} change={value => { filter = value; selectedId = '' }}/>
      {#if selected}
        <section class="detail">
          <div class="split detail-head">
            <h2 title={selected.name}>#{selected.index + 1} · {selected.name}</h2>
            {#if selected.result}<small>{selected.result.device === 'webgpu' ? 'WebGPU' : 'CPU (WASM)'}</small>{/if}
            {#if !files.has(selected.id)}
              <button class="plain" disabled={busy} onclick={() => { attachId = selected.id; attachment.click() }}>
                <Icon name="upload" size={16}/>Reattach image
              </button>
            {:else}
              <button class="plain" onclick={() => retry(selected)} disabled={selected.state === 'running' || selected.state === 'queued' || running}>
                <Icon name="retry" size={16}/>Retry
              </button>
            {/if}
          </div>
          {#key selected.id + ':' + selected.attempt}
            <Review item={withEdit(selected)} file={files.get(selected.id)} onEdit={text => edit(selected, text)}/>
          {/key}
        </section>
      {:else}
        <p class="no-files">No images match this filter.</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .retention { margin-top: 12px; font-size: 14px }
  @media (max-width: 520px) {
    header { height: auto; min-height: 64px; flex-wrap: wrap; gap: 0; padding-block: 6px }
    .utility { flex-wrap: wrap }
    .utility span { border: none; padding: 0 }
  }
</style>
