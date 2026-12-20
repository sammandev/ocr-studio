import { mount } from 'svelte'
import App from './App.svelte'

type Availability = 'ready' | 'cold' | 'incomplete' | 'update'

async function checkOffline(repair = false): Promise<Availability> {
  if (!import.meta.env.PROD) return 'cold'
  let timer: number | undefined
  const channel = new MessageChannel()
  const listener = new AbortController()
  try {
    const workers = navigator.serviceWorker
    if (!workers) return 'incomplete'
    return await new Promise<Availability>((resolve, reject) => {
      timer = window.setTimeout(() => resolve('incomplete'), 30_000)
      channel.port1.onmessage = event => resolve(event.data)
      const send = () => {
        const worker = workers.controller
        const revision = document.querySelector<HTMLMetaElement>('meta[name="ocr-release"]')?.content
        if (worker) worker.postMessage({ entry: new URL(import.meta.url).pathname, repair, revision }, [channel.port2])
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

// Ask the browser for a newer worker when the tab starts or regains focus
// or connectivity. Failures and offline periods are simply skipped.
async function requestUpdate() {
  const workers = navigator.serviceWorker
  if (!workers) return
  const registration = await workers.getRegistration()
  if (!registration) return
  const installing = registration.installing
  if (installing && installing.state !== 'redundant') {
    // An update check during the first install can abort the in-progress
    // worker, so wait for it to settle before asking for a newer one.
    await new Promise<void>(resolve => {
      const timer = window.setTimeout(resolve, 30_000)
      installing.addEventListener('statechange', () => {
        if (installing.state === 'activated' || installing.state === 'redundant') {
          window.clearTimeout(timer)
          resolve()
        }
      })
    })
  }
  // Never interrupt an installer that is still running after the wait.
  if (registration.installing) return
  if (registration.active || registration.waiting) {
    await registration.update()
  } else {
    // A failed first install drops the whole registration, so checking
    // for updates is impossible. Registering afresh installs whatever
    // release the server currently provides.
    await workers.register('/sw.js', { updateViaCache: 'none' })
  }
}

let updateCheck: Promise<void> | undefined
function checkUpdates() {
  if (!import.meta.env.PROD || !navigator.onLine) return
  updateCheck ??= requestUpdate()
    .catch(() => {})
    .finally(() => { updateCheck = undefined })
}

if (import.meta.env.PROD) {
  checkUpdates()
  window.addEventListener('online', checkUpdates)
  window.addEventListener('focus', checkUpdates)
}

mount(App, { target: document.querySelector('#app')!, props: { checkOffline } })
