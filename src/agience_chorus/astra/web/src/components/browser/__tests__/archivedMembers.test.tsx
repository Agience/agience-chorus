// src/components/browser/__tests__/archivedMembers.test.tsx
//
// An archived artifact stays findable: the container's view, which Crystal runs, offers the
// Archived chip with its members' count, and shows them when it is on. The members go with the
// call as the person read them, so the rules see fields sealed to Crystal.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../../api/api', () => ({ get: vi.fn(() => Promise.resolve({ items: [], next: null })), getList: vi.fn(),
  post: vi.fn(() => Promise.resolve({})), postList: vi.fn(), patch: vi.fn(), del: vi.fn(), put: vi.fn() }));

import { get, post } from '../../../api/api';
import { runView } from '../../../api/collections';
import FilterChips from '../FilterChips';

const chips = (list: { key: string; label: string; count: number }[]) => (
  <FilterChips chips={list} kinds={[{ key: 'pdf', count: 2 }]} activeStates={new Set()}
    activeContentTypes={new Set()} hiddenContentTypes={new Set()} onStateToggle={() => {}}
    onContentTypeToggle={() => {}} onHiddenContentTypeToggle={() => {}} onClearAll={() => {}} />
);

describe('a container view', () => {
  it('is run by the view op with the person\'s choices', async () => {
    const choices = { apart: ['archived'], kinds: [], hidden_kinds: ['image'], sort: 'title' };
    await runView('ws 1', choices);
    expect(post).toHaveBeenCalledWith('/artifacts/ws%201/op/view', { ...choices, members: [] });
  });

  it('sends the live and archived members the person read, so a sealed state reaches the rules', async () => {
    const node = (id: string, extra: Record<string, unknown> = {}) => ({
      id, content_type: 'text/markdown', created_at: 1, updated_at: 1, context: {}, ...extra });
    const live = node('b2', { context: { state: 'closed' } });
    const gone = node('b9', { state: 'archived' });
    vi.mocked(get).mockImplementation((_url: string, config?: Record<string, unknown>) =>
      Promise.resolve({ items: (config?.params as { state?: string } | undefined)?.state === 'archived' ? [gone] : [live],
                        next: null }) as never);
    const choices = { apart: [], kinds: [], hidden_kinds: [], sort: 'recent' };
    await runView('c1', choices);
    expect(get).toHaveBeenCalledWith('/core/nodes/c1/children', { params: { after: '', limit: expect.any(Number) } });
    expect(get).toHaveBeenCalledWith('/core/nodes/c1/children',
                                     { params: { after: '', limit: expect.any(Number), state: 'archived' } });
    const sent = vi.mocked(post).mock.calls[vi.mocked(post).mock.calls.length - 1][1] as { members: Array<{ id: string; state?: string; context?: unknown }> };
    expect(sent.members.map((m) => m.id)).toEqual(['b2', 'b9']);
    expect(sent.members[1].state).toBe('archived');
  });

  it('offers the chips and kinds it returns, with their counts', () => {
    render(chips([{ key: 'archived', label: 'Archived', count: 3 }, { key: 'closed', label: 'Closed', count: 1 }]));
    expect(screen.getByText(/Archived/).textContent).toContain('3');
    expect(screen.getByText(/Closed/).textContent).toContain('1');
    expect(screen.getAllByText(/PDFs/)[0].closest('button')?.textContent).toContain('2');
  });
});
