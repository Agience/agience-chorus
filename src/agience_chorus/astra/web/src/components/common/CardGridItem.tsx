// "Artifact Preview" – the small grid tile representation of a single artifact inside the Artifact Grid.
import { artifactTitle } from '@/utils/artifactContext';
import { MouseEvent, DragEvent, useState, useRef, useEffect, useMemo } from 'react';
import clsx from 'clsx';
import {
  FiX as XIcon,                  // Remove from collection / panel
  FiFolder as FolderIcon,        // Collection assignment
} from 'react-icons/fi';
import { Artifact } from '../../context/workspace/workspace.types';
import { getStableArtifactId } from '@/utils/artifact-identifiers';
import { dropOn } from '@/api/drops';
import { addArtifactsToCollection } from '@/utils/addToCollection';
import { refusalReasons } from '@/utils/dropRefusal';
import { errorDetail } from '@/utils/errorDetail';
import { toast } from 'sonner';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '../ui/context-menu';
import { Badge } from '../ui/badge';
import { IconButton } from '../ui/icon-button';
import { TYPE_COLORS } from '@/utils/type-colors';
import { getArtifactType, getArtifactIcon, getArtifactColor, shouldShowStateBadge, getStateBadgeLabel } from '@/utils/artifact-visual-helpers';
import type { CardRemoveMode } from '@/utils/artifact-permissions';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { getContentType } from '@/registry/content-types';
import { ContainerTreePreview } from '../containers/ContainerCardViewer';
import { AGIENCE_DRAG_CONTENT_TYPE, getDroppedArtifactIds } from '@/dnd/agienceDrag';
import { CardContextItems } from './CardContextItems';
import type { CardActionId } from './CardContextItems';
import { useWorkspace } from '@/hooks/useWorkspace';
import { formatDay } from '@/utils/dates';
import { keyList } from '@/display-state/lists';
type GridDragData = { ids?: string[]; rootIds?: string[]; versionIds?: string[] } | undefined;

/** The share of a drop-zone card's width, on each side, that a reordering grid keeps for placing. */
export const REORDER_EDGE = 0.2;

function getDragStableId(
  artifact: Artifact,
  isShowingSearchResults = false,
): string | null {
  if (isShowingSearchResults && artifact.root_id != null) {
    const root = String(artifact.root_id).trim();
    if (root) return root;
  }

  return getStableArtifactId(artifact);
}

interface CardGridItemProps {
  artifact: Artifact;
  artifactCount?: number;
  onMouseDown?: (e: MouseEvent | DragEvent) => void;
  onEdit?: (artifact: Artifact) => void;
  onOpen?: (artifact: Artifact) => void;

  onRemove?: (artifact: Artifact, mode?: CardRemoveMode) => void;
  /** The host destroys the artifact on the `delete` action; without it Delete is not offered. */
  deleteEnabled?: boolean;
  onArchive?: (artifact: Artifact) => void;
  onRestore?: (artifact: Artifact) => void;
  onAddToWorkspace?: (artifact: Artifact) => void;
  onAssignCollections?: (artifact: Artifact) => void;
  /** A menu action on a card: the host takes it for the selection the card is in and answers true,
   * or answers false and the card acts alone. */
  onSelectionAction?: (actionId: string, artifact: Artifact) => boolean;

  draggable?: boolean;
  selectable?: boolean;
  isSelected?: boolean;
  dragData?: GridDragData;
  editable?: boolean;
  inPanel?: boolean;
  forceHover?: boolean;
  /** `noun` names the container in labels when its type alone would not (a workspace opened in a
   * card window is listed as a collection). */
  activeSource?: { type?: string; id?: string; noun?: string };
  isShowingSearchResults?: boolean;
}

// The title over the filename, as every card shows it (`artifactTitle`). 2026-10-23, a tester renamed
// an upload and its card kept the filename it was uploaded under.
function parseContextTitle(context: unknown): string {
  return artifactTitle({ context } as Pick<Artifact, 'context'>);
}

