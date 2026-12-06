import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../auth/mantleToken', () => ({ mantleTokenFor: vi.fn(async () => 'for-mantle') }))

import api, { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS, isTimeout } from '../api'
import { recordRequests } from './requestRecorder'

type Seen = { method?: string; timeout?: number }

describe('a write waits longer than a read', () => {
  let seen: Seen[]
  let restore: () => void

  beforeEach(() => { ({ requests: seen, restore } = recordRequests(() => ({}))) })
  afterEach(() => restore())

  it('a read waits the read timeout; every write waits the write timeout', async () => {
    await api.get('/artifacts/a')
    await api.post('/artifacts', {})
    await api.patch('/artifacts/a', {})
    await api.put('/artifacts/a', {})
    await api.delete('/artifacts/a')
    expect(seen.map((c) => [c.method, c.timeout])).toEqual([
      ['get', READ_TIMEOUT_MS], ['post', WRITE_TIMEOUT_MS], ['patch', WRITE_TIMEOUT_MS],
      ['put', WRITE_TIMEOUT_MS], ['delete', WRITE_TIMEOUT_MS]])
    expect(WRITE_TIMEOUT_MS).toBeGreaterThan(READ_TIMEOUT_MS)
  })

  it("a call's own timeout wins", async () => {
    await api.post('/agents/invoke', {}, { timeout: 0 })
    expect(seen[0].timeout).toBe(0)
  })
})

describe('isTimeout', () => {
  it('is a call the page stopped waiting for, never one the server answered', () => {
    expect(isTimeout({ code: 'ECONNABORTED' })).toBe(true)
    expect(isTimeout({ code: 'ETIMEDOUT' })).toBe(true)
    expect(isTimeout({ code: 'ECONNABORTED', response: { status: 504 } })).toBe(false)
    expect(isTimeout(new Error('Network Error'))).toBe(false)
    expect(isTimeout(null)).toBe(false)
  })
})
