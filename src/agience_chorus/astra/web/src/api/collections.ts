// api/collections.ts

import { get, getList, post, postList, del } from './api';
import { sameKeys } from '@/display-state/lists';
import {
  changeGrant, listGrantsAtOrigin, makeGrant, revokeGrant, type GrantInput,
} from './authority';
import type { RemoveResult } from '../utils/removal';
import { COLLECTION_CONTENT_TYPE, WORKSPACE_CONTENT_TYPE } from '@/utils/content-type';
import { subscribeEvents, type BusEvent } from './events';
import { completeFromFeed } from './feedArtifact';
import { withMarks } from './marks';
import { namedCreate, updateArtifact } from './artifacts';
import { safeParseArtifactContext, stringifyArtifactContext } from '@/utils/artifactContext';
import {
  CollectionResponse,
  CollectionCreate,
  CollectionUpdate,
  GrantResponse,
  GrantCreate,
  GrantUpdate,
  ArtifactResponse,
} from './types';

// list collections accessible to the caller.
//
// `action` selects the CRUDEASIO capability to filter by:
//   - 'read'   (default) — every collection the caller can see (browse/sidebar)
//   - 'create' — only collections the caller can assign artifacts into; this
//     excludes read-only platform collections (which are never assignable to
//     regular users — only the platform admin holds create/add on them).
// ⚠ THE PATH IS SPELLED AT THE CALL, NOT ASSEMBLED INTO A VARIABLE FIRST. It used to be built
// across four lines and passed as `getList(url)`, which reads fine and is invisible to the check
// that asks whether every endpoint this app calls exists: `deploy/facet_contract_drift.py` can
// only follow a literal, so this one call site was reported as unverifiable on every run — the
// single blind spot in a gate that otherwise covers the whole api layer. A path a tool cannot read
// is a path nobody is checking.
export async function listCollections(action: string = 'read',
                                      contentType: string = COLLECTION_CONTENT_TYPE): Promise<CollectionResponse[]> {
  // `encodeURIComponent`, not `URLSearchParams`: the latter is form-encoding and would be a
  // different encoder over the same values. This keeps the bytes on the wire identical.
  const scope = action === 'read' ? '' : `&action=${encodeURIComponent(action)}`;
  // Each `name` is the title Mantle shows it by.
  return withMarks(getList<CollectionResponse>(
    `/artifacts/visible?content_type=${encodeURIComponent(contentType)}${scope}`,
  ), contentType);
}

// Every artifact of any of `contentTypes` the caller may do `action` to, in one answer from
// Mantle, each once and named by the title Mantle shows it by: what a picker offers for an
// argument that names an artifact of those types.
export function listVisibleOfTypes(contentTypes: string[], action: string = 'read'): Promise<ArtifactResponse[]> {
  const scope = action === 'read' ? '' : `&action=${encodeURIComponent(action)}`;
  return getList(
    `/artifacts/visible?content_type=${contentTypes.map(encodeURIComponent).join('&content_type=')}${scope}`,
  );
}

// Every collection and workspace the caller may do `action` to, in one listing, each with the
// marks that tell apart those shown under one name: what an artifact can be placed into.
export function listPlaces(action: string = 'create'): Promise<CollectionResponse[]> {
  const rows = listVisibleOfTypes([COLLECTION_CONTENT_TYPE, WORKSPACE_CONTENT_TYPE], action) as unknown as Promise<CollectionResponse[]>;
  return withMarks(withMarks(rows, COLLECTION_CONTENT_TYPE), WORKSPACE_CONTENT_TYPE);
}

// get a single collection
export async function getCollection(id: string, _grantKey?: string): Promise<CollectionResponse> {
  return get<CollectionResponse>(`/artifacts/${id}`);
}


// create a new collection
export async function createCollection(
  input: CollectionCreate,
  containerId?: string,
): Promise<CollectionResponse> {
  // A collection is an artifact — created in a container (the active workspace),
  // it becomes a member and shows there like anything else. Omit container for
  // a top-level collection.
  // The title is content and lives in the context. A blank name is sent blank: Crystal names it.
  const title = String(input.name ?? '').trim();
  return namedCreate<CollectionResponse>({
    ...input,
    name: title,
    content_type: COLLECTION_CONTENT_TYPE,
    context: stringifyArtifactContext({ content_type: COLLECTION_CONTENT_TYPE, ...(title ? { title } : {}) }),
    ...(containerId ? { container_id: containerId } : {}),
  });
}

