// api/artifacts.ts
//
// Unified artifact and grant API — calls the /artifacts and /grants endpoints, which
// apply uniformly across workspaces and collections rather than being scoped per container type.
//
// workspaces.ts and collections.ts call their own container-scoped routes; both sets of
// endpoints operate on the same underlying artifacts and grants.

import api, { get, getList, post, patch, del, isTimeout } from './api';
import type { ArtifactResponse } from './types/artifact';
import type { GrantResponse } from './types/grant';
import type { SearchResponse } from './types/search';
import type { InvokeResponse } from './types/invoke';

// ─────────────────────────────────────────────────────────────────────────────
// Artifact CRUD
// ─────────────────────────────────────────────────────────────────────────────

/** Make a new artifact from `body`: Crystal names it as its type declares when its writer named
 * it nowhere (it writes nothing), and Mantle makes it in the person's own session.
 *
 * Each call sends a fresh `create_key`. Mantle derives the artifact's id from the owner and that
 * key, so the same create sent again answers with the artifact it already made. When the page
 * stops waiting, or Mantle answers 409 because the same create is still being stored, the same
 * body is sent once more. A 409 on that second send after the page stopped waiting means the first
 * create is still being stored, so the timeout is thrown and the page says it is still being made;
 * any other error on the second send is thrown as it comes. */
export async function namedCreate<T = ArtifactResponse>(body: Record<string, unknown>): Promise<T> {
  const named = await post<Record<string, unknown>>('/types/name', body);
  const keyed = { ...named, create_key: crypto.randomUUID() };
  try {
    return await post<T>('/artifacts', keyed);
  } catch (err) {
    const status = (err as { response?: { status?: number } } | null)?.response?.status;
    if (!isTimeout(err) && status !== 409) throw err;
    try {
      return await post<T>('/artifacts', keyed);
    } catch (again) {
      const againStatus = (again as { response?: { status?: number } } | null)?.response?.status;
      if (isTimeout(err) && againStatus === 409) throw err;
      throw again;
    }
  }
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
  return get(`/artifacts/store-keys`);
}

/** Get a single artifact by ID. */
export function getArtifact(artifactId: string): Promise<ArtifactResponse> {
  return get(`/artifacts/${artifactId}`);
}

/** Update an artifact (partial patch). */
export function updateArtifact<T = ArtifactResponse>(
  artifactId: string,
  updates: object,
): Promise<T> {
  return patch<T>(`/artifacts/${artifactId}`, updates);
}

/** An artifact as read, with the ETag of the version read. */
export interface ArtifactAtVersion<T = ArtifactResponse> {
  artifact: T;
  etag: string;
}

/** Read an artifact with the ETag of the version read, to send back as If-Match on a save. */
export async function readArtifactVersion(artifactId: string): Promise<ArtifactAtVersion> {
  const res = await api.get<ArtifactResponse>(`/artifacts/${artifactId}`);
  return { artifact: res.data, etag: String(res.headers?.etag ?? '') };
}

/** Mantle refused a save made at a version that is no longer the current one (412). */
export class ArtifactChangedError extends Error {
  constructor(public readonly etag: string) {
    super('The artifact changed since that version.');
    this.name = 'ArtifactChangedError';
  }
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
    const res = await api.patch<T>(`/artifacts/${artifactId}`, updates,
      ifMatch ? { headers: { 'If-Match': ifMatch } } : undefined);
    return { artifact: res.data, etag: String(res.headers?.etag ?? '') };
  } catch (err) {
    const res = (err as { response?: { status?: number; headers?: Record<string, string> } }).response;
    if (res?.status === 412) throw new ArtifactChangedError(String(res.headers?.etag ?? ''));
    throw err;
  }
}

/** Delete an artifact for good. Delete as a person means it is {@link trashArtifact}. */
export function deleteArtifact(artifactId: string): Promise<void> {
  return del(`/artifacts/${artifactId}`);
}

/** Move an artifact to the caller's Trash: archived, and deleted for good after 30 days. */
export function trashArtifact(artifactId: string): Promise<ArtifactResponse> {
  return post(`/artifacts/${artifactId}/trash`);
}

/** Take an artifact out of Trash, back to the state it had: live, or archived if it was. */
export function untrashArtifact(artifactId: string): Promise<ArtifactResponse> {
  return post(`/artifacts/${artifactId}/untrash`);
}

/** The caller's Trash, most recently trashed first; each item carries `purge_after`. */
export function listTrash(): Promise<ArtifactResponse[]> {
  return getList(`/artifacts/trash`);
}

/** Fetch child artifacts of a parent artifact. */
export function getChildren(
  artifactId: string,
  params?: { content_type?: string; workspace_id?: string },
): Promise<ArtifactResponse[]> {
  return getList(`/artifacts/${artifactId}/children`, { params });
}

/**
 * Add an item to a container (workspace or collection).
 *
 * Analogous to createArtifact but semantically represents adding an existing
 * concept (e.g. importing a collection artifact into a workspace).
 */
/**
 * Link an existing artifact into a container (workspace or collection). It links, it does not
 * copy. With `beforeId`, it lands just before that member; Mantle computes the order key.
 */
export function addToContainer(
  containerId: string,
  sourceArtifactId: string,
  beforeId?: string,
): Promise<ArtifactResponse> {
  return post(`/artifacts`, {
    container_id: containerId,
    source_artifact_id: sourceArtifactId,
    ...(beforeId ? { before_id: beforeId } : {}),
  });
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
  const page = await get<{ items?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
    `/artifacts/${encodeURIComponent(artifactId)}/children`, { params: { links: '*', limit: 1000 } });
  const items = Array.isArray(page) ? page : (page?.items ?? []);
  const out: Record<string, string> = {};
  for (const m of items) {
    const rel = typeof m.relationship === 'string' ? m.relationship : '';
    const id = String(m.root_id ?? m.id ?? '');
    if (rel && id && !(rel in out)) out[rel] = id;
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
  return getList<ArtifactLink>(`/artifacts/${encodeURIComponent(artifactId)}/links`,
    { params: { direction, limit: 1000 } });
}

/** Link `targetId` from `artifactId` under the name `relationship` (`initialized_by`, say). */
export function linkArtifact(
  artifactId: string,
  targetId: string,
  relationship: string,
): Promise<ArtifactResponse> {
  return post(`/artifacts`, { container_id: artifactId, source_artifact_id: targetId, relationship });
}

/** Remove the artifact's links named `relationship`, and those under that name. */
export function removeArtifactLinks(
  artifactId: string,
  relationship: string,
): Promise<{ id: string; relationship: string; removed: number }> {
  return del(`/artifacts/${encodeURIComponent(artifactId)}/links/${encodeURIComponent(relationship)}`);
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
  options?: {
    scope?: string[];
    contentTypes?: string[];
  },
): Promise<SearchResponse> {
  return post(`/artifacts/recall`, {
    query_text: queryText,
    scope: options?.scope,
  });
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
