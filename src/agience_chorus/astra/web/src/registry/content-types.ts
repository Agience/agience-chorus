/**
 * content-types.ts — Unified content type registry
 *
 * All definition data flows from the `types/` directory tree (presentation.json files)
 * via the `virtual:content-types` Vite plugin. Only wiring — icon resolution and
 * viewer lazy imports — lives here.
 *
 * To add or change a type: edit its `types/<top>/<sub>/presentation.json`.
 * No code change needed; the dev server hot-reloads automatically.
 */
import type { IconType } from 'react-icons';
import type { ComponentType } from 'react';
import type { ArtifactVersion } from '@/context/workspace/WorkspaceContext';
import { contentTypeDefinitions, CONTENT_TYPE_FALLBACK } from 'virtual:content-types';
import type {
  ConnectSpec,
  ResolvedContentType,
  ResolvedFrontendImplementation,
  RecordConfig,
  RecordFieldConfig,
  ContextFieldConfig,
} from 'virtual:content-types';
import type { Artifact } from '@/context/workspace/workspace.types';
import { resolveIcon } from './icon-map';
import { resolveViewer } from './viewer-map';
import { deriveTypeLabel } from './type-label';
import { keyedIn, keyedNotIn, sortedBy } from '@/display-state/lists';
import { VIEWER_KEY as IMAGE_VIEWER } from '@/content-types/image/_wildcard';
import { VIEWER_KEY as AUDIO_VIEWER } from '@/content-types/audio/_wildcard';
import { VIEWER_KEY as VIDEO_VIEWER } from '@/content-types/video/_wildcard';
import { VIEWER_KEY as PDF_VIEWER } from '@/content-types/application/pdf';

/**
 * View Modes & States
 *
 * Content types declare which modes and states they support.
 * Common modes: 'floating', 'preview', 'inline', 'tree', 'grid', 'list'
 */
export type ViewMode = string;
export type ViewState = string;

// Re-export the generic-record viewer schema types so viewers import from the registry.
export type { RecordConfig, RecordFieldConfig, ContextFieldConfig };

/**
 * A single action an artifact context menu or hover bar can offer.
 * Content types declare their actions in `presentation.json`; this
 * interface is the hydrated runtime form.
 */
export interface ContentTypeAction {
  /** Stable identifier used by action handlers (e.g. "open", "delete", "archive"). */
  id: string;

  /** Display label shown in the context menu item. */
  label: string;

  /** Icon name string (resolved via icon-map at runtime). Omit for no icon. */
  icon?: string;

  /**
   * Artifact states in which this action is available.
   * Omit (or empty array) to show in all states.
   */
  states?: string[];

  /**
   * If true, show this action as a hover quick-action button on the artifact tile
   * (in addition to the context menu).
   */
  showInHover?: boolean;

  /** Marks the action as destructive — styled in red. */
  destructive?: boolean;
}

export interface ContentTypeFrontendImplementation {
  id: string;
  planes: string[];
  delivery: string;
  trust: string;
  priority: number;
  viewerKey?: string;
  providerKey?: string;
  bridge?: string;
  entry?: Record<string, unknown>;
  capabilities: string[];
  requiresEntitlements: string[];
  hostConstraints: string[];
}

/**
 * Content Type Definition — the hydrated runtime form used by all components.
 * icon and viewer are fully resolved (no more string refs at runtime).
 */
export interface ContentTypeDefinition {
  /** Stable identifier — from presentation.json `id` or derived from MIME. */
  id: string;

  /** Content type for this definition (exact or wildcard like "text/*"). */
  content_type: string;

  /** Display name. */
  label: string;

  /** Resolved React-icons component. */
  icon: IconType;

  /** Color for the horizontal bar and icon (hex). */
  color: string;

  /** Tailwind badge CSS classes. Empty string = no badge shown. */
  badgeClassName: string;

  /** Extra tile CSS classes (e.g. ring for orders). */
  tileClassName: string;

  /** Supported view modes. */
  modes: ViewMode[];

  /** Supported view states. */
  states: ViewState[];

  /** Default mode when an artifact is opened. */
  defaultMode: ViewMode;

