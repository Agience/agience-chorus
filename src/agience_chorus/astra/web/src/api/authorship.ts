import { proxyToolCall } from './mcp';

/**
 * Export a document with its authorship summary and claim check (FR-044): Astra builds the export and names its
 * file; this saves it. Returns null on success, or the reason the export failed.
 */
export async function exportDocument(artifactId: string): Promise<string | null> {
  const result = await proxyToolCall('export_document', { artifact_id: artifactId }, 'astra');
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
