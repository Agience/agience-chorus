import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import AdvancedSearch from '../AdvancedSearch';

vi.mock('../../../api/search', () => ({
  searchGlobal: vi.fn(),
  searchWorkspace: vi.fn(),
  searchCollection: vi.fn(),
  getWorkspaceSuggestions: vi.fn(() => Promise.resolve({ tags: [], titles: [] })),
  getCollectionSuggestions: vi.fn(() => Promise.resolve({ tags: [], titles: [] })),
}));

vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ registerShortcut: () => () => {} }),
}));

vi.mock('@/registry/content-types', () => ({
  CONTENT_TYPES: [
    { id: 'wild', content_type: '*/*', label: 'Artifact' },
    { id: 'res', content_type: 'application/vnd.agience.resource+json', label: 'Resource' },
    { id: 'auth', content_type: 'application/vnd.agience.authority+json', label: 'Authority' },
    { id: 'md', content_type: 'text/markdown', label: 'Markdown' },
  ],
}));

describe('AdvancedSearch Type list', () => {
  it('lists types by name, alphabetically, after All types', () => {
    render(<AdvancedSearch scope="global" scopeId="" enableSuggestions={false} compact />);
    fireEvent.click(screen.getByTitle('Advanced search filters'));
    const select = screen.getByDisplayValue('All types') as HTMLSelectElement;
    const names = Array.from(select.options).map((o) => o.textContent);
    expect(names).toEqual(['All types', 'Authority', 'Markdown', 'Resource']);
  });
});
