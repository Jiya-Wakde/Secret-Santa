import { describe, expect, it } from 'vitest'
import { getPushUiState } from '../src/utils/pushState'

const configured = {
  supported: true,
  permission: 'default',
  publicKeyConfigured: true,
  serviceReady: true,
  hasSavedSubscription: false,
}

describe('push notification settings state', () => {
  it('reports unsupported browsers', () => {
    expect(getPushUiState({ ...configured, supported: false })).toBe('unsupported')
  })

  it('reports blocked permission', () => {
    expect(getPushUiState({ ...configured, permission: 'denied' })).toBe('blocked')
  })

  it('reports missing frontend or server configuration', () => {
    expect(getPushUiState({ ...configured, publicKeyConfigured: false })).toBe('setup-incomplete')
    expect(getPushUiState({ ...configured, serviceReady: false })).toBe('setup-incomplete')
  })

  it('marks notifications enabled only with granted permission and a saved subscription', () => {
    expect(getPushUiState({ ...configured, permission: 'granted', hasSavedSubscription: false })).toBe('available')
    expect(getPushUiState({ ...configured, permission: 'granted', hasSavedSubscription: true })).toBe('enabled')
  })

  it('offers enabling when configured but no saved subscription exists', () => {
    expect(getPushUiState(configured)).toBe('available')
  })
})
