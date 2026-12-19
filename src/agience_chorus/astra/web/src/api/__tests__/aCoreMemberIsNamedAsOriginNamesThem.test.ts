/**
 * On an item only the core holds, Mantle lists its members with no name for a person who joined by
 * an invite. The sharing list asks Origin for the names of the people who claimed the caller's
 * invites, and names each such row so; a row Origin gives no name stays as Mantle listed it, and
 * a list Origin cannot answer is still shown.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { listGrantsAtCore } from '../authority'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const ROWS = [
  { id: 'g-owner', resource_id: 'W', grantee_type: 'user', grantee_id: 'me', name: 'Owner', can_admin: true },
  { id: 'g-b', resource_id: 'W', grantee_type: 'user', grantee_id: 'b-0857f2e1', can_read: true },
  { id: 'g-c', resource_id: 'W', grantee_type: 'user', grantee_id: 'c-599e03d8', can_read: true },
]

describe('a member of a core item', () => {
  it('is named as Origin names whoever claimed the caller\'s invite', async () => {
    const asked: { url: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      return new Response(JSON.stringify({ names: { 'b-0857f2e1': 'Role B' } }), { status: 200 })
    }))
    vi.spyOn(api, 'get').mockResolvedValue({ data: ROWS } as never)
    const rows = await listGrantsAtCore('W')
    expect(asked).toHaveLength(1)
    expect(asked[0].url).toMatch(/\/auth\/me\/authority\/invites\/claimed\/names$/)
    expect(asked[0].body).toEqual({ ids: ['b-0857f2e1', 'c-599e03d8'] })
    expect(rows.map((g) => g.name ?? null)).toEqual(['Owner', 'Role B', null])
  })

  it('is listed unnamed when Origin cannot answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    vi.spyOn(api, 'get').mockResolvedValue({ data: ROWS } as never)
    const rows = await listGrantsAtCore('W')
    expect(rows.map((g) => g.id)).toEqual(['g-owner', 'g-b', 'g-c'])
    expect(rows[1].name).toBeUndefined()
  })

  it('asks Origin nothing when every member has a name', async () => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    vi.spyOn(api, 'get').mockResolvedValue({ data: [ROWS[0]] } as never)
    await listGrantsAtCore('W')
    expect(fetched).not.toHaveBeenCalled()
  })
})
