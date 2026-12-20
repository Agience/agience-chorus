// api/people.ts
//
// People, as records (Pharos architecture 59): a person is an artifact with a name, and each channel's
// record of them (an email address, a sign-in) is a handle artifact joined to the person by a same-as
// link the sharer asserts. Share picks a person from these records; a share to a person grants to each
// principal their verified sign-in handles name, through the sharer's own joins, and invites a handle
// no proof has verified yet, so the claim joins the claimant's sign-in and the next share finds them.
import { safeParseArtifactContext } from '@/utils/artifactContext'
import { makeGrant, type GrantInput } from './authority'
import { get } from './api'
import type { GrantResponse } from './types/grant'
import { coreCreate, coreLink, coreVisible } from './core'

export const PERSON_TYPE = 'application/vnd.agience.person+json'
export const HANDLE_TYPE = 'application/vnd.agience.handle+json'
export const SAME_AS_TYPE = 'application/vnd.agience.same-as+json'

/** A person record the signed-in person reads. */
export interface Person { id: string; name: string }

interface ToPerson {
  grantees: Array<{ principal: string; via_link: string }>
  invitable: Array<{ channel: string; value: string; via_link: string }>
}

/** The people whose records the person reads and whose name holds `query`. */
export async function findPeople(query: string): Promise<Person[]> {
  const found = await coreVisible([PERSON_TYPE], 'read', query)
  return found.map((a) => {
    const ctx = safeParseArtifactContext(a.context) as Record<string, unknown>
    return { id: String(a.id), name: String(ctx.name || ctx.title || 'Someone') }
  })
}

/** A new person record for `email`, joined by `me`: the person (named `name`, else the address), its
 *  email handle, unverified, and the same-as link between them, which `me` asserts. */
export async function personFromEmail(email: string, me: string, name?: string): Promise<Person> {
  const address = email.trim().toLowerCase()
  const called = (name || '').trim() || address
  const person = await coreCreate({ content_type: PERSON_TYPE, context: { title: called, name: called } })
  const id = String(person.id)
  const handle = await coreCreate({ content_type: HANDLE_TYPE, container_id: id, context: {
    title: `email ${address}`, channel: 'email', value: address, verified: false } })
  const link = await coreCreate({ content_type: SAME_AS_TYPE, container_id: id, context: {
    title: 'same person', relation: 'same-as', evidence: 'shared with this address', asserted_by: me } })
  await coreLink(String(link.id), String(handle.id), 'of')
  await coreLink(String(link.id), id, 'to')
  return { id, name: called }
}

/** Share `resourceId` with `person` for `input`'s actions. A sharer who may grant (Admin on the item)
 *  makes one grant to each principal the person's verified sign-ins name, through the sharer's own
 *  join. Otherwise, or with no sign-in yet, it invites each address no proof has verified, through its
 *  join (Share means invites). Refused when that leaves nothing to make. */
export async function shareToPerson(resourceId: string, person: Person,
                                    input: Pick<GrantInput, 'actions' | 'preview' | 'resource_name'>,
                                    mayGrant: boolean): Promise<GrantResponse[]> {
  const to = await get<ToPerson>(`/grants/to-person/${encodeURIComponent(person.id)}`)
  const made: GrantResponse[] = []
  for (const g of mayGrant ? (to.grantees ?? []) : []) {
    made.push(await makeGrant(resourceId, { ...input, grantee_type: 'user', grantee_id: g.principal,
                                            via_person: person.id, via_link: g.via_link }))
  }
  if (made.length) return made
  for (const h of (to.invitable ?? []).filter((x) => x.channel === 'email')) {
    made.push(await makeGrant(resourceId, { ...input, grantee_type: 'invite', target_entity: h.value,
                                            target_entity_type: 'email', via_person: person.id,
                                            via_link: h.via_link }))
  }
  if (!made.length) throw new Error(`${person.name} has no address to invite and no sign-in yet`)
  return made
}
