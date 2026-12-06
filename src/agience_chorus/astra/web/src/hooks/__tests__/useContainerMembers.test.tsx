// A container's members: read once per container, only the latest answer kept, a failed read shown
// as an error, and the container's events applied.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const { listMock, subscribeMock, handlers } = vi.hoisted(() => ({
  listMock: vi.fn(),
  subscribeMock: vi.fn(),
  handlers: { current: null as null | Record<string, (...a: unknown[]) => void> },
}));

vi.mock('../../api/collections', () => ({
  listCollectionArtifacts: (...a: unknown[]) => listMock(...a),
  subscribeCollectionEvents: (...a: unknown[]) => subscribeMock(...a),
}));

import { MEMBERS_LOAD_ERROR, useContainerMembers } from '../useContainerMembers';
import { announceArtifactChange, announceMembershipChange } from '@/constants/strings';

const member = (id: string) => ({ id, root_id: id, content: '', context: '{}', state: 'live' });
const ids = (list: { id?: string }[]) => list.map((m) => m.id);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe('useContainerMembers', () => {
  beforeEach(() => {
    listMock.mockReset();
    handlers.current = null;
    subscribeMock.mockReset().mockImplementation((_id: string, h: Record<string, (...a: unknown[]) => void>) => {
      handlers.current = h;
      return () => {};
    });
  });

  it('reads the members of the container once', async () => {
    listMock.mockResolvedValue([member('m1')]);
    const { result } = renderHook(() => useContainerMembers('c1'));
    await waitFor(() => expect(ids(result.current.members)).toEqual(['m1']));
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(listMock).toHaveBeenCalledWith('c1');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('reads nothing without a container', () => {
    const { result } = renderHook(() => useContainerMembers(null));
    expect(listMock).not.toHaveBeenCalled();
    expect(subscribeMock).not.toHaveBeenCalled();
    expect(result.current.members).toEqual([]);
  });

  it('drops the answer for a container that is no longer open', async () => {
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    listMock.mockImplementation((id: string) => (id === 'a' ? first.promise : second.promise));
    const { result, rerender } = renderHook(({ id }) => useContainerMembers(id), { initialProps: { id: 'a' } });
    rerender({ id: 'b' });
    await act(async () => { second.resolve([member('b1')]); });
    await act(async () => { first.resolve([member('a1')]); });
    expect(ids(result.current.members)).toEqual(['b1']);
    expect(result.current.loading).toBe(false);
  });

  it('drops an answer that arrives after the component is gone', async () => {
    const answer = deferred<unknown[]>();
    listMock.mockReturnValue(answer.promise);
    const { result, unmount } = renderHook(() => useContainerMembers('c1'));
    unmount();
    await act(async () => { answer.resolve([member('m1')]); });
    expect(result.current.members).toEqual([]);
  });

  it('shows a failed read as an error, not as an empty container, and a reload clears it', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    listMock.mockRejectedValueOnce(new Error('down')).mockResolvedValue([member('m1')]);
    const { result } = renderHook(() => useContainerMembers('c1'));
    await waitFor(() => expect(result.current.error).toBe(MEMBERS_LOAD_ERROR));
    expect(result.current.loading).toBe(false);
    expect(result.current.members).toEqual([]);

    await act(async () => { await result.current.reload(); });
    expect(result.current.error).toBeNull();
    expect(ids(result.current.members)).toEqual(['m1']);
    quiet.mockRestore();
  });

  it("applies the container's server events and stops listening when it closes", async () => {
    const unsubscribe = vi.fn();
    subscribeMock.mockImplementation((_id: string, h: Record<string, (...a: unknown[]) => void>) => {
      handlers.current = h;
      return unsubscribe;
    });
    listMock.mockResolvedValue([member('m1')]);
    const { result, unmount } = renderHook(() => useContainerMembers('c1'));
    await waitFor(() => expect(ids(result.current.members)).toEqual(['m1']));
    expect(subscribeMock).toHaveBeenCalledWith('c1', expect.any(Object));

    act(() => { handlers.current?.onArtifactCreated(member('m2')); });
    expect(ids(result.current.members)).toEqual(['m1', 'm2']);
    act(() => { handlers.current?.onArtifactUpdated({ ...member('m2'), content: 'new' }); });
    expect(result.current.members.find((m) => m.id === 'm2')?.content).toBe('new');
    act(() => { handlers.current?.onArtifactDeleted('m1'); });
    expect(ids(result.current.members)).toEqual(['m2']);

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('reads nothing for a change held elsewhere, and reads again for a membership change here', async () => {
    listMock.mockResolvedValue([member('m1')]);
    const { result } = renderHook(() => useContainerMembers('c1'));
    await waitFor(() => expect(ids(result.current.members)).toEqual(['m1']));

    act(() => { announceArtifactChange({ id: 'w1', state: 'live', container_ids: ['ws-1'] }); });
    act(() => { announceArtifactChange({ id: 'w2', state: 'live' }); });
    act(() => { announceMembershipChange({ container_id: 'other' }); });
    expect(listMock).toHaveBeenCalledTimes(1);

    act(() => { announceMembershipChange({ container_id: 'c1' }); });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('reads again for a live item it does not list when the change comes on its own channel', async () => {
    listMock.mockResolvedValue([member('m1')]);
    const { result } = renderHook(() => useContainerMembers('c1'));
    await waitFor(() => expect(ids(result.current.members)).toEqual(['m1']));

    act(() => { handlers.current?.onArtifactUpdated(member('m9')); });
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});
