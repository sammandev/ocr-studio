<script lang="ts">
  import type { Item } from '../batch/types'
  import type { Layout } from '../ocr/types'
  import { order } from '../ocr/order'
  import { recognizedText } from '../batch/export'
  import { labels, uncertain } from './flags'
  import ResultActions from './ResultActions.svelte'

  let { item, file, onEdit }: {
    item: Item
    file: File | undefined
    onEdit: (text: string) => void
  } = $props()

  let lineId = $state('')
  let layout = $state<Layout | ''>('')
  let raw = $state<HTMLDivElement>()
  let unavailable = $state(false)
  const lines = $derived(item.result?.lines ?? [])
  const preview = $derived(layout ? recognizedText(order([...lines], layout)) : '')

  function source(image: HTMLImageElement, input: File) {
    const url = URL.createObjectURL(input)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }

  function locate(index: number) {
    lineId = lines[index].id
    raw?.children[index]?.scrollIntoView({ block: 'nearest' })
  }

  function apply() {
    if (item.edit !== undefined && !confirm('Replace the edited text with this reading order?')) return
    onEdit(preview)
    layout = ''
  }
</script>

<div class="review">
  <div class="source">
    <div class="split">
      <h3>Original image</h3>
      {#if item.result}<small class="mono">{item.result.width} × {item.result.height}</small>{/if}
    </div>
    <div class="stage">
      {#if file && !unavailable}
        <div class="image">
          <img alt="Selected original" {@attach image => source(image, file!)} onerror={() => unavailable = true}/>
          {#if item.state === 'running'}<div class="scanline" aria-hidden="true"></div>{/if}
          {#if item.result && lines.length}
            <svg viewBox="0 0 {item.result.width} {item.result.height}" aria-label="Detected lines">
              {#each lines as line, i (line.id)}
                <polygon points={line.quad.join(' ')} class={{ selected: line.id === lineId, uncertain: uncertain(line) }}
                  role="button" aria-label="Locate line {i + 1}" tabindex="0" onclick={() => locate(i)}
                  onkeydown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      locate(i)
                    }
                  }}/>
              {/each}
            </svg>
          {/if}
        </div>
      {:else}
        <p>Preview unavailable</p>
      {/if}
    </div>
  </div>
  {#if item.result}
    <div class="text-panel">
      <div class="split">
        <h3>Original text</h3>
        <small>{lines.length} {lines.length === 1 ? 'line' : 'lines'}</small>
      </div>
      <div class="raw" role="group" aria-label="Original text" bind:this={raw}>
        {#each lines as line (line.id)}
          <button aria-pressed={line.id === lineId} onclick={() => lineId = line.id}>
            <span>{line.text}</span>
            <small class={['mono', { warning: uncertain(line) }]}>
              {uncertain(line) ? 'Check · ' : ''}{line.score == null ? 'No score' : `${(line.score * 100).toFixed(1)}%`}
            </small>
          </button>
        {:else}
          <p>No text detected</p>
        {/each}
      </div>
      <div class="split">
        <h3><label for="editor">Editable text</label></h3>
        {#if item.edit !== undefined}<small>Edited</small>{/if}
      </div>
      <textarea id="editor" rows="5" spellcheck="false" autocomplete="off" translate="no"
        value={item.edit ?? recognizedText(lines)} oninput={event => onEdit(event.currentTarget.value)}></textarea>
      <ResultActions items={[item]} all={false}/>
      {#if lines.length > 1}
        <label class="split order">Reading order
          <select bind:value={layout}>
            <option value="">Preview…</option>
            <option value="columns">Columns</option>
            <option value="rows">Rows</option>
            <option value="vertical">Vertical (right to left)</option>
          </select>
        </label>
        {#if layout}
          <pre aria-label="Order preview">{preview}</pre>
          <button onclick={apply}>Apply order</button>
        {/if}
      {/if}
    </div>
  {:else}
    <div class="placeholder">
      <h3>{labels[item.state]}</h3>
      {#if item.error}
        <p role="alert">{item.error}</p>
      {:else if item.state === 'cancelled'}
        <p>Retry to extract text from this image.</p>
      {:else}
        <p>Text will appear here for review.</p>
      {/if}
      <ResultActions items={[item]} all={false}/>
    </div>
  {/if}
</div>
