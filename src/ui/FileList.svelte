<script lang="ts">
  import { tick } from 'svelte'
  import type { Item } from '../batch/types'
  import { filters, labels } from './flags'

  let { items, files, filter, edits, selectedId, select, change }: {
    items: Item[]
    files: ReadonlyMap<string, File>
    filter: keyof typeof filters
    edits: ReadonlyMap<string, string>
    selectedId?: string
    select: (id: string) => void
    change: (value: keyof typeof filters) => void
  } = $props()

  const row = 68
  const entered = new Set<string>()

  function enterOnce(node: HTMLElement, id: string) {
    if (entered.has(id)) return
    entered.add(id)
    node.classList.add('enter')
    node.addEventListener('animationend', () => node.classList.remove('enter'), { once: true })
  }

  let list: HTMLDivElement
  let height = $state(0)
  let top = $state(0)
  const start = $derived(Math.floor(top / row))
  const end = $derived(Math.ceil((top + height) / row))

  async function navigate(event: KeyboardEvent, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowDown': next = Math.min(index + 1, items.length - 1); break
      case 'ArrowUp': next = Math.max(index - 1, 0); break
      case 'Home': next = 0; break
      case 'End': next = items.length - 1; break
      default: return
    }
    event.preventDefault()
    select(items[next].id)
    if (next * row < top) list.scrollTop = next * row
    else if ((next + 1) * row > top + height) list.scrollTop = (next + 1) * row - height
    top = list.scrollTop
    await tick()
    list.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({ preventScroll: true })
  }

  function thumbnail(canvas: HTMLCanvasElement, file?: File) {
    if (!file) return
    let mounted = true
    createImageBitmap(file, { resizeWidth: canvas.width, resizeQuality: 'low' })
      .then(bitmap => {
        if (mounted) {
          const size = canvas.width
          const scale = size / Math.max(bitmap.width, bitmap.height)
          const w = bitmap.width * scale
          const h = bitmap.height * scale
          canvas.getContext('2d')?.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h)
        }
        bitmap.close()
      }).catch(() => { /* A corrupt image still needs a selectable row. */ })
    return () => { mounted = false }
  }
</script>

<aside>
  <div class="split files-head">
    <h2>Files <small>{items.length}</small></h2>
    <select aria-label="Filter files" value={filter} onchange={event => {
      list.scrollTop = top = 0
      change(event.currentTarget.value as keyof typeof filters)
    }}>
      <option value="all">All files</option>
      <option value="uncertain">Uncertain</option>
      <option value="empty">Empty</option>
      <option value="error">Errors</option>
    </select>
  </div>
  <div class={['file-list', { single: items.length === 1 }]} bind:this={list} bind:clientHeight={height} onscroll={() => top = list.scrollTop}>
    <div style:height="{items.length * row}px" style:padding-top="{start * row}px">
      {#each items.slice(start, end) as item, i (item.id)}
        <button class={["file", { processing: item.state === "running" }]} style:height="{row}px" data-item-id={item.id} aria-current={selectedId === item.id}
          onclick={() => select(item.id)} onkeydown={event => navigate(event, start + i)}
          {@attach node => enterOnce(node, item.id)}>
          <canvas width="84" height="84" aria-hidden="true" {@attach node => thumbnail(node, files.get(item.id))}></canvas>
          <span>
            <strong title={item.name}>{item.index + 1}. {item.name}</strong>
            <small class={{ warning: item.error || filters.uncertain(item) }}>
              {#if item.state === 'done'}
                <svg class="done-check" width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              {/if}
              {labels[item.state]}{edits.has(item.id) ? ' · Edited' : ''}{filters.uncertain(item) ? ' · Uncertain' : ''}
            </small>
          </span>
        </button>
      {/each}
    </div>
  </div>
</aside>