  /** Default state when an artifact is opened. */
  defaultState: ViewState;

  /** Default depth for tree mode (containers only). */
  defaultDepth?: number;

  /** Maximum depth for tree mode (containers only). */
  maxDepth?: number;

  /**
   * Semantic container variant used by generic viewers to select a sub-component,
   * e.g. "resources" | "tools" | "prompts".
   */
  containerVariant?: string;

  /** Whether this is a container that can show children. */
  isContainer: boolean;

  /** Present when the type takes drops: what its drop zone says. Crystal decides what it keeps.
   *  `native` is the platform target its drop op dispatches to, when it names one (`members.add`
   *  for a collection), so the web app can take that path itself in the person's own session. */
  drop?: { label: string; native?: string };

  /**
   * The type's `ui.record` layout of named fields, passed through as served to the view its
   * `resourceUri` names.
   */
  record?: RecordConfig;

  /** The key of the viewer the type declares (`viewer` in its presentation), when it names one. */
  viewerKey?: string;

  /** Lazy viewer/editor component. */
  viewer?: () => Promise<{
    default: ComponentType<{
      artifact: Artifact;
      mode?: ViewMode;
      state?: ViewState;
      onOpenCollection?: (collectionId: string) => void;
      onOpenArtifact?: (artifact: Artifact) => void;
      /** The version the window's copy was read at; a viewer that saves saves from it. */
      version?: ArtifactVersion;
    }>;
  }>;

  /** Action to take when artifact is opened (e.g. "palette"). Undefined = default window. */
  openAction?: string;

  /** The type's first action: what leads an artifact's action bar, and the op (`api/primaryOps`) that runs it. */
  primary?: { label: string; op: string };

  /** `ui://` resource URI for MCP Apps iframe viewer. When set, McpAppHost is used instead of compiled-in viewer. */
  resourceUri?: string;

  /** Server ID that owns the `ui://` resource. */
  resourceServer?: string;

  /** Whether users may create new artifacts of this type. */
  creatable: boolean;

  /** Whether the type is one a person makes most (`ui.everyday`): the create list offers it first. */
  everyday?: boolean;

  /** What of this type a person may connect (`ui.connect`): its kinds, each with the provider
   *  whose consent it needs and the scopes it reads. */
  connect?: ConnectSpec;

  /** Who the type's artifacts are for (`audience`): `platform` when the platform holds them, not a person. */
  audience?: string;

  /** The type's context fields, by key. */
  contextSchema?: Record<string, ContextFieldConfig>;

  /** Per edge, the type of artifact a create of this type needs its collection linked to
   *  (`ui.setup`, e.g. `{numbered_by: <Number provider>}`): what `createSettingUp` offers to make. */
  setup?: Record<string, string>;

  /** File extensions associated with this type. */
  extensions: string[];

  /** For a wildcard: patterns (`*` any run) of the types in its category it does not cover. */
  notFor: string[];

  /** Optional frontend implementation manifest entries for future plane-aware resolution. */
  implementations: ContentTypeFrontendImplementation[];

  /**
   * Context-menu and hover-button actions for artifacts of this type.
   * When empty/absent, the host falls back to state-based defaults.
   */
  actions?: ContentTypeAction[];
}

