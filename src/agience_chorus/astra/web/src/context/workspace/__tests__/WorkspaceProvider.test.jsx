// src/context/workspace/__tests__/WorkspaceProvider.test.jsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { WorkspaceProvider } from '../WorkspaceProvider';
import { useWorkspace } from '../WorkspaceContext';
import { ConfirmContext } from '../../dialog/ConfirmContext';
import { mockArtifact } from '../../../../tests/utils/helpers';

// Mock dependencies
vi.mock('../../../api/workspaces', () => ({
  listWorkspaceArtifacts: vi.fn(),
  addArtifactToWorkspace: vi.fn(),
  updateWorkspaceArtifact: vi.fn(),
  removeWorkspaceArtifact: vi.fn(),
  deleteWorkspaceArtifact: vi.fn(),
  moveWorkspaceArtifacts: vi.fn(),
  subscribeWorkspaceEvents: vi.fn(() => () => {}),
}));

vi.mock('../../../api/artifacts', () => ({
  trashArtifact: vi.fn(),
  untrashArtifact: vi.fn(),
  addToContainer: vi.fn(),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'test@example.com' }
  })
}));

vi.mock('../../../api/agent', () => ({
  extractInformation: vi.fn(),
}));

const { useWorkspacesMock } = vi.hoisted(() => ({
  useWorkspacesMock: vi.fn().mockReturnValue({
    activeWorkspace: { id: 'ws-1', name: 'Test Workspace' }
  })
}));

vi.mock('../../workspaces/WorkspacesContext', () => ({
  useWorkspaces: (...args) => useWorkspacesMock(...args)
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}));

import {
  listWorkspaceArtifacts,
  addArtifactToWorkspace,
  updateWorkspaceArtifact,
  removeWorkspaceArtifact,
  deleteWorkspaceArtifact,
  subscribeWorkspaceEvents,
} from '../../../api/workspaces';
import { toast } from 'sonner';
import { trashArtifact, untrashArtifact } from '../../../api/artifacts';

import { extractInformation } from '../../../api/agent';

// Test consumer component
function TestConsumer() {
  const workspace = useWorkspace();
  
  return (
    <div>
      <div data-testid="artifact-count">{workspace.artifacts.length}</div>
      <div data-testid="selected-count">{workspace.selectedArtifactIds.length}</div>
      <button onClick={() => workspace.addArtifact({ content: 'New artifact content' })}>
        Add Artifact
      </button>
      <button onClick={() => workspace.selectAllArtifacts()}>
        Select All
      </button>
      <button onClick={() => workspace.unselectAllArtifacts()}>
        Unselect All
      </button>
      <button onClick={() => workspace.extractInformationFromSelection()}>
        Extract Selection
      </button>
      {workspace.artifacts.map(artifact => (
        <div key={artifact.id} data-testid={`artifact-${artifact.id}`}>
          {artifact.title || artifact.description}
        </div>
      ))}
    </div>
  );
}

