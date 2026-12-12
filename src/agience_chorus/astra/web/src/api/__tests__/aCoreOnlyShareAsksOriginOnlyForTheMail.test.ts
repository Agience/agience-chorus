/**
 * An item only the core holds is unknown to Origin's record, and its reach is the core's alone.
 * Its whole share (the preview, who has access, an invite, a change and a revoke) is answered by
 * Mantle with no proof. Origin is asked only for the invite's address digest and its mail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { forgetWhereHeld, previewOf } from '../authority'
import { createGrant, deleteGrant, listGrants, updateGrant } from '../collections'

vi.mock('../inviteArtifacts', () => ({ recordInvite: vi.fn(async () => 'a1') }))

const DIGEST = 'a'.repeat(64)
const PREVIEW = { resource_id: 'C', parents: [], grantees: [], preview: 'p-core',
                  resource_detail: { id: 'C', creator: 'Ann', created_at: null, members: 1,
                                     grantees: 1 } }
const BOB = { id: 'g-bob', resource_id: 'C', grantee_type: 'user', grantee_id: 'bob',
              state: 'active', can_read: true, expires_at: null }

type Sent = { url: string; body: Record<string, unknown> | null }

beforeEach(() => forgetWhereHeld())

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a core-only item is shared at Mantle, and Origin only mails the invite', () => {
  it('previews, lists, invites, changes and revokes with no other Origin call', async () => {
    const origin: Sent[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      origin.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
      const answer = url.endsWith('/invite-target')
        ? { kind: 'email', digest: DIGEST, email: 'bob@x.test' }
        : { invite_id: 'i-1', resource_id: 'C', resource_name: 'Desk', email: 'bob@x.test' }
      return new Response(JSON.stringify(answer), { status: 200 })
    }))
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
      data: url === '/grants/preview' ? PREVIEW
        : { id: 'i-1', resource_id: 'C', grantee_type: 'invite', claim_token: 'tok-1' },
    }) as never)
    vi.spyOn(api, 'get').mockImplementation(async () => ({ data: [BOB] }) as never)
    const patch = vi.spyOn(api, 'patch').mockImplementation(async () => ({ data: {} }) as never)
    const del = vi.spyOn(api, 'delete').mockImplementation(async () => ({ data: {} }) as never)

    const shown = await previewOf('C')
    expect(shown.preview).toBe('p-core')

    const [row] = await listGrants('C')
    expect(row.id).toBe('g-bob')

    await createGrant('C', { grantee_type: 'invite', can_read: true, target_entity: 'bob@x.test',
                             preview: shown.preview } as never)
    // The listing reads what the preview found, so Mantle is asked once where C is held.
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/preview', '/grants'])
    expect(post.mock.calls[1][1]).toMatchObject({ resource_id: 'C', grantee_type: 'invite',
                                                  target_digest: DIGEST, preview: 'p-core' })
    expect(post.mock.calls[1][1]).not.toHaveProperty('proof')

    await updateGrant(row, { can_update: true } as never)
    expect(patch.mock.calls[0][0]).toBe('/grants/g-bob')
    expect(patch.mock.calls[0][1]).toMatchObject({ can_read: true, can_update: true })
    expect(patch.mock.calls[0][2]).toBeUndefined() // no X-Grant-Proof

    await deleteGrant(row)
    expect(del.mock.calls[0][0]).toBe('/grants/g-bob')
    expect(del.mock.calls[0][1]).toBeUndefined() // no X-Grant-Proof

    expect(origin.map((s) => s.url.replace(/^.*\/auth\/me\/authority/, '')))
      .toEqual(['/invite-target', '/invites/i-1/mail'])
    // Origin's ledger does not hold C, so the mail names it.
    // ... with what the invite grants, so the invite page names the role (BUG-134).
    expect(origin[1].body).toMatchObject({ email: 'bob@x.test', token: 'tok-1',
                                           resource_id: 'C', actions: ['read'] })
  })

  it('an item Mantle answers 404 for is previewed and listed at Origin, as before', async () => {
    const origin: Sent[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      origin.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
      return new Response(JSON.stringify(url.includes('/preview')
        ? { ...PREVIEW, resource_id: 'W', preview: 'p-origin' } : { grants: [] }), { status: 200 })
    }))
    vi.spyOn(api, 'post').mockRejectedValue(Object.assign(new Error('404'),
                                                          { response: { status: 404 } }))
    vi.spyOn(api, 'get').mockImplementation(async () => ({ data: [] }) as never)

    expect((await previewOf('W')).preview).toBe('p-origin')
    await listGrants('W')

    expect(origin.map((s) => s.url.replace(/^.*\/auth\/me\/authority/, '')))
      .toEqual(['/preview', '/grants?resource_id=W'])
  })
})
