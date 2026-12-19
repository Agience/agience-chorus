// "Artifact Floating" – full-size movable window for a single artifact on the desktop.
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { besideRect, fitRect, type OpenArtifactOptions, type WindowRect } from '@/utils/windowPlacement';
import { X, FolderOpen, Info, Pencil, Tag, Calendar, Folder, Layers, History, Share2, Copy } from 'lucide-react';
import { useShare } from '@/context/share/useShare';
import { allows } from '@/utils/artifact-permissions';
import { HistoryPanel } from './HistoryPanel';
import { ForkNotice } from './ForkNotice';
import { IconButton } from '@/components/ui/icon-button';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import type { Artifact } from '@/context/workspace/workspace.types';
import type { ArtifactVersion } from '@/context/workspace/WorkspaceContext';
import { safeParseArtifactContext, stringifyArtifactContext } from '@/utils/artifactContext';
import type { ArtifactContext } from '@/utils/artifactContext';
import { getContentType } from '@/registry/content-types';
import type { ContentTypeDefinition } from '@/registry/content-types';
import { defaultFactory } from '@/registry/viewer-map';
import ContainerCardViewer from '@/components/containers/ContainerCardViewer';
import CollectionArtifactViewer from '@/components/collections/CollectionArtifactViewer';
import McpAppHost from '@/isolation/McpAppHost';
import type { McpAppHostHandle, PickerRequestParams } from '@/isolation/McpAppHost';
import { CollectionChip } from '@/components/common/CollectionChip';
import { CollectionPicker } from '@/components/modals/CollectionPicker';
import { BindingPicker } from '@/components/modals/BindingPicker';
import { copyId } from '@/utils/copyId';
import { useDebouncedSave } from '@/hooks/useDebouncedSave';
import { changeMemberships } from '@/api/collections';
import { addArtifactsToCollection } from '@/utils/addToCollection';
import { errorDetail } from '@/utils/errorDetail';
import { getChildren } from '@/api/artifacts';
import { readUiResource } from '@/api/mcp';
import { toast } from 'sonner';
import { COLLECTION_CONTENT_TYPE, WORKSPACE_CONTENT_TYPE } from '@/utils/content-type';
import { formatDay } from '@/utils/dates';
import { keyList, splitList, without } from '@/display-state/lists';
import { ASSIGN_TO_COLLECTIONS, assignPicker } from '@/components/common/assignToCollections';

/** Which panel is active in the floating window body */
type ActivePanel = 'content' | 'context' | 'collections' | 'children' | 'history';

type Rect = { x: number; y: number; w: number; h: number };

// ─── Context Panel ───────────────────────────────────────────────────────────

