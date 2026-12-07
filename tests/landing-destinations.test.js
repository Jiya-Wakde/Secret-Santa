import { describe, expect, it } from 'vitest'
import { getLandingDestinations } from '../src/utils/landingDestinations'

describe('landing create and join shortcuts', () => {
  it('routes guests to registration for creating and to the protected join flow', () => {
    expect(getLandingDestinations(null, false)).toEqual({ create: '/register?next=create', join: '/join' })
  })

  it('routes verified members directly to the group actions', () => {
    expect(getLandingDestinations({ id: 'friend' }, true)).toEqual({ create: '/groups/new', join: '/join' })
  })

  it('preserves the requested destination while an account is unverified', () => {
    expect(getLandingDestinations({ id: 'friend' }, false)).toEqual({ create: '/verify?next=create', join: '/verify?next=join' })
  })
})
