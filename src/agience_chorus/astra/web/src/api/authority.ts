/**
 * Authority changes are made in the person's own session, never on a token a node holds alone.
 *
 * A direct grant to a person, an invite, and the revoke of either are made at Mantle on the
 * person's proof: Mantle prepares the entry without writing it, Origin issues a proof for exactly
 * that entry in the person's Origin session (`POST {ORIGIN_URI}/auth/me/authority/grant-proof`, good
 * once for 60 seconds), and Mantle writes the change with the authority's co-signature. Other
 * changes go to Origin in the person's Origin session, with the session cookie
 * (`credentials: 'include'`) and the `X-Origin-Session` header Origin's CSRF check requires; Origin
 * decides each by the ledger's rules and Mantle applies it from Origin's feed.
 *
 * An invite's address never reaches Mantle: Origin gives the digest of its canonical form
 * (`/invite-target`), Mantle's invite names only that digest, and Origin mails the invite
 * (`/invites/{id}/mail`).
 *
 * An item only the core holds is unknown to Origin's record, and its reach is the core's alone.
 * Its preview and grants come from Mantle, and a grant, change or revoke on it is made at Mantle
 * with no proof. Origin is asked only for an invite's address digest and its mail.
 */
import { getRuntimeConfig } from '../config/runtime'
import { del as mantleDel, get as mantleGet, patch as mantlePatch, post as mantlePost } from './api'
import type { GrantResponse } from './types/grant'

/** CRUDEASIO, in the ledger's order. */
export const ACTIONS = ['create', 'read', 'update', 'delete', 'evict', 'invoke', 'add', 'share',
  'admin'] as const

export type Flags = Partial<Record<`can_${(typeof ACTIONS)[number]}`, boolean>>

export interface LedgerGrant {
  kind: 'grant'
  grant_id: string
  grantee_id: string
  grantee_type: string
  resource_id: string
  actions: string[]
  effect: 'allow' | 'deny'
  state: string
  expires_at: string | null
  target: { kind: string; digest: string } | null
  max_claims: number | null
}

export class AuthorityRefused extends Error {
  constructor(public status: number, public detail: string) {
    super(`Origin refused the change (${status}): ${detail}`)
  }
}

export function actionsOf(flags: Flags | Record<string, unknown>): string[] {
  return ACTIONS.filter((a) => Boolean((flags as Record<string, unknown>)[`can_${a}`]))
}

/** Send one ledger entry to Origin in the person's Origin session. */
export async function submitAuthorityEntry(entry: LedgerGrant): Promise<Record<string, unknown>> {
  const origin = getRuntimeConfig().originUri.replace(/\/$/, '')
  const r = await fetch(`${origin}/auth/me/authority/entries`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Origin-Session': '1' },
    body: JSON.stringify({ entry }),
  })
  if (!r.ok) {
    let detail = ''
    try { detail = String(((await r.json()) as { detail?: unknown }).detail ?? '') } catch { /* none */ }
    throw new AuthorityRefused(r.status, detail)
  }
  return (await r.json()) as Record<string, unknown>
}

/** Claim an invite at Origin, in the claimant's Origin session, from its token alone: Origin finds
 *  the invite by the token's digest and makes the claim by the ledger's claim rule. */
export async function claimInviteAtOrigin(token: string): Promise<Record<string, unknown>> {
  const origin = getRuntimeConfig().originUri.replace(/\/$/, '')
  const r = await fetch(`${origin}/auth/me/authority/claim`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Origin-Session': '1' },
    body: JSON.stringify({ token }),
  })
  if (!r.ok) {
    let detail = ''
    try { detail = String(((await r.json()) as { detail?: unknown }).detail ?? '') } catch { /* none */ }
    throw new AuthorityRefused(r.status, detail)
  }
  return (await r.json()) as Record<string, unknown>
}

