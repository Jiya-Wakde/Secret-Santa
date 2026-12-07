import { describe, expect, it } from 'vitest'
import { withTimeout } from '../src/utils/withTimeout'

describe('withTimeout', () => {
  it('returns a promise result before the deadline', async () => {
    await expect(withTimeout(Promise.resolve('ready'), 100, 'timed out')).resolves.toBe('ready')
  })

  it('rejects a request that never settles', async () => {
    await expect(withTimeout(new Promise(() => {}), 5, 'readiness timed out'))
      .rejects.toThrow('readiness timed out')
  })
})
