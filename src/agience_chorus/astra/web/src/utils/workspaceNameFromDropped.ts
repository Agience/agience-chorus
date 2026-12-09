import { safeParseArtifactContext } from './artifactContext';
import { firstLine } from './titleFromFirstLine';

type Dropped = { context?: unknown; content?: unknown };

/** What one dropped artifact is called: its title or filename, else its content's first line. */
function called(artifact: Dropped): string {
  const ctx = safeParseArtifactContext(artifact.context);
  const named = String(ctx.title ?? ctx.filename ?? '').trim();
  return named || firstLine(artifact.content);
}

/** The name of a workspace made by dropping artifacts, so none is made unnamed: the first dropped
 * artifact's name, with "and N more" for the rest; with none named, how many were dropped. */
export function workspaceNameFromDropped(dropped: Dropped[], count = dropped.length): string {
  const first = dropped.map(called).find(Boolean);
  const total = Math.max(count, dropped.length);
  if (!first) return total === 1 ? '1 dropped artifact' : `${total} dropped artifacts`;
  return total > 1 ? `${first} and ${total - 1} more` : first;
}
