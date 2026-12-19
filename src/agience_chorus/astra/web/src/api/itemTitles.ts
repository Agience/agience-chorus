import { getArtifact } from '@/api/artifacts';
import { safeParseArtifactContext } from '@/utils/artifactContext';

/** An item's title as the person knows it: its context's title, else its name; at most 200 characters. */
export function itemTitle(doc: { context?: unknown; name?: unknown }): string {
  const c = safeParseArtifactContext(doc.context) as Record<string, unknown>;
  const title = typeof c.title === 'string' && c.title ? c.title : (typeof doc.name === 'string' ? doc.name : '');
  return title.trim().slice(0, 200);
}

/** The titles of the items a run reaches, in order, read in the person's session; `known` gives the ones
 *  already in hand. An item with no title, or one the person cannot read, shows as "Untitled item". */
export async function reachTitles(ids: string[], known: Record<string, string>): Promise<string[]> {
  return Promise.all(ids.map(async (id) => {
    if (known[id]) return known[id];
    try {
      return itemTitle(await getArtifact(id)) || 'Untitled item';
    } catch {
      return 'Untitled item';
    }
  }));
}