describe('WorkspaceProvider', () => {
  const mockArtifacts = [
    mockArtifact({ id: '1', title: 'Artifact 1', state: 'live' }),
    mockArtifact({ id: '2', title: 'Artifact 2', state: 'live' }),
    mockArtifact({ id: '3', title: 'Artifact 3', state: 'live' }),
  ];

  afterEach(() => {
    // Safety net: if a test enables fake timers and fails before cleanup,
    // subsequent tests that rely on RTL polling will hang.
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    listWorkspaceArtifacts.mockResolvedValue({ items: mockArtifacts });
    extractInformation.mockResolvedValue({
      workspace_id: 'ws-1',
      source_artifact_id: '1',
      created_artifact_ids: ['10', '11'],
      unit_count: 2,
    });
    useWorkspacesMock.mockReturnValue({
      activeWorkspace: { id: 'ws-1', name: 'Test Workspace' }
    });
  });

  describe('Extract Units Workflow', () => {
    it('uses selection to infer source + artifacts and calls extractInformation', async () => {
      const user = userEvent.setup();

      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });

      await user.click(screen.getByText('Select All'));
      await user.click(screen.getByText('Extract Selection'));

      await waitFor(() => {
        expect(extractInformation).toHaveBeenCalledWith('ws-1', '1', ['2', '3']);
      });
    });
  });

  describe('Initial Load', () => {
    it('fetches and displays workspace artifacts on mount', async () => {
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      expect(listWorkspaceArtifacts).toHaveBeenCalledWith('ws-1');
      expect(screen.getByTestId('artifact-1')).toHaveTextContent('Artifact 1');
      expect(screen.getByTestId('artifact-2')).toHaveTextContent('Artifact 2');
      expect(screen.getByTestId('artifact-3')).toHaveTextContent('Artifact 3');
    });

    it("shows the workspace switched to, when the previous one's list arrives after the switch", async () => {
      // 2026-10-19, on staging: the Inbox tab showed the Operations workspace's cards.
      let answerOps;
      listWorkspaceArtifacts.mockImplementation((id) => id === 'ops'
        ? new Promise((resolve) => { answerOps = resolve; })
        : Promise.resolve({ items: [mockArtifact({ id: 'in-1', title: 'In the inbox', state: 'live' })] }));
      useWorkspacesMock.mockReturnValue({ activeWorkspace: { id: 'ops', name: 'Operations' } });
      const view = render(<WorkspaceProvider><TestConsumer /></WorkspaceProvider>);

      useWorkspacesMock.mockReturnValue({ activeWorkspace: { id: 'inbox', name: 'Inbox' } });
      view.rerender(<WorkspaceProvider><TestConsumer /></WorkspaceProvider>);
      await waitFor(() => expect(screen.getByTestId('artifact-in-1')).toBeTruthy());

      answerOps({ items: [mockArtifact({ id: 'ops-1', title: 'In operations', state: 'live' })] });
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByTestId('artifact-ops-1')).toBeNull();
      expect(screen.getByTestId('artifact-in-1')).toBeTruthy();
    });

    it('handles API errors gracefully', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      listWorkspaceArtifacts.mockRejectedValueOnce(new Error('Network error'));
      
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('0');
      });
      
      expect(consoleSpy).toHaveBeenCalledWith('Failed to load artifacts', expect.any(Error));
      
      consoleSpy.mockRestore();
    });

    it('clears artifacts when no active workspace', async () => {
      const { rerender } = render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      // Mock no active workspace
  useWorkspacesMock.mockReturnValueOnce({ activeWorkspace: null });
      
      rerender(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      // Artifacts should be cleared
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('0');
      });
    });
  });

  describe('Add Artifact', () => {
    it('adds new artifact via addArtifact()', async () => {
      const user = userEvent.setup();
      const newArtifact = mockArtifact({ id: '4', title: 'New Artifact', state: 'live' });
      addArtifactToWorkspace.mockResolvedValueOnce(newArtifact);
      
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      await user.click(screen.getByText('Add Artifact'));
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('4');
      });
      
      expect(addArtifactToWorkspace).toHaveBeenCalledWith('ws-1', {
        content: 'New artifact content',
        context: expect.any(String),
      });
      expect(screen.getByTestId('artifact-4')).toHaveTextContent('New Artifact');
    });

    it('handles add artifact errors', async () => {
      const user = userEvent.setup();
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      addArtifactToWorkspace.mockRejectedValueOnce(new Error('Failed to create'));
      
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      await user.click(screen.getByText('Add Artifact'));
      
      await waitFor(() => {
        expect(consoleSpy).toHaveBeenCalledWith('Failed to create artifact', expect.any(Error));
      });
      // Said on screen, not only in the console (BUG-061).
      expect(toast.error).toHaveBeenCalledWith('Could not create the artifact',
        expect.objectContaining({ description: expect.any(String) }));

      // Artifact count should remain 3
      expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      
      consoleSpy.mockRestore();
    });
  });

  describe('Artifact Selection', () => {
    it('selects all artifacts via selectAllArtifacts()', async () => {
      const user = userEvent.setup();
      
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      await user.click(screen.getByText('Select All'));
      
      expect(screen.getByTestId('selected-count')).toHaveTextContent('3');
    });

    it('unselects all artifacts via unselectAllArtifacts()', async () => {
      const user = userEvent.setup();
      
      render(
        <WorkspaceProvider>
          <TestConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      // First select all
      await user.click(screen.getByText('Select All'));
      expect(screen.getByTestId('selected-count')).toHaveTextContent('3');
      
      // Then unselect all
      await user.click(screen.getByText('Unselect All'));
      expect(screen.getByTestId('selected-count')).toHaveTextContent('0');
    });
  });

  // 2026-10-13, a tester: a new card sometimes showed twice until refresh. The server's "created"
  // event can arrive before the create request answers; both added the card.
  it('adds a created card once when its event arrives before the create response', async () => {
    let handlers;
    subscribeWorkspaceEvents.mockImplementation((_id, h) => { handlers = h; return () => {}; });
    const created = mockArtifact({ id: '9', title: 'Raced', state: 'live' });
    addArtifactToWorkspace.mockImplementationOnce(async () => {
      handlers.onArtifactCreated(created);
      return created;
    });
    function CreateConsumer() {
      const workspace = useWorkspace();
      return (
        <div>
          <div data-testid="count-9">{workspace.artifacts.filter(c => c.id === '9').length}</div>
          <button onClick={() => workspace.createArtifact({ content: 'x' })}>Create</button>
        </div>
      );
    }
    render(<WorkspaceProvider><CreateConsumer /></WorkspaceProvider>);
    await waitFor(() => expect(handlers).toBeDefined());
    await userEvent.setup().click(screen.getByText('Create'));
    await waitFor(() => expect(addArtifactToWorkspace).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('count-9')).toHaveTextContent('1'));
  });

  describe('Update Artifact', () => {
    it('updates artifact state optimistically', async () => {
      updateWorkspaceArtifact.mockResolvedValueOnce({ ...mockArtifacts[0], state: 'archived' });
      
      function UpdateConsumer() {
        const workspace = useWorkspace();
        
        return (
          <div>
            <div data-testid="artifact-1-state">
              {workspace.artifacts.find(c => c.id === '1')?.state}
            </div>
            <button onClick={() => workspace.updateArtifact({ id: '1', state: 'archived' })}>
              Update Artifact
            </button>
          </div>
        );
      }
      
      const user = userEvent.setup();
      
      render(
        <WorkspaceProvider>
          <UpdateConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-1-state')).toHaveTextContent('live');
      });
      
      // The core's live list no longer holds it once it is archived.
      const reads = listWorkspaceArtifacts.mock.calls.length;
      listWorkspaceArtifacts.mockResolvedValue({ items: mockArtifacts.slice(1) });
      await user.click(screen.getByText('Update Artifact'));

      expect(updateWorkspaceArtifact).toHaveBeenCalledWith('ws-1', '1', { state: 'archived' });
      // The live list is read again, so the archived artifact leaves it at once.
      await waitFor(() => expect(listWorkspaceArtifacts.mock.calls.length).toBeGreaterThan(reads));
      await waitFor(() => expect(screen.getByTestId('artifact-1-state')).toHaveTextContent(''));
      // Archived artifacts leave the listing, so archiving says so and offers Undo.
      expect(toast).toHaveBeenCalledWith(expect.stringContaining('Archived'),
        expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    });

    // 2026-10-12, a tester: an archived card opened and edited, then vanished on save with the
    // PATCH answered 404. An archived artifact is read-only until restored.
    function ArchivedConsumer() {
      const workspace = useWorkspace();
      return (
        <div>
          <div data-testid="state">{workspace.artifacts.find(c => c.id === '1')?.state}</div>
          <button onClick={() => workspace.updateArtifact({ id: '1', content: 'edited' })}>Edit</button>
          <button onClick={() => workspace.updateArtifact({ id: '1', state: 'live' })}>Restore</button>
        </div>
      );
    }

    async function withArchived() {
      listWorkspaceArtifacts.mockResolvedValue({ items: [{ ...mockArtifacts[0], state: 'archived' }] });
      render(<WorkspaceProvider><ArchivedConsumer /></WorkspaceProvider>);
      await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('archived'));
    }

    it('refuses an edit to an archived artifact and sends nothing', async () => {
      await withArchived();
      await userEvent.setup().click(screen.getByText('Edit'));
      expect(updateWorkspaceArtifact).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('This artifact is archived', expect.anything());
    });

    it('still restores an archived artifact', async () => {
      updateWorkspaceArtifact.mockResolvedValueOnce({ ...mockArtifacts[0], state: 'live' });
      await withArchived();
      await userEvent.setup().click(screen.getByText('Restore'));
      expect(updateWorkspaceArtifact).toHaveBeenCalledWith('ws-1', '1', { state: 'live' });
    });

    it('says when a save fails instead of failing silently', async () => {
      updateWorkspaceArtifact.mockRejectedValueOnce(new Error('Not found'));
      function SaveConsumer() {
        const workspace = useWorkspace();
        return <button onClick={() => workspace.updateArtifact({ id: '1', content: 'x' })}>Save</button>;
      }
      render(<WorkspaceProvider><SaveConsumer /></WorkspaceProvider>);
      await waitFor(() => expect(listWorkspaceArtifacts).toHaveBeenCalled());
      await userEvent.setup().click(screen.getByText('Save'));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not save the artifact', expect.anything()));
    });
  });

  describe('Remove Artifact', () => {
    it('removes artifact from state after deletion', async () => {
      removeWorkspaceArtifact.mockResolvedValueOnce(undefined);
      
      function DeleteConsumer() {
        const workspace = useWorkspace();
        
        return (
          <div>
            <div data-testid="artifact-count">{workspace.artifacts.length}</div>
            <button onClick={() => workspace.removeArtifact('1')}>
              Delete Artifact
            </button>
          </div>
        );
      }
      
      const user = userEvent.setup();
      
      render(
        <WorkspaceProvider>
          <DeleteConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      });
      
      await user.click(screen.getByText('Delete Artifact'));
      
      await waitFor(() => {
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('2');
      });
      
      expect(removeWorkspaceArtifact).toHaveBeenCalledWith('ws-1', '1');
    });

    // 2026-11-15, the Tester: removing an item from the workspace it was made in, while it is shown
    // elsewhere too, got a 409 the app never showed. The person now chooses.
    const madeHere = { response: { status: 409, data: { detail:
      'This was made here. Remove it everywhere, or keep it here and also show it there.' } } };
    function RemoveConsumer() {
      const workspace = useWorkspace();
      return (
        <div>
          <div data-testid="artifact-count">{workspace.artifacts.length}</div>
          <button onClick={() => workspace.removeArtifact('1')}>Remove</button>
        </div>
      );
    }
    it.each([
      [true, 'moves it to Trash when the person removes it everywhere'],
      [false, 'leaves it where it is when the person keeps it'],
    ])('made here: asks, and %s', async (everywhere) => {
      removeWorkspaceArtifact.mockRejectedValueOnce(madeHere);
      if (everywhere) trashArtifact.mockResolvedValueOnce({ id: '1', state: 'archived' });
      const confirm = vi.fn().mockResolvedValue(everywhere);
      render(
        <ConfirmContext.Provider value={{ confirm }}>
          <WorkspaceProvider><RemoveConsumer /></WorkspaceProvider>
        </ConfirmContext.Provider>
      );
      await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('3'));
      await userEvent.setup().click(screen.getByText('Remove'));
      await waitFor(() => expect(confirm).toHaveBeenCalled());
      expect(confirm.mock.calls[0][0]).toMatchObject({ title: 'This was made here',
        confirmLabel: 'Remove it everywhere', cancelLabel: 'Keep it here' });
      expect(confirm.mock.calls[0][0].description).toContain('This was made here.');
      if (everywhere) {
        await waitFor(() => expect(trashArtifact).toHaveBeenCalledWith('1'));
        await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('2'));
      } else {
        expect(trashArtifact).not.toHaveBeenCalled();
        expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      }
    });
  });

  describe('Local-only patch', () => {
    it('patchArtifactLocally updates local state and sends nothing to the server', async () => {
      function LocalConsumer() {
        const workspace = useWorkspace();
        return (
          <div>
            <div data-testid="artifact-1-context">{workspace.artifacts.find(c => c.id === '1')?.context}</div>
            <button onClick={() => workspace.patchArtifactLocally({ id: '1', context: '{"upload":{"status":"uploading","progress":0.5}}' })}>
              Local Patch
            </button>
          </div>
        );
      }

      const user = userEvent.setup();
      render(
        <WorkspaceProvider>
          <LocalConsumer />
        </WorkspaceProvider>
      );
      await waitFor(() => expect(listWorkspaceArtifacts).toHaveBeenCalled());

      await user.click(screen.getByText('Local Patch'));

      await waitFor(() => expect(screen.getByTestId('artifact-1-context')).toHaveTextContent('"progress":0.5'));
      expect(updateWorkspaceArtifact).not.toHaveBeenCalled();
      expect(addArtifactToWorkspace).not.toHaveBeenCalled();
    });
  });

  describe('Delete vs remove', () => {
    function DeleteConsumer() {
      const workspace = useWorkspace();
      return (
        <div>
          <div data-testid="artifact-count">{workspace.artifacts.length}</div>
          <button onClick={() => workspace.deleteArtifact('1')}>Delete</button>
          <button onClick={() => workspace.deleteArtifact('1', { announce: false })}>Delete quietly</button>
          <button onClick={() => workspace.discardArtifact('1')}>Discard</button>
        </div>
      );
    }

    async function renderLoaded() {
      const user = userEvent.setup();
      render(
        <WorkspaceProvider>
          <DeleteConsumer />
        </WorkspaceProvider>
      );
      await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('3'));
      return user;
    }

    it('deleteArtifact moves the card to Trash, not through DELETE and not the unlink', async () => {
      trashArtifact.mockResolvedValueOnce({ id: '1', state: 'archived' });
      const user = await renderLoaded();

      await user.click(screen.getByText('Delete'));

      await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('2'));
      expect(trashArtifact).toHaveBeenCalledWith('1');
      expect(deleteWorkspaceArtifact).not.toHaveBeenCalled();
      expect(removeWorkspaceArtifact).not.toHaveBeenCalled();
    });

    it('says where it went and offers Undo, which restores it', async () => {
      trashArtifact.mockResolvedValueOnce({ id: '1', state: 'archived' });
      untrashArtifact.mockResolvedValueOnce({ id: '1', state: 'live' });
      const user = await renderLoaded();

      await user.click(screen.getByText('Delete'));
      await waitFor(() => expect(toast).toHaveBeenCalled());
      const [message, options] = toast.mock.calls.at(-1);
      expect(message).toMatch(/to Trash$/);
      expect(options.description).toMatch(/30 days/);
      expect(options.cancel.label).toBe('View Trash');

      options.action.onClick();
      await waitFor(() => expect(untrashArtifact).toHaveBeenCalledWith('1'));
    });

    it('announce: false moves it to Trash without a toast', async () => {
      trashArtifact.mockResolvedValueOnce({ id: '1', state: 'archived' });
      const user = await renderLoaded();
      await user.click(screen.getByText('Delete quietly'));
      await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('2'));
      expect(toast).not.toHaveBeenCalled();
    });

    it('deleteArtifact keeps the card and toasts the server detail on refusal', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      trashArtifact.mockRejectedValueOnce({ response: { data: { detail: 'Forbidden' } } });
      const user = await renderLoaded();

      await user.click(screen.getByText('Delete'));

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not move it to Trash', { description: 'Forbidden' }));
      expect(screen.getByTestId('artifact-count')).toHaveTextContent('3');
      errSpy.mockRestore();
    });

    it('discardArtifact deletes for good through DELETE /artifacts/{id}', async () => {
      deleteWorkspaceArtifact.mockResolvedValueOnce(undefined);
      const user = await renderLoaded();

      await user.click(screen.getByText('Discard'));

      await waitFor(() => expect(screen.getByTestId('artifact-count')).toHaveTextContent('2'));
      expect(deleteWorkspaceArtifact).toHaveBeenCalledWith('ws-1', '1');
      expect(trashArtifact).not.toHaveBeenCalled();
    });
  });

  describe('Create failure', () => {
    it('toasts the server detail when createArtifact fails', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      addArtifactToWorkspace.mockRejectedValueOnce({ response: { data: { detail: 'Quota exceeded' } } });

      function CreateConsumer() {
        const workspace = useWorkspace();
        return <button onClick={() => workspace.createArtifact({ content: 'x' })}>Create</button>;
      }

      const user = userEvent.setup();
      render(
        <WorkspaceProvider>
          <CreateConsumer />
        </WorkspaceProvider>
      );
      await waitFor(() => expect(listWorkspaceArtifacts).toHaveBeenCalled());

      await user.click(screen.getByText('Create'));

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not create the artifact', { description: 'Quota exceeded' }));
      errSpy.mockRestore();
    });
  });

  describe('A create the page stopped waiting for', () => {
    it('says it is still being made, not that it failed, and reads the workspace again', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      addArtifactToWorkspace.mockRejectedValueOnce(
        Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }));

      function CreateConsumer() {
        const workspace = useWorkspace();
        return <button onClick={() => workspace.createArtifact({ content: 'x' })}>Create</button>;
      }

      const user = userEvent.setup();
      render(
        <WorkspaceProvider>
          <CreateConsumer />
        </WorkspaceProvider>
      );
      await waitFor(() => expect(listWorkspaceArtifacts).toHaveBeenCalled());
      const reads = listWorkspaceArtifacts.mock.calls.length;

      await user.click(screen.getByText('Create'));

      await waitFor(() => expect(toast).toHaveBeenCalledWith('Still making the artifact', expect.anything()));
      expect(toast.error).not.toHaveBeenCalledWith('Could not create the artifact', expect.anything());
      // The workspace is read again, so the artifact appears once Mantle has made it.
      await waitFor(() => expect(listWorkspaceArtifacts.mock.calls.length).toBeGreaterThan(reads),
                    { timeout: 4500 });
      errSpy.mockRestore();
    }, 10000);
  });

  describe('Displayed Artifacts', () => {
    it('provides displayedArtifacts state management', async () => {
      function DisplayConsumer() {
        const workspace = useWorkspace();
        
        return (
          <div>
            <div data-testid="displayed-count">
              {workspace.displayedArtifacts?.length ?? 0}
            </div>
            <button onClick={() => workspace.setDisplayedArtifacts?.([mockArtifacts[0]])}>
              Set Displayed
            </button>
          </div>
        );
      }
      
      const user = userEvent.setup();
      
      render(
        <WorkspaceProvider>
          <DisplayConsumer />
        </WorkspaceProvider>
      );
      
      await waitFor(() => {
        expect(screen.getByTestId('displayed-count')).toHaveTextContent('0');
      });
      
      await user.click(screen.getByText('Set Displayed'));
      
      expect(screen.getByTestId('displayed-count')).toHaveTextContent('1');
    });
  });

  // 2026-10-23, a tester: a note whose only home is a workspace shown in a window could not be
  // edited there, and its editor vanished while typing.
  describe('An artifact opened from outside the active workspace', () => {
    const elsewhere = mockArtifact({ id: 'zeta', title: 'ZETA', state: 'live', content: 'a', allowed_actions: ['read', 'update'] });

    function OpenedConsumer() {
      const w = useWorkspace();
      const opened = w.openedArtifacts.find((a) => a.id === 'zeta');
      return (
        <div>
          <div data-testid="editable">{String(w.isEditable(opened ?? elsewhere))}</div>
          <div data-testid="content">{opened?.content ?? ''}</div>
          <button onClick={() => w.keepOpenedArtifact(elsewhere)}>open</button>
          <button onClick={() => w.updateArtifact({ id: 'zeta', content: 'ab' })}>type</button>
          <button onClick={() => w.setDisplayedArtifacts?.([])}>panel</button>
        </div>
      );
    }

    it('is editable once opened, takes its edits, and outlives the center panel', async () => {
      updateWorkspaceArtifact.mockResolvedValue({ ...elsewhere, content: 'ab' });
      const user = userEvent.setup();
      render(<WorkspaceProvider><OpenedConsumer /></WorkspaceProvider>);
      expect(screen.getByTestId('editable')).toHaveTextContent('false');
      await user.click(screen.getByText('open'));
      expect(screen.getByTestId('editable')).toHaveTextContent('true');
      await user.click(screen.getByText('type'));
      await user.click(screen.getByText('panel'));
      await waitFor(() => expect(screen.getByTestId('content')).toHaveTextContent('ab'));
      expect(updateWorkspaceArtifact).toHaveBeenCalledWith('ws-1', 'zeta', { content: 'ab' });
    });

    it('is not editable for a Viewer, whom Mantle allows only to read it (B-1930)', async () => {
      const user = userEvent.setup();
      const viewed = { ...elsewhere, allowed_actions: ['read'] };
      function Viewed() {
        const w = useWorkspace();
        const opened = w.openedArtifacts.find((a) => a.id === 'zeta');
        return (
          <div>
            <div data-testid="editable">{String(w.isEditable(opened ?? viewed))}</div>
            <button onClick={() => w.keepOpenedArtifact(viewed)}>open</button>
          </div>
        );
      }
      render(<WorkspaceProvider><Viewed /></WorkspaceProvider>);
      await user.click(screen.getByText('open'));
      expect(screen.getByTestId('editable')).toHaveTextContent('false');
    });

    it('is not editable when archived', async () => {
      function Archived() {
        const w = useWorkspace();
        return <div data-testid="editable">{String(w.isEditable({ ...elsewhere, state: 'archived' }))}</div>;
      }
      render(<WorkspaceProvider><Archived /></WorkspaceProvider>);
      expect(screen.getByTestId('editable')).toHaveTextContent('false');
    });
  });
});

