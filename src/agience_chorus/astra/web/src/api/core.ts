// api/core.ts
//
// Mantle's `/core`: read, list, search, create and update, in the shapes the rest of the app reads
// from `/artifacts`: the only path the app reads and writes artifacts by.
// A node's id is its artifact's root id; a node in Trash reads as archived.

import { del, get, post, put } from './api';
import type { ArtifactResponse, ArtifactState } from './types/artifact';
import type { SearchResponse } from './types/search';

/** A node as `/core` answers it. */
export interface CoreNode {
  id: string;
  content_type: string;
  created_at: number;
  updated_at: number;
  context: Record<string, unknown>;
  content?: unknown;
  allowed_actions?: string[];
  /** Who made the node. */
  created_by?: string;
  covers?: number;
  /** `archived` while the node is in Trash. */
  state?: ArtifactState;
  /** A token the write issued, `{field: token}`, answered once (Mantle's `on_create`). */
  issued?: Record<string, string>;
  /** The node's version: sent back as `If-Match`, a write to a node no longer at it is a 412. */
  version?: string;
  /** In a Trash listing: when the node is deleted for good (ISO). */
  purge_after?: string;
}

/** The most members one call asks for; a list reads page after page until the last. */
const PAGE = 200;

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

/** A core node as the app's artifact, with the token its write issued, if any, under `issued`. */
export function asArtifact(n: CoreNode): ArtifactResponse {
  const ctx = n.context ?? {};
  const content = n.content;
  const out: ArtifactResponse = {
    id: n.id,
    root_id: n.id,
    content_type: n.content_type,
    name: typeof ctx.title === 'string' ? ctx.title : '',
    description: typeof ctx.description === 'string' ? ctx.description : '',
    context: JSON.stringify(ctx),
    content: content == null ? '' : typeof content === 'string' ? content : JSON.stringify(content),
    created_time: iso(n.created_at),
    modified_time: iso(n.updated_at),
    allowed_actions: n.allowed_actions,
    state: n.state ?? 'live',
  };
  if (n.created_by) out.created_by = n.created_by;
  if (n.purge_after) out.purge_after = n.purge_after;
  return n.issued ? Object.assign(out, { issued: n.issued }) : out;
}

function contextOf(context: unknown): Record<string, unknown> {
  if (typeof context === 'string') {
    try {
      const parsed = JSON.parse(context || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return context && typeof context === 'object' ? (context as Record<string, unknown>) : {};
}

export async function coreRead(id: string): Promise<ArtifactResponse> {
  return asArtifact(await get<CoreNode>(`/core/nodes/${id}`));
}

/** Every member of `id` the person reaches, in the container's order, with the order version a
 *  move names: the live ones, or with `state` archived, those in Trash. */
export async function coreListing(id: string, state: 'live' | 'archived' = 'live'): Promise<{ items: ArtifactResponse[]; order_version?: number }> {
  const items: ArtifactResponse[] = [];
  let after = '';
  let orderVersion: number | undefined;
  for (;;) {
    const page = await get<{ items: CoreNode[]; next: string | null; order_version?: number }>(
      `/core/nodes/${id}/children`, { params: state === 'live' ? { after, limit: PAGE } : { after, limit: PAGE, state } });
    items.push(...page.items.map(asArtifact));
    orderVersion ??= page.order_version;
    if (!page.next) return { items, order_version: orderVersion };
    after = page.next;
  }
}

/** Every member of `id` the person reaches, in the container's order: live, or in Trash. */
export async function coreChildren(id: string, state: 'live' | 'archived' = 'live'): Promise<ArtifactResponse[]> {
  return (await coreListing(id, state)).items;
}

/** Move the members `ids`, in that order, to sit just before `before` (last when null). With
 *  `version`, only while the order is still at it: otherwise the core refuses it (412). */
export async function coreMove(container: string, ids: string[], before: string | null,
                               version?: number): Promise<{ order_version: number }> {
  return put<{ order_version: number }>(`/core/nodes/${container}/children/order`, {
    ids,
    ...(before ? { before } : {}),
    ...(version !== undefined ? { order_version: version } : {}),
  });
}

/** The person's roots, oldest first: what they hold a grant on, of `contentType` when given. */
export async function coreRoots(contentType?: string): Promise<ArtifactResponse[]> {
  const { items } = await get<{ items: CoreNode[] }>('/core/roots', {
    params: contentType ? { content_type: contentType } : {} });
  return items.map(asArtifact);
}

/** Every node of any of `contentTypes` the person may do `action` to, nested ones included, each
 *  once: what a picker offers. With `named`, only those whose title holds that text, case aside. */
export async function coreVisible(contentTypes: string[], action: string = 'read',
                                  named?: string): Promise<ArtifactResponse[]> {
  const params = new URLSearchParams();
  contentTypes.forEach((t) => params.append('content_type', t));
  params.set('action', action);
  if (named?.trim()) params.set('named', named.trim());
  const { items } = await get<{ items: CoreNode[] }>(`/core/visible?${params.toString()}`);
  return items.map(asArtifact);
}

/** The nodes of `ids` the person reads, in that order; one in Trash reads as archived. */
export async function coreBatch(ids: string[]): Promise<ArtifactResponse[]> {
  const { items } = await post<{ items: CoreNode[] }>('/core/batch', { ids });
  return items.map(asArtifact);
}

export async function coreSearch(queryText: string): Promise<SearchResponse> {
  const { items } = await get<{ items: CoreNode[] }>('/core/search', { params: { q: queryText } });
  const artifacts = items.map(asArtifact);
  return {
    hits: items.map((n) => ({ id: n.id, root_id: n.id, version_id: n.id, score: n.covers ?? 0 })),
    total: items.length,
    query_text: queryText,
    ordering: 'coverage',
    artifacts: artifacts as SearchResponse['artifacts'],
    from: 0,
    size: items.length,
  };
}

/** Make a node: inside `parent` when given, else a new root of the person's own. */
export async function coreCreate(body: Record<string, unknown>): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>('/core/nodes', {
    parent: (body.container_id as string | undefined) || null,
    content_type: (body.content_type as string | undefined) || 'text/markdown',
    context: contextOf(body.context),
    content: body.content ?? null,
    ...(body.before_id ? { before: body.before_id } : {}),
  }));
}

/** Change a node's context or content. A `name` or `description` given without a context is
 *  written into the node's current context, as its title and description. */
export async function coreUpdate(id: string, updates: Record<string, unknown>): Promise<ArtifactResponse> {
  return (await coreUpdateAtVersion(id, updates, '')).artifact;
}

/** The node `id` as an artifact, with its version as an entity tag. */
export async function coreReadAtVersion(id: string): Promise<{ artifact: ArtifactResponse; etag: string }> {
  const n = await get<CoreNode>(`/core/nodes/${id}`);
  return { artifact: asArtifact(n), etag: etagOf(n) };
}

/** Apply `updates` to `id` only while it is still at `ifMatch` (any version when empty); answers
 * the node and its new version. A node no longer at `ifMatch` rejects with Mantle's 412. A `state`
 * of `archived` keeps the node archived on the core (never purged, not in Trash) and `live` puts it
 * back; a node's context and content are written first, when the update names them. Only Delete
 * goes to Trash ({@link coreTrash}). */
export async function coreUpdateAtVersion(
  id: string, updates: Record<string, unknown>, ifMatch: string,
): Promise<{ artifact: ArtifactResponse; etag: string }> {
  const { state, ...rest } = updates;
  const writes = ['context', 'content', 'name', 'description'].some((k) => k in rest);
  let at = writes || (state !== 'archived' && state !== 'live')
    ? await coreWriteAtVersion(id, rest, ifMatch) : null;
  if (state === 'archived' || state === 'live') {
    const n = await post<CoreNode>(`/core/nodes/${id}/${state === 'archived' ? 'archive' : 'unarchive'}`);
    at = { artifact: asArtifact(n), etag: etagOf(n) };
  }
  return at as { artifact: ArtifactResponse; etag: string };
}

async function coreWriteAtVersion(
  id: string, updates: Record<string, unknown>, ifMatch: string,
): Promise<{ artifact: ArtifactResponse; etag: string }> {
  let context: Record<string, unknown> | null = 'context' in updates ? contextOf(updates.context) : null;
  if (context === null && ('name' in updates || 'description' in updates)) {
    const current = await get<CoreNode>(`/core/nodes/${id}`);
    context = { ...current.context };
    if (typeof updates.name === 'string') context.title = updates.name;
    if (typeof updates.description === 'string') context.description = updates.description;
  }
  const body = { context, content: 'content' in updates ? updates.content : null };
  const n = ifMatch
    ? await put<CoreNode>(`/core/nodes/${id}`, body, { headers: { 'If-Match': ifMatch } })
    : await put<CoreNode>(`/core/nodes/${id}`, body);
  return { artifact: asArtifact(n), etag: etagOf(n) };
}

function etagOf(n: CoreNode): string {
  return n.version ? `"${n.version}"` : '';
}

/** Put a node in the person's Trash. */
export async function coreTrash(id: string): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>(`/core/nodes/${id}/trash`));
}

