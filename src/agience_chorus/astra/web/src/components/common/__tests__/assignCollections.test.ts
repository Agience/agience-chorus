import { beforeEach, describe, expect, it, vi } from 'vitest';

// The artifact editor and its dialog put an artifact in the picked collections with one membership
// call. A refused change is shown and never throws, so the content edit saved beside it is kept.
const changeMembershipsMock = vi.fn();
vi.mock('@/api/collections', async (orig) => ({
  ...(await orig<typeof import('@/api/collections')>()),
  changeMemberships: (...a: unknown[]) => changeMembershipsMock(...a),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import { MEMBERSHIP_CHANGED_EVENT } from '@/constants/strings';
import { assignCollections } from '../assignCollections';

describe('assigning an artifact to collections', () => {
  const announced: string[] = [];
  const hear = (e: Event) => announced.push((e as CustomEvent).detail.container_id);
  beforeEach(() => {
    changeMembershipsMock.mockReset();
    vi.mocked(toast.error).mockReset();
    announced.length = 0;
    window.removeEventListener(MEMBERSHIP_CHANGED_EVENT, hear);
    window.addEventListener(MEMBERSHIP_CHANGED_EVENT, hear);
  });

  it('names only the collections that change, in one call, so its workspace keeps it', async () => {
    changeMembershipsMock.mockResolvedValue({ failed: [] });
    expect(await assignCollections('a1', ['c-old', 'c-kept'], ['c-kept', 'c-new'])).toBe(true);
    expect(changeMembershipsMock).toHaveBeenCalledTimes(1);
    expect(changeMembershipsMock).toHaveBeenCalledWith(['a1'], { add: ['c-new'], remove: ['c-old'] });
    expect(announced.sort()).toEqual(['c-new', 'c-old']);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('shows a refused add and returns, never throwing', async () => {
    changeMembershipsMock.mockResolvedValue({
      failed: [{ artifact_id: 'a1', container_id: 'c-new', detail: 'You cannot add to Plans' }],
    });
    await expect(assignCollections('a1', [], ['c-new'])).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledWith(expect.any(String), { description: 'You cannot add to Plans' });
    expect(announced).toEqual(['c-new']);
  });

  it('shows a failed call and returns, never throwing', async () => {
    changeMembershipsMock.mockRejectedValue(new Error('offline'));
    await expect(assignCollections('a1', ['c-old'], [])).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('makes no call when nothing changes', async () => {
    expect(await assignCollections('a1', ['c1'], ['c1'])).toBe(true);
    expect(changeMembershipsMock).not.toHaveBeenCalled();
  });
});
