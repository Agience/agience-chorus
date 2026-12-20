/**
 * The feed: what changed in the person's light cone, newest first, across every collection they
 * reach, in one call (Mantle's `/artifacts/visible?order=changed`, Pharos design/feed.md). Each row
 * says why it is there: `why` names the collection, or the shared artifact, that brings it in; who
 * made it (`maker`) and how far the person trusts them (`distance`); and, for an agent's output, the
 * prompt that asked for it. The node ranks the page: Needs you first, a known maker before an unknown
 * one, newest first.
 */
import { get } from '@/api/api';
import type { Artifact } from '@/context/workspace/workspace.types';

/** Who made a row: a person, or an agent acting for `person` under its `slip`. */
export interface Maker { kind: 'person' | 'agent'; person: string; agent?: string; slip?: string }

/** One row of the feed: an artifact as the list routes answer it, with why it is in the feed, who
 * made it, the person's trust distance to them (0 themself, 1, 2, or `null` unknown) and its prompt. */
export type FeedRow = Artifact & { why?: string; needs?: string; maker?: Maker; distance?: number | null; prompt?: string };

/** One page of the feed, the cursor that reads on from it (`null` at the end), and whether the
 * person has seen everything new once this page is read. */
export interface FeedPage { items: FeedRow[]; next: string | null; caughtUp: boolean }

/** Rows a page asks for from each origin the node holds. */
export const FEED_PAGE = 50;

/** A page of the feed, from `cursor` (the `next` of the page before) or the newest. A failed call
 * rejects, so a caller tells "nothing there" from "not read". */
export async function readFeed(cursor?: string | null): Promise<FeedPage> {
  const body = await get<{ items?: FeedRow[]; has_more?: boolean; next_cursor?: string | null; caught_up?: boolean }>(
    '/artifacts/visible', { params: { order: 'changed', limit: FEED_PAGE, ...(cursor ? { cursor } : {}) } });
  return { items: body?.items ?? [], next: body?.has_more ? body?.next_cursor ?? null : null,
           caughtUp: body?.caught_up ?? !body?.has_more };
}

/** Who made a row, as the person reads it: themself or their agent, or someone by how well the
 * person knows them (design/feed.md, "Who wrote it, and how far you trust them"). */
export function madeBy(row: FeedRow): string {
  const m = row.maker;
  if (!m) return '';
  if (row.distance === 0) return m.kind === 'agent' ? 'By your agent' : 'By you';
  const who = row.distance === 1 ? 'someone you know'
    : row.distance === 2 ? 'someone known to someone you know' : 'someone you do not know';
  return m.kind === 'agent' ? `By an agent for ${who}` : `By ${who}`;
}

/** A row's context as an object, whether the node answered it as JSON text or as an object. */
export function contextOf(row: { context?: unknown }): Record<string, unknown> {
  const c = row.context;
  if (c && typeof c === 'object') return c as Record<string, unknown>;
  try { return JSON.parse(String(c || '{}')) as Record<string, unknown>; } catch { return {}; }
}