/** Take a node back out of Trash. */
export async function coreUntrash(id: string): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>(`/core/nodes/${id}/untrash`));
}

/** What the person put in Trash, most recent first. */
export async function coreTrashList(): Promise<ArtifactResponse[]> {
  const { items } = await get<{ items: CoreNode[] }>('/core/trash');
  return items.map(asArtifact);
}

/** Erase a node and every member reached only through it. */
export async function coreDelete(id: string): Promise<void> {
  await del(`/core/nodes/${id}`);
}

/** A node at the other end of a named link, with the link's name and direction. */
export type CoreLink = ArtifactResponse & { relationship: string; direction: 'in' | 'out' };

/** The named links at a node whose other end the person reads. */
export async function coreLinks(id: string, direction: 'in' | 'out' | 'both' = 'both'): Promise<CoreLink[]> {
  const { items } = await get<{ items: Array<CoreNode & { relationship: string; direction: 'in' | 'out' }> }>(
    `/core/nodes/${id}/links`, { params: { direction } });
  return items.map((n) => ({ ...asArtifact(n), relationship: n.relationship, direction: n.direction }));
}

/** Link `target` from `id` under `relationship`. */
export async function coreLink(id: string, target: string, relationship: string): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>(`/core/nodes/${id}/links`, { relationship, target }));
}

/** Remove the node's links named `relationship`. */
export function coreUnlink(id: string, relationship: string): Promise<{ id: string; relationship: string; removed: number }> {
  return del(`/core/nodes/${id}/links/${encodeURIComponent(relationship)}`);
}

/** Hold `node` in `container` as well. */
export async function corePlace(container: string, node: string, before?: string): Promise<ArtifactResponse> {
  return asArtifact(await post<CoreNode>(`/core/nodes/${container}/children`,
                                         before ? { node, before } : { node }));
}

/** Take `node` out of `container`: out of where it was made, it moves to another holder or Trash. */
export function coreUnplace(container: string, node: string): Promise<{ id: string; removed: boolean; container_id: string; archived: boolean }> {
  return del(`/core/nodes/${container}/children/${encodeURIComponent(node)}`);
}

/** Read or change where nodes are held, in the shape `/artifacts/memberships` answers. */
export function coreMemberships<T>(body: Record<string, unknown>): Promise<T> {
  return post<T>('/core/memberships', body);
}
