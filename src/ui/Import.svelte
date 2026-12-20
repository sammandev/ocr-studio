<script lang="ts">
  import sample from '../../evaluation/mixed.png'
  import Icon from './Icon.svelte'
  import ImageLink from './ImageLink.svelte'
  import Illustration from './Illustration.svelte'

  let { choose, add }: { choose: () => void; add: (files: File[]) => void } = $props()
  let dragging = $state(false)
  let loading = $state(false)
  let failed = $state(false)

  async function example() {
    loading = true
    try {
      const response = await fetch(sample, { mode: 'same-origin' })
      if (!response.ok) throw new Error()
      add([new File([await response.blob()], 'mixed.png', { type: 'image/png' })])
    } catch {
      failed = true
    } finally {
      loading = false
    }
  }
</script>

<h1>Extract text</h1>
<p class="intro">Turn a batch of images into editable text. Recognition runs on your device.</p>
<section aria-label="Import images" class={['drop', { dragging }]}
  ondragover={event => { event.preventDefault(); dragging = true }}
  ondragleave={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragging = false
  }}
  ondrop={event => {
    event.preventDefault()
    dragging = false
    if (event.dataTransfer) add(Array.from(event.dataTransfer.files))
  }}>
  <Illustration />
  {#if dragging}<div class="scanbeam" aria-hidden="true"></div>{/if}
  <h2>{dragging ? 'Release to add images' : 'Drop images here'}</h2>
  <div class="formats">PNG <span>·</span> JPEG <span>·</span> WebP</div>
  <div class="actions import-actions">
    <button class="primary choose" onclick={choose}><Icon name="upload" size={20}/> Choose images</button>
    <ImageLink {add} disabled={loading}/>
  </div>
  <small class="paste-hint">Or paste an image with <kbd>Ctrl + V</kbd></small>
  <button class="sample" onclick={example} disabled={loading}>Try a sample <Icon name="arrow" size={16}/></button>
  {#if failed}<p role="alert">Sample unavailable. Choose a local image instead.</p>{/if}
</section>
<div class="notes">
  <p><Icon name="globe"/> English, Chinese (Simplified &amp; Traditional), Japanese and Indonesian</p>
  <p><Icon name="cloud"/> 31 MB model download on first use</p>
</div>