function hydrateImplementation(
  raw: ResolvedFrontendImplementation,
): ContentTypeFrontendImplementation {
  return {
    id: raw.id,
    planes: raw.planes,
    delivery: raw.delivery,
    trust: raw.trust,
    priority: raw.priority,
    ...(raw.viewer_key ? { viewerKey: raw.viewer_key } : {}),
    ...(raw.provider_key ? { providerKey: raw.provider_key } : {}),
    ...(raw.bridge ? { bridge: raw.bridge } : {}),
    ...(raw.entry ? { entry: raw.entry } : {}),
    capabilities: raw.capabilities,
    requiresEntitlements: raw.requires_entitlements,
    hostConstraints: raw.host_constraints,
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// Hydration — convert raw virtual-module data into runtime ContentTypeDefinition
// ──────────────────────────────────────────────────────────────────────────────

function hydrateDefinition(raw: ResolvedContentType): ContentTypeDefinition {
  const viewerFactory = resolveViewer(raw.viewer);
  return {
    id: raw.id,
    content_type: raw.content_type,
    label: raw.label,
    icon: resolveIcon(raw.icon),
    color: raw.color,
    badgeClassName: raw.badge_class,
    tileClassName: raw.tile_class,
    modes: raw.modes,
    states: raw.states,
    defaultMode: raw.default_mode,
    defaultState: raw.default_state,
    ...(raw.default_depth != null ? { defaultDepth: raw.default_depth } : {}),
    ...(raw.max_depth != null ? { maxDepth: raw.max_depth } : {}),
    ...(raw.container_variant ? { containerVariant: raw.container_variant } : {}),
    isContainer: raw.is_container,
    ...(raw.drop ? { drop: raw.drop } : {}),
    ...(raw.record ? { record: raw.record } : {}),
    ...(raw.context_schema ? { contextSchema: raw.context_schema } : {}),
    ...(raw.setup ? { setup: raw.setup } : {}),
    ...(raw.open_action ? { openAction: raw.open_action } : {}),
    ...(raw.primary ? { primary: raw.primary } : {}),
    ...(raw.resource_uri ? { resourceUri: raw.resource_uri } : {}),
    ...(raw.resource_server ? { resourceServer: raw.resource_server } : {}),
    viewer: viewerFactory ?? undefined,
    ...(raw.viewer ? { viewerKey: raw.viewer } : {}),
    creatable: raw.creatable,
    ...(raw.everyday ? { everyday: true } : {}),
    ...(raw.connect ? { connect: raw.connect } : {}),
    ...(raw.audience ? { audience: raw.audience } : {}),
    extensions: raw.extensions,
    notFor: raw.not_for ?? [],
    implementations: raw.implementations.map(hydrateImplementation),
    // `actions` isn't part of the typed ResolvedContentType shape yet; read it
    // defensively in case a presentation.json already carries it.
    ...((raw as unknown as { actions?: ContentTypeAction[] }).actions?.length
      ? { actions: (raw as unknown as { actions?: ContentTypeAction[] }).actions }
      : {}),
  };
}

/**
 * Live content-type registry. The build-time `virtual:content-types` module seeds
 * it with the core primitives (`package/types`) as a synchronous bootstrap; at
 * runtime `setRuntimeContentTypes()` replaces it with the platform's fully-merged
 * feed (core + every server's types). The array reference is stable (mutated in
 * place) so existing synchronous consumers keep working.
 */
export const CONTENT_TYPES: ContentTypeDefinition[] = contentTypeDefinitions.map(hydrateDefinition);

/** Ultimate fallback used when no type matches an artifact's MIME. */
const FALLBACK_TYPE: ContentTypeDefinition = hydrateDefinition(CONTENT_TYPE_FALLBACK);

// ──────────────────────────────────────────────────────────────────────────────
// Runtime hydration (platform GET /types/all → registry)
// ──────────────────────────────────────────────────────────────────────────────

/** A type's `ui.setup`, `{edge: content type}`, keeping only string entries; null when none. */
function setupOf(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [edge, ct] of Object.entries(value as Record<string, unknown>)) {
    if (typeof ct === 'string' && ct) out[edge] = ct;
  }
  return Object.keys(out).length ? out : null;
}

/** Derive a stable id from a MIME — must match the build plugin's contentTypeToId. */
function deriveTypeId(mime: string): string {
  if (mime === '*/*') return 'artifact';
  if (mime.endsWith('/*')) return mime.slice(0, -2);
  const m = mime.match(/^application\/vnd\.agience\.([\w-]+?)(?:\+\w+)?$/);
  if (m) return m[1];
  return mime.replace('/', '-').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
}

/**
 * Map a platform-served type entry (`{content_type, definition}` with the nested
 * `ui` block) to the flat `ResolvedContentType` the registry hydrates. The viewer
 * pointer (`ui.resource_uri`/`ui.resource_server`) is read verbatim — declared by
 * the owning server, never inferred here.
 */

/** A type's drop: its label, and the native target its op dispatches to, if any. */
function dropOf(def: Record<string, unknown>): { label: string; native?: string } {
  const drop = def.drop as Record<string, unknown>;
  const label = typeof drop.label === 'string' ? drop.label : '';
  const op = typeof drop.op === 'string' ? drop.op : '';
  const ops = (def.operations ?? {}) as Record<string, { dispatch?: { kind?: unknown; target?: unknown } }>;
  const dispatch = op ? ops[op]?.dispatch : undefined;
  const native = dispatch?.kind === 'native' && typeof dispatch.target === 'string' ? dispatch.target : undefined;
  return native ? { label, native } : { label };
}

function serverEntryToResolved(entry: {
  content_type: string;
  definition: Record<string, unknown>;
}): ResolvedContentType {
  const ct = entry.content_type;
  const def = (entry.definition ?? {}) as Record<string, unknown>;
  const ui = (def.ui ?? {}) as Record<string, unknown>;
  const typeBlock = (def.type ?? {}) as Record<string, unknown>;
  const isWildcard = ct.endsWith('/*');
  const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
  const arr = (v: unknown): string[] | undefined => (Array.isArray(v) ? (v as string[]) : undefined);
  return {
    id: str(ui.id) ?? deriveTypeId(ct),
    content_type: ct,
    is_wildcard: isWildcard,
    wildcard_prefix: isWildcard ? ct.slice(0, -2) : null,
    extensions: arr(typeBlock.extensions) ?? [],
    not_for: arr(def.not_for) ?? [],
    description: str(typeBlock.description) ?? str(ui.description) ?? '',
    label: str(ui.label) ?? deriveTypeLabel(ct),
    icon: str(ui.icon) ?? 'file',
    color: str(ui.color) ?? '#9ca3af',
    badge_class: str(ui.badge_class) ?? '',
    tile_class: str(ui.tile_class) ?? '',
    modes: arr(ui.modes) ?? ['floating'],
    states: arr(ui.states) ?? ['view'],
    default_mode: str(ui.default_mode) ?? 'floating',
    default_state: str(ui.default_state) ?? 'view',
    is_container: Boolean(ui.is_container),
    creatable: Boolean(ui.creatable),
    everyday: Boolean(ui.everyday),
    connect: ui.connect && typeof ui.connect === 'object' ? (ui.connect as ConnectSpec) : null,
    ...(str(def.audience) ? { audience: str(def.audience) } : {}),
    open_action: str(ui.open_action) ?? null,
    primary: ui.primary && typeof ui.primary === 'object' && str((ui.primary as Record<string, unknown>).label)
      && str((ui.primary as Record<string, unknown>).op)
      ? { label: str((ui.primary as Record<string, unknown>).label)!, op: str((ui.primary as Record<string, unknown>).op)! } : null,
    resource_uri: str(ui.resource_uri) ?? null,
    resource_server: str(ui.resource_server) ?? null,
    container_variant: str(ui.container_variant) ?? null,
    drop: def.drop && typeof def.drop === 'object' ? dropOf(def) : null,
    record: (ui.record as RecordConfig | null | undefined) ?? null,
    context_schema: (def.context_schema as Record<string, ContextFieldConfig> | undefined) ?? {},
    viewer: str(ui.viewer) ?? null,
    provider: str(ui.provider) ?? null,
    setup: setupOf(ui.setup),
    default_depth: typeof ui.default_depth === 'number' ? (ui.default_depth as number) : null,
    max_depth: typeof ui.max_depth === 'number' ? (ui.max_depth as number) : null,
    frontend_version: null,
    implementations: [],
  };
}

/**
 * Replace the registry with the platform's runtime feed (called once, before the
 * artifact UI renders — see ContentTypesProvider). The feed is authoritative: it
 * already merges core + server types, so it supersedes the build-time bootstrap.
 */
export function setRuntimeContentTypes(
  entries: Array<{ content_type: string; definition: Record<string, unknown> }>,
): void {
  const resolved = entries.map(serverEntryToResolved).map(hydrateDefinition);
  CONTENT_TYPES.splice(0, CONTENT_TYPES.length, ...resolved);
}

// ──────────────────────────────────────────────────────────────────────────────
// MIME resolution
// ──────────────────────────────────────────────────────────────────────────────

/** Whether `mime` is one of the types the wildcard names in its `not_for` patterns. */
function notCovered(wildcard: ContentTypeDefinition, mime: string): boolean {
  return wildcard.notFor.some((pattern) => {
    const parts = pattern.toLowerCase().split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`^${parts.join('.*')}$`).test(mime);
  });
}

