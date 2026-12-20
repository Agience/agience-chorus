import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../hooks/useContainerView', () => ({ useContainerView: (_c: string, _ch: unknown, held: unknown[]) => ({ view: { artifacts: held }, reload: () => undefined }) }));
vi.mock('../../hooks/useUploadFiles', () => ({ useUploadFiles: () => vi.fn() }));
vi.mock('../../hooks/useWorkspace', () => ({ useWorkspace: () => ({ artifacts: [], createArtifact: vi.fn() }) }));
vi.mock('../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({ workspaces: [], activeWorkspace: { id: 'k', name: 'Kitchen' },
                          activeWorkspaceId: 'k', setActiveWorkspaceId: () => undefined }),
}));
vi.mock('../../registry/content-types', () => {
  const type = (label: string, everyday = false) => ({
    id: label, content_type: `x/${label.toLowerCase()}`, label, color: '#000', icon: () => null, everyday,
  });
  const types = [type('JSON'), type('Host'), type('Markdown', true), type('Plain text', true)];
  return { getCreatableTypes: () => types, getSearchableTypes: () => types, getContentType: () => types[0] };
});

import PhoneFacet from '../PhoneFacet';

// Create on the phone draws the desktop's create list: a filter, the everyday types first, and the
// rest under More types.
describe("a phone's create list", () => {
  it('shows the everyday types first, the rest under More types, with a filter', () => {
    render(<PhoneFacet />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Markdown', 'Plain text']);
    expect(screen.getByRole('combobox', { name: 'Filter types' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'More types' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Markdown', 'Plain text', 'Host', 'JSON']);
  });
});
