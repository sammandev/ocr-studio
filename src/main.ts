import { mount } from 'svelte'
import App from './App.svelte'

type Availability = 'ready' | 'cold' | 'incomplete'

async function checkOffline(repair = false): Promise<Availability> {
  if (!import.meta.env.PROD) return 'cold'
  let timer: number | undefined
  const channel = new MessageChannel()
  const listener = new AbortController()
  try {
    const workers = navigator.serviceWorker
    if (!workers || !window.caches) return 'incomplete'
    return await new Promise<Availability>((resolve, reject) => {
      timer = window.setTimeout(() => resolve('incomplete'), 30_000)
      channel.port1.onmessage = event => resolve(event.data)
      const send = () => {
        const worker = workers.controller
        if (worker) worker.postMessage({ entry: new URL(import.meta.url).pathname, repair }, [channel.port2])
        else resolve('incomplete')
      }
      if (workers.controller) return send()
      workers.addEventListener('controllerchange', send, { once: true, signal: listener.signal })
      workers.register('/sw.js', { updateViaCache: 'none' }).then(({ installing }) => {
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'redundant') resolve('incomplete')
        }, { signal: listener.signal })
      }).catch(reject)
    })
  } catch {
    return 'incomplete'
  } finally {
    clearTimeout(timer)
    listener.abort()
    channel.port1.close()
  }
}

mount(App, { target: document.querySelector('#app')!, props: { checkOffline } })
