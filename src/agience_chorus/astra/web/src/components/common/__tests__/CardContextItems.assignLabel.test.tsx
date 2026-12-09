// The right-click menu names adding to collections as the selection toolbar and the open artifact
// do (B-6150); MultiCardToolbar.labels and FloatingCardWindow.collections check those two.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { CardContextItems } from '../CardContextItems';
import { ASSIGN_TO_COLLECTIONS } from '../assignToCollections';
import type { Artifact } from '@/context/workspace/workspace.types';
import type { ContentTypeDefinition } from '@/registry/content-types';

vi.mock('../../ui/context-menu', () => ({
  ContextMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: (e: React.MouseEvent) => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  ContextMenuSeparator: () => <hr />,
}));

const plainType = { actions: [] } as unknown as ContentTypeDefinition;
const live = { id: 'a1', allowed_actions: ['read', 'update', 'share'], context: '{}', content: '', state: 'live' } as unknown as Artifact;

describe('the right-click menu names adding to collections', () => {
  it('as Assign to collections…, the name the toolbar and the open artifact use', () => {
    expect(ASSIGN_TO_COLLECTIONS).toBe('Assign to collections');
    render(<CardContextItems artifact={live} contentType={plainType} onAction={vi.fn()} />);
    expect(screen.getByText('Assign to collections…')).toBeInTheDocument();
  });
});
