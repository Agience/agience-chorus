// api/artifacts.ts
//
// Artifacts are read and written through Mantle's /core (`api/core.ts`); grants, invokes and the
// store's own keys go to their Mantle routes.

import { get, post } from './api';
import type { ArtifactResponse } from './types/artifact';
import type { GrantResponse } from './types/grant';
import type { SearchResponse } from './types/search';
import type { InvokeResponse } from './types/invoke';
import {
  coreChildren, coreCreate, coreDelete, coreLink, coreLinks, corePlace, coreRead, coreSearch, coreTrash,
  coreReadAtVersion, coreTrashList, coreUnlink, coreUnplace, coreUntrash, coreUpdate, coreUpdateAtVersion,
} from './core';
import type { RemoveResult } from '../utils/removal';

// ─────────────────────────────────────────────────────────────────────────────
// Artifact CRUD
// ─────────────────────────────────────────────────────────────────────────────

/** Make a new artifact from `body`: Crystal names it as its type declares when its writer named
 * it nowhere (it writes nothing), and Mantle makes it in the person's own session (keyedCreate). */
export async function namedCreate<T = ArtifactResponse>(body: Record<string, unknown>): Promise<T> {
  const named = await post<Record<string, unknown>>('/types/name', body);
  return keyedCreate<T>(body.before_id ? { ...named, before_id: body.before_id } : named);
}

/** Make a new artifact from `body` as it stands, with no naming call: for a body that must not
 * leave for Crystal, such as a credential, whose content is its secret. */
export async function keyedCreate<T = ArtifactResponse>(body: Record<string, unknown>): Promise<T> {
  return (await coreCreate(body)) as unknown as T;
}

/** Create an artifact within a container (workspace or collection). */
export function createArtifact(
  containerId: string,
  context: string,
  content?: string,
): Promise<ArtifactResponse> {
  return namedCreate({ container_id: containerId, context, content });
}

/** The context keys Mantle owns. A client never writes them; an editor shows them read-only. */
export function getStoreKeys(): Promise<{ keys: string[] }> {
  return get(`/core/store-keys`);
}

/** Get a single artifact by ID. */
export function getArtifact(artifactId: string): Promise<ArtifactResponse> {
  return coreRead(artifactId);
}

/** An artifact by an id an `/artifacts` listing gave: Mantle answers it whichever store holds it,
 *  where a read on the core alone answers 404 for one the current store holds. */
export function getListedArtifact(artifactId: string): Promise<ArtifactResponse> {
  return get<ArtifactResponse>(`/artifacts/${encodeURIComponent(artifactId)}`);
}

/** Update an artifact (partial patch). */
export function updateArtifact<T = ArtifactResponse>(
  artifactId: string,
  updates: object,
): Promise<T> {
  return coreUpdate(artifactId, updates as Record<string, unknown>) as Promise<T>;
}

/** An artifact as read, with the ETag of the version read. */
export interface ArtifactAtVersion<T = ArtifactResponse> {
  artifact: T;
  etag: string;
}

/** Read an artifact with the ETag of the version read, to send back as If-Match on a save. */
export async function readArtifactVersion(artifactId: string): Promise<ArtifactAtVersion> {
  return coreReadAtVersion(artifactId);
}

/** Mantle refused a save made at a version that is no longer the current one (412). */
export class ArtifactChangedError extends Error {
  constructor(public readonly etag: string) {
    super('The artifact changed since that version.');
    this.name = 'ArtifactChangedError';
  }
}

/** The current version a 412 from `/core` names, as an entity tag. */
function currentOf(res: { data?: unknown }): string {
  const current = (res.data as { detail?: { current?: unknown } } | undefined)?.detail?.current;
  return typeof current === 'string' ? `"${current}"` : '';
}

/** Update an artifact only if it is still at `ifMatch`; resolves with the new version's ETag.
 * A stale `ifMatch` rejects with {@link ArtifactChangedError}. An empty `ifMatch` writes over
 * whatever version is current. */
export async function updateArtifactAtVersion<T = ArtifactResponse>(
  artifactId: string,
  updates: object,
  ifMatch: string,
): Promise<ArtifactAtVersion<T>> {
  try {
    const at = await coreUpdateAtVersion(artifactId, updates as Record<string, unknown>, ifMatch);
    return { artifact: at.artifact as unknown as T, etag: at.etag };
  } catch (err) {
    const res = (err as { response?: { status?: number; data?: unknown } }).response;
    if (res?.status === 412) throw new ArtifactChangedError(currentOf(res));
    throw err;
  }
}

/** Delete an artifact for good. Delete as a person means it is {@link trashArtifact}. */
export function deleteArtifact(artifactId: string): Promise<void> {
  return coreDelete(artifactId);
}

/** Move an artifact to the caller's Trash, where it is deleted for good after 30 days. Archive keeps
 *  an artifact instead (`updateArtifact` with state `archived`). */
export function trashArtifact(artifactId: string): Promise<ArtifactResponse> {
  return coreTrash(artifactId);
}

/** Take an artifact out of Trash, back to the state it had: live, or archived if it was. */
export function untrashArtifact(artifactId: string): Promise<ArtifactResponse> {
  return coreUntrash(artifactId);
}

