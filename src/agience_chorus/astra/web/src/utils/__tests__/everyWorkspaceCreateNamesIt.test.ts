// Every way a workspace is made names it, so none is made unnamed (B-6176). The New workspace
// dialog (from the header, the empty state and the command palette, which all open it) sends the
// typed name, or a blank one that Crystal names "New workspace", numbered; a drop of artifacts on
// the header, and a drop of an untitled workspace card, are named from what was dropped.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/api/api', () => ({
  get: vi.fn(), getList: vi.fn(), LIST_PAGE: 500, post: vi.fn(), patch: vi.fn(), del: vi.fn(), put: vi.fn(),
}));

import { post } from '@/api/api';
import { createWorkspace } from '@/api/workspaces';
import { workspaceNameFromDropped } from '../workspaceNameFromDropped';

const WS = 'application/vnd.agience.workspace+json';
const made = { id: 'w', content_type: WS, created_at: 1, updated_at: 1, context: {} };
const md = (title: string | undefined, content = '') =>
  ({ context: JSON.stringify({ content_type: 'text/markdown', ...(title ? { title } : {}) }), content });

describe('every workspace create names it', () => {
  beforeEach(() => { vi.mocked(post).mockReset(); });

  it('the dialog sends the name typed', async () => {
    vi.mocked(post).mockResolvedValueOnce({ name: 'Pilot' }).mockResolvedValueOnce(made);
    await createWorkspace({ name: ' Pilot ', description: '' });
    expect(vi.mocked(post).mock.calls[0][1]).toMatchObject({ name: 'Pilot', context: JSON.stringify({ content_type: WS, title: 'Pilot' }) });
  });

  it('the dialog left blank has Crystal name it', async () => {
    vi.mocked(post).mockResolvedValueOnce({ name: 'New workspace 2', content_type: WS,
      context: JSON.stringify({ content_type: WS, title: 'New workspace 2' }) }).mockResolvedValueOnce(made);
    await createWorkspace({ name: '', description: '' });
    expect(vi.mocked(post).mock.calls[0][0]).toBe('/types/name');
    expect(vi.mocked(post).mock.calls[1]).toMatchObject(['/core/nodes', { context: { title: 'New workspace 2' } }]);
  });

  it('a drop of artifacts on the header is named from the first, with how many more', () => {
    expect(workspaceNameFromDropped([md('Budget'), md('Plan')])).toBe('Budget and 1 more');
    expect(workspaceNameFromDropped([md(undefined, '# Notes from Monday\nmore')])).toBe('Notes from Monday');
    expect(workspaceNameFromDropped([], 3)).toBe('3 dropped artifacts');
  });

  it('a drop of an untitled workspace card is named from the card', () => {
    const card = { context: JSON.stringify({ content_type: WS }), content: 'Quarterly review' };
    expect(workspaceNameFromDropped([card])).toBe('Quarterly review');
    expect(workspaceNameFromDropped([{ context: JSON.stringify({ content_type: WS }) }])).toBe('1 dropped artifact');
  });
});