// The root type, `*/*` (Artifact): what every type inherits from, and what an unknown type is.
function rootType(): ContentTypeDefinition {
  return CONTENT_TYPES.find((t) => t.content_type === '*/*') ?? FALLBACK_TYPE;
}

/** The context fields every artifact has, as the root type declares them, in declared order. */
export function rootContextFields(): Array<ContextFieldConfig & { key: string }> {
  return Object.entries(rootType().contextSchema ?? {}).map(([key, field]) => ({ ...field, key }));
}

/**
 * Resolve the best ContentTypeDefinition for a given MIME string.
 *
 * Priority:
 *   1. Exact match (e.g. "text/markdown")
 *   2. Category wildcard (e.g. "text/*" for any "text/..."), unless the wildcard's `not_for`
 *      names the type (`application/*`, File, leaves out Agience and `+json` data types)
 *   3. The root type, `*` + `/*` (Artifact)
 *
 * File is not a default: an artifact whose type nothing declares is an artifact.
 */
function findForContentType(contentType: string): ContentTypeDefinition {
  const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!normalized) return rootType();

  // 1. Exact match
  const exact = CONTENT_TYPES.find((t) => t.content_type === normalized);
  if (exact) return exact;

  // 2. Category wildcard
  const category = normalized.split('/')[0];
  const wildcard = CONTENT_TYPES.find((t) => t.content_type === `${category}/*`);
  if (wildcard && !notCovered(wildcard, normalized)) return wildcard;

  // 3. The root
  return rootType();
}

