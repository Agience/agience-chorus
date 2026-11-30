import { afterEach, describe, expect, it, vi } from 'vitest';

const proxyToolCall = vi.fn();
vi.mock('../mcp', () => ({ proxyToolCall: (...args: unknown[]) => proxyToolCall(...args) }));

import { exportDocument } from '../authorship';

describe('exportDocument', () => {
  afterEach(() => vi.restoreAllMocks());

  it('saves the export Astra builds under the name it gives', async () => {
    proxyToolCall.mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({
      status: 'ok', filename: 'doc-1.authorship.json', export: { text: 'x' } }) }] });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:1');
    URL.revokeObjectURL = vi.fn();

    expect(await exportDocument('doc-1')).toBeNull();
    expect(proxyToolCall).toHaveBeenCalledWith('export_document', { artifact_id: 'doc-1' }, 'astra');
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('doc-1.authorship.json');
  });

  it('returns the reason when the export fails', async () => {
    proxyToolCall.mockResolvedValue({ content: [{ type: 'text', text: JSON.stringify({
      status: 'error', reason: 'failed to read the document' }) }] });
    expect(await exportDocument('doc-1')).toBe('failed to read the document');
  });
});