// update name/description
export async function updateCollection(
  id: string,
  input: CollectionUpdate
): Promise<CollectionResponse> {
  // A rename sets the context's title too, which is what cards and pickers show. The whole client
  // context is sent: an update replaces the client's keys, so it is read first.
  if (input.name === undefined) return updateArtifact<CollectionResponse>(id, input);
  const current = await get<CollectionResponse>(`/artifacts/${id}`);
  const context = stringifyArtifactContext({ ...safeParseArtifactContext(current.context), title: input.name });
  return updateArtifact<CollectionResponse>(id, { ...input, context });
}

// delete collection
export function deleteCollection(id: string): Promise<void> {
  return del(`/artifacts/${id}`);
}

/** The grants on a resource (B-5087). Mantle lists them to an admin of the resource, and each row
 * Origin's own record also holds takes Origin's view of it: the person's name, an invite's claims,
 * and a pending invite's address and sent time, which Origin gives only to an admin. A change or
 * revoke names only such a row, so its prior state is Origin's record (round 13, H2). A grant
 * Origin holds that Mantle has not yet applied from the feed is listed from Origin. Mantle answers
 * no one else: a person who may share but not administer reads Origin's record, which names no
 * address to them. */
export async function listGrants(collectionId: string): Promise<GrantResponse[]> {
  const atOrigin = listGrantsAtOrigin(collectionId);
  atOrigin.catch(() => undefined); // read below, or returned whole when Mantle does not answer
  const listed = await get<GrantResponse[]>(`/grants?resource_id=${encodeURIComponent(collectionId)}`)
    .catch(() => null);
  if (!Array.isArray(listed)) return atOrigin;
  const origin = await atOrigin.catch(() => [] as GrantResponse[]);
  const byId = new Map(origin.map((g) => [String(g.id), g]));
  const seen = new Set(listed.map((g) => String(g.id)));
  return [...listed.map((g) => ({ ...g, ...(byId.get(String(g.id)) ?? {}) }) as GrantResponse),
          ...origin.filter((g) => !seen.has(String(g.id)))];
}

/** A grant as the resource's types mark it: `member`, `invited` or `declined`, or another mark a type declares. */
export type Member = GrantResponse & { mark: string };

/** Who a resource is shared with: Crystal marks the grants the caller listed as the resource's
 * types declare, in the order given, and leaves out a grant no mark names. */
export async function markMembers(resourceId: string, grants: GrantResponse[]): Promise<Member[]> {
  const got = await post<{ members?: Member[] }>(`/artifacts/${encodeURIComponent(resourceId)}/op/members`, { grants });
  return Array.isArray(got?.members) ? got.members : [];
}

// A grant, an invite, a change or a revocation is made at Origin, in the person's Origin session
// (review 12): the token Mantle holds changes no authority. Mantle lists them once it has applied
// Origin's entries from the feed.
/** A role preset as Mantle answers it: its name and the actions it grants. */
export interface Role { name: string; actions: string[] }

/** The roles a share or invite offers, from Mantle. */
export async function listRoles(): Promise<Role[]> {
  const got = await get<{ roles: Role[] }>('/grants/roles');
  return got.roles;
}