interface ContextMeta {
  content_type?: string;
  bytes?: number;
  upload?: { status?: string; progress?: number };
  processing?: { strategy?: string; status?: string; handler?: string | null };
  [key: string]: unknown;
}

function readMeta(context: unknown): { mime?: string; bytes?: number; upload?: { status?: string; progress?: number }; processing?: { strategy?: string; status?: string; handler?: string | null } } {
  try {
    const obj = typeof context === 'string' ? JSON.parse(context) : context;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const metaObj = obj as ContextMeta;
      const mime = metaObj.content_type;
      const bytes = metaObj.bytes;
      const upload = metaObj.upload && typeof metaObj.upload === 'object' ? metaObj.upload : undefined;
      const processing = metaObj.processing && typeof metaObj.processing === 'object' ? metaObj.processing : undefined;
      return {
        mime: typeof mime === 'string' ? mime : undefined,
        bytes: typeof bytes === 'number' ? bytes : undefined,
        upload: upload as { status?: string; progress?: number } | undefined,
        processing: processing as { strategy?: string; status?: string; handler?: string | null } | undefined,
      };
    }
  } catch {
    // Ignore parsing errors
  }
  return {};
}

type UploadMeta = { status?: string; progress?: number };
type CtxMeta = {
  filename?: string;
  content_type?: string;
  bytes?: number;
  upload?: UploadMeta;
};

function readUpload(context: unknown): UploadMeta | undefined {
  try {
    const obj = typeof context === 'string' ? JSON.parse(context) : context;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const up = (obj as CtxMeta).upload;
      if (up && typeof up === 'object') return up;
    }
  } catch {
    // ignore
  }
  return undefined;
}

/** An upload's progress (0 to 1) as a whole percent from 0 to 100. */
function uploadPercent(progress: number | undefined): number {
  return Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
}