// 2026-10-29, on staging: a right-click on one of three selected artifacts collapsed the selection to
// it, and the menu's Delete moved only that one to Trash.
describe('A right-click', () => {
  function Selecting() {
    const w = useWorkspace();
    const at = (id, init) => w.selectArtifact(id, { shiftKey: false, metaKey: false, ctrlKey: false, button: 0, ...init });
    return (
      <div>
        <div data-testid="selected">{w.selectedArtifactIds.join(',')}</div>
        <button onClick={() => { at('a'); }}>a</button>
        <button onClick={() => at('b', { ctrlKey: true })}>ctrl-b</button>
        <button onClick={() => at('b', { button: 2 })}>right-b</button>
        <button onClick={() => at('c', { button: 2 })}>right-c</button>
      </div>
    );
  }

  it('on a selected artifact keeps the whole selection, and on another selects it alone', async () => {
    const user = userEvent.setup();
    render(<WorkspaceProvider><Selecting /></WorkspaceProvider>);
    await user.click(screen.getByText('a'));
    await user.click(screen.getByText('ctrl-b'));
    expect(screen.getByTestId('selected')).toHaveTextContent('a,b');
    await user.click(screen.getByText('right-b'));
    expect(screen.getByTestId('selected')).toHaveTextContent('a,b');
    await user.click(screen.getByText('right-c'));
    expect(screen.getByTestId('selected')).toHaveTextContent(/^c$/);
  });
});

// 2026-10-31, a tester: clicking REG2-HYPH then Shift-clicking the visually adjacent REG3-HYPH selected
// eight scattered cards, and in the archived view Shift reported 15 selected with no visible borders.
// The range was read from the provider's own list, not from the order the grid shows.
describe('A shift-click', () => {
  function Ranging() {
    const w = useWorkspace();
    const shown = ['x', 'a', 'y', 'b', 'z'];
    const at = (id, init) => w.selectArtifact(id, { shiftKey: false, metaKey: false, ctrlKey: false, button: 0, ...init }, shown);
    return (
      <div>
        <div data-testid="selected">{w.selectedArtifactIds.join(',')}</div>
        <button onClick={() => at('a')}>a</button>
        <button onClick={() => at('b', { shiftKey: true })}>shift-b</button>
      </div>
    );
  }

  it('selects the run between the two artifacts as they are shown', async () => {
    const user = userEvent.setup();
    render(<WorkspaceProvider><Ranging /></WorkspaceProvider>);
    await user.click(screen.getByText('a'));
    await user.click(screen.getByText('shift-b'));
    expect(screen.getByTestId('selected')).toHaveTextContent(/^a,y,b$/);
  });
});
