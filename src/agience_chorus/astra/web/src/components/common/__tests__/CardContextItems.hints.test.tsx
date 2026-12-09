import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { CardContextItems } from '../CardContextItems';
import type { Artifact } from '@/context/workspace/workspace.types';
import type { ContentTypeDefinition } from '@/registry/content-types';

vi.mock('../../ui/context-menu', () => ({
  ContextMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: (e: React.MouseEvent) => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  ContextMenuSeparator: () => <hr />,
}));

const plainType = { actions: [] } as unknown as ContentTypeDefinition;
const live = {
  id: 'a1', allowed_actions: ['read', 'update', 'share', 'delete'], context: '{}', content: '', state: 'live',
} as unknown as Artifact;

describe('Archive, Remove and Delete say how they differ', () => {
  it('each carries a hint of what it does', () => {
    render(<CardContextItems artifact={live} contentType={plainType} onAction={vi.fn()} deleteEnabled />);

    expect(screen.getByText('Archive').closest('button')).toHaveTextContent(/restore it any time/);
    expect(screen.getByText('Remove from workspace').closest('button')).toHaveTextContent(/stays everywhere else/);
    expect(screen.getByText('Delete').closest('button')).toHaveTextContent(/Gone from everywhere; in Trash for 30 days/);
  });

  it('a host label for Remove keeps its hint', () => {
    render(<CardContextItems artifact={live} contentType={plainType} onAction={vi.fn()} removeLabel="Remove from Inbox" />);

    expect(screen.getByText('Remove from Inbox').closest('button')).toHaveTextContent(/stays everywhere else/);
  });

  it('Delete sits apart from the others', () => {
    const { container } = render(
      <CardContextItems artifact={live} contentType={plainType} onAction={vi.fn()} deleteEnabled />,
    );

    const del = screen.getByText('Delete').closest('button')!;
    expect(del.previousElementSibling?.tagName).toBe('HR');
    expect(container.querySelectorAll('hr')).toHaveLength(2);
  });
});