export interface GrantInput extends Flags {
  /** The actions granted, as a role Mantle answers names them; else read from the flags. */
  actions?: string[]
  grantee_type?: string
  grantee_id?: string
  target_entity?: string
  target_entity_type?: string
  max_claims?: number
  expires_at?: string
  effect?: 'allow' | 'deny'
  /** An invite's item, by the name the owner confirmed; Origin puts it in the mail and echoes it. */
  resource_name?: string
  /** The digest of Origin's preview the owner confirmed (review 15); Origin refuses a make that
   *  names none, or one that no longer matches what it holds. */
  preview?: string
  /** A share to a person (Pharos architecture 59): the person record, and the sharer's own same-as
   *  link the grantee or the invited address is joined through. */
  via_person?: string
  via_link?: string
}

/** What Origin holds about an item, shown to the owner before an invite or grant is made on it
 *  (review 15, L4): its parent chain (ids, nearest first) and the active grants on it and on those
 *  parents. `preview` is the digest a make names. */
export interface OriginPreview {
  resource_id: string
  parents: string[]
  /** Beside each parent id, what a person recognizes (review 16): who made it, as their display
   *  name at Origin, and when. Origin holds no item names. */
  parent_details?: { id: string; creator: string; created_at: string | null }[]
  /** The item itself (review 17): who made it, when, and how many members and grants it has. */
  resource_detail?: { id: string; creator: string; created_at: string | null; members: number
                      grantees: number }
  /** A person grantee carries their display name at Origin (`grantee_name`). */
  grantees: { resource_id: string; grantee_id: string; grantee_type: string; effect: string
              actions: string[]; target_kind?: string | null; grantee_name?: string }[]
  preview: string
}

/** Who reads Origin's preview: their id, and their display name, which is how Origin names a maker. */
export interface PreviewReader { id?: string | null; name?: string | null }

/** `n` and its noun, plural unless n is 1. */
function counted(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

/** Who made an item, in words: "you" when it is the reader. */
function maker(creator: string | undefined, reader?: PreviewReader): string {
  if (creator && reader?.name && creator === reader.name) return 'you'
  return creator || 'someone'
}

/** A parent as Origin holds it: by the title the store gives it, else its id, who made it and on
 *  what day. */
export function describeParent(p: OriginPreview, id: string, title?: string, reader?: PreviewReader): string {
  if (title) return title
  const d = (p.parent_details || []).find((x) => x.id === id)
  if (!d) return id
  const day = d.created_at ? d.created_at.slice(0, 10) : 'an unknown day'
  return `${id} (made by ${maker(d.creator, reader)} on ${day})`
}

/** A grantee in Origin's preview, in words: an invite, the reader as You, or a person by name
 *  where Origin has one. */
export function describeGrantee(g: OriginPreview['grantees'][number], reader?: PreviewReader): string {
  if (g.grantee_type === 'invite') return 'an invite'
  if (reader?.id && g.grantee_id === reader.id) return 'You'
  return g.grantee_name || `Someone (${g.grantee_id.slice(0, 8)})`
}

/** The item itself as Origin holds it, in words: by the title the store gives it, else its id. */
export function describeItem(p: OriginPreview, title?: string, reader?: PreviewReader): string {
  const d = p.resource_detail
  const named = title ? `“${title}”` : p.resource_id
  if (!d) return named
  const day = d.created_at ? d.created_at.slice(0, 10) : 'an unknown day'
  return `${named}, made by ${maker(d.creator, reader)} on ${day}, with ${counted(d.members, 'member')} `
    + `and ${counted(d.grantees, 'grant')}`
}

export async function previewAtOrigin(resourceId: string): Promise<OriginPreview> {
  return (await session('POST', '/preview', { resource_id: resourceId })) as OriginPreview
}

/** Whether the core alone holds each item asked about, as Mantle's preview of it answered. */
const heldByCore = new Map<string, Promise<boolean>>()

/** Forget what Mantle answered about where items are held (a new session, or a test). */
export function forgetWhereHeld(): void {
  heldByCore.clear()
}

/** Mantle's preview of an item only the core holds, in Origin's shape; null for any other item,
 *  which Mantle answers 404. */
async function previewAtCore(resourceId: string): Promise<OriginPreview | null> {
  let p: OriginPreview
  try {
    p = await mantlePost<OriginPreview>('/grants/preview', { resource_id: resourceId })
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 404) {
      heldByCore.set(resourceId, Promise.resolve(false))
      return null
    }
    throw e
  }
  const held = Boolean(p && typeof p.preview === 'string' && p.resource_id === resourceId)
  heldByCore.set(resourceId, Promise.resolve(held))
  return held ? p : null
}

