// src/components/common/__tests__/CardGridItem.test.jsx
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, createEvent, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CardGridItem } from '../CardGridItem';
import { mockArtifact } from '../../../../tests/utils/helpers';
import { dropOn } from '@/api/drops';
import { changeMemberships } from '@/api/collections';
import { addArtifactsToCollection } from '@/utils/addToCollection';
import { CONTENT_TYPES, setRuntimeContentTypes } from '@/registry/content-types';
import { LockedActionsContext } from '@/context/view/useLockedActions';
import { toast } from 'sonner';
import { DROP_REFUSAL_FALLBACK } from '@/utils/dropRefusal';

// Spy on the drop API so drop tests can assert what reaches Crystal.
vi.mock('@/api/drops', () => ({
  dropOn: vi.fn(() => Promise.resolve({ accepted: [], refused: [] })),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
// The one membership call every add makes, spied so a card drop and a view drop can be compared.
vi.mock('@/api/collections', async (importOriginal) => ({
  ...(await importOriginal()),
  changeMemberships: vi.fn(() => Promise.resolve({ all: [], some: [], archived: [], failed: [] })),
}));

// Mock artifact-identifiers utility (getStableArtifactId moved here from dnd/agienceDrag)
vi.mock('../../../utils/artifact-identifiers', () => ({
  getStableArtifactId: (artifact) => artifact?.id ?? null,
}));

// Mock context providers
vi.mock('../../../hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    artifacts: [],
    displayedArtifacts: [],
  })
}));

vi.mock('../../../context/collections/CollectionsContext', () => ({
  useCollections: () => ({
    collections: [],
    assignArtifactToCollections: vi.fn(),
  })
}));

// Mock UI components
vi.mock('../../ui/context-menu', () => ({
  ContextMenu: ({ children }) => <div>{children}</div>,
  ContextMenuContent: ({ children }) => <div>{children}</div>,
  ContextMenuItem: ({ children, onClick }) => <button onClick={onClick}>{children}</button>,
  ContextMenuSeparator: () => <hr />,
  ContextMenuTrigger: ({ children }) => <div>{children}</div>
}));

vi.mock('../../ui/badge', () => ({
  Badge: ({ children, className }) => <span className={className}>{children}</span>
}));

vi.mock('../../ui/popover', () => ({
  Popover: ({ children }) => <div>{children}</div>,
  PopoverContent: ({ children }) => <div>{children}</div>,
  PopoverTrigger: ({ children }) => <div>{children}</div>
}));

