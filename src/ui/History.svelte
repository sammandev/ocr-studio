<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Item } from '../batch/types'
  import { listBatches, restore } from '../history'
  import Icon from './Icon.svelte'

  let { header, busy, batch, leaveBatch, replaceBatch, clear }: {
    header: Snippet<[Snippet]>
    busy: boolean
    batch: string
    leaveBatch: () => boolean
    replaceBatch: (id: string, rows: Item[]) => void
    clear: () => Promise<void>
  } = $props()

  let dialog: HTMLDialogElement
  let batches = $state.raw<string[]>()
  let error = $state('')
  let changing = $state(false)
  let listRequest = 0

  async function showHistory() {
    dialog.showModal()
    const request = ++listRequest
    batches = undefined
    error = ''
    try {
      const ids = await listBatches()
      if (request === listRequest) batches = ids
    } catch {
      if (request === listRequest) error = 'History unavailable. Check browser storage permissions.'
    }
  }

  async function openBatch(id: string) {
    if (busy || changing || !leaveBatch()) return
    const source = batch
    changing = true
    try {
      const rows = await restore(id)
      // An outstanding file selection can complete even with the dialog open.
      if (batch !== source || busy || !dialog.open) return
      if (!rows.length) throw new Error()
      replaceBatch(id, rows)
      dialog.close()
    } catch {
      if (batch === source) error = 'Could not restore this batch. Check browser storage.'
    } finally {
      changing = false
    }
  }

  async function confirmClear() {
    if (!confirm('Clear all saved history? The open batch will stay available for export but will no longer be saved.')) return
    ++listRequest
    changing = true
    try {
      await clear()
      error = ''
      batches = []
    } catch {
      error = 'Could not clear history. Check browser storage permissions and try again.'
    } finally {
      changing = false
    }
  }
</script>

<svelte:window onbeforeunload={event => { if (changing) event.preventDefault() }}/>

{#snippet trigger()}
  <button class="plain" onclick={showHistory}>History</button>
{/snippet}

<!-- Keep the dialog outside the toolbar's button and typography rules. -->
{@render header(trigger)}
<dialog bind:this={dialog} aria-label="History" oncancel={event => { if (changing) event.preventDefault() }}>
  <div class="split">
    <h2>History</h2>
    <button class="plain" aria-label="Close history" disabled={changing} onclick={() => dialog.close()}><Icon name="close"/></button>
  </div>
  <p>Filenames, text and edits stay in this browser until cleared. Images aren’t saved. Reattach each original to preview it or finish extraction.</p>
  <p>Private browsing and storage limits can remove history. Export important results.</p>
  {#if error}
    <p role="alert">{error}</p>
  {:else if !batches}
    <p>Loading history…</p>
  {:else}
    {#each batches as id (id)}
      <p><button disabled={changing || busy || id === batch} onclick={() => openBatch(id)}>
        {id === batch ? 'Open batch' : 'Restore batch'} · {new Date(id.split('_')[0]).toLocaleString()}
      </button></p>
    {:else}
      <p>No saved batches.</p>
    {/each}
  {/if}
  <p><button class="plain" disabled={changing} onclick={confirmClear}>Clear history</button></p>
</dialog>
