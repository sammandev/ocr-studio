<script lang="ts">
  import { onDestroy } from 'svelte'
  import { complete, plainText, serialize } from '../batch/export'
  import type { Item } from '../batch/types'
  import Icon from './Icon.svelte'

  let { items, all }: { items: Item[]; all: boolean } = $props()
  const canCopy = $derived(items.some(item =>
    complete(item) && (item.edit ?? item.result?.lines.some(line => line.text))))
  let copied = $state(false)
  let manual = $state('')
  let timer: number | undefined
  onDestroy(() => clearTimeout(timer))

  async function copy() {
    const text = plainText(items)
    if (!text) return
    clearTimeout(timer)
    copied = false
    try {
      await navigator.clipboard.writeText(text)
      copied = true
      timer = window.setTimeout(() => copied = false, 2000)
    } catch {
      manual = text
    }
  }

  function showManual(dialog: HTMLDialogElement) {
    dialog.showModal()
    dialog.querySelector('textarea')?.select()
  }

  function filename({ index, name }: Item) {
    const stem = name.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/, '')
      .replace(/[<>:"|?*\x00-\x1f]/g, '_').trim()
    return `${index + 1}-${stem || 'image'}`
  }

  function download(format: 'txt' | 'json') {
    const content = !all && format === 'txt' && complete(items[0])
      ? plainText(items) : serialize(items, format)
    const type = format === 'json' ? 'application/json' : 'text/plain'
    const href = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
    const link = document.createElement('a')
    link.href = href
    link.download = `${all ? 'ocr-studio' : filename(items[0])}.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
</script>

<div class="result-actions" role="group" aria-label={all ? 'All images' : 'Selected image'}>
  <button class="primary copy-action" disabled={!canCopy} onclick={copy}>
    {#if copied}
      <svg class="copied-check" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>{all ? 'Copied all' : 'Copied'}
    {:else}
      <Icon name="copy" size={16}/>{all ? 'Copy all' : 'Copy'}
    {/if}
  </button>
  <div class="downloads">
    <button onclick={() => download('txt')}><Icon name="download" size={16}/>{all ? 'Download all TXT' : 'Download TXT'}</button>
    <button onclick={() => download('json')}><Icon name="download" size={16}/>{all ? 'Download all JSON' : 'Download JSON'}</button>
  </div>
  <small class="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</small>
</div>

{#if manual}
  <dialog {@attach showManual} aria-label="Copy manually" onclose={() => manual = ''}>
    <h2>Copy manually</h2>
    <p>Clipboard access is unavailable. Copy the selected text instead.</p>
    <textarea aria-label="Copy manually" readonly rows="6" spellcheck="false"
      translate="no" value={manual}></textarea>
    <form method="dialog"><button>Close</button></form>
  </dialog>
{/if}