// ──────────────────────────────────────────────────────────────────────────────
// Public API — the stable surface every consumer relies on
// ──────────────────────────────────────────────────────────────────────────────

/** Returns the ContentTypeDefinition for a given artifact using canonical top-level content_type. */
export function getContentType(artifact: Artifact): ContentTypeDefinition {
  if (artifact.content_type) return findForContentType(artifact.content_type);
  return rootType();
}

/** Returns the ContentTypeDefinition whose id or MIME matches the given value. */
export function getContentTypeById(id: string): ContentTypeDefinition | undefined {
  return CONTENT_TYPES.find((t) => t.id === id || t.content_type === id);
}

/** How a type's content is embedded when it is media: decided by the viewer the type declares. */
export type MediaKind = 'image' | 'audio' | 'video' | 'pdf';

const MEDIA_VIEWERS: Record<string, MediaKind> = {
  [IMAGE_VIEWER]: 'image',
  [AUDIO_VIEWER]: 'audio',
  [VIDEO_VIEWER]: 'video',
  [PDF_VIEWER]: 'pdf',
};

/** The media kind of a MIME type, from the type the registry resolves it to; undefined when that
 * type is not media. */
export function mediaKindOf(contentType: string | undefined): MediaKind | undefined {
  if (!contentType) return undefined;
  const key = findForContentType(contentType).viewerKey;
  return key ? MEDIA_VIEWERS[key] : undefined;
}

/** The types a person can search for, by name: every named type but the any-type wildcard and
 *  those the platform holds rather than a person (`audience: platform`). */
export function getSearchableTypes(): ContentTypeDefinition[] {
  const named = keyedNotIn(CONTENT_TYPES, (t) => t.content_type, ['*/*']);
  return sortedBy(keyedNotIn(named, (t) => t.audience ?? '', ['platform']), (t) => t.label);
}

/** All types that users can create (creatable === true). */
export function getCreatableTypes(): ContentTypeDefinition[] {
  return CONTENT_TYPES.filter((t) => t.creatable);
}

/** The types a person may connect (`ui.connect`), such as a source of their mail or calendar. */
export function getConnectableTypes(): ContentTypeDefinition[] {
  return keyedIn(CONTENT_TYPES, (t) => Boolean(t.connect), ["true"]);
}
