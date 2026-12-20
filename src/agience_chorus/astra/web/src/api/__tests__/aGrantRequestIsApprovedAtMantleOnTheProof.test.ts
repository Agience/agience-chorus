/**
 * A grant request waiting on the person is listed by Mantle, with the entry its approval writes.
 * Approve proves exactly that entry in the person's Origin session and sends the proof with the
 * approval; Decline refuses it, with no proof.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { answerGrantRequest, waitingGrantRequests } from '../grantRequests'

const ENTRY = { kind: 'grant', grant_id: 'r-1', grantee_id: 'persona', grantee_type: 'user',
                resource_id: 'S', actions: ['read'], effect: 'allow', state: 'active',
                expires_at: null, target: null, max_claims: null }
const REQUEST = { id: 'r-1', resource_id: 'S', name: 'Mail secret', entry: ENTRY }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a grant request', () => {
  it('is listed from Mantle', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [REQUEST] } } as never)
    expect(await waitingGrantRequests()).toEqual([REQUEST])
    expect(get.mock.calls[0][0]).toBe('/grants/requests')
  })

  it('is approved at Mantle on the proof Origin gives for its entry', async () => {
    const origin: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      origin.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ proof: 'proof-1' }), { status: 200 })
    }))
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { state: 'active' } } as never)

    await answerGrantRequest(REQUEST, 'approve')

    expect(origin).toHaveLength(1)
    expect(origin[0].url).toMatch(/\/auth\/me\/authority\/grant-proof$/)
    expect(origin[0].body).toEqual({ entry: ENTRY })
    expect(post.mock.calls[0][0]).toBe('/grants/requests/r-1/approve')
    expect(post.mock.calls[0][2]).toEqual({ headers: { 'X-Grant-Proof': 'proof-1' } })
  })

  it('is declined at Mantle with no proof', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { state: 'refused' } } as never)
    await answerGrantRequest(REQUEST, 'decline')
    expect(fetch).not.toHaveBeenCalled()
    expect(post.mock.calls[0][0]).toBe('/grants/requests/r-1/refuse')
  })
})
