/**
 * A direct grant to a person, and its revoke, are made at Mantle on the person's proof: Mantle
 * prepares the entry, Origin proves exactly that entry in the person's Origin session, and Mantle
 * writes the change. Without a proof Mantle writes nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { createGrant, deleteGrant, listGrants, updateGrant } from '../collections'

const ENTRY = { kind: 'grant', grant_id: 'g-prep', grantee_id: 'bob', grantee_type: 'user',
                resource_id: 'W', actions: ['read'], effect: 'allow', state: 'active',
                expires_at: null, target: null, max_claims: null }

type Sent = { url: string; body: Record<string, unknown> | null }

function originFetch(sent: Sent[], answer: (url: string) => unknown, status = 200) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
    return new Response(JSON.stringify(answer(url)), { status })
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a grant to a person is made at Mantle on the person\'s proof', () => {
  it('prepares, proves the prepared entry with the confirmed preview, then writes it', async () => {
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, () => ({ proof: 'proof-1', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
      data: url === '/grants/prepare' ? { grant_id: 'g-prep', entry: ENTRY }
        : { id: 'g-prep', resource_id: 'W', grantee_id: 'bob', state: 'active' },
    }) as never)

    const g = await createGrant('W', { grantee_type: 'user', grantee_id: 'bob', can_read: true,
                                       preview: 'p-1' } as never)

    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare', '/grants'])
    const asked = post.mock.calls[0][1] as Record<string, unknown>
    expect(asked).toMatchObject({ resource_id: 'W', grantee_id: 'bob', grantee_type: 'user',
                                  can_read: true, can_admin: false, can_share: false })
    expect(origin).toHaveLength(1)
    expect(origin[0].url).toMatch(/\/auth\/me\/authority\/grant-proof$/)
    expect(origin[0].body).toEqual({ entry: ENTRY, preview: 'p-1' })
    expect(post.mock.calls[1][1]).toEqual({ ...asked, grant_id: 'g-prep', proof: 'proof-1' })
    expect(g.id).toBe('g-prep')
  })

  it('a proof Origin refuses writes nothing at Mantle', async () => {
    vi.stubGlobal('fetch', originFetch([], () => ({ detail: 'confirm Origin\'s preview' }), 409))
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({
      data: { grant_id: 'g-prep', entry: ENTRY } }) as never)
    await expect(createGrant('W', { grantee_type: 'user', grantee_id: 'bob',
                                    can_read: true })).rejects.toThrow(/409/)
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare'])
  })

  it('a revoke is prepared, proved, and sent with its proof', async () => {
    const rows = { grants: [{ grant_id: 'g-real', grantee_id: 'mal', grantee_type: 'user',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: null, target_kind: null }] }
    const gone = { ...ENTRY, grant_id: 'g-real', grantee_id: 'mal', state: 'revoked' }
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, (u) => (u.includes('?resource_id') ? rows
      : { proof: 'proof-2', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({
      data: { grant_id: 'g-real', entry: gone } }) as never)
    const del = vi.spyOn(api, 'delete').mockImplementation(async () => ({
      data: { id: 'g-real', state: 'revoked' } }) as never)

    const [row] = await listGrants('W')
    await deleteGrant(row)

    // The listing asks Mantle first whether the core alone holds W; it does not.
    expect(post.mock.calls[0][0]).toBe('/grants/preview')
    expect(post.mock.calls[1][0]).toBe('/grants/g-real/prepare-revoke')
    expect(origin[1].url).toMatch(/\/auth\/me\/authority\/grant-proof$/)
    expect(origin[1].body).toEqual({ entry: gone })
    expect(del).toHaveBeenCalledWith('/grants/g-real',
                                     { headers: { 'X-Grant-Proof': 'proof-2' } })
  })

  it('a grant to an artifact is made at Mantle on the proof, its grantee type unchanged', async () => {
    const origin: Sent[] = []
    const entry = { ...ENTRY, grantee_id: 'a-1', grantee_type: 'artifact', actions: ['invoke'] }
    vi.stubGlobal('fetch', originFetch(origin, () => ({ proof: 'proof-a', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
      data: url === '/grants/prepare' ? { grant_id: 'g-prep', entry } : { id: 'g-prep' },
    }) as never)
    await createGrant('W', { grantee_type: 'artifact', grantee_id: 'a-1', can_invoke: true } as never)
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare', '/grants'])
    expect(post.mock.calls[0][1]).toMatchObject({ grantee_type: 'artifact', grantee_id: 'a-1',
                                                  can_invoke: true, can_admin: false })
    expect(origin).toHaveLength(1)
    expect(origin[0].url).toMatch(/\/auth\/me\/authority\/grant-proof$/)
    expect(origin[0].body).toEqual({ entry })
  })

  it('a deny, and a grant carrying evict, are made at Mantle on the proof, never at Origin', async () => {
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, () => ({ proof: 'proof-3', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
      data: url === '/grants/prepare' ? { grant_id: 'g-prep', entry: ENTRY } : { id: 'g-prep' },
    }) as never)
    await createGrant('W', { grantee_type: 'user', grantee_id: 'mal', can_read: true,
                             effect: 'deny' } as never)
    await createGrant('W', { grantee_type: 'user', grantee_id: 'bob', can_evict: true } as never)
    expect(post.mock.calls.map((c) => c[0]))
      .toEqual(['/grants/prepare', '/grants', '/grants/prepare', '/grants'])
    expect(post.mock.calls[0][1]).toMatchObject({ grantee_id: 'mal', effect: 'deny', can_read: true })
    expect(post.mock.calls[2][1]).toMatchObject({ grantee_id: 'bob', effect: 'allow', can_evict: true })
    expect(origin.every((s) => /\/grant-proof$/.test(s.url))).toBe(true)
  })

  it('a change of actions is prepared, proved and sent to Mantle as a PATCH with its proof', async () => {
    const rows = { grants: [{ grant_id: 'g-real', grantee_id: 'bob', grantee_type: 'user',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: null, target_kind: null }] }
    const changed = { ...ENTRY, grant_id: 'g-real', actions: ['read', 'update'] }
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, (u) => (u.includes('?resource_id') ? rows
      : { proof: 'proof-4', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({
      data: { grant_id: 'g-real', entry: changed } }) as never)
    const patch = vi.spyOn(api, 'patch').mockImplementation(async () => ({ data: {} }) as never)

    const [row] = await listGrants('W')
    await updateGrant(row, { can_update: true } as never)

    expect(post.mock.calls[0][0]).toBe('/grants/g-real/prepare-change')
    expect(post.mock.calls[0][1]).toMatchObject({ can_read: true, can_update: true, can_admin: false })
    expect(origin[1].body).toEqual({ entry: changed })
    expect(patch).toHaveBeenCalledWith('/grants/g-real', post.mock.calls[0][1],
                                       { headers: { 'X-Grant-Proof': 'proof-4' } })
    expect(origin.some((s) => /\/change$/.test(s.url))).toBe(false)
  })

  it('a change of expiry is prepared, proved and sent to Mantle, never to Origin', async () => {
    const rows = { grants: [{ grant_id: 'g-real', grantee_id: 'bob', grantee_type: 'user',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: null, target_kind: null }] }
    const changed = { ...ENTRY, grant_id: 'g-real', expires_at: '2027-01-01T00:00:00Z' }
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, (u) => (u.includes('?resource_id') ? rows
      : { proof: 'proof-5', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({
      data: { grant_id: 'g-real', entry: changed } }) as never)
    const patch = vi.spyOn(api, 'patch').mockImplementation(async () => ({ data: {} }) as never)
    const [row] = await listGrants('W')
    await updateGrant(row, { expires_at: '2027-01-01T00:00:00Z' } as never)
    expect(post.mock.calls[0][0]).toBe('/grants/g-real/prepare-change')
    expect(post.mock.calls[0][1]).toMatchObject({ can_read: true, expires_at: '2027-01-01T00:00:00Z' })
    expect(patch).toHaveBeenCalledWith('/grants/g-real', post.mock.calls[0][1],
                                       { headers: { 'X-Grant-Proof': 'proof-5' } })
    expect(origin.some((s) => /\/change$/.test(s.url))).toBe(false)
  })

  it('a change that keeps the expiry does not send it', async () => {
    const rows = { grants: [{ grant_id: 'g-real', grantee_id: 'bob', grantee_type: 'user',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: '2027-01-01T00:00:00Z', target_kind: null }] }
    vi.stubGlobal('fetch', originFetch([], (u) => (u.includes('?resource_id') ? rows
      : { proof: 'proof-6', expires_in: 60 })))
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({
      data: { grant_id: 'g-real', entry: ENTRY } }) as never)
    vi.spyOn(api, 'patch').mockImplementation(async () => ({ data: {} }) as never)
    const [row] = await listGrants('W')
    await updateGrant(row, { can_update: true } as never)
    expect(post.mock.calls[0][1]).not.toHaveProperty('expires_at')
  })

  it('an invite is not edited: the change is refused and nothing is sent', async () => {
    const rows = { grants: [{ grant_id: 'inv-1', grantee_id: '', grantee_type: 'invite',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: null, target_kind: 'email' }] }
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, (u) => (u.includes('?resource_id') ? rows : {})))
    const post = vi.spyOn(api, 'post')
    const patch = vi.spyOn(api, 'patch')
    const [row] = await listGrants('W')
    await expect(updateGrant(row, { can_update: true } as never)).rejects.toThrow(/invite is not changed/)
    expect(post).not.toHaveBeenCalled()
    expect(patch).not.toHaveBeenCalled()
    expect(origin.length).toBe(1)
  })

  it('a direct grant to anything but a person or an artifact is refused, never sent to Origin', async () => {
    const origin: Sent[] = []
    vi.stubGlobal('fetch', originFetch(origin, () => ({})))
    const post = vi.spyOn(api, 'post')
    await expect(createGrant('W', { grantee_type: 'group', grantee_id: 'team', can_read: true } as never))
      .rejects.toThrow(/person or an artifact/)
    expect(post).not.toHaveBeenCalled()
    expect(origin).toEqual([])
  })
})
