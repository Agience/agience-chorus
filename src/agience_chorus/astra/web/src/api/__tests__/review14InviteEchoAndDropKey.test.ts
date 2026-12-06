/**
 * Review 14.
 *
 * M4: an invite names the item the owner has open, by the name the owner confirmed; Origin echoes
 * it when it mails the invite (invitesAreMadeAtMantleOnTheProof).
 *
 * Review 15, L3: Facet repairs no drop key. Only a holder of the collection key derives one, and
 * the browser holds none, so a repair would carry Mantle's word. A replacement is the operator's,
 * through Origin's console, after Origin's alert.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import api from '../api'
import { createGrant } from '../collections'
import { previewAtOrigin } from '../authority'

type Sent = { url: string; method: string; body: Record<string, unknown> | null }

function originFetch(sent: Sent[], answer: (url: string) => unknown) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method || 'GET'),
                body: init.body ? JSON.parse(String(init.body)) : null })
    return new Response(JSON.stringify(answer(url)), { status: 200 })
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Facet repairs no drop key from what Mantle says (review 15, L3)', () => {
  it("has no repair path: a replacement is the operator's, after Origin's alert", async () => {
    const authority = await import('../authority')
    expect('repairDropKey' in authority).toBe(false)
    const root = resolve(__dirname, '../..')
    for (const f of ['api/authority.ts']) {
      const text = readFileSync(resolve(root, f), 'utf8')
      expect(text).not.toMatch(/drop-key/)
    }
  })
})

// Review 15, L4: before an invite or grant is made, Origin answers with what it holds about the
// item (its parent chain and its grantees); the owner confirms that, and the make names it.
describe('Origin previews the item before an invite or grant is made', () => {
  it('reads the preview in the Origin session', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, () => ({
      resource_id: 'W', parents: ['P'], grantees: [{ resource_id: 'W', grantee_id: 'ann',
        grantee_type: 'user', effect: 'allow', actions: ['read'], target_kind: null }],
      preview: 'D1' })))
    const p = await previewAtOrigin('W')
    expect(sent[0].url).toMatch(/\/auth\/me\/authority\/preview$/)
    expect(sent[0].body).toEqual({ resource_id: 'W' })
    expect(p.parents).toEqual(['P'])
    expect(p.preview).toBe('D1')
  })

  it('a direct grant names the preview too, in the proof Origin issues for it', async () => {
    const sent: Sent[] = []
    vi.stubGlobal('fetch', originFetch(sent, () => ({ proof: 'p', expires_in: 60 })))
    const entry = { kind: 'grant', grant_id: 'g-1', resource_id: 'W', grantee_id: 'bob' }
    vi.spyOn(api, 'post').mockImplementation(async (url: string) => ({
      data: url === '/grants/prepare' ? { grant_id: 'g-1', entry } : { id: 'g-1' } }) as never)
    await createGrant('W', { grantee_type: 'user', grantee_id: 'bob', can_read: true,
                             preview: 'D2' })
    expect(sent[0].url).toMatch(/\/auth\/me\/authority\/grant-proof$/)
    expect(sent[0].body).toEqual({ entry, preview: 'D2' })
  })
})
