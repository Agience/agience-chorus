// The Archived chip shows what the container's view answers for it: the archived members, which
// are not among the live ones the workspace holds. Without a chip set apart, the grid shows the live
// members.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { listMock, store, stable } = vi.hoisted(() => {
  const workspaces = [{ id: 'ws-1', name: 'Inbox', inbox: true }];
  return {
    listMock: vi.fn(),
    store: { artifacts: [] as unknown[] },
    stable: {
      selectedArtifactIds: [] as string[],
      displayedArtifacts: [] as unknown[],
      workspaces,
      activeWorkspace: workspaces[0],
      preferences: {},
      collections: [] as unknown[],
      workspaceFns: {
        removeArtifact: vi.fn(), deleteArtifact: vi.fn(), announceTrashed: vi.fn(), announceArchived: vi.fn(),
        selectArtifact: vi.fn(), selectAllArtifacts: vi.fn(), unselectAllArtifacts: vi.fn(), addArtifact: vi.fn(),
        addExistingArtifact: vi.fn(), patchArtifactLocally: vi.fn(), createArtifact: vi.fn(), updateArtifact: vi.fn(),
        registerNewArtifactHandler: vi.fn(() => () => {}), moveArtifacts: vi.fn(), importArtifactsByRootIds: vi.fn(),
        setDisplayedArtifacts: vi.fn(),
      },
      workspacesFns: {
        createWorkspace: vi.fn(), setActiveWorkspaceId: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn(),
        restoreWorkspace: vi.fn(), openWorkspaceTab: vi.fn(),
      },
      updatePreferences: vi.fn(),
      registerShortcut: vi.fn(() => () => {}),
      confirm: vi.fn(),
      reloadView: vi.fn(),
    },
  };
});

vi.mock('../../../api/collections', () => ({
  listCollectionArtifacts: (...a: unknown[]) => listMock(...a),
  subscribeCollectionEvents: () => () => {},
  changeMemberships: vi.fn(),
  removeArtifactFromCollection: vi.fn(),
}));
vi.mock('../../../api/workspaces', () => ({
  addArtifactToWorkspace: vi.fn(), initiateUpload: vi.fn(),
  updateUploadStatus: vi.fn(), removeWorkspaceArtifact: vi.fn(),
}));
vi.mock('@/api/artifacts', () => ({ getArtifact: vi.fn(), addToContainer: vi.fn() }));
vi.mock('../../../utils/upload', () => ({
  markUploadFailed: vi.fn(), uploadErrorText: vi.fn(), uploadWithProgress: vi.fn(), withUploadProgress: vi.fn(),
}));

vi.mock('../../../hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    artifacts: store.artifacts,
    displayedArtifacts: stable.displayedArtifacts,
    selectedArtifactIds: stable.selectedArtifactIds,
    ...stable.workspaceFns,
  }),
}));
vi.mock('../../../hooks/useWorkspaces', () => ({
  useWorkspaces: () => ({
    workspaces: stable.workspaces, inboxPending: false, activeWorkspace: stable.activeWorkspace, ...stable.workspacesFns,
  }),
}));
vi.mock('../../../context/collections/CollectionsContext', () => ({
  useCollections: () => ({ collections: stable.collections }),
}));
vi.mock('../../../hooks/usePreferences', () => ({
  usePreferences: () => ({ preferences: stable.preferences, updatePreferences: stable.updatePreferences, isLoading: false }),
}));
vi.mock('../../../hooks/useAddressedView', () => ({
  useAddressedValue: (_key: string, fallback: string) => [fallback, () => {}],
}));
vi.mock('../../../hooks/useContainerView', () => ({
  useContainerView: (_id: string, choices: { apart: string[] }) => ({
    view: choices.apart.includes('archived')
      ? { artifacts: [{ id: 'x1', root_id: 'x1', content: '', context: '{}', state: 'archived' }], primary: ['x1'],
        sections: [], chips: [{ key: 'archived', label: 'Archived', count: 1 }], owned: {}, locked: {} }
      : { artifacts: [{ id: 'a1', root_id: 'a1', content: '', context: '{}', state: 'live' }], primary: ['a1'],
        sections: [], chips: [{ key: 'archived', label: 'Archived', count: 1 }], owned: {}, locked: {} },
    reload: stable.reloadView,
  }),
}));
vi.mock('@/hooks/useAddToWorkspace', () => ({ useAddToWorkspace: () => ({ addToWorkspace: vi.fn(), picker: null }) }));
vi.mock('@/hooks/useWindowInUse', () => ({ useWindowInUse: () => false }));
vi.mock('@/context/dialog/useConfirm', () => ({ useConfirm: () => ({ confirm: stable.confirm }) }));
vi.mock('@/context/shortcuts/useShortcuts', () => ({ useShortcuts: () => ({ registerShortcut: stable.registerShortcut }) }));
vi.mock('@/registry/content-types', () => ({ getContentTypeById: () => undefined }));
vi.mock('@/utils/removal', () => ({ announceRemoval: vi.fn() }));
vi.mock('../bulkActions', () => ({ archiveAll: vi.fn(), tagAll: vi.fn() }));

vi.mock('../../common/CardGrid', () => ({
  default: ({ artifacts }: { artifacts: Array<{ id: string }> }) => <ul>{artifacts.map((a) => <li key={a.id}>{a.id}</li>)}</ul>,
}));
vi.mock('../../common/CardList', () => ({ default: () => null }));
vi.mock('../../common/CardDetailModal', () => ({ default: () => null }));
vi.mock('../BrowserHeader', () => ({ default: () => null }));
vi.mock('../FilterBar', () => ({
  default: ({ onFilterChange }: { onFilterChange: (f: string) => void }) => (
    <button onClick={() => onFilterChange('archived')}>Show archived</button>),
}));
vi.mock('../FilterChips', () => ({ default: () => null }));
vi.mock('../MultiCardToolbar', () => ({ default: () => null }));
vi.mock('../CardTypePickerDialog', () => ({ default: () => null }));
vi.mock('../IncomingInvites', () => ({ IncomingInvites: () => null }));
vi.mock('../../modals/CollectionPicker', () => ({ CollectionPicker: () => null }));
vi.mock('../../modals/BulkTagDialog', () => ({ BulkTagDialog: () => null }));
vi.mock('../../modals/WorkspaceDetailModal', () => ({ default: () => null }));

import Browser from '../Browser';

const note = (id: string) => ({ id, root_id: id, content: '', context: '{}', state: 'live' });
const workspace = { type: 'workspace', id: 'ws-1' } as const;

describe('Browser with the Archived chip', () => {
  beforeEach(() => {
    listMock.mockReset().mockResolvedValue([]);
    store.artifacts = [note('a1')];
    stable.displayedArtifacts = [note('a1')];
  });

  it('shows the archived members, not the live ones, once Archived is chosen', async () => {
    render(<Browser activeSource={workspace} />);
    await screen.findByText('a1');
    expect(screen.queryByText('x1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show archived' }));
    await waitFor(() => expect(screen.getByText('x1')).toBeTruthy());
    expect(screen.queryByText('a1')).toBeNull();
  });
});
