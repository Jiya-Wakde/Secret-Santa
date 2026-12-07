import { describe, expect, it } from 'vitest'
import { getActiveAppServiceWorker } from '../src/services/serviceWorkerService'

const pageUrl = 'http://localhost:5173/profile'

describe('getActiveAppServiceWorker', () => {
  it('returns only a worker activated for a scope covering the current route', async () => {
    const registration = {
      scope: 'http://localhost:5173/',
      active: { state: 'activated' },
    }
    const serviceWorker = {
      getRegistration: async () => registration,
      ready: Promise.resolve(registration),
    }

    await expect(getActiveAppServiceWorker({ serviceWorker, pageUrl }))
      .resolves.toBe(registration)
  })

  it('waits for an installing worker to activate', async () => {
    const installing = { state: 'installing' }
    const registration = {
      scope: 'http://localhost:5173/',
      get active() { return installing.state === 'activated' ? installing : null },
      installing,
    }
    const ready = new Promise((resolve) => setTimeout(() => resolve(registration), 25))
    setTimeout(() => { installing.state = 'activated' }, 25)
    const serviceWorker = { getRegistration: async () => registration, ready }

    await expect(getActiveAppServiceWorker({
      serviceWorker, pageUrl, registrationTimeoutMs: 100, readyTimeoutMs: 100, pollIntervalMs: 5,
    })).resolves.toBe(registration)
  })

  it('reports a missing registration instead of waiting indefinitely', async () => {
    const serviceWorker = { getRegistration: async () => undefined, ready: new Promise(() => {}) }
    await expect(getActiveAppServiceWorker({
      serviceWorker, pageUrl, registrationTimeoutMs: 15, pollIntervalMs: 2,
    })).rejects.toThrow('No service-worker registration covers /profile')
  })

  it('rejects a registration whose scope does not cover the page', async () => {
    const registration = { scope: 'http://localhost:5173/other/', active: { state: 'activated' } }
    const serviceWorker = { getRegistration: async () => registration, ready: Promise.resolve(registration) }
    await expect(getActiveAppServiceWorker({ serviceWorker, pageUrl })).rejects.toThrow('does not cover this page')
  })
})