describe('CardGridItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Rendering', () => {
    it('renders artifact with title', () => {
      const artifact = mockArtifact({ 
        id: '1', 
        state: 'live',
        context: JSON.stringify({ title: 'Test Artifact Title' })
      });
      render(<CardGridItem artifact={artifact} />);
      
      expect(screen.getByText('Test Artifact Title')).toBeInTheDocument();
    });

    // 2026-10-23, a tester renamed an upload and its card kept the filename.
    it('shows a renamed upload by its title, not its filename', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({ title: 'Test plan', filename: 'regression-test-plan.md' }),
      });
      render(<CardGridItem artifact={artifact} />);

      expect(screen.getByText('Test plan')).toBeInTheDocument();
      expect(screen.queryByText('regression-test-plan.md')).not.toBeInTheDocument();
    });

    it('renders artifact with description when no title', () => {
      const artifact = mockArtifact({ 
        id: '1', 
        state: 'live',
        content: 'Test artifact description that should be visible'
      });
      render(<CardGridItem artifact={artifact} />);
      
      expect(screen.getByText(/Test artifact description/)).toBeInTheDocument();
    });

    it('renders a live artifact without a state badge', () => {
      const artifact = mockArtifact({ id: '1', state: 'live' });
      render(<CardGridItem artifact={artifact} />);

      expect(screen.getByTestId('artifact-1')).toBeInTheDocument();
      expect(screen.queryByText('Archived')).not.toBeInTheDocument();
    });

    it('renders state badge for archived artifacts', () => {
      const artifact = mockArtifact({ id: '1', state: 'archived' });
      render(<CardGridItem artifact={artifact} />);
      
      expect(screen.getByText('Archived')).toBeInTheDocument();
    });

    it('does not render state badge for unmodified artifacts', () => {
      const artifact = mockArtifact({ id: '1', state: 'live' });
      render(<CardGridItem artifact={artifact} />);
      
      // Unmodified badge should not be shown (too noisy)
      expect(screen.queryByText('Unmodified')).not.toBeInTheDocument();
      expect(screen.queryByText('UNMODIFIED')).not.toBeInTheDocument();
    });
  });

  describe('State-Specific Actions', () => {
    it('shows delete action for new artifacts when not in panel', async () => {
      const onRemove = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(<CardGridItem artifact={artifact} onRemove={onRemove} />);
      
      // Hover to show actions
      fireEvent.mouseEnter(container.firstChild);
      
      // Action button should appear (implementation may vary)
      // In real component, hover shows action buttons
    });

    it('shows remove action for unmodified artifacts', async () => {
      const onRemove = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(<CardGridItem artifact={artifact} onRemove={onRemove} />);
      fireEvent.mouseEnter(container.firstChild);
      
      // Unmodified artifacts get "remove from workspace" action
    });

    it('shows restore action for archived artifacts', async () => {
      const onRestore = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'archived' });
      
      const { container } = render(<CardGridItem artifact={artifact} onRestore={onRestore} />);
      fireEvent.mouseEnter(container.firstChild);
      
      // Archived artifacts get "restore" action
    });

    it('hides the lifecycle actions the view locks while processing is pending', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({
          title: 'Pending audio',
          processing: {
            status: 'pending_handler',
            asset_status: 'available',
            content_status: 'pending_handler',
          },
        }),
      });

      render(
        <LockedActionsContext.Provider value={{ '1': ['archive', 'remove', 'restore'] }}>
          <CardGridItem
            artifact={artifact}
            onRemove={vi.fn()}
            onArchive={vi.fn()}
          />
        </LockedActionsContext.Provider>
      );

      expect(screen.queryByText('Archive')).not.toBeInTheDocument();
      expect(screen.queryByText('Remove from workspace')).not.toBeInTheDocument();
    });

    it('keeps the remove button available during upload so it can be cancelled', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({
          title: 'Uploading file',
          upload: { status: 'in-progress', progress: 0.2 },
          processing: {
            status: 'pending_upload',
            asset_status: 'uploading',
            content_status: 'pending_upload',
          },
        }),
      });

      render(<CardGridItem artifact={artifact} onRemove={vi.fn()} />);

      // Hover to reveal action buttons — target the card element directly
      // (mouseenter does not bubble, so we must target the element with onMouseEnter)
      fireEvent.mouseEnter(screen.getByTestId('artifact-1'));

      // The button is icon-only; the title prop is spread onto the <button> element
      expect(screen.getByTitle('Remove from workspace')).toBeInTheDocument();
    });
  });

  describe('Panel Mode', () => {
    it('shows X button to remove from panel when in panel mode', async () => {
      const onRemove = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(<CardGridItem artifact={artifact} onRemove={onRemove} inPanel />);
      fireEvent.mouseEnter(container.firstChild);
      
      // In panel mode, shows X icon to remove from panel
    });

    it('hides workspace-specific actions in panel mode', () => {
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(
        <CardGridItem 
          artifact={artifact} 
          onRemove={vi.fn()} 
          onArchive={vi.fn()}
          inPanel 
        />
      );
      
      // Panel mode should only show X icon, not state-specific actions
      fireEvent.mouseEnter(container.firstChild);
    });
  });

  describe('Selection', () => {
    it('applies selection styling when isSelected=true', () => {
      const artifact = mockArtifact({ id: '1', state: 'live' });
      const { container } = render(<CardGridItem artifact={artifact} isSelected selectable />);
      
      // Selected artifacts have ring-2 ring-purple-600 classes
      const artifactElement = screen.getByTestId('artifact-1');
      expect(artifactElement).toHaveClass('ring-2', 'ring-purple-600');
    });

    it('calls onMouseDown when clicked and selectable', async () => {
      const user = userEvent.setup();
      const onMouseDown = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      render(
        <CardGridItem artifact={artifact} onMouseDown={onMouseDown} selectable />
      );
      
      await user.click(screen.getByTestId('artifact-1'));
      
      expect(onMouseDown).toHaveBeenCalled();
    });

    it('invokes onMouseDown once during drag initiation to ensure selection', () => {
      const onMouseDown = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });

      render(
        <CardGridItem artifact={artifact} onMouseDown={onMouseDown} draggable selectable />
      );

      const artifactElement = screen.getByTestId('artifact-1');
      const dataTransfer = {
        setData: vi.fn(),
        effectAllowed: '',
        dropEffect: '',
        clearData: vi.fn(),
        setDragImage: vi.fn(),
      };

      fireEvent.dragStart(artifactElement, { dataTransfer });
      fireEvent.mouseUp(artifactElement);

      expect(onMouseDown).toHaveBeenCalledTimes(1);
    });
  });

  describe('Drag and Drop', () => {
    it('sets drag data with artifact IDs on dragStart', () => {
      const artifact = mockArtifact({ id: '1', collection_id: 'ws-1', state: 'live' });
      const dragData = { ids: ['1'] };
      
      render(
        <CardGridItem 
          artifact={artifact} 
          draggable 
          dragData={dragData}
          activeSource={{ type: 'workspace', id: 'ws-1' }}
        />
      );
      
      const artifactElement = screen.getByTestId('artifact-1');
      const mockDataTransfer = {
        setData: vi.fn(),
        effectAllowed: ''
      };
      
      fireEvent.dragStart(artifactElement, { dataTransfer: mockDataTransfer });
      
      // Verify drag data includes custom MIME type and artifact IDs
      expect(mockDataTransfer.setData).toHaveBeenCalledWith(
        'application/x-agience-artifact',
        expect.stringContaining('"ids":["1"]')
      );
    });

    it('drags multiple selected artifacts when isSelected=true', () => {
      const artifact = mockArtifact({ id: '2', collection_id: 'ws-1', state: 'live' });
      const dragData = { ids: ['1', '2', '3'] };
      
      render(
        <CardGridItem 
          artifact={artifact} 
          draggable 
          isSelected
          dragData={dragData}
          activeSource={{ type: 'workspace', id: 'ws-1' }}
        />
      );
      
      const mockDataTransfer = {
        setData: vi.fn(),
        effectAllowed: ''
      };
      
      fireEvent.dragStart(screen.getByTestId('artifact-2'), { dataTransfer: mockDataTransfer });
      
      // Should drag all selected IDs
      expect(mockDataTransfer.setData).toHaveBeenCalledWith(
        'application/x-agience-artifact',
        expect.stringContaining('"ids":["1","2","3"]')
      );
    });

    it('includes source context in drag payload', () => {
      const artifact = mockArtifact({ 
        id: '1', 
        collection_id: 'ws-1',
        collection_ids: ['coll-1'],
        state: 'live' 
      });
      
      render(
        <CardGridItem 
          artifact={artifact} 
          draggable
          dragData={{ ids: ['1'] }}
          activeSource={{ type: 'collection', id: 'coll-1' }}
        />
      );
      
      const mockDataTransfer = {
        setData: vi.fn(),
        effectAllowed: ''
      };
      
      fireEvent.dragStart(screen.getByTestId('artifact-1'), { dataTransfer: mockDataTransfer });
      
      // Payload should include source type and ID
      expect(mockDataTransfer.setData).toHaveBeenCalledWith(
        'application/x-agience-artifact',
        expect.stringContaining('"sourceType":"collection"')
      );
      expect(mockDataTransfer.setData).toHaveBeenCalledWith(
        'application/x-agience-artifact',
        expect.stringContaining('"sourceId":"coll-1"')
      );
    });
  });

  describe('Edit Mode', () => {
    it('calls onEdit when artifact is double-clicked and editable', async () => {
      const onEdit = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      const user = userEvent.setup();

      render(<CardGridItem artifact={artifact} onEdit={onEdit} editable />);
      
      await user.dblClick(screen.getByTestId('artifact-1'));
      
      expect(onEdit).toHaveBeenCalledWith(artifact);
    });

    it('does not open edit when editable=false', async () => {
      const onEdit = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      const user = userEvent.setup();

      render(<CardGridItem artifact={artifact} onEdit={onEdit} editable={false} />);
      
      await user.dblClick(screen.getByTestId('artifact-1'));
      
      expect(onEdit).not.toHaveBeenCalled();
    });
  });

  describe('Force Hover', () => {
    it('applies hover state when forceHover=true', () => {
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container, rerender } = render(<CardGridItem artifact={artifact} />);
      
      // Initially not hovered
      expect(container.firstChild).not.toHaveClass('shadow-md');
      
      // Force hover
      rerender(<CardGridItem artifact={artifact} forceHover />);
      
      // Should now have hover styling (implementation detail)
      // The component sets internal hovered state to true
    });
  });

  describe('Collection Assignment', () => {
    it('does not show ghost effect (membership changes are immediate via edges)', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        committed_collection_ids: ['coll-1', 'coll-2'],
      });

      render(<CardGridItem artifact={artifact} />);

      // No ghost effect — membership is edge-based, not staged
      expect(screen.getByTestId('artifact-1')).not.toHaveClass('opacity-75');
    });

    it('calls onAssignCollections when collection assignment button clicked', async () => {
      const onAssignCollections = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(
        <CardGridItem 
          artifact={artifact} 
          onAssignCollections={onAssignCollections}
          isShowingSearchResults
        />
      );
      
      fireEvent.mouseEnter(container.firstChild);
      
      // In search results mode, should show collection assignment action
      // Implementation detail: hover shows action buttons
    });
  });

  describe('Search Results Mode', () => {
    it('shows add to workspace action in search results mode', () => {
      const onAddToWorkspace = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live' });
      
      const { container } = render(
        <CardGridItem 
          artifact={artifact} 
          onAddToWorkspace={onAddToWorkspace}
          isShowingSearchResults
        />
      );
      
      fireEvent.mouseEnter(container.firstChild);
      
      // Search results mode shows "add to workspace" action
    });

    it('drags workspace search results by root_id', () => {
      const artifact = mockArtifact({
        id: 'workspace-artifact-1',
        root_id: 'root-1',
        collection_id: 'ws-1',
        state: 'live',
      });

      render(
        <CardGridItem
          artifact={artifact}
          draggable
          dragData={{ ids: ['root-1'] }}
          isShowingSearchResults
        />
      );

      const mockDataTransfer = {
        setData: vi.fn(),
        effectAllowed: '',
      };

      fireEvent.dragStart(screen.getByTestId('artifact-workspace-artifact-1'), { dataTransfer: mockDataTransfer });

      expect(mockDataTransfer.setData).toHaveBeenCalledWith(
        'application/x-agience-artifact',
        expect.stringContaining('"ids":["root-1"]')
      );
    });
  });

  describe('Drop zone (the type declares drop)', () => {
    // The drop zone shows only when the type declares `drop`; the ids go to Crystal, which keeps
    // what the type accepts. Both drag conventions reach it: the shared agienceDrag payload
    // (sidebar, floating windows, list view, palette) and the card-grid one (versionIds first).
    //
    // The types are seeded here through `setRuntimeContentTypes`, the app's own runtime path, so
    // the tests do not depend on a sibling crystal checkout filling the build-time seed.
    let _seeded;
    beforeAll(() => { _seeded = CONTENT_TYPES.slice(); });
    afterAll(() => { CONTENT_TYPES.splice(0, CONTENT_TYPES.length, ..._seeded); });

    beforeEach(() => {
      dropOn.mockClear();
      setRuntimeContentTypes([
        {
          content_type: 'application/vnd.agience.collection+json',
          definition: { ui: { label: 'Collection', is_container: true },
                        drop: { accepts: ['*/*'], op: 'add', label: 'Drop to add' } },
        },
        {
          content_type: 'application/vnd.agience.plain-container+json',
          definition: { ui: { label: 'Plain', is_container: true } },
        },
        {
          // A drop whose op dispatches to the platform's own add.
          content_type: 'application/vnd.agience.adds+json',
          definition: { ui: { label: 'Adds', is_container: true },
                        operations: { add: { dispatch: { kind: 'native', target: 'members.add' } } },
                        drop: { accepts: ['*/*'], op: 'add', label: 'Drop to add' } },
        },
      ]);
    });
    function dropOnto(testId, dataTransfer) {
      const card = screen.getByTestId(testId);
      fireEvent.dragOver(card, { dataTransfer });
      fireEvent.drop(card, { dataTransfer });
    }
    // jsdom has no DragEvent, so clientX is set on the event itself.
    function dragAt(card, dataTransfer, clientX) {
      for (const kind of ['dragOver', 'drop']) {
        const ev = createEvent[kind](card, { dataTransfer });
        Object.defineProperty(ev, 'clientX', { value: clientX });
        fireEvent(card, ev);
      }
    }
    function make(id, contentType, state = 'live') {
      return mockArtifact({
        id, root_id: id, state, content_type: contentType,
        context: JSON.stringify({ title: 'Target' }),
      });
    }
    const shared = (ids) => {
      const payload = JSON.stringify({ kind: 'artifacts', ids });
      return {
        types: ['application/x-agience-drag+json'],
        getData: (t) => (t === 'application/x-agience-drag+json' ? payload : ''),
        setData: vi.fn(),
        dropEffect: '',
      };
    };

    it('sends the shared agienceDrag ids to Crystal', () => {
      render(<CardGridItem artifact={make('coll-1', 'application/vnd.agience.collection+json')} />);
      dropOnto('artifact-coll-1', shared(['json-1']));
      expect(dropOn).toHaveBeenCalledWith('coll-1', ['json-1'], undefined);
    });

    it('sends the card-grid versionIds to Crystal', () => {
      render(<CardGridItem artifact={make('coll-2', 'application/vnd.agience.collection+json')} />);
      const payload = JSON.stringify({ ids: ['root-9'], versionIds: ['ver-9'] });
      dropOnto('artifact-coll-2', {
        types: ['application/x-agience-artifact'],
        getData: (t) => (t === 'application/x-agience-artifact' ? payload : ''),
        setData: vi.fn(),
        dropEffect: '',
      });
      expect(dropOn).toHaveBeenCalledWith('coll-2', ['ver-9'], undefined);
    });

    it('a drop whose op is the platform add makes the same membership call as a drop on the open view (B-6208)', async () => {
      changeMemberships.mockClear();
      render(<CardGridItem artifact={make('coll-6', 'application/vnd.agience.adds+json')} />);
      dropOnto('artifact-coll-6', shared(['json-1']));
      await waitFor(() => expect(changeMemberships).toHaveBeenCalledTimes(1));
      expect(dropOn).not.toHaveBeenCalled();
      const fromCard = changeMemberships.mock.calls[0];
      // What a drop on the open collection's view sends.
      await addArtifactsToCollection('coll-6', ['json-1']);
      expect(changeMemberships.mock.calls[1]).toEqual(fromCard);
      expect(fromCard).toEqual([['json-1'], { add: ['coll-6'] }]);
    });

    it('a type without a drop declaration has no drop zone', () => {
      render(<CardGridItem artifact={make('plain-1', 'application/vnd.agience.plain-container+json')} />);
      dropOnto('artifact-plain-1', shared(['json-1']));
      expect(dropOn).not.toHaveBeenCalled();
    });

    it('in a reordering grid, the edges of the card are left to the grid and the middle takes the drop', () => {
      const parentDrop = vi.fn();
      render(
        <div onDrop={parentDrop}>
          <CardGridItem draggable artifact={make('coll-4', 'application/vnd.agience.collection+json')} />
        </div>,
      );
      const card = screen.getByTestId('artifact-coll-4');
      card.getBoundingClientRect = () => ({ left: 100, right: 280, width: 180, top: 0, bottom: 120, height: 120, x: 100, y: 0 });
      const at = (clientX) => dragAt(card, shared(['json-1']), clientX);
      at(110);                                   // left edge: placing before the card
      at(270);                                   // right edge: placing after it
      expect(dropOn).not.toHaveBeenCalled();
      expect(parentDrop).toHaveBeenCalledTimes(2);
      at(190);                                   // middle: into the collection
      expect(dropOn).toHaveBeenCalledWith('coll-4', ['json-1'], undefined);
      expect(parentDrop).toHaveBeenCalledTimes(2);
    });

    it('outside a reordering grid, the whole card takes the drop', () => {
      render(<CardGridItem artifact={make('coll-5', 'application/vnd.agience.collection+json')} />);
      const card = screen.getByTestId('artifact-coll-5');
      card.getBoundingClientRect = () => ({ left: 100, right: 280, width: 180, top: 0, bottom: 120, height: 120, x: 100, y: 0 });
      dragAt(card, shared(['json-1']), 105);
      expect(dropOn).toHaveBeenCalledWith('coll-5', ['json-1'], undefined);
    });

    it('an archived artifact has no drop zone', () => {
      render(<CardGridItem artifact={make('coll-3', 'application/vnd.agience.collection+json', 'archived')} />);
      dropOnto('artifact-coll-3', shared(['json-1']));
      expect(dropOn).not.toHaveBeenCalled();
    });

    it('an item taken is announced as taken', async () => {
      dropOn.mockResolvedValueOnce({ accepted: ['json-1'], refused: [] });
      render(<CardGridItem artifact={make('coll-6', 'application/vnd.agience.collection+json')} />);
      dropOnto('artifact-coll-6', shared(['json-1']));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Took 1 item'));
    });

    it('a refused drop names the server reason, not the transport message', async () => {
      const refusal = Object.assign(new Error('Request failed with status code 403'), {
        response: { status: 403, data: { detail: 'You may not add to this collection.' } },
      });
      dropOn.mockRejectedValueOnce(refusal);
      toast.error.mockClear();
      render(<CardGridItem artifact={make('coll-7', 'application/vnd.agience.collection+json')} />);
      dropOnto('artifact-coll-7', shared(['json-1']));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Drop failed',
        { description: 'You may not add to this collection.' }));
      expect(JSON.stringify(toast.error.mock.calls)).not.toContain('status code 403');
    });

    it('an item not taken says why, with the server reason when it gives one', async () => {
      toast.warning.mockClear();
      dropOn.mockResolvedValueOnce({ accepted: [], refused: ['json-1'],
        failed: [{ artifact_id: 'json-1', detail: 'That artifact is archived.' }] });
      render(<CardGridItem artifact={make('coll-8', 'application/vnd.agience.collection+json')} />);
      dropOnto('artifact-coll-8', shared(['json-1']));
      await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('1 item was not taken',
        { description: 'That artifact is archived.' }));
    });

    it('an item not taken says why in words when the server gives no reason', async () => {
      toast.warning.mockClear();
      dropOn.mockResolvedValueOnce({ accepted: [], refused: ['json-1', 'json-2'] });
      render(<CardGridItem artifact={make('coll-9', 'application/vnd.agience.collection+json')} />);
      dropOnto('artifact-coll-9', shared(['json-1', 'json-2']));
      await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('2 items were not taken',
        { description: DROP_REFUSAL_FALLBACK }));
    });
  });

  describe('Edge Cases', () => {
    it('handles artifact with upload progress', () => {
      const artifact = mockArtifact({ 
        id: '1', 
        state: 'live',
        context: JSON.stringify({
          upload: {
            status: 'uploading',
            progress: 50
          }
        })
      });
      
      render(<CardGridItem artifact={artifact} />);
      
      // Artifact should render and show upload progress indicator
      // (Implementation detail: readUpload() extracts upload metadata)
    });

    // Prod 202612.02.1: the upload's progress was a bar with a title, which a screen reader
    // does not read as progress.
    it('shows upload progress as a progressbar a screen reader reads', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({ upload: { status: 'uploading', progress: 0.4 } }),
      });
      render(<CardGridItem artifact={artifact} />);
      const bars = screen.getAllByRole('progressbar', { name: 'Uploading' });
      for (const bar of bars) {
        expect(bar).toHaveAttribute('aria-valuenow', '40');
        expect(bar).toHaveAttribute('aria-valuemin', '0');
        expect(bar).toHaveAttribute('aria-valuemax', '100');
      }
    });

    it('shows a failed upload as failed, with no progress bar', () => {
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({ upload: { status: 'failed', progress: 0 } }),
      });
      render(<CardGridItem artifact={artifact} />);
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(screen.getByRole('status', { name: 'Upload failed' })).toBeInTheDocument();
    });

    it('handles artifact with long title', () => {
      const longTitle = 'A'.repeat(200);
      const artifact = mockArtifact({
        id: '1',
        state: 'live',
        context: JSON.stringify({ title: longTitle })
      });
      
      render(<CardGridItem artifact={artifact} />);
      
      // Long titles should be rendered (CSS handles truncation)
      expect(screen.getByText(longTitle)).toBeInTheDocument();
    });

    it('handles artifact with context heading', () => {
      const artifact = mockArtifact({ 
        id: '1',
        context: JSON.stringify({ title: 'Context Heading' }),
        state: 'live' 
      });
      
      render(<CardGridItem artifact={artifact} />);
      
      // Context heading should be displayed
      expect(screen.getByText('Context Heading')).toBeInTheDocument();
    });
  });

  describe('Delete', () => {
    it('offers Delete when Mantle allows it, and asks for destruction', () => {
      const onRemove = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live', allowed_actions: ['read', 'delete'] });
      render(<CardGridItem artifact={artifact} onRemove={onRemove} deleteEnabled />);

      fireEvent.click(screen.getByText('Delete'));

      expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }), 'delete');
    });

    it('does not offer Delete when Mantle does not allow it', () => {
      const artifact = mockArtifact({ id: '1', state: 'live', allowed_actions: ['read'] });
      render(<CardGridItem artifact={artifact} onRemove={vi.fn()} deleteEnabled />);

      expect(screen.queryByText('Delete')).not.toBeInTheDocument();
    });

    it('does not offer Delete when the host cannot delete, even when Mantle allows it', () => {
      const artifact = mockArtifact({ id: '1', state: 'live', allowed_actions: ['delete'] });
      render(<CardGridItem artifact={artifact} onRemove={vi.fn()} />);

      expect(screen.queryByText('Delete')).not.toBeInTheDocument();
      expect(screen.getByText('Remove from workspace')).toBeInTheDocument();
    });

    it('Remove from workspace unlinks rather than deletes', () => {
      const onRemove = vi.fn();
      const artifact = mockArtifact({ id: '1', state: 'live', allowed_actions: ['delete'] });
      render(<CardGridItem artifact={artifact} onRemove={onRemove} deleteEnabled />);

      fireEvent.click(screen.getByText('Remove from workspace'));

      expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
      expect(onRemove.mock.calls[0][1]).toBeUndefined();
    });
  });
});
