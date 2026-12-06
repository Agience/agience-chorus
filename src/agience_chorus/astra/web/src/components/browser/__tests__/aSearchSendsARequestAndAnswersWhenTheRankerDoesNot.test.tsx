// Typing in "Find something..." sends a search request, shows that it is searching, and answers
// with the plain recall when the platform Search gives no answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import AdvancedSearch from '../AdvancedSearch';
import { forgetPlatformSearch, PLATFORM_SEARCH_MS } from '../../../api/search';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../api/api', () => ({ default: { get, post } }));

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ registerShortcut: () => () => {} }),
}));

const recall = {
  hits: [{ id: 'a1', score: 1, root_id: 'a1', version_id: 'v1' }],
  total: 1, query_text: 'Version check', from_: 0, size: 100,
  artifacts: [{ id: 'a1', root_id: 'a1', context: '{"title":"Version check one"}' }],
};

describe('the search box', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    forgetPlatformSearch();
    get.mockImplementation((url: string) => url === '/artifacts/platform-operators'
      ? Promise.resolve({ data: { search: 'search-1' } })
      : Promise.reject(new Error(`unexpected GET ${url}`)));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('sends a search request as one types, and lists the plain recall when the platform Search never answers', async () => {
    post.mockImplementation((url: string) => url === '/artifacts/search-1/op/invoke'
      ? new Promise(() => {})
      : url === '/artifacts/recall'
        ? Promise.resolve({ data: recall })
        : Promise.reject(new Error(`unexpected POST ${url}`)));
    const onResults = vi.fn();
    render(<AdvancedSearch scope="global" scopeId="" placeholder="Find something..." compact
                           enableSuggestions={false} onResults={onResults} />);

    fireEvent.change(screen.getByPlaceholderText('Find something...'), { target: { value: 'Version check' } });
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(post).toHaveBeenCalledWith('/artifacts/search-1/op/invoke',
                                      expect.objectContaining({ query_text: 'Version check' }));
    expect(screen.getByRole('status', { name: 'Searching' })).toBeTruthy();
    expect(onResults).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(PLATFORM_SEARCH_MS); });
    expect(post).toHaveBeenCalledWith('/artifacts/recall',
                                      expect.objectContaining({ query_text: 'Version check' }));
    expect(onResults).toHaveBeenLastCalledWith(expect.objectContaining({
      total: 1, hits: [expect.objectContaining({ root_id: 'a1' })] }));
    expect(screen.queryByRole('status', { name: 'Searching' })).toBeNull();
  });

  it('lists what the platform Search answers, with no recall, when it answers in time', async () => {
    post.mockImplementation((url: string) => url === '/artifacts/search-1/op/invoke'
      ? Promise.resolve({ data: { hits: recall.hits, total: 1 } })
      : url === '/artifacts/batch'
        ? Promise.resolve({ data: recall.artifacts })
        : Promise.reject(new Error(`unexpected POST ${url}`)));
    const onResults = vi.fn();
    render(<AdvancedSearch scope="global" scopeId="" placeholder="Find something..." compact
                           enableSuggestions={false} onResults={onResults} />);

    fireEvent.change(screen.getByPlaceholderText('Find something...'), { target: { value: 'Version check' } });
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(onResults).toHaveBeenLastCalledWith(expect.objectContaining({ total: 1 }));
    expect(post.mock.calls.map((c) => c[0])).not.toContain('/artifacts/recall');
  });
});