function ContextPanel({ artifact, version }: { artifact: Artifact; version: ArtifactVersion }) {
	const { updateArtifact, isEditable } = useWorkspace();
	const isReadOnly = !isEditable(artifact);

	const ctx = useMemo(() => safeParseArtifactContext(artifact.context), [artifact.context]);

	const [editTitle, setEditTitle] = useState(ctx.title || ctx.filename || '');
	const [editDescription, setEditDescription] = useState(ctx.description || '');
	const [editContentType, setEditContentType] = useState(ctx.content_type || '');
	const [editTags, setEditTags] = useState<string[]>(ctx.tags || []);
	const [newTag, setNewTag] = useState('');

	// Build the save payload from current local state
	const contextPayload = useMemo(() => {
		return JSON.stringify({
			title: editTitle,
			description: editDescription,
			content_type: editContentType,
			tags: editTags,
		});
	}, [editTitle, editDescription, editContentType, editTags]);

	const { isSaving, lastSaved, saveFailed, resetTracking } = useDebouncedSave(contextPayload, {
		delay: 1500,
		onSave: async () => {
			const updatedContext: ArtifactContext = {
				...ctx,
				// A blank title is sent blank: Mantle derives one from the content.
				title: editTitle.trim(),
				description: editDescription,
				content_type: editContentType || undefined,
				tags: editTags,
			};
			return updateArtifact({
				id: String(artifact.id),
				context: stringifyArtifactContext(updatedContext),
			}, version);
		},
		enabled: !isReadOnly,
	});

	// Sync when artifact changes externally
	useEffect(() => {
		const c = safeParseArtifactContext(artifact.context);
		const syncedTitle = c.title || c.filename || '';
		const syncedDescription = c.description || '';
		const syncedContentType = c.content_type || '';
		const syncedTags = c.tags || [];
		setEditTitle(syncedTitle);
		setEditDescription(syncedDescription);
		setEditContentType(syncedContentType);
		setEditTags(syncedTags);
		// Mark the synced payload as already-saved so the debounced save
		// doesn't fire a redundant PATCH after an external context update
		// (e.g. header title save completing and pushing a WebSocket event).
		resetTracking(JSON.stringify({
			title: syncedTitle,
			description: syncedDescription,
			content_type: syncedContentType,
			tags: syncedTags,
		}));
	}, [artifact.context, resetTracking]);

	const handleAddTag = () => {
		const tag = newTag.trim();
		if (tag && !editTags.includes(tag)) {
			setEditTags([...editTags, tag]);
			setNewTag('');
		}
	};

	const handleRemoveTag = (tag: string) => {
		setEditTags(without(editTags, tag));
	};

	// Each field's label names its input.
	const fieldId = useId();
	const timestamp = useMemo(() => {
		const date = new Date(artifact.modified_time || artifact.created_time || 0);
		const now = new Date();
		const diff = now.getTime() - date.getTime();
		const days = Math.floor(diff / (1000 * 60 * 60 * 24));
		if (days === 0) {
			const hours = Math.floor(diff / (1000 * 60 * 60));
			if (hours === 0) {
				const minutes = Math.floor(diff / (1000 * 60));
				return `${minutes} minute${minutes !== 1 ? 's' : ''} ago`;
			}
			return `${hours} hour${hours !== 1 ? 's' : ''} ago`;
		}
		if (days === 1) return 'Yesterday';
		if (days < 7) return `${days} days ago`;
		return formatDay(date);
	}, [artifact]);

	return (
		<div className="h-full overflow-y-auto p-4 space-y-4">
			{/* Save indicator */}
			{isSaving && (
				<div className="text-xs text-blue-600">Saving...</div>
			)}
			{!isSaving && saveFailed && (
				<div className="text-xs text-red-600" role="status">Not saved</div>
			)}
			{!isSaving && !saveFailed && lastSaved && (
				<div className="text-xs text-green-600">Saved</div>
			)}

			{/* Title */}
			<div>
				<label htmlFor={`${fieldId}-title`} className="block text-xs font-medium text-gray-500 mb-1">Title</label>
				{isReadOnly ? (
					<div className="text-sm text-gray-900">{editTitle || 'Untitled'}</div>
				) : (
					<input
						id={`${fieldId}-title`}
						type="text"
						value={editTitle}
						onChange={(e) => setEditTitle(e.target.value)}
						className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
						placeholder="Artifact title..."
					/>
				)}
			</div>

			{/* Description */}
			<div>
				<label htmlFor={`${fieldId}-description`} className="block text-xs font-medium text-gray-500 mb-1">Description</label>
				{isReadOnly ? (
					<div className="text-sm text-gray-700">{editDescription || 'No description'}</div>
				) : (
					<textarea
						id={`${fieldId}-description`}
						value={editDescription}
						onChange={(e) => setEditDescription(e.target.value)}
						className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded resize-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
						rows={3}
						placeholder="Brief description..."
					/>
				)}
			</div>

			{/* Tags */}
			<div>
				<label htmlFor={`${fieldId}-tags`} className="flex items-center gap-1.5 text-xs font-medium text-gray-500 mb-1">
					<Tag className="w-3 h-3" aria-hidden="true" />
					Tags
				</label>
				<div className="flex flex-wrap gap-1 mb-2">
					{editTags.length > 0 ? editTags.map((tag) => (
						<span
							key={tag}
							className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700"
						>
							#{tag}
							{!isReadOnly && (
								<button
									onClick={() => handleRemoveTag(tag)}
									className="hover:text-blue-900"
									aria-label={`Remove tag ${tag}`}
								>
									<span aria-hidden="true">x</span>
								</button>
							)}
						</span>
					)) : (
						<span className="text-xs text-gray-400">No tags</span>
					)}
				</div>
				{!isReadOnly && (
					<div className="flex gap-2">
						<input
							id={`${fieldId}-tags`}
							type="text"
							value={newTag}
							onChange={(e) => setNewTag(e.target.value)}
							onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
							className="flex-1 px-2 py-1 text-xs border border-gray-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
							placeholder="Add tag..."
						/>
						<button
							onClick={handleAddTag}
							className="px-3 py-1 text-xs font-medium text-blue-600 bg-blue-50 rounded hover:bg-blue-100"
						>
							Add
						</button>
					</div>
				)}
			</div>

			{/* Metadata */}
			<div className="space-y-2 pt-2 border-t border-gray-100">
				<div className="flex items-center gap-2 text-xs text-gray-500">
					<Calendar className="w-3.5 h-3.5" />
					<span>{artifact.modified_time ? 'Modified' : 'Created'} {timestamp}</span>
				</div>
				{artifact.state && (
					<div className="flex items-center gap-2 text-xs text-gray-500">
						<span className="font-medium">State:</span>
						<span>{artifact.state}</span>
					</div>
				)}
				{artifact.id && (
					<div className="flex items-center gap-2 text-xs text-gray-500">
						<span className="font-medium">ID:</span>
						<button
							onClick={() => {
								navigator.clipboard.writeText(artifact.id ?? '');
								toast.success('Artifact ID copied');
							}}
							className="font-mono text-xs text-gray-400 hover:text-blue-600 truncate max-w-[200px] cursor-pointer"
							title={artifact.id}
						>
							{artifact.id}
						</button>
					</div>
				)}
				<div className="flex items-center gap-2 text-xs text-gray-500">
					<span className="font-medium">Type:</span>
					{/* Shown, not edited: a type is what the artifact is, and a free-text MIME field
					    accepted anything. */}
					<span>{editContentType || 'Not set'}</span>
				</div>
				{ctx.size && (
					<div className="flex items-center gap-2 text-xs text-gray-500">
						<span className="font-medium">Size:</span>
						<span>{(ctx.size / 1024).toFixed(1)} KB</span>
					</div>
				)}
			</div>
		</div>
	);
}