export const CardGridItem = ({
  artifact,
  artifactCount = 0,
  onMouseDown,
  onOpen,
  onEdit,
  onRemove,
  deleteEnabled = false,
  onArchive,
  onRestore,
  onAddToWorkspace,
  onAssignCollections,
  onSelectionAction,
  draggable = false,
  selectable = false,
  isSelected = false,
  dragData,
  editable = true,
  inPanel = false,
  forceHover = false,
  activeSource,
  isShowingSearchResults = false,
}: CardGridItemProps) => {
  const [hovered, setHovered] = useState(forceHover);
  const draggingRef = useRef(false);
  const { refreshArtifacts } = useWorkspace();

  // Artifact type visual system
  const artifactType = getArtifactType(artifact);
  const CardIcon = getArtifactIcon(artifactType);
  const artifactBarColor = getArtifactColor(artifactType);

  const meta = useMemo(() => readMeta(artifact.context), [artifact.context]);

  const contentType = useMemo(() => getContentType(artifact), [artifact]);
  const removeLabel = `Remove from ${activeSource?.noun ?? (activeSource?.type === 'collection' ? 'collection' : 'workspace')}`;

  const [isDropTarget, setIsDropTarget] = useState(false);
  // The names of the containers holding it that its reader may read, from Mantle.
  const containerNames = useMemo(
    () => new Map((artifact.containers ?? []).map(({ id, name }) => [id, name])),
    [artifact.containers],
  );
  const showContainerTreePreview =
    contentType.isContainer && Boolean(contentType.containerVariant);

  // The type declares whether it takes drops; Crystal keeps what it accepts and acts on it.
  const dropZone = artifact.state !== 'archived' ? contentType.drop : undefined;

  // If forceHover becomes true, set hovered to true
  useEffect(() => {
    if (forceHover) {
      setHovered(true);
    }
  }, [forceHover]);

  const collectionIds = useMemo(() => {
    if (Array.isArray(artifact.committed_collection_ids)) return artifact.committed_collection_ids;
    return [] as string[];
  }, [artifact.committed_collection_ids]);

  const classes = clsx(
    'relative rounded border shadow-sm p-4 bg-white',
    'transition-all duration-200 ease-out',
    'hover:shadow-md',
    'group',
    contentType.tileClassName,
    // State-specific border and background
    artifact.state === 'archived'
      ? 'bg-gray-100 opacity-60 border-gray-300'
      : 'border-gray-200',
    selectable && 'cursor-pointer hover:ring-1 hover:ring-purple-300',
    isSelected && 'ring-2 ring-purple-600 border-purple-600',
    isDropTarget && 'ring-2 ring-violet-500 shadow-lg shadow-violet-200/50 border-violet-400'
  );

  const handleMouseDown = () => {
    draggingRef.current = false;
  };

  const handleMouseUp = (e: MouseEvent) => {
    // Only trigger selection if we didn't drag
    if (!draggingRef.current && onMouseDown) {
      onMouseDown(e);
    }
  };

  const handleDragStart = (e: DragEvent) => {
    draggingRef.current = true;

    // If this artifact wasn't selected, select it before starting the drag
    if (!isSelected && onMouseDown) onMouseDown(e as unknown as MouseEvent);

    const stableId = getDragStableId(artifact, isShowingSearchResults);
    if (!stableId) {
      e.preventDefault();
      return;
    }

    // If we have a selection, drag them all; otherwise just this artifact
    const ids =
      Array.isArray(dragData?.ids) && dragData.ids.length > 1 && isSelected
        ? dragData.ids
        : [stableId];
    const rootIds =
      Array.isArray(dragData?.rootIds) && dragData.rootIds.length > 0
        ? dragData.rootIds
        : keyList([artifact.root_id ?? artifact.id]);
    const versionIds =
      Array.isArray(dragData?.versionIds) && dragData.versionIds.length > 0
        ? dragData.versionIds
        : keyList([artifact.id]);

    // Include workspace and collection context for sidebar drop handling
    const payload = { 
      type: 'artifacts' as const, 
      ids,
      rootIds,
      versionIds,
      workspaceId: artifact.collection_id,
      collectionIds: collectionIds || [],
      sourceType: activeSource?.type || (artifact.collection_id ? 'workspace' : 'collection'),
      sourceId: activeSource?.id,
    };

    // Primary custom type CardGrid expects
    e.dataTransfer.setData('application/x-agience-artifact', JSON.stringify(payload));

    // Fallbacks for environments that strip custom types
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', ids.join(','));

    // Signal intention
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    draggingRef.current = false;
  };

  // ── Drop zone (shown when the type declares `drop`) ──────────────────
  // In a grid that reorders (draggable), the card's outer fifth on each side is left to the grid,
  // so an artifact can be placed before or after a drop-zone card; the middle takes the drop.
  const inReorderEdge = (e: DragEvent) => {
    if (!draggable) return false;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const band = r.width * REORDER_EDGE;
    return band > 0 && (e.clientX < r.left + band || e.clientX > r.right - band);
  };

  const handleDropDragOver = (e: DragEvent) => {
    if (!dropZone) return;
    if (inReorderEdge(e)) {
      setIsDropTarget(false);
      return;
    }
    // During dragover only `types` is readable, so gate on both drag conventions.
    const types = Array.from(e.dataTransfer.types ?? []);
    if (!types.includes('application/x-agience-artifact') && !types.includes(AGIENCE_DRAG_CONTENT_TYPE)) return;
    e.stopPropagation();
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setIsDropTarget(true);
  };

  const handleDropDragLeave = (e: DragEvent) => {
    if (!dropZone) return;
    const el = e.currentTarget as HTMLElement;
    const rel = e.relatedTarget as Node | null;
    if (!rel || !el.contains(rel)) {
      setIsDropTarget(false);
    }
  };

  const handleDropOnCard = async (e: DragEvent) => {
    if (!dropZone) return;
    if (inReorderEdge(e)) {
      setIsDropTarget(false);
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    setIsDropTarget(false);

    let ids: string[] = [];
    const raw = e.dataTransfer.getData('application/x-agience-artifact');
    if (raw) {
      try {
        const payload = JSON.parse(raw);
        const vids = Array.isArray(payload.versionIds) ? payload.versionIds : [];
        ids = (vids.length ? vids : Array.isArray(payload.ids) ? payload.ids : []).map(String);
      } catch { /* fall through to the shared payload */ }
    }
    if (!ids.length) ids = getDroppedArtifactIds(e.dataTransfer).map(String);
    if (!ids.length) return;

    const targetId = String(artifact.root_id ?? artifact.id);
    const workspaceId = activeSource?.type === 'workspace' ? activeSource.id : undefined;
    // A drop whose op is the platform's own add is the person's add, made in their session by the
    // one add path a drop on the open collection takes, so the link shares as every add does.
    if (dropZone?.native === 'members.add') {
      const held = await addArtifactsToCollection(targetId, ids);
      if (held > 0) {
        toast.success(held > 1 ? `Added ${held} items` : 'Added 1 item');
        if (activeSource?.id) await refreshArtifacts(activeSource.id);
      }
      return;
    }
    try {
      const got = await dropOn(targetId, ids, workspaceId);
      if (got.accepted.length) {
        toast.success(got.accepted.length > 1 ? `Took ${got.accepted.length} items` : 'Took 1 item');
        if (activeSource?.id) await refreshArtifacts(activeSource.id);
      }
      if (got.refused.length) {
        toast.warning(got.refused.length > 1 ? `${got.refused.length} items were not taken` : '1 item was not taken',
          { description: refusalReasons(got) });
      }
    } catch (err) {
      // The server's reason, in its words; the transport's message only when it gave none.
      toast.error('Drop failed', {
        description: errorDetail(err, err instanceof Error ? err.message : 'Unknown error'),
      });
    }
  };

  const heading =
    parseContextTitle(artifact.context) ||
    (typeof artifact.name === 'string' ? artifact.name.trim() : '') ||
    (typeof artifact.description === 'string' ? artifact.description.trim() : '');
  const upload = readUpload(artifact.context);
  const contentText = (() => {
    if (artifact.content == null) return '';
    const raw = typeof artifact.content === 'string' ? artifact.content : JSON.stringify(artifact.content);
    // Strip common markdown syntax for a clean preview
    return raw
      .replace(/^#{1,6}\s+/gm, '')      // headings
      .replace(/\*\*(.+?)\*\*/g, '$1')   // bold
      .replace(/\*(.+?)\*/g, '$1')        // italic
      .replace(/__(.+?)__/g, '$1')         // bold alt
      .replace(/_(.+?)_/g, '$1')           // italic alt
      .replace(/~~(.+?)~~/g, '$1')        // strikethrough
      .replace(/`{3}[\s\S]*?`{3}/g, '')  // code blocks
      .replace(/`(.+?)`/g, '$1')           // inline code
      .replace(/^>\s+/gm, '')             // blockquotes
      .replace(/^[-*+]\s+/gm, '')         // unordered lists
      .replace(/^\d+\.\s+/gm, '')         // ordered lists
      .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1') // links/images
      .replace(/^[-*_]{3,}$/gm, '')       // hr
      .trim();
  })();

  // Map CardContextItems action IDs to prop callbacks
  const handleAction = (actionId: CardActionId | string, actionArtifact: Artifact) => {
    if (onSelectionAction?.(actionId, actionArtifact)) return;
    switch (actionId) {
      case 'open':
        if (onOpen) { onOpen(actionArtifact); } else { onEdit?.(actionArtifact); }
        break;
      case 'edit':
        onEdit?.(actionArtifact);
        break;
      case 'delete':
        onRemove?.(actionArtifact, 'delete');
        break;
      case 'remove':
        onRemove?.(actionArtifact);
        break;
      case 'archive':
        onArchive?.(actionArtifact);
        break;
      case 'restore':
        onRestore?.(actionArtifact);
        break;
      case 'add-to-workspace':
        onAddToWorkspace?.(actionArtifact);
        break;
      case 'assign-collections':
        onAssignCollections?.(actionArtifact);
        break;
      default:
        break;
    }
  };

  const renderActions = () => {
    if (!hovered) return null;

    // In panel mode - show X to remove from panel
    if (inPanel) {
      if (!onRemove) return null;
      return (
        <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <IconButton
            size="xs"
            variant="ghost"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onRemove(artifact); }}
            title="Remove from panel"
            label="Remove from panel"
          >
            <XIcon />
          </IconButton>
        </div>
      );
    }

    // Single hover button: X removes the card from the container it is shown in. It stays
    // available while the card is still processing, so an upload can be cancelled.
    // Delete, Archive and Restore live in the context menu only.
    if (!onRemove) return null;

    return (
      <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
        <IconButton
          size="xs"
          variant="ghost"
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onRemove(artifact); }}
          title={removeLabel}
          label={removeLabel}
        >
          <XIcon />
        </IconButton>
      </div>
    );
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={classes}
          style={{ width: '180px' }}
          data-testid={`artifact-${artifact.id}`}
          data-state={artifact.state}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onDoubleClick={(e) => {
            // An archived card opens too: its window is read-only, with Restore. It is never edited.
            if (artifact.state === 'archived') {
              if (onOpen) { e.stopPropagation(); onOpen(artifact); }
              return;
            }
            if (editable === false) return;
            e.stopPropagation();
            if (onOpen) {
              onOpen(artifact);
              return;
            }
            onEdit?.(artifact);
          }}
          draggable={draggable}
          onDragStart={draggable ? handleDragStart : undefined}
          onDragEnd={draggable ? handleDragEnd : undefined}
          onDragOver={dropZone ? handleDropDragOver : undefined}
          onDragLeave={dropZone ? handleDropDragLeave : undefined}
          onDrop={dropZone ? handleDropOnCard : undefined}
          title={isDropTarget ? (dropZone?.label || 'Drop here') : undefined}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
      {/* upload progress bar */}
      {meta.upload?.status && meta.upload.status !== 'complete' && meta.upload.status !== 'failed' && typeof meta.upload.progress === 'number' && (
        <div
          className="absolute left-0 right-0 bottom-0 h-1 bg-gray-200"
          role="progressbar"
          aria-label="Uploading"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={uploadPercent(meta.upload.progress)}
          aria-valuetext={`Uploading ${uploadPercent(meta.upload.progress)}%`}
        >
          <div
            className="h-1 bg-blue-500 transition-all"
            style={{ width: `${uploadPercent(meta.upload.progress)}%` }}
            title={`Uploading ${uploadPercent(meta.upload.progress)}%`}
          />
        </div>
      )}

      {/* processing status indicator */}
      {meta.processing?.status === 'pending_handler' && (
        <div className="absolute left-0 right-0 bottom-0 h-1 bg-amber-300" title="Awaiting processing handler" />
      )}
      {meta.upload?.status === 'failed' && (
        <div className="absolute left-0 right-0 bottom-0 h-1 bg-red-500" title="Upload failed" role="status"
             aria-label="Upload failed" />
      )}

      {renderActions()}

      {/* Title: max 2 lines with type icon. Badges sit under the title and never narrow it. */}
      {heading && (
        <div className="flex items-start gap-1.5 mb-2 min-w-0">
          <CardIcon className="flex-shrink-0 mt-0.5" size={14} style={{ color: artifactBarColor }} />
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-gray-900 text-sm line-clamp-2" title={heading}>
              {heading}
            </h3>
            {(artifactCount > 0 || contentType.badgeClassName) && (
              <div className="mt-1 flex flex-wrap gap-1">
                {artifactCount > 0 && (
                  <Badge className="whitespace-nowrap border-0 bg-slate-100 text-slate-700 text-[10px] px-1.5 py-0.5 font-medium">
                    {artifactCount} artifact{artifactCount === 1 ? '' : 's'}
                  </Badge>
                )}
                {contentType.badgeClassName && (
                  <Badge
                    className={clsx(
                      'whitespace-nowrap border-0 text-[10px] px-1.5 py-0.5 font-medium',
                      contentType.badgeClassName
                    )}
                    title={contentType.label}
                  >
                    {contentType.label}
                  </Badge>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Type color horizontal divider between header and content */}
      <div
        className="w-full h-0.5 rounded mb-2"
        style={{ backgroundColor: artifactBarColor }}
      />

      {/* Content: container artifacts show tree preview; others show text snippet */}
      {!upload?.status || upload.status === 'complete' ? (
        showContainerTreePreview ? (
          <div className="mt-1 text-xs">
            <ContainerTreePreview artifact={artifact} />
          </div>
        ) : (
          <p className="text-gray-600 text-xs mt-1 line-clamp-3">
            {contentText}
          </p>
        )
      ) : null}

      {/* Footer: date and state badge */}
      <div className="flex items-center justify-between text-xs text-gray-500 mt-3 pt-2 border-t border-gray-100">
        <span>{formatDay(artifact.created_time)}</span>
        <div className="flex gap-1.5 items-center">
          {/* Show collection badge if artifact belongs to collections */}
          {collectionIds.length > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <Badge
                  className={clsx(
                    'bg-gradient-to-br from-blue-400/20 via-cyan-400/20 to-teal-400/20 hover:from-blue-500/30 hover:via-cyan-500/30 hover:to-teal-500/30',
                    'border border-blue-200/40 text-blue-700',
                    'text-[10px] px-1.5 py-0.5 font-medium flex items-center gap-1 cursor-pointer'
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onAssignCollections) {
                      onAssignCollections(artifact);
                    }
                  }}
                  title="Click to manage collections"
                >
                  <FolderIcon size={10} />
                  {collectionIds.length}
                </Badge>
              </PopoverTrigger>
              <PopoverContent side="top" className="w-auto p-3">
                <div className="text-xs">
                  <ul className="space-y-1">
                    {collectionIds.map(collectionId => {
                      return (
                        <li key={collectionId} className="text-gray-700">
                          <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1">
                              <span
                                className="inline-block h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: TYPE_COLORS.resources.solid500 }}
                              />
                              {containerNames.has(collectionId) ? (containerNames.get(collectionId) || 'Untitled') : 'Not open to you'}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </PopoverContent>
            </Popover>
          )}
          {/* Workspace state badge (archived only) */}
          {shouldShowStateBadge(artifact.state) && (
            <Badge className="bg-gradient-to-br from-purple-400/25 via-pink-400/25 to-blue-400/25 border border-purple-200/50 text-purple-700 text-[10px] px-1.5 py-0.5 font-medium">
              {getStateBadgeLabel(artifact.state)}
            </Badge>
          )}
        </div>
      </div>

      {/* Progress bar - only while uploading */}
      {upload?.status && upload.status !== 'complete' && upload.status !== 'failed' && typeof upload.progress === 'number' && (
        <div className="mt-2">
          <div
            className="h-1 w-full bg-gray-200 rounded"
            role="progressbar"
            aria-label="Uploading"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadPercent(upload.progress)}
            aria-valuetext={`Uploading ${uploadPercent(upload.progress)}%`}
          >
            <div
              className="h-1 bg-blue-500 rounded transition-all"
              style={{ width: `${uploadPercent(upload.progress)}%` }}
              title={`Uploading ${uploadPercent(upload.progress)}%`}
            />
          </div>
          <div className="text-[10px] text-gray-500 mt-1">{uploadPercent(upload.progress)}%</div>
        </div>
      )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <CardContextItems
          artifact={artifact}
          contentType={contentType}
          onAction={handleAction}
          isSearchResult={isShowingSearchResults}
          removeLabel={removeLabel}
          deleteEnabled={deleteEnabled}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
};