/**
 * The feed: what changed in the person's light cone, newest first, across every collection they
 * reach, in one call (Mantle's `/artifacts/visible?order=changed`, Pharos design/feed.md). Each row
 * says why it is there: `why` names the collection, or the shared artifact, that brings it in.
 */
import { get } from '@/api/api';
import type { Artifact } from '@/context/workspace/workspace.types';

/** One row of the feed: an artifact as the list routes answer it, with why it is in the feed. */
export type FeedRow = Artifact & { why?: string };

/** One page of the feed and the cursor that reads on from it (`null` at the end). */
export interface FeedPage { items: FeedRow[]; next: string | null }

/** Rows a page asks for from each origin the node holds. */
export const FEED_PAGE = 50;

/** A page of the feed, from `cursor` (the `next` of the page before) or the newest. A failed call
 * rejects, so a caller tells "nothing there" from "not read". */
export async function readFeed(cursor?: string | null): Promise<FeedPage> {
  const body = await get<{ items?: FeedRow[]; has_more?: boolean; next_cursor?: string | null }>(
    '/artifacts/visible', { params: { order: 'changed', limit: FEED_PAGE, ...(cursor ? { cursor } : {}) } });
  return { items: body?.items ?? [], next: body?.has_more ? body?.next_cursor ?? null : null };
}

/** A row's context as an object, whether the node answered it as JSON text or as an object. */
export function contextOf(row: { context?: unknown }): Record<string, unknown> {
  const c = row.context;
  if (c && typeof c === 'object') return c as Record<string, unknown>;
  try { return JSON.parse(String(c || '{}')) as Record<string, unknown>; } catch { return {}; }
}
