import { safeParseArtifactContext, type ArtifactContext } from './artifactContext';

/** The context key Crystal sets when it names a new artifact after its type ("Untitled Markdown"):
 * the title is a placeholder, not one the person gave. */
export const TITLED_BY = 'titled_by';
/** What a title taken from content is cut to, as Crystal cuts it. */
const FROM_CONTENT_MAX = 80;

/** The content's first non-empty line, headings unmarked; empty when it has none. */
export function firstLine(content: unknown): string {
  const text = typeof content === 'string' ? content : '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^#+\s*/, '').trim();
    if (line) return line.slice(0, FROM_CONTENT_MAX);
  }
  return '';
}

/** The context a save should write so a type-named artifact takes its name from its first line.
 *
 * `stored` is the artifact's context as last read; `sent` is the context the save carries, if any.
 * While the stored context is marked as titled by its type: a save whose title differs from the
 * stored one is the person naming it, and only drops the mark; otherwise a save with a first line
 * takes it as the title and drops the mark. Returns undefined when the save is to go as it is. */
export function titleFromFirstLine(stored: unknown, sent: unknown, content: unknown): ArtifactContext | undefined {
  const before = safeParseArtifactContext(stored);
  if (before[TITLED_BY] !== 'type') return undefined;
  const given = sent === undefined ? undefined : safeParseArtifactContext(sent);
  const named = given !== undefined && typeof given.title === 'string' && given.title.trim() !== ''
    && given.title.trim() !== String(before.title ?? '').trim();
  const base: ArtifactContext = { ...(given ?? before) };
  if (named) {
    delete base[TITLED_BY];
    return base;
  }
  const line = firstLine(content);
  if (!line) return undefined;
  delete base[TITLED_BY];
  return { ...base, title: line };
}