/** Whether the core alone holds an item, as an earlier preview or listing of it found: a make,
 *  change or revoke follows one in the share dialog. An item never asked about reads as not
 *  held, and goes by Origin. */
async function knownCoreHeld(resourceId: string): Promise<boolean> {
  return (await heldByCore.get(resourceId)?.catch(() => false)) === true
}

/** Whether the core alone holds an item, asked of Mantle once per item. An answer Mantle could not
 *  give is not kept, and reads as not held. */
export function coreHolds(resourceId: string): Promise<boolean> {
  let known = heldByCore.get(resourceId)
  if (!known) {
    known = previewAtCore(resourceId).then((p) => p !== null)
    heldByCore.set(resourceId, known)
    known.catch(() => heldByCore.delete(resourceId))
  }
  return known.catch(() => false)
}

/** What is shared on an item, shown to the owner before an invite or grant on it: Mantle's
 *  preview for an item only the core holds, else Origin's. */
export async function previewOf(resourceId: string): Promise<OriginPreview> {
  if ((await heldByCore.get(resourceId)?.catch(() => undefined)) === false) {
    return previewAtOrigin(resourceId)
  }
  return (await previewAtCore(resourceId)) ?? previewAtOrigin(resourceId)
}

/** What Origin says it invited to, and whom (review 14, M4). */
export interface InviteEcho {
  resource_id: string
  resource_name: string
  email: string
}

/** A grant as Origin's own record holds it (`GET /auth/me/authority/grants`). */
interface OriginGrant {
  grant_id: string
  grantee_id: string
  grantee_type: string
  resource_id?: string
  actions: string[]
  effect?: string
  state?: string
  expires_at?: string | null
  target_kind?: string | null
  /** A person grantee's display name at Origin. */
  grantee_name?: string
  /** An invite's claims so far, and how many it allows. */
  claims?: number
  max_claims?: number | null
  /** A pending email invite's address and when it was sent, shown to whoever may share the item
   *. Origin keeps it only while the invite is pending. */
  invited_address?: string
  sent_at?: string | null
}

/** Marks a grant row read from the record that decides it: Origin's, or Mantle's for an item only
 *  the core holds. A row without it (one Mantle listed for an item Origin decides) never names a
 *  change (round 13, H2). */
const FROM_ORIGIN = '__fromOrigin'

