import { afterEach, vi } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { forgetKeptMembers } from '@/components/common/keptMembers';

// A wait (`waitFor`, `findBy`) gives up after 3 s, not the library's 1 s. With three checks at
// once on the CI node a render takes two to three times its quiet time, and a wait that settles in
// a few hundred ms when quiet passed 1 s (ShareDialog.declined, 1.4 s). 3 s stays under the 5 s
// test limit, so a wait that never settles still fails with its own message.
configure({ asyncUtilTimeout: 3000 });

// Command lists (the create list, the command palette) scroll the chosen item into view and size
// themselves with a ResizeObserver; jsdom has neither. Suites that run without a DOM have no Element.
if (typeof Element !== 'undefined') Element.prototype.scrollIntoView ??= function scrollIntoView() {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

// Reset DOM between tests to avoid cross-test pollution.
afterEach(() => {
  cleanup();
  // The Share dialog's kept member lists live for the page; each test starts with none.
  forgetKeptMembers();

  // Defensive: ensure suites don't leak fake timers.
  // Leaked fake timers can cause Vitest to hang or exit non-zero even
  // when all assertions passed.
  try {
    vi.clearAllTimers();
  } catch {
    // ignore
  }
  try {
    vi.useRealTimers();
  } catch {
    // ignore
  }
});