// ─── Collections Panel ───────────────────────────────────────────────────────

function CollectionsPanel({ artifact }: { artifact: Artifact }) {
	const { isEditable, patchArtifactLocally } = useWorkspace();
	const [showPicker, setShowPicker] = useState(false);
	const isReadOnly = !isEditable(artifact);

	// Every container it is in, workspaces included, and the names of those its reader may read:
	// both come from Mantle on the artifact.
	const containerIds = artifact.container_ids ?? [];
	const memberships = (artifact.containers ?? []).map(({ id, name }) => ({
		id, name: name || 'Untitled', status: 'member' as const,
	}));

	const handleSelectCollections = async (collectionIds: string[]) => {
		// Mantle makes the change against every container it is in, workspaces included,
		// and answers where it is held now, so the panel shows its memberships at once.
		try {
			const { items: [now], failed } = await changeMemberships([String(artifact.id)], { held: collectionIds });
			if (failed.length) toast.error('Could not change every collection', { description: failed[0].detail });
			if (now) {
				patchArtifactLocally({ id: artifact.id, committed_collection_ids: now.committed_collection_ids,
					container_ids: now.container_ids, containers: now.containers });
			}
		} catch (err) {
			toast.error('Could not change every collection', { description: errorDetail(err, 'Some changes were not saved') });
		}
		setShowPicker(false);
	};

	return (
		<>
			<div className="h-full overflow-y-auto p-4 space-y-3">
				<div className="flex items-center justify-between">
					<label className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
						<Folder className="w-3.5 h-3.5" />
						Collections
					</label>
					{!isReadOnly && (
						<button
							onClick={() => setShowPicker(true)}
							className="text-xs text-blue-600 hover:text-blue-700 font-medium"
						>
							Change
						</button>
					)}
				</div>
				{memberships.length > 0 ? (
					<div className="flex flex-wrap gap-1.5">
						{memberships.map(({ id, name, status }) => (
							<CollectionChip key={id} id={id} name={name} status={status} />
						))}
					</div>
				) : (
					<div className="text-sm text-gray-400">Not in any collections</div>
				)}
			</div>

			<CollectionPicker
				open={showPicker}
				onClose={() => setShowPicker(false)}
				onSelect={handleSelectCollections}
				selectedCollectionIds={containerIds}
				multiple={true}
				{...assignPicker(1)}
			/>
		</>
	);
}

// ─── Children Panel ─────────────────────────────────────────────────────────