/** A request to Origin in the person's own Origin session, at `/auth/me/authority{path}`. */
export async function session(method: string, path: string, body?: unknown): Promise<unknown> {
  const origin = getRuntimeConfig().originUri.replace(/\/$/, '')
  const r = await fetch(`${origin}/auth/me/authority${path}`, {
    method,
    credentials: 'include',
    headers: body === undefined
      ? { 'X-Origin-Session': '1' }
      : { 'Content-Type': 'application/json', 'X-Origin-Session': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!r.ok) {
    let detail = ''
    try { detail = String(((await r.json()) as { detail?: unknown }).detail ?? '') } catch { /* none */ }
    throw new AuthorityRefused(r.status, detail)
  }
  return r.json()
}

function asGrant(g: OriginGrant, resourceId: string): GrantResponse {
  const flags = Object.fromEntries(ACTIONS.map((a) => [`can_${a}`, (g.actions || []).includes(a)]))
  return {
    id: g.grant_id, resource_id: g.resource_id ?? resourceId, grantee_type: g.grantee_type,
    grantee_id: g.grantee_id, state: g.state ?? 'active', effect: g.effect ?? 'allow',
    expires_at: g.expires_at ?? null, target_entity_type: g.target_kind ?? null, ...flags,
    ...(g.grantee_name ? { name: g.grantee_name } : {}),
    ...(g.grantee_type === 'invite'
      ? { claims_count: Number(g.claims ?? 0), max_claims: g.max_claims ?? null,
          ...(g.invited_address ? { target_entity: g.invited_address } : {}),
          ...(g.sent_at ? { sent_at: g.sent_at } : {}) } : {}),
    [FROM_ORIGIN]: true,
  } as unknown as GrantResponse
}

/** The grants on a resource, as Origin's own record holds them, read in the Origin session. */
export async function listGrantsAtOrigin(resourceId: string): Promise<GrantResponse[]> {
  const body = (await session('GET', `/grants?resource_id=${encodeURIComponent(resourceId)}`)) as
    { grants?: OriginGrant[] } | OriginGrant[]
  const rows = Array.isArray(body) ? body : (body.grants ?? [])
  return rows.map((g) => asGrant(g, resourceId))
}

/** The grants on an item only the core holds, as Mantle lists them: the record that decides it.
 *  A person who joined by an invite the caller made is named as Origin names them
 *  (`claimedNames`); Mantle keeps no name for them. */
export async function listGrantsAtCore(resourceId: string): Promise<GrantResponse[]> {
  const rows = await mantleGet<GrantResponse[]>(`/grants?resource_id=${encodeURIComponent(resourceId)}`)
  const listed = (Array.isArray(rows) ? rows : []).map((g) => ({ ...g, [FROM_ORIGIN]: true }) as GrantResponse)
  const unnamed = [...new Set(listed.filter((g) => g.grantee_type === 'user' && !g.name && g.grantee_id)
    .map((g) => String(g.grantee_id)))]
  if (!unnamed.length) return listed
  const names = await claimedNames(unnamed)
  return listed.map((g) => (g.grantee_type === 'user' && !g.name && names[String(g.grantee_id)]
    ? { ...g, name: names[String(g.grantee_id)] } : g))
}

/** The names Origin gives the caller for the people among ids who claimed an invite the caller
 *  made: display name, else verified address. None when Origin cannot be asked. */
export async function claimedNames(ids: string[]): Promise<Record<string, string>> {
  try {
    const got = (await session('POST', '/invites/claimed/names', { ids: ids.slice(0, 200) })) as
      { names?: Record<string, string> }
    return got.names ?? {}
  } catch {
    return {}
  }
}

function originGrantId(prior: GrantResponse): string {
  const p = prior as unknown as Record<string, unknown>
  if (!p[FROM_ORIGIN] || !p.id) {
    throw new AuthorityRefused(409, 'a change names a grant read from the record Origin keeps, '
      + 'never a row Mantle listed')
  }
  return String(p.id)
}

/** The actions Mantle's grant routes carry (`CreateGrantRequest`, `ChangeGrantRequest`); a grant
 *  with any other is made at Origin. */
const MANTLE_ACTIONS = ['create', 'read', 'update', 'delete', 'evict', 'invoke', 'add', 'share', 'admin']

/** A change Mantle prepared and has not written: its id, and the entry the person proves. */
interface Prepared { grant_id: string; entry: LedgerGrant }

/** The person's proof for one prepared entry, issued in their Origin session: good once, for 60
 *  seconds. A grant to a person names the preview the owner confirmed (review 15). */
async function proofFor(entry: LedgerGrant, preview?: string): Promise<string> {
  const got = (await session('POST', '/grant-proof',
                             { entry, ...(preview ? { preview } : {}) })) as { proof: string }
  return got.proof
}

/** The person a share is made to and the join it comes through, when it is one. */
function viaOf(input: GrantInput): Record<string, string> {
  return input.via_person && input.via_link ? { via_person: input.via_person, via_link: input.via_link } : {}
}

/** A direct grant to a person (an allow or a deny) or to an artifact, made at Mantle on the
 *  person's proof: Mantle prepares the entry, Origin proves it in the person's session, and
 *  Mantle writes it with the authority's co-signature. The row's id names the ledger's grant, as
 *  one Origin lists does. */
async function makeGrantAtMantle(resourceId: string, input: GrantInput, actions: string[])
  : Promise<GrantResponse> {
  const body = {
    resource_id: resourceId, grantee_type: input.grantee_type === 'artifact' ? 'artifact' : 'user',
    grantee_id: String(input.grantee_id),
    ...Object.fromEntries(MANTLE_ACTIONS.map((a) => [`can_${a}`, actions.includes(a)])),
    effect: input.effect ?? 'allow', expires_at: input.expires_at ?? null,
    ...viaOf(input),
  }
  if (await knownCoreHeld(resourceId)) {
    const made = await mantlePost<GrantResponse>('/grants',
      { ...body, ...(input.preview ? { preview: input.preview } : {}) })
    return { ...made, [FROM_ORIGIN]: true } as unknown as GrantResponse
  }
  const prepared = await mantlePost<Prepared>('/grants/prepare', body)
  const proof = await proofFor(prepared.entry, input.preview)
  const made = await mantlePost<GrantResponse>('/grants',
                                               { ...body, grant_id: prepared.grant_id, proof })
  return { ...made, [FROM_ORIGIN]: true } as unknown as GrantResponse
}

/** The actions a grant Mantle made carries (its `can_*` flags), else those asked for. */
function madeActions(made: GrantResponse, asked: string[]): string[] {
  const m = made as unknown as Record<string, unknown>
  const flags = MANTLE_ACTIONS.filter((a) => typeof m[`can_${a}`] === 'boolean')
  return flags.length ? MANTLE_ACTIONS.filter((a) => m[`can_${a}`] === true) : asked
}

function sameActions(a: string[], b: string[]): boolean {
  return [...a].sort().join() === [...b].sort().join()
}

/** The refusal of an invite Mantle would make for other actions than were asked. */
function narrowedInvite(got: string[], asked: string[]): AuthorityRefused {
  return new AuthorityRefused(403, `the invite would grant ${[...got].sort().join(', ') || 'nothing'}, `
    + `not ${asked.join(', ')}: you can invite only to what you hold`)
}

/** An invite for one address, made at Mantle on the person's proof and mailed by Origin. Mantle
 *  carries only the digest of the address, which Origin gives. A mail that fails revokes the
 *  invite at Mantle, so no invite stands that its invitee was never sent. */
async function makeInviteAtMantle(resourceId: string, input: GrantInput, actions: string[],
                                  email: string): Promise<GrantResponse> {
  const target = (await session('POST', '/invite-target', { email })) as
    { kind: string; digest: string; email: string }
  const body = {
    resource_id: resourceId, grantee_type: 'invite', target_entity_type: 'email',
    target_digest: target.digest,
    ...Object.fromEntries(MANTLE_ACTIONS.map((a) => [`can_${a}`, actions.includes(a)])),
    max_claims: 1, expires_at: input.expires_at ?? null,
    ...viaOf(input),
  }
  let made: GrantResponse & { claim_token?: string }
  let id: string
  // Origin's ledger does not hold an item only the core holds, so its mail is told the item.
  const onCore = await knownCoreHeld(resourceId)
  if (onCore) {
    // The core decides its reach: Mantle writes the invite on the preview the owner confirmed.
    made = await mantlePost<GrantResponse & { claim_token?: string }>('/grants',
      { ...body, ...(input.preview ? { preview: input.preview } : {}) })
    id = String(made.id)
    // Mantle narrows an invite to what the person holds. One it narrowed is revoked before any mail
    // and refused, as on the proved path, so no invite goes out for less than was asked.
    const got = madeActions(made, actions)
    if (!sameActions(got, actions)) {
      await revokeAtMantle(id, resourceId).catch((r) => console.warn('narrowed invite not revoked', r))
      throw narrowedInvite(got, actions)
    }
  } else {
    const prepared = await mantlePost<Prepared>('/grants/prepare', body)
    // An invite that would grant other actions than these (Mantle narrows it to what the person
    // holds), or names another address, is not proved.
    const got = [...(prepared.entry.actions || [])]
    if (!sameActions(got, actions)) throw narrowedInvite(got, actions)
    if (prepared.entry.target?.digest !== target.digest) {
      throw new AuthorityRefused(409, 'Mantle prepared an invite for another address')
    }
    const proof = await proofFor(prepared.entry, input.preview)
    made = await mantlePost<GrantResponse & { claim_token?: string }>('/grants',
      { ...body, grant_id: prepared.grant_id, proof })
    id = String(made.id || prepared.grant_id)
  }
  let mailed: { resource_id?: string; resource_name?: string; email?: string }
  try {
    mailed = (await session('POST', `/invites/${encodeURIComponent(id)}/mail`, {
      email: target.email, token: made.claim_token,
      // An item only the core holds: Origin keeps the invite as a record about the person, with
      // what Mantle made it grant, so the invite page names the role.
      ...(onCore ? { resource_id: resourceId, actions: madeActions(made, actions) } : {}),
      ...(input.resource_name ? { resource_name: input.resource_name } : {}),
    })) as typeof mailed
  } catch (e) {
    await revokeAtMantle(id, resourceId).catch((r) => console.warn('unsent invite not revoked', r))
    throw e
  }
  // Origin's echo names the item it mailed the invite to (review 14, M4). One naming another item
  // is never reported as sent: the owner is told, and revokes it.
  if (mailed.resource_id !== undefined && mailed.resource_id !== resourceId) {
    throw new AuthorityRefused(409, `Origin's invite names another item (${mailed.resource_id}), `
      + `not ${resourceId}: revoke it`)
  }
  const g = asGrant({ grant_id: id, grantee_id: '', grantee_type: 'invite', actions,
                      expires_at: input.expires_at ?? null, target_kind: 'email' }, resourceId)
  const invite_echo: InviteEcho = { resource_id: mailed.resource_id ?? resourceId,
                                    resource_name: mailed.resource_name ?? input.resource_name ?? '',
                                    email: mailed.email ?? target.email }
  return { ...g, target_entity: target.email, max_claims: 1, invite_echo } as GrantResponse
}

/** A grant revoked at Mantle on the person's proof for exactly this revoke; on an item only the
 *  core holds, with no proof. */
async function revokeAtMantle(id: string, resourceId?: string): Promise<void> {
  const path = `/grants/${encodeURIComponent(id)}`
  if (resourceId && await knownCoreHeld(resourceId)) {
    await mantleDel(path)
    return
  }
  const prepared = await mantlePost<Prepared>(`${path}/prepare-revoke`)
  const proof = await proofFor(prepared.entry)
  await mantleDel(path, { headers: { 'X-Grant-Proof': proof } })
}

/** A direct grant made at Mantle, or an invite for one address made at Mantle and mailed by
 *  Origin. An invite with no address is not made, and a direct grant to anything but a person or an
 *  artifact is refused. */
export async function makeGrant(resourceId: string, input: GrantInput): Promise<GrantResponse> {
  const direct = (input.grantee_type ?? (input.grantee_id ? 'user' : 'invite')) !== 'invite'
    && Boolean(input.grantee_id)
  const actions = input.actions ?? actionsOf(input)
  if (direct) {
    if (!['user', 'artifact'].includes(input.grantee_type ?? 'user')) {
      throw new AuthorityRefused(400, 'a grant is made to a person or an artifact')
    }
    if (!actions.every((a) => MANTLE_ACTIONS.includes(a))) {
      throw new AuthorityRefused(400, `unknown actions: ${actions.filter((a) => !MANTLE_ACTIONS.includes(a)).join(', ')}`)
    }
    return makeGrantAtMantle(resourceId, input, actions)
  }
  const email = (input.target_entity || '').trim()
  if (!email || (input.target_entity_type && input.target_entity_type !== 'email')) {
    throw new AuthorityRefused(400, 'an invite is made for one email address, which Origin mails')
  }
  return makeInviteAtMantle(resourceId, input, actions, email)
}

/** A grant Origin listed, changed at Mantle to these actions and this expiry on the person's proof
 *  for exactly this change. An invite is not edited: it is revoked and sent again. */
export async function changeGrant(prior: GrantResponse, updates: GrantInput & { state?: string })
  : Promise<GrantResponse> {
  const id = originGrantId(prior)
  if (updates.state === 'revoked') {
    await revokeAtMantle(id, prior.resource_id)
    return { ...prior, state: 'revoked' } as GrantResponse
  }
  if (prior.grantee_type === 'invite') {
    throw new AuthorityRefused(409, 'an invite is not changed: revoke it and send another')
  }
  const merged = { ...(prior as unknown as Record<string, unknown>), ...updates }
  const actions = actionsOf(merged)
  if (!actions.every((a) => MANTLE_ACTIONS.includes(a))) {
    throw new AuthorityRefused(400, `unknown actions: ${actions.filter((a) => !MANTLE_ACTIONS.includes(a)).join(', ')}`)
  }
  const path = `/grants/${encodeURIComponent(id)}`
  const expiry = (merged.expires_at as string | null | undefined) ?? null
  const body: Record<string, unknown> = Object.fromEntries(
    MANTLE_ACTIONS.map((a) => [`can_${a}`, actions.includes(a)]))
  if (expiry !== (prior.expires_at ?? null)) body.expires_at = expiry
  if (prior.resource_id && await knownCoreHeld(prior.resource_id)) {
    await mantlePatch(path, body)
    return { ...(merged as object) } as unknown as GrantResponse
  }
  const prepared = await mantlePost<Prepared>(`${path}/prepare-change`, body)
  const proof = await proofFor(prepared.entry)
  await mantlePatch(path, body, { headers: { 'X-Grant-Proof': proof } })
  return { ...(merged as object) } as unknown as GrantResponse
}

/** A grant Origin listed, revoked at Mantle on the person's proof. */
export async function revokeGrant(prior: GrantResponse): Promise<void> {
  await changeGrant(prior, { state: 'revoked' })
}

/** An invite sent again: a new invite for the same address and actions, made at Mantle and mailed
 *  by Origin, and the old one revoked. */
export async function resendInviteAtOrigin(prior: GrantResponse, address?: string,
                                           preview?: string)
  : Promise<GrantResponse> {
  originGrantId(prior)
  // Origin keeps only the address's digest, so the owner names it again, and confirms Origin's
  // preview of the item again (review 15).
  const email = String(address || (prior as unknown as Record<string, unknown>).target_entity || '')
  const again = await makeGrant(prior.resource_id, { ...(prior as unknown as GrantInput),
                                                     grantee_type: 'invite', target_entity: email,
                                                     preview })
  await revokeGrant(prior)
  return again
}

/** What an invite grants and whether it is addressed to this person, read from Origin in the
 *  person's Origin session. The token goes to Origin only, never to Mantle. */
export interface InviteContext {
  invite_id?: string; resource_id?: string; actions?: string[]; expires_at?: string | null
  /** The item's name as its owner confirmed it for the invite mail. */
  resource_name?: string
  state?: string; for_you?: boolean
  /** Whether the signed-in person's own address is verified: an invite matches only a verified
   *  address. */
  address_verified?: boolean
}

export async function inviteContext(token: string): Promise<InviteContext> {
  return (await session('POST', '/invite-context', { token })) as InviteContext
}

/** Accept an invite in the app: the same claim as the mailed link, proven by the Origin session. */
export async function acceptInvite(inviteId: string): Promise<Record<string, unknown>> {
  return (await session('POST', `/invites/${encodeURIComponent(inviteId)}/accept`, {})) as
    Record<string, unknown>
}

/** Decline an invite in the app: Origin retires it, and its sender sees it declined. */
export async function declineInvite(inviteId: string): Promise<Record<string, unknown>> {
  return (await session('POST', `/invites/${encodeURIComponent(inviteId)}/decline`, {})) as
    Record<string, unknown>
}
