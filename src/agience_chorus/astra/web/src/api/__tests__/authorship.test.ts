import { afterEach, describe, expect, it, vi } from 'vitest';

const proxyToolCall = vi.fn();
const coreRead = vi.fn();
vi.mock('../mcp', () => ({ proxyToolCall: (...args: unknown[]) => proxyToolCall(...args) }));
vi.mock('../core', () => ({ coreRead: (...args: unknown[]) => coreRead(...args) }));

import { exportDocument } from '../authorship';

const record = { origins: [{ kind: 'pasted', source: { artifact: 'notes-1' } }, { kind: 'pasted', source: { artifact: 'theirs-1' } },
  { kind: 'typed' }], spans: [] };
const authorship = { record, text_hash: 'h1' };
const nodes: Record<string, object> = {
  'doc-1': { id: 'doc-1', content: 'the text', content_type: 'text/markdown', created_by: 'ann',
    context: JSON.stringify({ title: 'Essay', authorship }) },
  'notes-1': { id: 'notes-1', created_by: 'ann', context: '{}' },
  'theirs-1': { id: 'theirs-1', created_by: 'bob', context: '{}' },
};

describe('exportDocument', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends Astra the document as the core holds it, naming what its author made, and saves the export', async () => {
    coreRead.mockImplementation(async (id: string) => nodes[id]);
    proxyToolCall.mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({
      status: 'ok', filename: 'doc-1.authorship.json', export: { text: 'x' } }) }] });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:1');
    URL.revokeObjectURL = vi.fn();

    expect(await exportDocument('doc-1')).toBeNull();
    expect(proxyToolCall).toHaveBeenCalledWith('export_document', {
      artifact_id: 'doc-1', text: 'the text', authorship: JSON.stringify(authorship), title: 'Essay',
      content_type: 'text/markdown', author_made: JSON.stringify(['notes-1']) }, 'astra');
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('doc-1.authorship.json');
  });

  it('returns the reason when the export fails', async () => {
    coreRead.mockImplementation(async (id: string) => nodes[id]);
    proxyToolCall.mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({
      status: 'error', reason: 'invalid input' }) }] });
    expect(await exportDocument('doc-1')).toBe('invalid input');
  });
});
