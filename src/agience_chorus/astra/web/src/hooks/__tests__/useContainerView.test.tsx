// A container's view reads its members once and holds them. A save to one of them, which the
// workspace announces and shows in its list, runs the view once more on the held members with no
// new read; a member coming, going or changing state reads them again.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../../api/api', () => ({ get: vi.fn(), getList: vi.fn(), post: vi.fn(() => Promise.resolve({ primary: [] })),
  postList: vi.fn(), patch: vi.fn(), del: vi.fn(), put: vi.fn() }));

import { get, post } from '../../api/api';
import { useContainerView, VIEW_SETTLE_MS } from '../useContainerView';
import { announceArtifactChange, announceMembershipChange } from '@/constants/strings';

const choices = { apart: [], kinds: [], hidden_kinds: [], sort: 'recent' };
const note = { id: 'n1', state: 'draft', content: '' };
const one = [note];
const gone = { id: 'n9', state: 'archived', content: 'old' };

const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS + 1); }); };
const reads = () => vi.mocked(get).mock.calls.length;
const runs = () => vi.mocked(post).mock.calls.length;
const lastMembers = () => (vi.mocked(post).mock.calls.slice(-1)[0]?.[1] as { members: { id: string; content?: string }[] }).members;

describe('useContainerView', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const asNode = (m: { id: string; state: string; content: string }) => ({
      ...m, content_type: 'text/markdown', created_at: 1, updated_at: 1, context: {} });
    vi.mocked(get).mockReset().mockImplementation((_url: string, config?: Record<string, unknown>) =>
      Promise.resolve({ items: (config?.params as { state?: string } | undefined)?.state === 'archived'
        ? [asNode(gone)] : [asNode(note)], next: null }) as never);
    vi.mocked(post).mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('runs a save on the held members: one run, no new read', async () => {
    const { rerender } = renderHook(({ held }) => useContainerView('ws1', choices, held).view, { initialProps: { held: [note] } });
    await settle();
    expect([reads(), runs()]).toEqual([2, 1]);

    const saved = { id: 'n1', content: '# Heading one', context: '{}' };
    act(() => { announceArtifactChange(saved); });
    rerender({ held: [{ ...note, ...saved }] });
    await settle();
    expect([reads(), runs()]).toEqual([2, 2]);
    expect(lastMembers().find(m => m.id === 'n1')?.content).toBe('# Heading one');
  });

  it('reads the members again when one is archived', async () => {
    renderHook(() => useContainerView('ws1', choices, one).view);
    await settle();
    act(() => { announceArtifactChange({ id: 'n1', state: 'archived' }); });
    await settle();
    expect([reads(), runs()]).toEqual([4, 2]);
  });

  it('reads the members again when a new one is announced', async () => {
    renderHook(() => useContainerView('ws1', choices, one).view);
    await settle();
    act(() => { announceArtifactChange({ id: 'n2', state: 'draft' }); });
    await settle();
    expect(reads()).toBe(4);
  });

  it('reads the members again on a membership change in the container', async () => {
    renderHook(() => useContainerView('ws1', choices, one).view);
    await settle();
    act(() => { announceMembershipChange({ container_id: 'other', id: 'x' }); });
    await settle();
    expect(reads()).toBe(2);
    act(() => { announceMembershipChange({ container_id: 'ws1', id: 'n1', archived: true }); });
    await settle();
    expect(reads()).toBe(4);
  });

  it('reads the members again when the held list gains one', async () => {
    const { rerender } = renderHook(({ held }) => useContainerView('ws1', choices, held).view, { initialProps: { held: [note] } });
    await settle();
    rerender({ held: [note, { id: 'n3', state: 'draft', content: '' }] });
    await settle();
    expect(reads()).toBe(4);
  });
});
