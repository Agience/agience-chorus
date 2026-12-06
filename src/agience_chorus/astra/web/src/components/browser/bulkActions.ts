// What a bulk action does across a selection, apart from the Browser that offers it: each artifact
// is written on its own, and the result is said once for the whole selection.
import type { Artifact } from '@/context/workspace/workspace.types';
import { safeParseArtifactContext, stringifyArtifactContext } from '@/utils/artifactContext';
import { unique } from '@/display-state/lists';

type Update = (patch: Partial<Artifact>, version?: undefined,
  options?: { announce?: boolean }) => Promise<boolean>;

/** Archive each artifact without its own notice, then announce the archived ones once. Resolves
 * to the ids the store archived. */
export async function archiveAll(
  items: Artifact[],
  update: Update,
  announce: (ids: string[]) => void,
  each?: (artifact: Artifact) => void,
): Promise<string[]> {
  const archived: string[] = [];
  for (const artifact of items) {
    each?.(artifact);
    if (await update({ id: String(artifact.id), state: 'archived' }, undefined, { announce: false })) {
      archived.push(String(artifact.id));
    }
  }
  if (archived.length) announce(archived);
  return archived;
}

/** Add `tags` to each artifact (or replace its tags), read as stored first. Resolves to how many
 * were written and how many were refused; a write that resolves false counts as refused, as does
 * one that throws. */
export async function tagAll(
  items: Artifact[],
  read: (id: string) => Promise<Artifact>,
  update: Update,
  tags: string[],
  replaceExisting: boolean,
): Promise<{ written: number; refused: number }> {
  let written = 0;
  let refused = 0;
  for (const artifact of items) {
    const id = String(artifact.id);
    try {
      const context = safeParseArtifactContext((await read(id)).context);
      const held = !replaceExisting && Array.isArray(context.tags) ? context.tags : [];
      const ok = await update({ id, context: stringifyArtifactContext({ ...context, tags: unique([...held, ...tags]) }) });
      if (ok) written += 1; else refused += 1;
    } catch {
      refused += 1;
    }
  }
  return { written, refused };
}
