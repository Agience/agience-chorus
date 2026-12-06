// A session route Origin does not answer fails in a bounded time, so a call that waits on a
// narrowed token (every call to Crystal) fails and says so, never waits for ever.
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SESSION_TOKEN_MS, sessionToken } from '../sessionToken'

describe('sessionToken', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('fails once Origin has not answered in its time', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const asked = sessionToken('https://origin.test', 'narrow', { audience: 'crystal' })
    const failed = expect(asked).rejects.toThrow(`Origin gave no token at narrow in ${SESSION_TOKEN_MS} ms`)
    await vi.advanceTimersByTimeAsync(SESSION_TOKEN_MS)
    await failed
  })

  it('answers the token Origin issues in time', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(
      JSON.stringify({ access_token: 'narrowed', expires_in: 300 }), { status: 200 }))))
    await expect(sessionToken('https://origin.test', 'narrow', { audience: 'crystal' }))
      .resolves.toEqual({ token: 'narrowed', expiresIn: 300 })
  })
})