/** A role as Mantle names it, with its first letter raised for display. */
export function shownRole(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What a role lets someone do, in one line, read from its actions. */
export function roleHint(actions: string[]): string {
  const has = (a: string) => actions.includes(a);
  if (has('admin')) return 'can change artifacts, run and share them, and manage who has access.';
  if (has('share')) return 'can change artifacts, run them and share them.';
  if (has('update')) return 'can change artifacts: add, edit and delete them.';
  if (has('create')) return 'can read and add artifacts, but not change what others made.';
  if (has('read')) return 'can read.';
  return '';
}

/** The Mantle role whose actions are exactly `actions`, as shown, or null when none is. */
export function roleNamed(actions: string[], roles: Role[]): string | null {
  const match = roles.find((r) => sameKeys(r.actions, actions));
  return match ? shownRole(match.name) : null;
}

export function createGrant(
  collectionId: string,
  input: Omit<GrantCreate, 'resource_id'>
): Promise<GrantResponse> {
  return makeGrant(collectionId, input as GrantInput);
}

export function updateGrant(
  grant: GrantResponse,
  input: GrantUpdate
): Promise<GrantResponse> {
  return changeGrant(grant, input as GrantInput & { state?: string });
}

export function deleteGrant(grant: GrantResponse): Promise<void> {
  return revokeGrant(grant);
}



export function getGrant(grantId: string): Promise<GrantResponse> {
  return get(`/grants/${grantId}`);
}

// artifacts
export function listCollectionArtifacts(collectionId: string): Promise<ArtifactResponse[]> {
  return getList<ArtifactResponse>(`/artifacts/${encodeURIComponent(collectionId)}/children`);
}

export const getCollectionArtifacts = listCollectionArtifacts;

/** A container's archived members, homed there or linked in. Default listings read past them;
 * this is how they are found and restored. Works for workspaces and collections alike. */
/** What the person chose in a container's view: the chips set apart (`archived`, `closed`), the
 *  kinds to show only or never, and a sort the types declare. */
export interface ViewChoices { apart: string[]; kinds: string[]; hidden_kinds: string[]; sort: string }
export interface ViewChip { key: string; label: string; count: number }
export interface ViewCount { key: string; count: number }
export interface ViewSection { id: string; title: string; keys: string[] }
/** A container's view as Crystal runs it from its members' types: the members that show, in
 *  order, and the chips and kinds to offer with their counts. */
export interface ViewResult {
  artifacts: ArtifactResponse[];
  chips: ViewChip[];
  kinds: ViewCount[];
  kind_of: Record<string, string>;
  /** The actions each member's type withholds from it now (while its content arrives, say), by
   *  its key; a member withheld nothing is absent. */
  locked?: Record<string, string[]>;
  sorts: string[];
  /** The shown members' keys that stay in the main list. */
  primary: string[];
  /** The shown members another member produced, gathered by the one that produced them or by
   *  what they are. */
  sections: ViewSection[];
  /** How many members each member produced, by its id. */
  owned: Record<string, number>;
}

/** The container's view, run on its live and archived members as the person reads them. A
 *  member's sealed context opens only to the person, so the members go with the call and
 *  Crystal's rules read the fields they test (a Backlog item's state) from these. */
export async function runView(containerId: string, choices: ViewChoices): Promise<ViewResult> {
  return viewOf(containerId, choices, await readViewMembers(containerId));
}

/** A container's live and archived members, as the person reads them. */
export interface ViewMembers { live: ArtifactResponse[]; archived: ArtifactResponse[] }

export async function readViewMembers(containerId: string): Promise<ViewMembers> {
  const [live, archived] = await Promise.all([
    getList<ArtifactResponse>(`/artifacts/${encodeURIComponent(containerId)}/children`),
    getList<ArtifactResponse>(`/artifacts/${encodeURIComponent(containerId)}/children`,
      { params: { state: 'archived' } }),
  ]);
  return { live, archived };
}

/** The container's view on members already read. */
export function viewOf(containerId: string, choices: ViewChoices, members: ViewMembers): Promise<ViewResult> {
  return post<ViewResult>(`/artifacts/${encodeURIComponent(containerId)}/op/view`,
    { ...choices, members: [...members.live, ...members.archived] });
}

/** The members with one artifact's change merged in, or null when the change is not one the held
 *  members can take: the artifact is not among them, or its state moved (archived or restored). */
export function withChange(members: ViewMembers, change: { id: string; state?: string }): ViewMembers | null {
  const id = String(change.id);
  const merge = (list: ArtifactResponse[]) => list.map(m => (String(m.id) === id ? { ...m, ...change } as ArtifactResponse : m));
  const held = [...members.live, ...members.archived].find(m => String(m.id) === id);
  if (!held) return null;
  if (change.state !== undefined && change.state !== held.state) return null;
  return { live: merge(members.live), archived: merge(members.archived) };
}

/** The members with the live list's artifacts merged in by id, or null when the list holds a
 *  different set of live members (one came or went), which only a new read can answer. */
export function withLive(members: ViewMembers, list: { id?: string }[]): ViewMembers | null {
  if (!sameKeys(members.live.map(m => String(m.id)), list.map(a => String(a.id)))) return null;
  const byId = new Map(list.map(a => [String(a.id), a]));
  return { live: members.live.map(m => ({ ...m, ...byId.get(String(m.id)) }) as ArtifactResponse), archived: members.archived };
}

export function getCollectionArtifact(_collectionId: string, rootId: string, _grantKey?: string): Promise<ArtifactResponse> {
  return get(`/artifacts/${rootId}`);
}

export function getCollectionArtifactContentUrl(
  _collectionId: string,
  rootId: string,
  _grantKey?: string,
): Promise<{ url: string; expires_in: number | null; filename?: string }> {
  return get(`/artifacts/${rootId}/content-url`);
}

export function removeArtifactFromCollection(collectionId: string, rootId: string): Promise<RemoveResult> {
  // ⛑ `DELETE /artifacts/{container_id}/children/{artifact_id}` since 2026-08-26 (audit
  // M2 + M4). It was `POST /artifacts/{artifact_id}/remove` with the container in the BODY --
  // the inverse of every other two-id operation, and the reason the verb could not simply
  // change: `DELETE` with a request body has no defined semantics in HTTP and
  // intermediaries may drop it. Moving the container into the PATH is what makes the
  // bodyless `DELETE` possible, so the two moved together.
  return del(`/artifacts/${encodeURIComponent(collectionId)}/children/${encodeURIComponent(rootId)}`);
}

// batch fetch multiple artifacts across all accessible collections (global search)
export async function getCollectionArtifactsBatchGlobal(
  rootIds: string[]
): Promise<ArtifactResponse[]> {
  // ⛑ `postList`, not a raw `post` reading `res.artifacts`. That key was retired when
  // `/artifacts/batch` moved to the one page shape, so the read returned `undefined` and
  // `?? []` turned it into an empty list — this search found nothing and said nothing.
  // `include_archived`: these are ids a search returned, and a search of the archived segment
  // returns archived ones; without it the batch skipped them and the search showed nothing.
  return postList<ArtifactResponse>('/artifacts/batch', { artifact_ids: rootIds, include_archived: true });
}

// === Real-time collection events (WebSocket) ===

import type { InvokeEventPayload } from './workspaces';

export type CollectionEventHandlers = {
  onArtifactCreated?: (artifact: ArtifactResponse) => void;
  onArtifactUpdated?: (artifact: ArtifactResponse) => void;
  onArtifactDeleted?: (artifactId: string) => void;
  onCollectionRefreshed?: () => void;
  // Operation lifecycle events.
  onInvokeStarted?: (payload: InvokeEventPayload) => void;
  onInvokeCompleted?: (payload: InvokeEventPayload) => void;
  onInvokeFailed?: (payload: InvokeEventPayload) => void;
};

/**
 * Subscribe to real-time collection change events via the unified /events
 * WebSocket. Thin adapter over `subscribeEvents` in api/events.ts.
 */
export function subscribeCollectionEvents(
  collectionId: string,
  handlers: CollectionEventHandlers,
): () => void {
  return subscribeEvents(
    {
      container_id: collectionId,
      event_names: [
        'artifact.created',
        'artifact.updated',
        'artifact.deleted',
        'collection.refreshed',
        'artifact.invoke.started',
        'artifact.invoke.completed',
        'artifact.invoke.failed',
      ],
    },
    (evt: BusEvent) => {
      const payload = evt.payload || {};
      switch (evt.event) {
        case 'artifact.created': {
          const a = (payload as { artifact?: ArtifactResponse }).artifact;
          if (a) void completeFromFeed(a).then((full) => handlers.onArtifactCreated?.(full));
          return;
        }
        case 'artifact.updated': {
          const a = (payload as { artifact?: ArtifactResponse }).artifact;
          if (a) void completeFromFeed(a).then((full) => handlers.onArtifactUpdated?.(full));
          return;
        }
        case 'artifact.deleted': {
          const id = (payload as { artifact_id?: string }).artifact_id;
          if (id) handlers.onArtifactDeleted?.(id);
          return;
        }
        case 'collection.refreshed':
          handlers.onCollectionRefreshed?.();
          return;
        case 'artifact.invoke.started':
          handlers.onInvokeStarted?.(payload as unknown as InvokeEventPayload);
          return;
        case 'artifact.invoke.completed':
          handlers.onInvokeCompleted?.(payload as unknown as InvokeEventPayload);
          return;
        case 'artifact.invoke.failed':
          handlers.onInvokeFailed?.(payload as unknown as InvokeEventPayload);
          return;
      }
    },
  );
}

/** Where each artifact is held after a membership change, as Mantle reads it. */
export interface MembershipItem {
  id: string;
  root_id: string;
  container_ids: string[];
  containers: { id: string; name: string }[];
  committed_collection_ids: string[];
}

/** Mantle's answer: the containers holding all the artifacts and those holding some; the
 *  artifacts a removal archived; and each change it refused (the rest were made). */
export interface Memberships {
  items: MembershipItem[];
  all: string[];
  some: string[];
  archived: string[];
  failed: { artifact_id: string; container_id: string; detail: string }[];
}

/** The change a picker asks for: `held` is what it ticked, `cleared` the mixed ones it cleared. */
export interface MembershipChange {
  held?: string[];
  cleared?: string[];
  add?: string[];
  remove?: string[];
}

/** Ask Mantle where `artifactIds` are held, making `change` first when one is given. */
export function changeMemberships(artifactIds: string[], change: MembershipChange = {}): Promise<Memberships> {
  return post('/artifacts/memberships', { artifact_ids: artifactIds, ...change });
}
