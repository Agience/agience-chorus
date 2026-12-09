import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import AdvancedSearch from '../AdvancedSearch';
import { setRuntimeContentTypes } from '@/registry/content-types';

vi.mock('../../../api/search', () => ({
  searchGlobal: vi.fn(),
  searchWorkspace: vi.fn(),
  searchCollection: vi.fn(),
}));

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ registerShortcut: () => () => {} }),
}));

describe('AdvancedSearch Type list', () => {
  it('lists the types a person can search for, by name, as the registry gives them', () => {
    // The platform's type feed, as Facet reads it: one type has no label, one the platform holds.
    setRuntimeContentTypes([
      { content_type: '*/*', definition: { ui: { label: 'Artifact' } } },
      { content_type: 'text/markdown', definition: { ui: { label: 'Markdown' } } },
      { content_type: 'application/vnd.agience.resource+json', definition: { ui: { label: 'Resource' } } },
      { content_type: 'application/vnd.agience.change+json', definition: {} },
      { content_type: 'application/vnd.agience.market-series+json',
        definition: { audience: 'platform', ui: { label: 'Market Series' } } },
    ]);
    render(<AdvancedSearch scope="global" scopeId="" compact />);
    fireEvent.click(screen.getByTitle('Advanced search filters'));
    const select = screen.getByDisplayValue('All types') as HTMLSelectElement;
    const names = Array.from(select.options).map((o) => o.textContent);
    expect(names).toEqual(['All types', 'Change', 'Markdown', 'Resource']);
    expect(names.some((n) => n?.includes('/'))).toBe(false);
  });
});
