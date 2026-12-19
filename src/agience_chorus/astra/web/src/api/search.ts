// api/search.ts
//
// Search, as Mantle's core answers it for the person: what they may read that matches the text.
import { coreSearch, coreVisible } from './core';
import type { SearchRequest, SearchResponse } from './types/search';

/** One search, answered from the core. */
function recall(request: SearchRequest): Promise<SearchResponse> {
  return coreSearch(composedQuery(request));
}

/** The search panel's `exact`, `tag` and `types`, and the request's `collection_id`, written into
 * the query text as the filters they stand for. Mantle runs the text as it is. */
function composedQuery(body: SearchRequest): string {
  const parts: string[] = [];
  const text = body.query_text.trim();
  if (text) parts.push(body.exact ? `="${text.replace(/"/g, '')}"` : text);
  const tag = (body.tag ?? '').trim();
  if (tag) parts.push(body.tag_exact ? `tag:="${tag.replace(/"/g, '')}"` : `tag:${tag.replace(/\s+/g, '')}`);
  const types = (body.types ?? []).map((t) => t.trim()).filter((t) => t && !t.includes(','));
  if (types.length) parts.push(`type:${types.join(',')}`);
  if (body.collection_id) parts.push(`collection_id:${body.collection_id}`);
  return parts.join(' ');
}

/** Search within one workspace. */
export function searchWorkspace(request: SearchRequest): Promise<SearchResponse> {
  return recall(request);
}

/** Search within one collection. */
export function searchCollection(request: SearchRequest): Promise<SearchResponse> {
  return recall(request);
}

/** Search across everything the caller can reach. */
export function searchGlobal(request: SearchRequest): Promise<SearchResponse> {
  return recall(request);
}

/** What a picker finds for `query` among artifacts of `types`, as ids: first those whose title holds
 * the text, which finds a name from part of a word, then what the search finds, in its order. */
export async function searchChoices(query: string, types: string[]): Promise<string[]> {
  const [named, found] = await Promise.all([
    coreVisible(types, 'read', query),
    coreSearch(composedQuery({ query_text: query, types })),
  ]);
  return [
    ...named.map((a) => String(a.id)),
    ...found.hits.flatMap((h) => (h.root_id && h.root_id !== h.id ? [h.id, h.root_id] : [h.id])),
  ];
}
