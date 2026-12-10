// A file's upload, its state and where its bytes are read from go to Mantle's /core, never
// /artifacts (B-6887).
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn(), getList: vi.fn() }));

import { get, patch, post } from '../api';
import { getArtifactContentUrl, initiateUpload, updateUploadStatus } from '../workspaces';
import { getCollectionArtifactContentUrl } from '../collections';

const NODE = { id: 'f1', content_type: 'application/pdf', created_at: 1, updated_at: 2,
               context: { title: 'q3.pdf', filename: 'q3.pdf', upload: { status: 'pending' } } };

describe('files on the core', () => {
  beforeEach(() => {
    vi.mocked(get).mockReset().mockResolvedValue({ url: '/core/nodes/f1/content', expires_in: null });
    vi.mocked(post).mockReset().mockResolvedValue({ upload_id: 'f1', mode: 'proxied', method: 'PUT',
                                                   url: '/core/nodes/f1/content', key: null, artifact: NODE });
    vi.mocked(patch).mockReset().mockResolvedValue(NODE);
  });

  it('sends the four upload and content calls to /core', async () => {
    const init = await initiateUpload('ws', { filename: 'q3.pdf', content_type: 'application/pdf', size: 3 });
    expect(vi.mocked(post).mock.calls[0][0]).toBe('/core/nodes/ws/uploads');
    expect(init.url).toBe('/core/nodes/f1/content');
    expect((init.artifact as { name?: string }).name).toBe('q3.pdf');

    const after = await updateUploadStatus('ws', 'f1', { status: 'complete' });
    expect(vi.mocked(patch).mock.calls[0][0]).toBe('/core/nodes/f1/upload');
    expect(after.id).toBe('f1');

    await getArtifactContentUrl('ws', 'f1');
    await getCollectionArtifactContentUrl('ws', 'f1');
    expect(vi.mocked(get).mock.calls.map((c) => c[0])).toEqual(
      ['/core/nodes/f1/content-url', '/core/nodes/f1/content-url']);

    const asked = [...vi.mocked(get).mock.calls, ...vi.mocked(post).mock.calls,
                   ...vi.mocked(patch).mock.calls].map((c) => String(c[0]));
    expect(asked.every((p) => p.startsWith('/core/'))).toBe(true);
  });
});
