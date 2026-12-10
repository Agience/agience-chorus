import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { throttledReload } from '../throttledReload';

// B-7099 (rc.13): each change to a listed workspace or collection read the whole list again, and a
// run's changes polled /core/roots and /core/visible several times a second until the server
// refused them (429).
describe('throttledReload', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reads once for a burst of changes, then once more for what came during it', async () => {
    let done: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>((r) => { done = r; }));
    const reload = throttledReload(run, 1000);
    reload();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) { reload(); await vi.advanceTimersByTimeAsync(50); }
    expect(run).toHaveBeenCalledTimes(1);
    done();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);  // the trailing read waits out the gap
    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledTimes(2);
    done();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('reads at most once a second under a steady stream of changes', async () => {
    const run = vi.fn(async () => undefined);
    const reload = throttledReload(run, 1000);
    for (let i = 0; i < 50; i++) { reload(); await vi.advanceTimersByTimeAsync(200); }
    expect(run.mock.calls.length).toBeLessThanOrEqual(11);
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(9);
  });

  it('reads again after a read that failed', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('429')).mockResolvedValue(undefined);
    const reload = throttledReload(run, 1000);
    reload();
    await vi.advanceTimersByTimeAsync(0);
    reload();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