function ChildrenPanel({
	artifactId,
	onOpenArtifact,
}: {
	artifactId: string;
	onOpenArtifact?: (artifact: Artifact) => void;
}) {
	const [children, setChildren] = useState<Artifact[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setError(null);
		(async () => {
			try {
				const result = await getChildren(artifactId);
				if (!cancelled) setChildren(result);
			} catch (e) {
				if (!cancelled) {
					console.warn('Failed to fetch children:', e);
					setError(e instanceof Error ? e.message : 'Failed to load children');
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => { cancelled = true; };
	}, [artifactId]);

	if (loading) {
		return (
			<div className="flex items-center justify-center h-full text-sm text-gray-400">
				Loading...
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex items-center justify-center h-full text-sm text-red-400">
				{error}
			</div>
		);
	}

	if (children.length === 0) {
		return (
			<div className="flex items-center justify-center h-full text-sm text-gray-400">
				No children
			</div>
		);
	}

	return (
		<div className="h-full overflow-y-auto p-4 space-y-2">
			{children.map((child) => {
				const ctx = safeParseArtifactContext(child.context);
				const childTitle = ctx.title || ctx.filename || child.name || 'Untitled';
				const childType = child.content_type || '';
				return (
					<button
						key={child.id}
						className="w-full text-left px-3 py-2 rounded-md hover:bg-gray-50 border border-gray-100 transition-colors flex items-center gap-3"
						onClick={() => onOpenArtifact?.(child)}
					>
						<div className="min-w-0 flex-1">
							<div className="text-sm font-medium text-gray-900 truncate">{childTitle}</div>
							{childType && (
								<div className="text-xs text-gray-400 truncate">{childType}</div>
							)}
						</div>
						{child.state && (
							<span className="text-[10px] text-gray-400 flex-shrink-0">{child.state}</span>
						)}
					</button>
				);
			})}
		</div>
	);
}

// ─── Floating Card Window ────────────────────────────────────────────────────

export default function FloatingCardWindow(props: {
	artifactId: string;
	zIndex: number;
	onClose: () => void;
	onFocus?: () => void;
	onSnapToGrid?: (x: number, y: number) => void;
	initialRect?: Partial<Rect>;
	initialViewState?: string;
	onOpenCollection?: (collectionId: string) => void;
	onOpenArtifact?: (artifact: Artifact, options?: OpenArtifactOptions) => void;
	windowIndex?: number;
	openedFrom?: WindowRect;
}) {
	const { artifactId, zIndex, onClose, onFocus, onSnapToGrid, initialRect, initialViewState, onOpenCollection, onOpenArtifact, windowIndex = 0, openedFrom } = props;
	const share = useShare();
	const containerRef = useRef<HTMLDivElement>(null);

	const { artifacts, openedArtifacts, displayedArtifacts = [], updateArtifact, isEditable, readVersion } = useWorkspace();
	const { updateWorkspace, activeWorkspaceId } = useWorkspaces();
	// The version this window's copy was read at. Its title, context and content saves are all made
	// from it, and each moves it on, so one window never refuses its own save.
	const versionRef = useRef<ArtifactVersion>({ etag: '' });

	const artifact = useMemo(() => {
		const same = (c: Artifact) => String(c.id) === String(artifactId);
		return artifacts.find(same) || openedArtifacts.find(same) || displayedArtifacts.find(same) || null;
	}, [artifacts, openedArtifacts, displayedArtifacts, artifactId]);

	const contentType = useMemo(() => {
		if (!artifact) return null;
		return getContentType(artifact);
	}, [artifact]);

	// An archived artifact is read-only until it is restored: the store refuses edits to it.
	const isArchived = artifact?.state === 'archived';

	// Edit is offered when the caller may change this artifact (`isEditable`: Mantle allows them
	// update, and it is not archived) and its content type has an edit state. A Viewer of a shared
	// artifact is never offered it.
	const supportsEdit = useMemo(() => {
		return isEditable(artifact) && (contentType?.states?.includes('edit') ?? false);
	}, [contentType, isEditable, artifact]);

	// Active panel: content (viewer), context (metadata), collections
	const [activePanel, setActivePanel] = useState<ActivePanel>('content');

	// View state for the content viewer (view or edit)
	const [viewState, setViewState] = useState<string>(() => {
		return initialViewState || contentType?.defaultState || 'view';
	});

	// Reset panel when artifact changes
	useEffect(() => {
		setActivePanel('content');
		setViewState(initialViewState || contentType?.defaultState || 'view');
	}, [artifactId, initialViewState, contentType?.defaultState]);

	// Toggle edit mode
	const toggleEdit = useCallback(() => {
		if (activePanel !== 'content') {
			setActivePanel('content');
			setViewState('edit');
		} else {
			setViewState((prev) => (prev === 'edit' ? 'view' : 'edit'));
		}
	}, [activePanel]);

	// Toggle panel (context or collections) — if already active, flip back to content
	const togglePanel = useCallback((panel: ActivePanel) => {
		setActivePanel((prev) => (prev === panel ? 'content' : panel));
	}, []);

	// MCP Apps: fetch ui:// resource HTML when resourceUri is declared
	const [mcpAppHtml, setMcpAppHtml] = useState<string | null>(null);
	const [mcpAppLoading, setMcpAppLoading] = useState(false);
	const [mcpAppError, setMcpAppError] = useState<string | null>(null);
	// true when failure is a connectivity issue (server down / unreachable)
	const [mcpServerDown, setMcpServerDown] = useState(false);
	const [mcpFetchKey, setMcpFetchKey] = useState(0);

	// Binding picker state
	const mcpAppRef = useRef<McpAppHostHandle>(null);
	const [bindingPickerOpen, setBindingPickerOpen] = useState(false);
	const [bindingPickerParams, setBindingPickerParams] = useState<PickerRequestParams | null>(null);

	const handlePickerRequest = useCallback((params: PickerRequestParams) => {
		setBindingPickerParams(params);
		setBindingPickerOpen(true);
	}, []);

	const handlePickerSelect = useCallback((artifactId: string, title?: string) => {
		mcpAppRef.current?.sendPickerResult({ artifact_id: artifactId, role: bindingPickerParams?.role, title });
		setBindingPickerOpen(false);
		setBindingPickerParams(null);
	}, [bindingPickerParams]);

	useEffect(() => {
		if (!contentType?.resourceUri || !contentType?.resourceServer) {
			setMcpAppHtml(null);
			setMcpAppError(null);
			setMcpServerDown(false);
			return;
		}
		let cancelled = false;
		setMcpAppLoading(true);
		setMcpAppError(null);
		setMcpServerDown(false);
		(async () => {
			try {
				const { html } = await readUiResource(
					contentType.resourceServer!,
					contentType.resourceUri!,
					activeWorkspaceId || undefined,
				);
				if (!cancelled) {
					setMcpAppHtml(html || null);
					if (!html) setMcpAppError('Viewer returned empty content');
				}
			} catch (e) {
				console.warn('Failed to load ui:// resource:', e);
				if (!cancelled) {
					setMcpAppHtml(null);
					// Detect server-down: 503/504 from backend proxy, or network error (no response)
					const status = (e as { response?: { status?: number } }).response?.status;
					const isDown = !status || status === 503 || status === 504;
					setMcpServerDown(isDown);
					setMcpAppError(isDown ? null : (e instanceof Error ? e.message : 'Failed to load viewer'));
				}
			} finally {
				if (!cancelled) setMcpAppLoading(false);
			}
		})();
		return () => { cancelled = true; };
	}, [contentType?.resourceUri, contentType?.resourceServer, activeWorkspaceId, mcpFetchKey]);

	// Lazily load the viewer component declared by this content type
	const LazyViewer = useMemo(() => {
		const factory = (contentType as ContentTypeDefinition | null)?.viewer ?? defaultFactory;
		return lazy(factory);
	}, [contentType]);

	const title = useMemo(() => {
		if (!artifact) return '';
		const ctx = safeParseArtifactContext(artifact.context);
		return ctx.title || ctx.filename || artifact.name || '';
	}, [artifact]);

	// Inline-editable title in the window header
	const isArtifactWritable = isEditable(artifact);
	const [localTitle, setLocalTitle] = useState(title);
	// Several windows can be open at once, so each close button names its artifact.
	const closeName = `Close ${(localTitle || title).trim() || 'artifact'}`;

	useEffect(() => {
		if (!isArtifactWritable) return;
		let live = true;
		readVersion(String(artifactId))
			.then(v => { if (live) versionRef.current.etag = v.etag; })
			.catch(err => console.error('[FloatingCardWindow] read version failed', err));
		return () => { live = false; };
	}, [artifactId, isArtifactWritable, readVersion]);

	const titleFieldRef = useRef<HTMLTextAreaElement>(null);

	// The header is the artifact's one title. A title stored from anywhere else (an API
	// write, another window) shows here unless the field is being typed in.
	useEffect(() => {
		if (document.activeElement !== titleFieldRef.current) setLocalTitle(title);
	}, [title, artifactId]);

	const { isSaving: isTitleSaving, lastSaved: titleSavedAt, saveFailed: titleSaveFailed } = useDebouncedSave(localTitle, {
		delay: 1000,
		enabled: isArtifactWritable && localTitle.trim() !== title,
		onSave: async () => {
			if (!artifact) return;
			const ctx = safeParseArtifactContext(artifact.context);
			// A blank title is sent blank: Mantle derives one from the content.
			const savedTitle = localTitle.trim();
			if (!(await updateArtifact({
				id: String(artifact.id),
				context: stringifyArtifactContext({ ...ctx, title: savedTitle }),
			}, versionRef.current))) return false;
			const linkedWorkspaceId =
				(ctx.workspace_id as string | undefined) ||
				(ctx.workspaceId as string | undefined);
			if (linkedWorkspaceId && savedTitle) {
				await updateWorkspace({ id: linkedWorkspaceId, name: savedTitle });
			}
		},
	});
	// The title's save says itself in words, in a status region a screen reader reads: Saving…, then Saved
	// for a few seconds, or Not saved.
	const [titleSavedShown, setTitleSavedShown] = useState(false);
	useEffect(() => {
		if (!titleSavedAt) return;
		setTitleSavedShown(true);
		const t = setTimeout(() => setTitleSavedShown(false), 3000);
		return () => clearTimeout(t);
	}, [titleSavedAt]);
	const titleSaveText = isTitleSaving ? 'Saving…' : titleSaveFailed ? 'Not saved' : titleSavedShown ? 'Saved' : '';

	// ─── Drag-and-drop for container viewers ─────────────────────────────────

	const parseDragPayload = useCallback((dt: DataTransfer) => {
		const parseRaw = (raw: string) => {
			if (!raw) return null;
			try {
				return JSON.parse(raw) as {
					ids?: unknown;
					sourceType?: unknown;
					workspaceId?: unknown;
					sourceWorkspaceId?: unknown;
				};
			} catch {
				return null;
			}
		};

		const fromCustom = parseRaw(dt.getData('application/x-agience-artifact'));
		const fromJson = parseRaw(dt.getData('application/json'));
		const payload = fromCustom ?? fromJson;

		if (payload && Array.isArray(payload.ids)) {
			return {
				ids: keyList(payload.ids),
				sourceType: typeof payload.sourceType === 'string' ? payload.sourceType : undefined,
				sourceWorkspaceId:
					typeof payload.workspaceId === 'string'
						? payload.workspaceId
						: typeof payload.sourceWorkspaceId === 'string'
							? payload.sourceWorkspaceId
							: undefined,
			};
		}

		const textRaw = dt.getData('text/plain');
		if (textRaw) {
			return { ids: splitList(textRaw), sourceType: undefined, sourceWorkspaceId: undefined };
		}

		return { ids: [] as string[], sourceType: undefined, sourceWorkspaceId: undefined };
	}, []);

	const handleAssignToCollection = useCallback(async (collectionId: string, dt: DataTransfer) => {
		const { ids } = parseDragPayload(dt);
		if (!ids.length) return;
		// One membership call; refusals are shown there and the collection's views list it again.
		await addArtifactsToCollection(collectionId, ids);
	}, [parseDragPayload]);

	// ─── Window drag / resize ────────────────────────────────────────────────

	const [rect, setRect] = useState<Rect>(() => {
		const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
		const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
		// Never wider than the screen: on a phone it fills the width less a margin, and then the
		// height too, so nothing behind it shows below.
		const w = Math.min(initialRect?.w ?? 720, Math.max(420, vw - 160), vw - 16);
		const m = vw - w < 32 ? 8 : 16;
		const h = vw - w < 32 ? vh - 2 * m : Math.min(initialRect?.h ?? 520, Math.max(320, vh - 200));
		const cx = (vw - w) / 2;
		const cy = (vh - h) / 2;
		// Opened from another window: beside it, so the opener stays in view.
		const beside = !initialRect && openedFrom ? besideRect(openedFrom, w, h, vw, vh) : null;
		if (beside) return fitRect({ ...beside, w, h }, vw, vh);
		const cascade = windowIndex * 30;
		const cascadedX = cx + cascade;
		const cascadedY = cy + cascade;
		const inBounds = cascadedX >= 16 && cascadedX <= vw - w - 16 && cascadedY >= 16 && cascadedY <= vh - h - 16;
		const x = Math.max(m, Math.min(initialRect?.x ?? (inBounds ? cascadedX : cx), vw - w - m));
		const y = Math.max(16, Math.min(initialRect?.y ?? (inBounds ? cascadedY : cy), vh - h - 16));
		return fitRect({ x, y, w, h }, vw, vh);
	});

	// An artifact opened from this window opens beside it.
	const rectRef = useRef(rect);
	rectRef.current = rect;
	const openFromHere = useCallback((opened: Artifact, options?: OpenArtifactOptions) => {
		onOpenArtifact?.(opened, { ...options, from: rectRef.current });
	}, [onOpenArtifact]);

	const dragRef = useRef<{ dragging: boolean; dx: number; dy: number; shiftHeld: boolean }>(
		{ dragging: false, dx: 0, dy: 0, shiftHeld: false }
	);

	const clampRect = useCallback((next: Rect): Rect => fitRect(next, window.innerWidth, window.innerHeight), []);

	const syncRectFromDom = useCallback(() => {
		const el = containerRef.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		setRect((prev) => {
			const next = clampRect({ ...prev, w: r.width, h: r.height });
			if (next.w === prev.w && next.h === prev.h) return prev;
			return next;
		});
	}, [clampRect]);

	const handleWindowMouseDown = useCallback(() => onFocus?.(), [onFocus]);

	const onHeaderPointerDown = useCallback(
		(e: React.PointerEvent) => {
			onFocus?.();
			if (e.button !== 0) return;
			const el = containerRef.current;
			if (!el) return;

			const r = el.getBoundingClientRect();
			dragRef.current = {
				dragging: true,
				dx: e.clientX - r.left,
				dy: e.clientY - r.top,
				shiftHeld: e.shiftKey,
			};
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
			e.preventDefault();
			e.stopPropagation();
		},
		[onFocus]
	);

	const onHeaderPointerMove = useCallback(
		(e: React.PointerEvent) => {
			if (!dragRef.current.dragging) return;
			setRect((prev) => clampRect({
				...prev,
				x: e.clientX - dragRef.current.dx,
				y: e.clientY - dragRef.current.dy,
			}));
			e.preventDefault();
			e.stopPropagation();
		},
		[clampRect]
	);

	const onHeaderPointerUp = useCallback(
		(e: React.PointerEvent) => {
			if (dragRef.current.shiftHeld && onSnapToGrid) {
				const el = containerRef.current;
				if (el) {
					const r = el.getBoundingClientRect();
					onSnapToGrid(r.left + r.width / 2, r.top + r.height / 2);
				}
			}

			dragRef.current.dragging = false;
			syncRectFromDom();
			try {
				(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
			} catch {
				// no-op
			}
			e.preventDefault();
			e.stopPropagation();
		},
		[syncRectFromDom, onSnapToGrid]
	);

	useEffect(() => {
		const onResize = () => setRect((r) => clampRect(r));
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, [clampRect]);

	// ─── Render the content viewer ───────────────────────────────────────────

	const renderContentViewer = () => {
		if (!artifact) return null;

		// MCP Apps iframe path — when a ui:// resource URI is declared
		if (contentType?.resourceUri) {
			if (mcpAppLoading) {
				return (
					<div className="flex items-center justify-center h-full text-sm text-gray-400">
						Loading viewer…
					</div>
				);
			}
			if (mcpServerDown || mcpAppError) {
				const Icon = contentType.icon;
				const ctx = safeParseArtifactContext(artifact.context);
				const artifactTitle = (ctx.title as string | undefined) || (ctx.name as string | undefined);
				return (
					<div className="flex flex-col h-full bg-white overflow-y-auto px-5 py-5">
						<div className="flex items-start gap-3 mb-4">
							<div
								className="flex items-center justify-center w-10 h-10 rounded-lg shrink-0"
								style={{ backgroundColor: contentType.color + '18' }}
							>
								<Icon className="w-5 h-5" style={{ color: contentType.color }} />
							</div>
							<div className="min-w-0">
								<h1 className="text-lg font-semibold text-gray-900 leading-tight">
									{artifactTitle || 'Untitled'}
								</h1>
								<span className="text-xs text-gray-400">{contentType.label}</span>
							</div>
						</div>
						<div className="flex flex-col items-center justify-center flex-1 gap-3 text-center">
							{mcpServerDown ? (
								<>
									<div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center">
										<span className="text-amber-500 text-base">⚠</span>
									</div>
									<p className="text-sm font-medium text-gray-700">Server unavailable</p>
									<p className="text-xs text-gray-400 max-w-[240px]">
										The <span className="font-medium">{contentType.resourceServer}</span> server is not running.
									</p>
								</>
							) : (
								<>
									<p className="text-sm font-medium text-red-500">Viewer unavailable</p>
									<p className="text-xs text-gray-400 max-w-[240px]">{mcpAppError}</p>
								</>
							)}
							<button
								onClick={() => setMcpFetchKey((k) => k + 1)}
								className="mt-1 px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors"
							>
								Retry
							</button>
						</div>
					</div>
				);
			}
			if (mcpAppHtml) {
				return (
					<>
						<McpAppHost
							ref={mcpAppRef}
							artifact={artifact}
							html={mcpAppHtml}
							resourceServer={contentType?.resourceServer ?? undefined}
							onOpenCollection={onOpenCollection}
							onOpenArtifact={openFromHere}
							onPickerRequest={handlePickerRequest}
						/>
						<BindingPicker
							open={bindingPickerOpen}
							onClose={() => { setBindingPickerOpen(false); setBindingPickerParams(null); }}
							onSelect={handlePickerSelect}
							label={bindingPickerParams?.label}
							contentTypes={bindingPickerParams?.content_types}
							action={bindingPickerParams?.action}
						/>
					</>
				);
			}
		}

		if (contentType?.content_type === COLLECTION_CONTENT_TYPE || contentType?.content_type === WORKSPACE_CONTENT_TYPE) {
			return (
				<CollectionArtifactViewer
					artifact={artifact}
					mode={contentType?.defaultMode || 'grid'}
					onOpenArtifact={openFromHere}
				/>
			);
		}

		if (contentType?.isContainer) {
			return (
				<ContainerCardViewer
					artifact={artifact}
					onOpenCollection={onOpenCollection}
					onAssignToCollection={handleAssignToCollection}
				/>
			);
		}

		if (contentType?.viewer) {
			return (
				<Suspense fallback={<div className="flex items-center justify-center h-full text-sm text-gray-400">Loading...</div>}>
					<LazyViewer
						artifact={artifact}
						version={versionRef.current}
						mode={contentType?.defaultMode || 'floating'}
						state={isArchived ? 'view' : viewState}
						onOpenCollection={onOpenCollection}
						onOpenArtifact={openFromHere}
					/>
				</Suspense>
			);
		}

		// Fallback: render raw content
		return (
			<div className="p-4 h-full overflow-auto">
				<div className="text-sm font-mono whitespace-pre-wrap">
					{artifact?.content || '(empty)'}
				</div>
			</div>
		);
	};

	return (
		<div
			ref={containerRef}
			// The workspace's selection bar stands aside while a window is where the person works
			// (`Browser`).
			data-floating-window=""
			className={`fixed bg-white border border-gray-200 rounded-lg shadow-2xl overflow-hidden flex flex-col resize will-change-transform ${
				dragRef.current.shiftHeld && dragRef.current.dragging ? 'ring-2 ring-blue-500' : ''
			}`}
			style={{
				left: 0,
				top: 0,
				transform: `translate(${rect.x}px, ${rect.y}px)`,
				width: rect.w,
				height: rect.h,
				zIndex,
			}}
			onMouseDown={handleWindowMouseDown}
		>
			{/* Header: [Title] ... [Collections] [Context] [Edit?] [Close] */}
			<div
				// The title keeps a readable width: where the buttons leave it less, they wrap below it.
				className="flex flex-wrap items-center justify-between gap-y-1 px-3 py-2 border-b bg-white select-none cursor-move"
				onPointerDown={onHeaderPointerDown}
				onPointerMove={onHeaderPointerMove}
				onPointerUp={onHeaderPointerUp}
				onPointerCancel={onHeaderPointerUp}
				title={dragRef.current.shiftHeld ? 'Release to snap to grid' : localTitle}
			>
				<div className="flex-1 min-w-[12rem] pr-2 flex items-center gap-1" data-testid="window-title">
					<span className="text-gray-400 flex-shrink-0" aria-hidden="true">
						<Pencil className="w-3.5 h-3.5" />
					</span>
					{isArtifactWritable ? (
						<textarea
							ref={titleFieldRef}
							rows={1}
							value={localTitle}
							onChange={(e) => setLocalTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
							onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
							onPointerDown={(e) => e.stopPropagation()}
							className="w-full resize-none [field-sizing:content] break-words text-sm font-medium text-gray-800 bg-gray-50/70 border-0 border-b border-gray-200 focus:border-gray-400 focus:outline-none transition-colors hover:border-gray-300 rounded-sm px-1 py-0.5"
							placeholder="Untitled"
							aria-label="Artifact title"
						/>
					) : (
						<div className="text-sm font-medium text-gray-800 break-words">{localTitle}</div>
					)}
					<span role="status" aria-live="polite" data-testid="title-save-status"
						className={`text-xs flex-shrink-0 ${titleSaveFailed && !isTitleSaving ? 'text-red-600' : 'text-gray-500'}`}>
						{titleSaveText}
					</span>
					{dragRef.current.shiftHeld && dragRef.current.dragging && (
						<span className="ml-2 text-xs text-blue-600 flex-shrink-0">(shift to snap)</span>
					)}
				</div>
				<div className="flex items-center gap-1">
					{/* Collections */}
					<IconButton
						size="sm"
						variant="ghost"
						active={activePanel === 'collections'}
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							togglePanel('collections');
						}}
						title={ASSIGN_TO_COLLECTIONS}
						label={ASSIGN_TO_COLLECTIONS}
					>
						<FolderOpen />
					</IconButton>

					{/* Share this artifact (FR-030), where Mantle allows the caller to share it. */}
					{share && artifact?.id && allows(artifact, 'share') && (
						<IconButton
							size="sm"
							variant="ghost"
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								share.openShare(String(artifact.id));
							}}
							title="Share"
							label="Share"
						>
							<Share2 />
						</IconButton>
					)}

					{/* Copy ID: this artifact's own id, as every artifact's menu offers it. */}
					{artifact && (
					<IconButton
						size="sm"
						variant="ghost"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							void copyId(String(artifact.id));
						}}
						title="Copy ID"
						label="Copy ID"
					>
						<Copy />
					</IconButton>
					)}

					{/* History — who reached this card, and how */}
					<IconButton
						size="sm"
						variant="ghost"
						active={activePanel === 'history'}
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							togglePanel('history');
						}}
						title="History"
						label="History"
					>
						<History />
					</IconButton>

					{/* Children — only if artifact has children */}
					{artifact?.has_children && (
						<IconButton
							size="sm"
							variant="ghost"
							active={activePanel === 'children'}
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								togglePanel('children');
							}}
							title="Children"
							label="Children"
						>
							<Layers />
						</IconButton>
					)}

					{/* Context */}
					<IconButton
						size="sm"
						variant="ghost"
						active={activePanel === 'context'}
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							togglePanel('context');
						}}
						title="Context"
						label="Context"
					>
						<Info />
					</IconButton>

					{/* Edit — only if content type supports it */}
					{supportsEdit && (
						<IconButton
							size="sm"
							variant="ghost"
							active={viewState === 'edit' && activePanel === 'content'}
							onPointerDown={(e) => e.stopPropagation()}
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								toggleEdit();
							}}
							title="Edit"
							label="Edit"
						>
							<Pencil />
						</IconButton>
					)}

					{/* Close */}
					<IconButton
						size="sm"
						variant="ghost"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							onClose();
						}}
						title={closeName}
						label={closeName}
					>
						<X />
					</IconButton>
				</div>
			</div>

			{isArchived && artifact && (
				<div
					className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs border-b bg-rose-50 text-rose-700"
					data-testid="archived-notice"
				>
					<span>Archived — read-only. Restore it to edit.</span>
					<button
						type="button"
						className="px-2 py-0.5 rounded border border-rose-200 bg-white hover:bg-rose-100"
						onPointerDown={(e) => e.stopPropagation()}
						onClick={() => { void updateArtifact({ id: String(artifact.id), state: 'live' }); }}
					>
						Restore
					</button>
				</div>
			)}

			{artifact && !isArchived && <ForkNotice artifact={artifact} />}

			{/* Body */}
			<div className="flex-1 overflow-hidden">
				{activePanel === 'context' && artifact ? (
					<ContextPanel artifact={artifact} version={versionRef.current} />
				) : activePanel === 'collections' && artifact ? (
					<CollectionsPanel artifact={artifact} />
				) : activePanel === 'history' && artifact ? (
					<HistoryPanel artifact={artifact} />
				) : activePanel === 'children' && artifact ? (
					<ChildrenPanel artifactId={String(artifact.id)} onOpenArtifact={openFromHere} />
				) : (
					renderContentViewer()
				)}
			</div>
		</div>
	);
}
