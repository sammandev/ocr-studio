<script lang="ts">
  const paths = {
    link: 'M10 6l2-2a5.65 5.65 0 0 1 8 8l-2 2M14 18l-2 2a5.65 5.65 0 0 1-8-8l2-2M8 16l8-8',
    shield: 'M12 2C9 4 6 5 4 5v6q0 7 8 11 8-4 8-11V5q-4-1-8-3ZM8.5 12l2.5 2.5 5-5',
    help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.2q-2 1-2 2.8m0 3h.01',
    upload: 'M12 16V3m-5 5 5-5 5 5M3 14v5q0 2 2 2h14q2 0 2-2v-5',
    download: 'M12 3v13m-5-5 5 5 5-5M3 14v5q0 2 2 2h14q2 0 2-2v-5',
    copy: 'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2ZM16 5q0-2-2-2H5q-2 0-2 2v9q0 2 2 2',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
    cloud: 'M6 17a5 5 0 0 1-.7-10 7 7 0 0 1 13.4 1 4.5 4.5 0 0 1-.7 9M12 11v11m-4-4 4 4 4-4',
    plus: 'M4 12h16M12 4v16',
    retry: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
    pause: 'M8 5v14M16 5v14',
    close: 'M6 6l12 12M18 6 6 18',
  }
  let { name, size = 18 }: { name: keyof typeof paths; size?: number } = $props()
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d={paths[name]} />
</svg>
