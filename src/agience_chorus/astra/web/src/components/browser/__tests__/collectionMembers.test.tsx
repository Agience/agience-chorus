// An open collection's members are read once. A change to the workspace's artifacts, or a saved
// change to one held elsewhere, reads nothing again; a failed read shows an error with a retry, not
// an empty collection.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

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
  useContainerView: () => ({ view: null, reload: stable.reloadView }),
}));
vi.mock('@/hooks/useAddToWorkspace', () => ({ useAddToWorkspace: () => ({ addToWorkspace: vi.fn(), picker: null }) }));
vi.mock('@/hooks/useWindowInUse', () => ({ useWindowInUse: () => false }));
vi.mock('@/context/dialog/useConfirm', () => ({ useConfirm: () => ({ confirm: stable.confirm }) }));
vi.mock('@/context/shortcuts/useShortcuts', () => ({ useShortcuts: () => ({ registerShortcut: stable.registerShortcut }) }));
vi.mock('@/registry/content-types', () => ({ getContentTypeById: () => undefined }));
vi.mock('@/utils/removal', () => ({ announceRemoval: vi.fn() }));
vi.mock('../bulkActions', () => ({ archiveAll: vi.fn(), tagAll: vi.fn() }));

vi.mock('../../common/CardGrid', () => ({ default: () => null }));
vi.mock('../../common/CardList', () => ({ default: () => null }));
vi.mock('../../common/CardDetailModal', () => ({ default: () => null }));
vi.mock('../BrowserHeader', () => ({ default: () => null }));
vi.mock('../FilterBar', () => ({ default: () => null }));
vi.mock('../FilterChips', () => ({ default: () => null }));
vi.mock('../MultiCardToolbar', () => ({ default: () => null }));
vi.mock('../CardTypePickerDialog', () => ({ default: () => null }));
vi.mock('../IncomingInvites', () => ({ IncomingInvites: () => null }));
vi.mock('../../modals/CollectionPicker', () => ({ CollectionPicker: () => null }));
vi.mock('../../modals/BulkTagDialog', () => ({ BulkTagDialog: () => null }));
vi.mock('../../modals/WorkspaceDetailModal', () => ({ default: () => null }));

import Browser from '../Browser';
import { announceArtifactChange } from '@/constants/strings';

const note = (id: string, content = '') => ({ id, root_id: id, content, context: '{}', state: 'live' });
const collection = { type: 'collection', id: 'col-1' } as const;

describe('Browser with a collection open', () => {
  beforeEach(() => {
    listMock.mockReset().mockResolvedValue([note('m1')]);
    store.artifacts = [note('a1')];
  });

  it("reads the collection once, whatever happens to the workspace's artifacts", async () => {
    const { rerender } = render(<Browser activeSource={collection} />);
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    expect(listMock).toHaveBeenCalledWith('col-1');

    // The workspace store changes: an edit, then a new artifact.
    store.artifacts = [note('a1', 'edited')];
    rerender(<Browser activeSource={collection} />);
    store.artifacts = [note('a1', 'edited'), note('a2')];
    rerender(<Browser activeSource={collection} />);
    // A new source object for the same collection.
    rerender(<Browser activeSource={{ type: 'collection', id: 'col-1' }} />);
    // A saved change to a workspace artifact held only by the workspace.
    act(() => { announceArtifactChange({ ...note('a1', 'saved'), container_ids: ['ws-1'] }); });
    await act(async () => { await Promise.resolve(); });

    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('reads another collection when it opens', async () => {
    const { rerender } = render(<Browser activeSource={collection} />);
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    rerender(<Browser activeSource={{ type: 'collection', id: 'col-2' }} />);
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    expect(listMock).toHaveBeenLastCalledWith('col-2');
  });

  it('shows a failed read as an error with a retry, not as an empty collection', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    listMock.mockReset().mockRejectedValueOnce(new Error('down')).mockResolvedValue([note('m1')]);
    render(<Browser activeSource={collection} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load this collection');
    expect(screen.queryByText('Nothing here yet')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    quiet.mockRestore();
  });
});
