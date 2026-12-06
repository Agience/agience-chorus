/**
 * Round 13 (H1, H2): the prior state of every change comes from Origin's own record, read in the
 * person's Origin session; the list joins Mantle's rows with it (sharingListsGrantsFromMantle,
 * B-5087), and is Origin's alone where Mantle lists nothing. A row Mantle lists never feeds an
 * authority change: Facet names only grants Origin listed, Origin builds every entry from its own
 * record, and Facet sends no grant id, grantee, resource or prior actions of its own making. An
 * invite and its revoke are made at Mantle on the person's proof (invitesAreMadeAtMantleOnTheProof).
 * The claim page reads an invite's context from Origin, never from Mantle.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { deleteGrant, listGrants, updateGrant } from '../collections'
import { inviteContext } from '../authority'

type Sent = { url: string; method: string; body: Record<string, unknown> | null }

function originFetch(sent: Sent[], answer: (url: string) => unknown = () => ({ outcome: 'appended' })) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method || 'GET'),
                body: init.body ? JSON.parse(String(init.body)) : null })
    return new Response(JSON.stringify(answer(url)), { status: 200 })
  })
}

const ORIGIN_ROWS = {
  grants: [{ grant_id: 'g-real', grantee_id: 'mal', grantee_type: 'user', resource_id: 'W',
             actions: ['read'], effect: 'allow', state: 'active', expires_at: null,
             target_kind: null }],
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('grants come from Origin\'s own record', () => {
  it('where Mantle lists nothing (no admin), the list is Origin\'s, read in the Origin session', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, () => ORIGIN_ROWS))
    vi.spyOn(api, 'get').mockRejectedValue(Object.assign(new Error('403'), { response: { status: 403 } }))
    const rows = await listGrants('W')
    expect(sent[0].url).toMatch(/\/auth\/me\/authority\/grants\?resource_id=W$/)
    expect(rows.map((g) => [g.id, g.grantee_id, g.can_read, g.can_admin]))
      .toEqual([['g-real', 'mal', true, false]])
  })

  it('a row Mantle listed is never revoked or changed: nothing is sent', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent))
    const listed = { id: 'g-decoy', grantee_type: 'user', grantee_id: 'mal', resource_id: 'W',
                     can_read: true, state: 'active' }
    await expect(deleteGrant(listed as never)).rejects.toThrow(/Origin/)
    await expect(updateGrant(listed as never, { can_read: true } as never)).rejects.toThrow(/Origin/)
    expect(sent).toEqual([])
  })

  it('the claim page reads an invite\'s context from Origin; no raw token reaches Mantle', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, () => ({ invite_id: 'inv-1', resource_id: 'W',
                                                      actions: ['read'], state: 'active',
                                                      for_you: true })))
    const ctx = await inviteContext('tok-1')
    expect(sent[0].url).toMatch(/\/auth\/me\/authority\/invite-context$/)
    expect(sent[0].body).toEqual({ token: 'tok-1' })
    expect(ctx.for_you).toBe(true)
    const page = readFileSync(resolve(__dirname, '../../pages/InviteClaimPage.tsx'), 'utf8')
    expect(page).not.toMatch(/\/grants\/invite-/)
  })
})
