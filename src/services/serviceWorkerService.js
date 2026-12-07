import { withTimeout } from '../utils/withTimeout'

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

export async function getActiveAppServiceWorker({
  serviceWorker = navigator.serviceWorker,
  pageUrl = window.location.href,
  registrationTimeoutMs = 6000,
  readyTimeoutMs = 2500,
  pollIntervalMs = 100,
} = {}) {
  const deadline = Date.now() + registrationTimeoutMs
  let registration = null

  while (Date.now() < deadline) {
    registration = await withTimeout(
      serviceWorker.getRegistration(),
      Math.min(1500, Math.max(1, deadline - Date.now())),
      'Could not query the app service-worker registration.',
    )

    if (registration) {
      const page = new URL(pageUrl)
      const scope = new URL(registration.scope)
      if (scope.origin !== page.origin || !page.pathname.startsWith(scope.pathname)) {
        throw new Error(`The service-worker scope ${scope.pathname} does not cover this page.`)
      }

      const activeState = registration.active?.state
      if (activeState === 'activated') {
        const readyRegistration = await withTimeout(
          serviceWorker.ready,
          readyTimeoutMs,
          'An active service worker exists, but navigator.serviceWorker.ready did not resolve.',
        )
        if (readyRegistration.scope !== registration.scope) {
          throw new Error('The ready service worker does not match the app registration scope.')
        }
        return readyRegistration
      }

      const worker = registration.installing || registration.waiting || registration.active
      if (worker?.state === 'redundant') {
        throw new Error('The app service worker became redundant before activation. Check the browser console for its install error.')
      }
    }

    await wait(Math.min(pollIntervalMs, Math.max(0, deadline - Date.now())))
  }

  if (!registration) {
    const devWorkerHint = import.meta.env.DEV ? ' Vite should register /dev-sw.js?dev-sw as a module worker.' : ''
    throw new Error(`No service-worker registration covers ${new URL(pageUrl).pathname}.${devWorkerHint} Restart the Vite server and reload.`)
  }

  const states = ['installing', 'waiting', 'active']
    .map((slot) => `${slot}=${registration[slot]?.state || 'none'}`)
    .join(', ')
  throw new Error(`The service worker did not activate within ${registrationTimeoutMs} ms (${states}). Check the browser console for the worker install error.`)
}
