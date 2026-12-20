// An invite to a person is Origin's: Origin makes it in the inviter's session and mails it, and the
// invitee's Inbox lists the invites that name them (their person id, or their address once they
// have proved it) from Origin's own list, read in their Origin session when the Inbox is read. A
// person who proves their address after the invite sees it then. Accepting and declining change
// authority, so the person's own Origin session takes them, by the invite's id.
import { getRuntimeConfig } from '../config/runtime'
import { session } from './authority'

/** The content type of an invite recorded as an artifact. Origin's list is what the Inbox reads;
 *  such an artifact is not shown. */
export const INVITE_CONTENT_TYPE = 'application/vnd.agience.grant-invite+json'

/** An invite made for the signed-in person, as Origin lists it. */
export interface OfferedInvite {
  /** The invite's id at Origin. */
  id: string
  invite_id: string
  resource_id: string
  resource_name?: string
  actions: string[]
  expires_at?: string | null
  /** Who made the invite. */
  from?: string
}

/** Ask Origin to send the link that proves `email` (`POST /auth/email/verify-request`): invites sent
 *  to an address reach its holder once it is proved. Origin answers alike whether or not it sent. */
export async function sendAddressLink(email: string): Promise<void> {
  const origin = getRuntimeConfig().originUri.replace(/\/$/, '')
  const r = await fetch(`${origin}/auth/email/verify-request`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!r.ok) throw new Error(`the link was not sent (${r.status})`)
}

/** The invites made for the signed-in person and still waiting (`GET /invites/incoming`). */
export async function offeredInvites(): Promise<OfferedInvite[]> {
  const r = await session('GET', '/invites/incoming') as { invites?: Array<Omit<OfferedInvite, 'id'>> }
  return (r?.invites ?? []).map((i) => ({ ...i, id: i.invite_id, actions: i.actions ?? [] }))
}

/** Accept or decline the invite `inviteId` in the person's own Origin session. */
export async function actOnInvite(inviteId: string, op: 'accept' | 'decline'):
    Promise<Record<string, unknown>> {
  return (await session('POST', `/invites/${encodeURIComponent(inviteId)}/${op}`)) as Record<string, unknown>
}
