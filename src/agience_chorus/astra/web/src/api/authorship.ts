import { coreRead } from './core';
import { proxyToolCall } from './mcp';
import { safeParseArtifactContext } from '@/utils/artifactContext';

type Origin = { kind?: string; source?: { artifact?: string } };

/** The artifacts a document's record says its text was pasted from. */
function pastedFrom(authorship: unknown): string[] {
  const origins = (authorship as { record?: { origins?: Origin[] } } | undefined)?.record?.origins ?? [];
  return [...new Set(origins.filter(o => o.kind === 'pasted' && o.source?.artifact).map(o => String(o.source!.artifact)))];
}

/**
 * Export a document with its authorship summary and claim check (FR-044). The document is read from the core as the
 * person reaches it; of the artifacts its text was pasted from, those its author made are named, since the claim
 * passes on them. Astra builds the export and names its file; this saves it. Returns null on success, or the reason
 * the export failed.
 */
export async function exportDocument(artifactId: string): Promise<string | null> {
  const doc = await coreRead(artifactId);
  const ctx = safeParseArtifactContext(doc.context);
  const author = doc.created_by;
  const made = author ? (await Promise.all(pastedFrom(ctx.authorship).map(id => coreRead(id)
    .then(src => (src.created_by === author ? id : null), () => null)))).filter((id): id is string => id !== null) : [];
  const result = await proxyToolCall('export_document', {
    artifact_id: artifactId,
    text: typeof doc.content === 'string' ? doc.content : '',
    authorship: ctx.authorship === undefined ? '' : JSON.stringify(ctx.authorship),
    title: typeof ctx.title === 'string' ? ctx.title : '',
    content_type: doc.content_type || 'text/markdown',
    author_made: JSON.stringify(made),
  }, 'astra');
  const answer = JSON.parse(result.content?.[0]?.text ?? '{}');
  if (answer.status !== 'ok') return answer.reason ?? 'the export failed';
  const url = URL.createObjectURL(new Blob([JSON.stringify(answer.export, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = answer.filename;
  link.click();
  URL.revokeObjectURL(url);
  return null;
}
