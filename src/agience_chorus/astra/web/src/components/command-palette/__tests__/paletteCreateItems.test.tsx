import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import CommandPalette from '../CommandPalette';
import { CREATE_ARTIFACT_EVENT, createRequestOf } from '@/constants/strings';
import { COLLECTION_CONTENT_TYPE, WORKSPACE_CONTENT_TYPE } from '@/utils/content-type';

let toggle: ((e: { preventDefault: () => void }) => void) | null = null;

vi.mock('@/components/ui/command', () => ({
  CommandDialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div role="dialog">{children}</div> : null),
  CommandInput: () => null,
  CommandList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandEmpty: () => null,
  CommandSeparator: () => null,
  CommandGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandItem: ({ children, onSelect }: { children: ReactNode; onSelect?: () => void }) => (
    <button type="button" onClick={() => onSelect?.()}>{children}</button>
  ),
}));
vi.mock('@/context/shortcuts/useShortcuts', () => ({
  useShortcuts: () => ({ registerShortcut: (s: { handler: typeof toggle }) => { toggle = s.handler; return () => {}; } }),
}));
vi.mock('../../../hooks/useWorkspaces', () => ({ useWorkspaces: () => ({ workspaces: [], openWorkspaceTab: vi.fn() }) }));
vi.mock('../../../hooks/useWorkspace', () => ({
  useWorkspace: () => ({ selectedArtifactIds: [], extractInformationFromSelection: vi.fn() }),
}));
vi.mock('../../../context/collections/CollectionsContext', () => ({ useCollections: () => ({ collections: [] }) }));
vi.mock('../../../api/recents', () => ({ listRecents: vi.fn().mockResolvedValue([]), visitRecent: vi.fn() }));
vi.mock('../../../api/mcp', () => ({ listAllMCPServers: vi.fn().mockResolvedValue([]) }));

function openPalette() {
  render(<CommandPalette onWorkspaceSelect={vi.fn()} onCollectionSelect={vi.fn()} onMcpServerSelect={vi.fn()} />);
  act(() => { toggle?.({ preventDefault: () => {} }); });
}

describe('the command palette quick actions (B-6015)', () => {
  const asked: string[] = [];
  const take = (e: Event) => { const t = createRequestOf(e); if (t) asked.push(t); };
  afterEach(() => { window.removeEventListener(CREATE_ARTIFACT_EVENT, take); asked.length = 0; });

  it('Create Workspace asks for a new workspace and closes the palette', () => {
    window.addEventListener(CREATE_ARTIFACT_EVENT, take);
    openPalette();
    fireEvent.click(screen.getByText('Create Workspace'));
    expect(asked).toEqual([WORKSPACE_CONTENT_TYPE]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Create Collection asks for a new collection and closes the palette', () => {
    window.addEventListener(CREATE_ARTIFACT_EVENT, take);
    openPalette();
    fireEvent.click(screen.getByText('Create Collection'));
    expect(asked).toEqual([COLLECTION_CONTENT_TYPE]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
