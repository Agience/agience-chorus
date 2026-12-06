/**
 * B-5087: the sharing dialog lists the grants Mantle holds, and each row Origin's own record also
 * holds takes Origin's view of it: the person's name, an invite's claims, and a pending invite's
 * address and sent time. Origin gives those two only to an admin of the item, and Mantle lists to
 * an admin only, so a person who may share but not administer reads Origin's record and sees no
 * address. A change still names only a row Origin listed (round 13, H2).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { listGrants } from '../collections'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const MANTLE_ROWS = [
  { id: 'g-mal', resource_id: 'W', grantee_type: 'user', grantee_id: 'mal', can_read: true,
    can_admin: false, state: 'active', effect: 'allow' },
  { id: 'g-applied-only', resource_id: 'W', grantee_type: 'user', grantee_id: 'sam', can_read: true,
    state: 'active', effect: 'allow' },
]

function origin(grants: unknown[]) {
  const sent: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    sent.push(url)
    return new Response(JSON.stringify({ grants }), { status: 200 })
  }))
  return sent
}

const FROM_ORIGIN = '__fromOrigin'

describe('the sharing list', () => {
  it('is Mantle\'s, each row joined with Origin\'s name and invite fields by grant id', async () => {
    const sent = origin([
      { grant_id: 'g-mal', grantee_id: 'mal', grantee_type: 'user', resource_id: 'W',
        actions: ['read'], state: 'active', grantee_name: 'Mal Reyes' },
      { grant_id: 'inv-1', grantee_id: '', grantee_type: 'invite', resource_id: 'W',
        actions: ['read'], state: 'active', target_kind: 'email', max_claims: 1, claims: 0,
        invited_address: 'new.person@team.test', sent_at: '2026-12-04T20:00:00+00:00' },
    ])
    const mantle = vi.spyOn(api, 'get').mockResolvedValue({ data: MANTLE_ROWS } as never)
    const rows = await listGrants('W')
    expect(mantle).toHaveBeenCalledWith('/grants?resource_id=W', undefined)
    expect(sent[0]).toMatch(/\/auth\/me\/authority\/grants\?resource_id=W$/)
    expect(rows.map((g) => g.id)).toEqual(['g-mal', 'g-applied-only', 'inv-1'])
    const [mal, onlyMantle, inv] = rows as unknown as Record<string, unknown>[]
    expect([mal.name, mal[FROM_ORIGIN]]).toEqual(['Mal Reyes', true])
    expect(onlyMantle[FROM_ORIGIN]).toBeUndefined()
    expect([inv.target_entity, inv.sent_at, inv.claims_count])
      .toEqual(['new.person@team.test', '2026-12-04T20:00:00+00:00', 0])
  })

  it('shows a person who may share but not administer no address', async () => {
    origin([
      { grant_id: 'inv-1', grantee_id: '', grantee_type: 'invite', resource_id: 'W',
        actions: ['read'], state: 'active', target_kind: 'email', max_claims: 1, claims: 0 },
    ])
    vi.spyOn(api, 'get').mockRejectedValue(Object.assign(new Error('403'), { response: { status: 403 } }))
    const rows = await listGrants('W')
    expect(rows.map((g) => g.id)).toEqual(['inv-1'])
    expect(JSON.stringify(rows)).not.toMatch(/@/)
    expect((rows[0] as unknown as Record<string, unknown>).target_entity).toBeUndefined()
  })
})
