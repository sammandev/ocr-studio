<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { ImageReply } from '../image-link.worker'
  import Icon from './Icon.svelte'

  let { add, disabled }: { add: (files: File[]) => void; disabled: boolean } = $props()
  let dialog: HTMLDialogElement
  let input: HTMLInputElement
  let active = $state.raw<Worker>()
  let timer: number | undefined
  let error = $state('')

  function stop() {
    clearTimeout(timer)
    active?.terminate()
    active = undefined
  }
  onDestroy(stop)

  function close() {
    stop()
    input.value = ''
    error = ''
    dialog.close()
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    if (active || disabled) return
    error = ''
    const failed = 'Could not load the image. Copy and paste the image instead.'
    try {
      const worker = new Worker(new URL('../image-link.worker.ts', import.meta.url), { type: 'module' })
      active = worker
      function finish(reply: ImageReply) {
        if (worker !== active || !dialog.open) return
        if ('error' in reply) {
          stop()
          error = reply.error
        } else {
          close()
          if (!disabled) add([reply.file])
        }
      }
      worker.onmessage = (event: MessageEvent<ImageReply>) => finish(event.data)
      worker.onerror = worker.onmessageerror = () => finish({ error: failed })
      timer = window.setTimeout(() => finish({ error: 'Download timed out. Try again or paste the image.' }), 30_000)
      worker.postMessage(input.value.trim())
    } catch {
      stop()
      error = failed
    }
  }
</script>

<button {disabled} onclick={() => dialog.showModal()}><Icon name="link"/> From URL</button>
<dialog bind:this={dialog} aria-label="From URL" oncancel={close}>
  <h2>From URL</h2>
  <p>Selecting Add image contacts the image host. No cookies, saved data or referring page are sent. The link isn’t saved.</p>
  <form novalidate autocomplete="off" onsubmit={submit}>
    <label>Image URL
      <input bind:this={input} type="url" placeholder="https://" spellcheck="false" disabled={!!active}
        oninput={() => error = ''}/>
    </label>
    <small>PNG, JPEG or WebP up to 25 MiB</small>
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" onclick={close}>Cancel</button>
      <button class="primary" disabled={disabled || !!active}>{active ? 'Downloading…' : 'Add image'}</button>
    </div>
  </form>
</dialog>

<style>
  label { display: block; margin-top: 20px; font-size: 14px; font-weight: 650 }
  input {
    display: block; width: 100%; margin: 6px 0; padding: 11px;
    border: 1px solid var(--input-border); border-radius: 9px;
    font-family: inherit; font-size: 16px; color: inherit;
  }
  .actions { justify-content: flex-end; margin-top: 20px }
</style>
