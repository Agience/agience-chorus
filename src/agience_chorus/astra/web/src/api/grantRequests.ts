/**
 * Grant requests waiting on the person: a grant asked for on a resource they administer, which
 * confers nothing until they approve it. Mantle lists only those the person may answer
 * (`GET /grants/requests`), each with `entry`, the grant its approval writes. Approve proves
 * exactly that entry in the person's Origin session (good once, for 60 seconds) and sends the proof
 * with the approval; Decline refuses the request, and needs no proof.
 */
import { get, post } from './api'
import { session } from './authority'

/** A grant request the person may answer, as Mantle lists it. */
export interface GrantRequest {
  id: string
  resource_id: string
  name?: string | null
  notes?: string | null
  /** The grant its approval writes, as Mantle prepared it: proved as given, never rebuilt here. */
  entry: { actions: string[] } & Record<string, unknown>
}

/** The grant requests waiting on the person, oldest first. */
export async function waitingGrantRequests(): Promise<GrantRequest[]> {
  const body = await get<{ items?: GrantRequest[] }>('/grants/requests')
  return body?.items ?? []
}

/** Approve `request` on the person's proof for its entry, or decline it. */
export async function answerGrantRequest(request: GrantRequest, answer: 'approve' | 'decline'): Promise<unknown> {
  const path = `/grants/requests/${encodeURIComponent(request.id)}`
  if (answer === 'decline') return post(`${path}/refuse`)
  const { proof } = (await session('POST', '/grant-proof', { entry: request.entry })) as { proof: string }
  return post(`${path}/approve`, undefined, { headers: { 'X-Grant-Proof': proof } })
}