/** The caller's Trash, most recently trashed first; each item carries `purge_after`. */
export function listTrash(): Promise<ArtifactResponse[]> {
  return coreTrashList();
}

/** Fetch child artifacts of a parent artifact. */
export function getChildren(
  artifactId: string,
  _params?: { content_type?: string; workspace_id?: string },
): Promise<ArtifactResponse[]> {
  return coreChildren(artifactId);
}

/**
 * Add an item to a container (workspace or collection).
 *
 * Analogous to createArtifact but semantically represents adding an existing
 * concept (e.g. importing a collection artifact into a workspace).
 */
/**
 * Link an existing artifact into a container (workspace or collection). It links, it does not
 * copy. With `beforeId`, it lands just before that member.
 */
export function addToContainer(
  containerId: string,
  sourceArtifactId: string,
  beforeId?: string,
): Promise<ArtifactResponse> {
  return corePlace(containerId, sourceArtifactId, beforeId);
}

export function addItemToContainer(
  containerId: string,
  context: string,
  content?: string,
): Promise<ArtifactResponse> {
  return namedCreate({ container_id: containerId, context, content });
}

/**
 * Invoke an artifact as an operator (Transform execution).
 *
 * Calls the unified invoke endpoint scoped to a specific artifact.
 */
/**
 * Invoke a workflow as the person, through Crystal, with the workflow as their session reads it
 * (`context`): the path a timer's firing takes, so its steps may reach any persona (BUG-044).
 */
export function invokeWithContext(
  artifactId: string,
  context: Record<string, unknown>,
  workspaceId?: string,
): Promise<unknown> {
  return post(`/artifacts/${artifactId}/op/invoke`, { context, workspace_id: workspaceId });
}

/**
 * A workflow's typed links, `{relationship: item id}`, as the person's own session lists them: a
 * persona's delegation cannot list a link to an item it cannot open, so the reach a run or a timer
 * asks for comes from here (BUG-051).
 */
export async function listLinks(artifactId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const l of await coreLinks(artifactId, 'out')) {
    if (!(l.relationship in out)) out[l.relationship] = String(l.root_id ?? l.id ?? '');
  }
  return out;
}

/** A link's name as Mantle accepts it: letters, digits and `_ . : -`, up to 64 characters. */
export const RELATIONSHIP_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

/** One link at an artifact: the artifact at its other end, with the link's name and direction. */
export type ArtifactLink = ArtifactResponse & { relationship: string; direction: 'in' | 'out' };

/** The named links at an artifact: `out` those it holds, `in` those that point at it. */
export function listArtifactLinks(
  artifactId: string,
  direction: 'in' | 'out' | 'both' = 'both',
): Promise<ArtifactLink[]> {
  return coreLinks(artifactId, direction);
}

/** Link `targetId` from `artifactId` under the name `relationship` (`initialized_by`, say). */
export function linkArtifact(
  artifactId: string,
  targetId: string,
  relationship: string,
): Promise<ArtifactResponse> {
  return coreLink(artifactId, targetId, relationship);
}

/** Remove the artifact's links named `relationship`, and those under that name. */
export function removeArtifactLinks(
  artifactId: string,
  relationship: string,
): Promise<{ id: string; relationship: string; removed: number }> {
  return coreUnlink(artifactId, relationship);
}

export function invokeArtifact(
  artifactId: string,
  input?: string,
  params?: Record<string, unknown>,
  workspaceId?: string,
  artifactIds?: string[],
): Promise<InvokeResponse> {
  return post(`/artifacts/${artifactId}/op/invoke`, {
    input,
    params,
    workspace_id: workspaceId,
    artifacts: artifactIds,
  });
}

/**
 * Recall artifacts across all accessible containers.
 *
 * ⚠ `contentTypes` IS ACCEPTED HERE AND NOT SENT, DELIBERATELY. `ArtifactRecallRequest` has no
 * `content_types` field — mantle's router names it among the three it stopped reading
 * (`artifacts_router.py:423`: "none is read on any path"). Sending it claimed a filter that was
 * not applied, which is worse than not offering one: a caller narrowing by type got every type
 * back and no error. The parameter stays on this signature because callers pass it and dropping
 * it would silently widen their results too; it is ignored, and says so.
 */
export function searchArtifacts(
  queryText: string,
  _options?: {
    scope?: string[];
    contentTypes?: string[];
  },
): Promise<SearchResponse> {
  return coreSearch(queryText);
}

// ─────────────────────────────────────────────────────────────────────────────
// Grant management
// ─────────────────────────────────────────────────────────────────────────────

// Grants are read, made, changed and revoked through collections.ts.

/** Claim an invite grant using its token. */
/** Claim an invite: at Origin, in the claimant's Origin session (review 12), never at Mantle. */
export async function claimInvite(token: string): Promise<GrantResponse> {
  const { claimInviteAtOrigin } = await import('./authority');
  return (await claimInviteAtOrigin(token)) as unknown as GrantResponse;
}

/** Accept a grant that requires explicit acceptance. */
export function acceptGrant(grantId: string): Promise<GrantResponse> {
  return post(`/grants/${grantId}/accept`, {});
}

/** Take a member out of a container (both ids in the path, so the `DELETE` carries no body). */
export function removeFromContainer(containerId: string, memberId: string): Promise<RemoveResult> {
  return coreUnplace(containerId, memberId);
}
