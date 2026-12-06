// Artifacts dropped onto a collection join it in one membership call. Each artifact Mantle refuses
// is shown as an error, the others still join, and a call that fails outright is shown, not thrown.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { postMock, toastMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  toastMock: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock('@/api/api', () => ({
  get: vi.fn(), getList: vi.fn(), post: postMock, postList: vi.fn(), patch: vi.fn(), del: vi.fn(), put: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: toastMock }));

import { addArtifactsToCollection } from '../addToCollection';
import { MEMBERSHIP_CHANGED_EVENT } from '@/constants/strings';

const item = (id: string, containerIds: string[]) => ({
  id, root_id: id, container_ids: containerIds, containers: [], committed_collection_ids: [],
});

describe('dropping artifacts on a collection', () => {
  beforeEach(() => {
    postMock.mockReset();
    toastMock.error.mockReset();
  });

  it('sends one request for both artifacts and shows the one Mantle refused', async () => {
    postMock.mockResolvedValue({
      items: [item('a1', ['ws-1', 'col-1']), item('a2', ['ws-1'])],
      all: ['ws-1'], some: ['col-1'], archived: [],
      failed: [{ artifact_id: 'a2', container_id: 'col-1', detail: 'You can view this collection but not add to it' }],
    });
    const announced = vi.fn();
    window.addEventListener(MEMBERSHIP_CHANGED_EVENT, announced);

    const held = await addArtifactsToCollection('col-1', ['a1', 'a2']);

    window.removeEventListener(MEMBERSHIP_CHANGED_EVENT, announced);
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock).toHaveBeenCalledWith('/artifacts/memberships', { artifact_ids: ['a1', 'a2'], add: ['col-1'] });
    expect(held).toBe(1);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    const [title, opts] = toastMock.error.mock.calls[0];
    expect(title).toBe('Could not add 1 of 2 artifacts to this collection');
    expect(opts.description).toBe('You can view this collection but not add to it');
    expect(announced).toHaveBeenCalledTimes(1);
  });

  it('shows a call that fails outright instead of throwing it', async () => {
    postMock.mockRejectedValue({ response: { status: 500, data: { detail: 'Mantle is unavailable' } } });

    await expect(addArtifactsToCollection('col-1', ['a1', 'a2'])).resolves.toBe(0);

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith('Could not add to this collection', { description: 'Mantle is unavailable' });
  });
});
