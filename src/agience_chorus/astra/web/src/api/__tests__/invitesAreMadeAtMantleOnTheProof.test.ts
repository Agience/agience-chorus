/**
 * An invite, and its revoke, are made at Mantle on the person's proof. Origin gives the digest of
 * the invitee's address, proves exactly the entry Mantle prepared, and mails the invite Mantle
 * made; the address never reaches Mantle. Origin's invite and grant-revoke routes are never called.
 * A mail that fails revokes the invite at Mantle, so no invite stands that was never sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { createGrant, deleteGrant, listGrants } from '../collections'
import { recordInvite } from '../inviteArtifacts'

vi.mock('../inviteArtifacts', () => ({ recordInvite: vi.fn(async () => 'a1') }))

const DIGEST = 'a'.repeat(64)
const ENTRY = { kind: 'grant', grant_id: 'i-prep', grantee_id: 'h', grantee_type: 'invite',
                resource_id: 'W', actions: ['read'], effect: 'allow', state: 'active',
                expires_at: null, target: { kind: 'email', digest: DIGEST }, max_claims: 1 }

type Sent = { url: string; method: string; body: Record<string, unknown> | null }

function originFetch(sent: Sent[], answer: (url: string) => [number, unknown]) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method || 'GET'),
                body: init.body ? JSON.parse(String(init.body)) : null })
    const [status, body] = answer(url)
    return new Response(JSON.stringify(body), { status })
  })
}

function origin(mail: [number, unknown] = [200, { invite_id: 'i-prep', resource_id: 'W',
                                                  resource_name: 'Plans', email: 'bob@x.test' }]) {
  return (url: string): [number, unknown] => {
    if (url.endsWith('/invite-target')) return [200, { kind: 'email', digest: DIGEST,
                                                       email: 'bob@x.test' }]
    if (url.endsWith('/grant-proof')) return [200, { proof: 'proof-1', expires_in: 60 }]
    if (url.endsWith('/mail')) return mail
    return [404, { detail: 'not here' }]
  }
}

function mantle(entry = ENTRY) {
  return vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
    data: url === '/grants/prepare' ? { grant_id: 'i-prep', entry }
      : url.endsWith('/prepare-revoke') ? { grant_id: 'i-prep', entry: { ...entry, state: 'revoked' } }
      : { id: 'i-prep', resource_id: 'W', grantee_type: 'invite', claim_token: 'tok-1' },
  }) as never)
}

const paths = (sent: Sent[]) => sent.map((s) => s.url.replace(/^.*\/auth\/me\/authority/, ''))

afterEach(() => {
  vi.mocked(recordInvite).mockClear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('an invite is made at Mantle on the person\'s proof and mailed by Origin', () => {
  it('takes the target\'s digest, proves the prepared entry, makes it, then mails it', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, origin()))
    const post = mantle()
    const g = await createGrant('W', { grantee_type: 'invite', can_read: true,
                                       target_entity: 'Bob@X.test', resource_name: 'Plans',
                                       preview: 'P1' })

    expect(paths(sent)).toEqual(['/invite-target', '/grant-proof', '/invites/i-prep/mail'])
    expect(sent[0].body).toEqual({ email: 'Bob@X.test' })
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare', '/grants'])
    const asked = post.mock.calls[0][1] as Record<string, unknown>
    expect(asked).toMatchObject({ resource_id: 'W', grantee_type: 'invite',
                                  target_entity_type: 'email', target_digest: DIGEST,
                                  can_read: true, can_share: false, max_claims: 1 })
    // The address never reaches Mantle.
    expect(JSON.stringify(post.mock.calls)).not.toMatch(/x\.test/i)
    expect(sent[1].body).toEqual({ entry: ENTRY, preview: 'P1' })
    expect(post.mock.calls[1][1]).toEqual({ ...asked, grant_id: 'i-prep', proof: 'proof-1' })
    expect(sent[2].body).toEqual({ email: 'bob@x.test', token: 'tok-1', resource_name: 'Plans' })
    expect((g as unknown as Record<string, unknown>).claim_token).toBeUndefined()
    expect(g.target_entity).toBe('bob@x.test')
    expect((g as unknown as { invite_echo: unknown }).invite_echo).toEqual(
      { resource_id: 'W', resource_name: 'Plans', email: 'bob@x.test' })
    expect(recordInvite).toHaveBeenCalledWith('i-prep')
  })

  it('an invite with no address is not made: nothing is sent', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, origin()))
    const post = mantle()
    await expect(createGrant('W', { grantee_type: 'invite', can_read: true })).rejects.toThrow(/address/)
    expect(sent).toEqual([])
    expect(post).not.toHaveBeenCalled()
  })

  it('an entry for other actions or another address is not proved', async () => {
    for (const entry of [{ ...ENTRY, actions: ['read', 'update'] },
                         { ...ENTRY, target: { kind: 'email', digest: 'b'.repeat(64) } }]) {
      const sent: Sent[] = []
      vi.stubGlobal('fetch', originFetch(sent, origin()))
      const post = mantle(entry)
      await expect(createGrant('W', { grantee_type: 'invite', can_read: true,
                                      target_entity: 'bob@x.test' })).rejects.toThrow()
      expect(paths(sent)).toEqual(['/invite-target'])
      expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/prepare'])
      vi.restoreAllMocks()
    }
  })

  it('a mail that fails revokes the invite at Mantle on the proof', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, origin([502, { detail: 'revoke it' }])))
    const post = mantle()
    const del = vi.spyOn(api, 'delete').mockImplementation(async () => ({ data: {} }) as never)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(createGrant('W', { grantee_type: 'invite', can_read: true,
                                    target_entity: 'bob@x.test' })).rejects.toThrow(/502/)
    expect(post.mock.calls.map((c) => c[0]))
      .toEqual(['/grants/prepare', '/grants', '/grants/i-prep/prepare-revoke'])
    expect(paths(sent)).toEqual(['/invite-target', '/grant-proof', '/invites/i-prep/mail',
                                 '/grant-proof'])
    expect(del).toHaveBeenCalledWith('/grants/i-prep', { headers: { 'X-Grant-Proof': 'proof-1' } })
    expect(recordInvite).not.toHaveBeenCalled()
  })

  it('an echo naming another item is never reported as sent', async () => {
    vi.stubGlobal('fetch', originFetch([], origin([200, { invite_id: 'i-prep',
                                                          resource_id: 'OTHER' }])))
    mantle()
    await expect(createGrant('W', { grantee_type: 'invite', can_read: true,
                                    target_entity: 'bob@x.test' })).rejects.toThrow(/another item/)
  })

  it('an invite\'s revoke is prepared at Mantle, proved, and sent with its proof', async () => {
    const rows = { grants: [{ grant_id: 'i-prep', grantee_id: '', grantee_type: 'invite',
                              resource_id: 'W', actions: ['read'], effect: 'allow',
                              state: 'active', expires_at: null, target_kind: 'email' }] }
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, (u) => (u.includes('?resource_id') ? [200, rows]
      : origin()(u))))
    vi.spyOn(api, 'get').mockRejectedValue(Object.assign(new Error('403'), { response: { status: 403 } }))
    const post = mantle()
    const del = vi.spyOn(api, 'delete').mockImplementation(async () => ({ data: {} }) as never)
    const [row] = await listGrants('W')
    await deleteGrant(row)
    // The listing asks Mantle first whether the core alone holds W; it does not.
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/grants/preview', '/grants/i-prep/prepare-revoke'])
    expect(paths(sent)).toEqual(['/grants?resource_id=W', '/grant-proof'])
    expect(sent[1].body).toEqual({ entry: { ...ENTRY, state: 'revoked' } })
    expect(del).toHaveBeenCalledWith('/grants/i-prep', { headers: { 'X-Grant-Proof': 'proof-1' } })
  })
})
