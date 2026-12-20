/**
 * content-types-plugin.ts
 *
 * Vite plugin that reads the repo-root `types/` directory tree at dev/build time,
 * merges `type.json` + `presentation.json` with inheritance, and exposes the
 * resolved definitions as the virtual module `virtual:content-types`.
 *
 * Hot reload: any change inside `typesRoot` triggers an HMR full-reload so the
 * registry stays in sync without a server restart.
 *
 * Extending: drop a new `types/<top>/<sub>/type.json` + `presentation.json` into
 * the repo (or via `AGIENCE_TYPES_PATHS`) and restart / save — no code changes needed.
 */

import type { Plugin } from 'vite';
import { readdirSync, readFileSync, existsSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { deriveTypeLabel } from '../src/registry/type-label';

// ──────────────────────────────────────────────────────────────
// Public types (re-exported via the virtual module + d.ts)
// ──────────────────────────────────────────────────────────────

export interface RawTypeJson {
  content_type?: string;
  version?: number;
  extensions?: string[];
  inherits?: string[];
  description?: string;
  not_for?: string[];
  context_schema?: Record<string, Record<string, unknown>>;
  /** Who the type's artifacts are for: `person` or `platform`. */
  audience?: string;
}

/**
 * A single field in a type's `ui.record` layout.
 * `path` is a dot-path into the artifact's parsed `context`.
 */
export interface RecordFieldConfig {
  path: string;
  label?: string;
  editable?: boolean;
  editor?: 'text' | 'number' | 'url' | 'textarea' | 'boolean' | 'select';
  /** The choices a select editor offers. */
  options?: string[];
}

/**
 * A type's `ui.record` layout of named fields. The record view artifact that the type's
 * `ui.resource_uri` names reads it, passed through by the view host, and renders view, edit and
 * save from it with no per-type code.
 */
export interface RecordConfig {
  titlePath?: string;
  subtitlePath?: string;
  fields?: RecordFieldConfig[];
  collections?: RecordFieldConfig[];
  objects?: RecordFieldConfig[];
}

/** One kind of a type a person may connect: its label, the provider whose consent it needs, and the
 *  scopes it reads. */
export interface ConnectKind {
  kind: string;
  label: string;
  provider: string;
  scopes: string[];
}

/** A provider whose consent a connect needs, by the name a person knows it by. */
export interface ConnectProvider {
  label: string;
}

/** A type's `ui.connect`: the kinds a person may connect and the providers they need. */
export interface ConnectSpec {
  kinds: ConnectKind[];
  providers: Record<string, ConnectProvider>;
}

export interface RawPresentationJson {
  /** Optional stable identifier override. Derived from MIME if omitted. */
  id?: string;
  label?: string;
  icon?: string;
  color?: string;
  badge_class?: string;
  tile_class?: string;
  modes?: string[];
  states?: string[];
  default_mode?: string;
  default_state?: string;
  is_container?: boolean;
  creatable?: boolean;
  everyday?: boolean;
  /** What of the type a person may connect: its kinds and the providers whose consent they need. */
  connect?: ConnectSpec;
  open_action?: string | null;
  /** The type's first action: what leads an artifact's action bar, and the op that runs it. */
  primary?: { label: string; op: string } | null;
  /** `ui://` resource URI for MCP Apps iframe viewer. */
  resource_uri?: string | null;
  /** Server ID that owns this resource (for MCP client routing). */
  resource_server?: string | null;
  viewer?: string | null;
  provider?: string | null;
  default_depth?: number | null;
  max_depth?: number | null;
  /**
   * Semantic variant used by generic container viewers to select the right
   * sub-component (e.g. "resources" | "tools" | "prompts").
   */
  container_variant?: string | null;
  /** Generic-record viewer schema (view/edit/save). See {@link RecordConfig}. */
  record?: RecordConfig | null;
}

export interface RawFrontendImplementation {
  id?: string;
  planes?: string[];
  delivery?: string;
  trust?: string;
  priority?: number;
  viewer_key?: string | null;
  provider_key?: string | null;
  bridge?: string | null;
  entry?: Record<string, unknown> | null;
  capabilities?: string[];
  requires_entitlements?: string[];
  host_constraints?: string[];
}

export interface RawFrontendJson {
  version?: number;
  implementations?: RawFrontendImplementation[];
}

export interface ResolvedFrontendImplementation {
  id: string;
  planes: string[];
  delivery: string;
  trust: string;
  priority: number;
  viewer_key: string | null;
  provider_key: string | null;
  bridge: string | null;
  entry: Record<string, unknown> | null;
  capabilities: string[];
  requires_entitlements: string[];
  host_constraints: string[];
}

export interface ResolvedContentType {
  /** Stable identifier — overridden via presentation.json `id`, otherwise derived from content type. */
  id: string;
  content_type: string;
  is_wildcard: boolean;
  /** e.g. "image" for "image/*" — used for fast category matching */
  wildcard_prefix: string | null;
  extensions: string[];
  /** For a wildcard: patterns (`*` any run) of the types in its category it does not cover. */
  not_for: string[];
  description: string;
  // Presentation
  label: string;
  icon: string;
  color: string;
  badge_class: string;
  tile_class: string;
  modes: string[];
  states: string[];
  default_mode: string;
  default_state: string;
  is_container: boolean;
  creatable: boolean;
  /** Whether the type is one a person makes most (`ui.everyday`). */
  everyday?: boolean;
  /** What of the type a person may connect (`ui.connect`). */
  connect?: ConnectSpec;
  /** Who the type's artifacts are for (`audience`): `platform` when the platform holds them. */
  audience?: string;
  /** Action to take when artifact is opened (e.g. "palette"). Null = default window. */
  open_action: string | null;
  /** The type's first action: what leads an artifact's action bar, and the op that runs it. */
  primary: { label: string; op: string } | null;
  /** `ui://` resource URI for MCP Apps iframe viewer. Null = use compiled-in viewer. */
  resource_uri: string | null;
  /** Server ID that owns the `ui://` resource. */
  resource_server: string | null;
  /** String key into the frontend VIEWER_MAP */
  viewer: string | null;
  /** String key into the frontend PROVIDER_MAP */
  provider: string | null;
  default_depth: number | null;
  max_depth: number | null;
  /** Semantic container variant for registry-driven sub-component selection (e.g. "resources"). */
  container_variant: string | null;
  /** Generic-record viewer schema (view/edit/save). Null when the type doesn't use it. */
  record: RecordConfig | null;
  /** The type's context fields, by key, as its `context_schema` declares them. */
  context_schema: Record<string, Record<string, unknown>>;
  frontend_version: number | null;
  implementations: ResolvedFrontendImplementation[];
}

type ScannedContentType = RawTypeJson & RawPresentationJson & {
  frontend_version?: number;
  implementations?: RawFrontendImplementation[];
};

// ──────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────

const VIRTUAL_ID = 'virtual:content-types';
const RESOLVED_ID = '\0virtual:content-types';

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (!existsSync(filePath)) return null;
    // Strip a leading UTF-8 BOM before parsing — parity with MANTLE's
    // `_read_json_file` (`encoding="utf-8-sig"`). Without this a BOM-prefixed
    // type.json (a common Windows-editor artifact) parses fine server-side but
    // is silently dropped here, leaving the type with behavior but no viewer.
    const text = readFileSync(filePath, 'utf-8');
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as T;
  } catch {
    return null;
  }
}

/**
 * Walk the `types/` directory one level at a time:
 *   types/<top>/<sub>/  →  MIME `<top>/<sub>` (or from type.json)
 *   types/<top>/_wildcard/ → MIME `<top>/*`
 *
 * Returns a Map: contentType → merged (type.json + presentation.json) raw object.
 */
function scanTypesRoot(
  typesRoot: string,
): Map<string, ScannedContentType> {
  const map = new Map<string, ScannedContentType>();

  let topEntries: string[];
  try {
    topEntries = readdirSync(typesRoot);
  } catch {
    return map;
  }

  for (const top of topEntries) {
    const topDir = join(typesRoot, top);
    if (!statSync(topDir).isDirectory()) continue;
    if (top.startsWith('.') || top === 'README.md') continue;

    let subEntries: string[];
    try {
      subEntries = readdirSync(topDir);
    } catch {
      continue;
    }

    for (const sub of subEntries) {
      const subDir = join(topDir, sub);
      if (!statSync(subDir).isDirectory()) continue;
      if (sub.startsWith('.')) continue;

      const typeJson = safeReadJson<RawTypeJson & { ui?: RawPresentationJson }>(join(subDir, 'type.json'));
      const frontendJson = safeReadJson<RawFrontendJson>(join(subDir, 'frontend.json'));

      // This plugin scans core primitives (package/types) only — a synchronous
      // build-time bootstrap. Server-owned types (and their viewers) are not
      // scanned here; they arrive at runtime from the platform's /types feed.
      // A type's viewer pointer (ui.resource_uri/resource_server), when present,
      // is declared in its own type.json `ui` block — nothing is inferred here.
      if (!typeJson && !frontendJson) continue;

      // UI metadata lives inside type.json["ui"]
      const uiJson = typeJson?.ui;

      // Derive content type from type.json.content_type or from the folder path
      // `_wildcard` is `*` at either level: `_wildcard/_wildcard` is the root `*/*`.
      const folderContentType = `${top === '_wildcard' ? '*' : top}/${sub === '_wildcard' ? '*' : sub}`;
      const contentType = (typeJson?.content_type ?? folderContentType).trim();

      // Strip the embedded "ui" key so it doesn't pollute the top-level spread
      if (typeJson?.ui) delete typeJson.ui;

      map.set(contentType, {
        ...(typeJson ?? {}),
        ...(uiJson ?? {}),
        ...(frontendJson
          ? {
              frontend_version: frontendJson.version,
              implementations: frontendJson.implementations,
            }
          : {}),
      });
    }
  }

  return map;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Recursive merge matching MANTLE's `_deep_merge` (types_service.py): plain
 * objects recurse with the child winning per-key; everything else (scalars,
 * arrays, null) is replaced by the child. Kept byte-for-byte semantically equal
 * to the server so a nested override (e.g. one field of an inherited `ui` block)
 * merges rather than replacing the whole block — the two resolvers must agree.
 *
 * Exported for the conformance unit test.
 */
export function deepMerge(parent: unknown, child: unknown): unknown {
  if (isPlainObject(parent) && isPlainObject(child)) {
    const out: Record<string, unknown> = { ...parent };
    for (const [k, v] of Object.entries(child)) {
      out[k] = k in out ? deepMerge(out[k], v) : v;
    }
    return out;
  }
  return child;
}

/** Merge inheritance: parent fields first, then own fields override (deep). */
function resolveOne(
  contentType: string,
  raw: Map<string, ScannedContentType>,
  visited = new Set<string>(),
): Partial<ScannedContentType> {
  if (visited.has(contentType)) return {};
  visited.add(contentType);

  const own = raw.get(contentType);
  if (!own) return {};

  let merged: Record<string, unknown> = {};
  for (const parentMime of own.inherits ?? []) {
    const parentMerged = resolveOne(parentMime, raw, new Set(visited));
    merged = deepMerge(merged, parentMerged) as Record<string, unknown>;
  }

  // Own fields override parents, deep-merged (skip `inherits`; skip undefined,
  // but keep null — e.g. `viewer: null` is an intentional override).
  const ownFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(own)) {
    if (k === 'inherits') continue;
    if (v === undefined) continue;
    ownFields[k] = v;
  }
  merged = deepMerge(merged, ownFields) as Record<string, unknown>;
  return merged as Partial<ScannedContentType>;
}

/** Derive a stable slug from a MIME string. */
function contentTypeToId(mime: string): string {
  if (mime === '*/*') return 'artifact';
  if (mime.endsWith('/*')) return mime.slice(0, -2);
  const vendorMatch = mime.match(/^\/application\/vnd\.agience\.([\w-]+?)(?:\+\w+)?$/) ||
    mime.match(/^application\/vnd\.agience\.([\w-]+?)(?:\+\w+)?$/);
  if (vendorMatch) return vendorMatch[1];
  return mime.replace('/', '-').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
}

// The root type, `*/*`: an artifact. Crystal's `types/_wildcard/_wildcard` declares it and every other
// type inherits from it; this copy stands in only until the platform's catalogue is loaded.
const FALLBACK: ResolvedContentType = {
  id: 'artifact',
  content_type: '*/*',
  is_wildcard: true,
  wildcard_prefix: null,
  extensions: [],
  not_for: [],
  description: 'An artifact: content plus its context',
  label: 'Artifact',
  icon: 'package',
  color: '#9ca3af',
  badge_class: '',
  tile_class: '',
  modes: ['floating'],
  states: ['view'],
  default_mode: 'floating',
  default_state: 'view',
  is_container: false,
  creatable: false,
  open_action: null,
  primary: null,
  resource_uri: null,
  resource_server: null,
  container_variant: null,
  record: null,
  context_schema: {},
  viewer: null,
  provider: null,
  default_depth: null,
  max_depth: null,
  frontend_version: null,
  implementations: [],
};

function resolveFrontendImplementations(
  contentType: string,
  implementations: RawFrontendImplementation[] | undefined,
): ResolvedFrontendImplementation[] {
  return (implementations ?? []).map((implementation, index) => ({
    id: implementation.id ?? `${contentTypeToId(contentType)}-impl-${index + 1}`,
    planes: implementation.planes ?? [],
    delivery: implementation.delivery ?? 'bundled',
    trust: implementation.trust ?? 'first-party',
    priority: implementation.priority ?? 0,
    viewer_key: implementation.viewer_key ?? null,
    provider_key: implementation.provider_key ?? null,
    bridge: implementation.bridge ?? null,
    entry: implementation.entry ?? null,
    capabilities: implementation.capabilities ?? [],
    requires_entitlements: implementation.requires_entitlements ?? [],
    host_constraints: implementation.host_constraints ?? [],
  }));
}

export function buildDefinitions(typesRoots: string[]): ResolvedContentType[] {
  const raw = new Map<string, ScannedContentType>();

  // Core primitives only (a single root: package/types). Cross-root overrides
  // (core < server) are resolved by the platform at runtime, not here.
  for (const typesRoot of typesRoots) {
    const scanned = scanTypesRoot(typesRoot);
    for (const [contentType, definition] of scanned.entries()) {
      if (!raw.has(contentType)) {
        raw.set(contentType, definition);
      }
    }
  }

  const results: ResolvedContentType[] = [];

  for (const contentType of raw.keys()) {
    const m = resolveOne(contentType, raw);
    const isWildcard = contentType.endsWith('/*');
    const prefix = isWildcard ? contentType.slice(0, -2) : null;

    const idOverride = (m.id as string | undefined) ?? undefined;
    results.push({
      id: idOverride ?? contentTypeToId(contentType),
      content_type: contentType,
      is_wildcard: isWildcard,
      wildcard_prefix: prefix,
      extensions: (m.extensions as string[]) ?? [],
      not_for: m.not_for ?? [],
      description: (m.description as string) ?? '',
      // A type's name is its own: a parent's label would name every child the same.
      label: raw.get(contentType)?.label ?? deriveTypeLabel(contentType),
      icon: (m.icon as string) ?? 'file',
      color: (m.color as string) ?? '#9ca3af',
      badge_class: (m.badge_class as string) ?? '',
      tile_class: (m.tile_class as string) ?? '',
      modes: (m.modes as string[]) ?? ['floating'],
      states: (m.states as string[]) ?? ['view'],
      default_mode: (m.default_mode as string) ?? 'floating',
      default_state: (m.default_state as string) ?? 'view',
      is_container: Boolean(m.is_container),
      creatable: Boolean(m.creatable),
      ...(m.everyday ? { everyday: true } : {}),
      ...(m.connect && typeof m.connect === 'object' ? { connect: m.connect } : {}),
      ...(typeof m.audience === 'string' ? { audience: m.audience } : {}),
      open_action: (m.open_action as string | null | undefined) ?? null,
      primary: primaryOf(m.primary),
      resource_uri: (m.resource_uri as string | null | undefined) ?? null,
      resource_server: (m.resource_server as string | null | undefined) ?? null,
      viewer: (m.viewer as string | null | undefined) ?? null,
      provider: (m.provider as string | null | undefined) ?? null,
      default_depth: (m.default_depth as number | null | undefined) ?? null,
      max_depth: (m.max_depth as number | null | undefined) ?? null,
      container_variant: (m.container_variant as string | null | undefined) ?? null,
      record: (m.record as RecordConfig | null | undefined) ?? null,
      context_schema: (m.context_schema as Record<string, Record<string, unknown>> | undefined) ?? {},
      frontend_version: (m.frontend_version as number | null | undefined) ?? null,
      implementations: resolveFrontendImplementations(
        contentType,
        m.implementations as RawFrontendImplementation[] | undefined,
      ),
    });
  }

  // Sort: exact content types before wildcards (exact first for matching priority)
  results.sort((a, b) => {
    if (a.is_wildcard !== b.is_wildcard) return a.is_wildcard ? 1 : -1;
    return a.content_type.localeCompare(b.content_type);
  });

  return results;
}

// ──────────────────────────────────────────────────────────────
// Plugin factory
// ──────────────────────────────────────────────────────────────

export function contentTypesPlugin(typesRoots: string | string[]): Plugin {
  const absRoots = (Array.isArray(typesRoots) ? typesRoots : [typesRoots]).map((root) => resolve(root));
  let definitions: ResolvedContentType[] = [];

  function reload() {
    definitions = buildDefinitions(absRoots);
  }

  return {
    name: 'vite-plugin-content-types',

    buildStart() {
      // Skip eager scan in test mode; definitions lazy-load on first import.
      if (!process.env.VITEST) reload();
    },

    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
    },

    load(id) {
      if (id !== RESOLVED_ID) return;
      // Lazy-load: in test mode buildStart is skipped, so scan on first access.
      if (definitions.length === 0) reload();
      return [
        `export const contentTypeDefinitions = ${JSON.stringify(definitions, null, 2)};`,
        `export const CONTENT_TYPE_FALLBACK = ${JSON.stringify(FALLBACK, null, 2)};`,
      ].join('\n');
    },

    configureServer(server) {
      // Watch all configured types roots for HMR.
      for (const absRoot of absRoots) {
        server.watcher.add(absRoot);
      }
      server.watcher.on('change', (file) => {
        if (!absRoots.some((absRoot) => file.startsWith(absRoot))) return;
        reload();
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.hot.send({ type: 'full-reload' });
      });
      server.watcher.on('add', (file) => {
        if (!absRoots.some((absRoot) => file.startsWith(absRoot))) return;
        reload();
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.hot.send({ type: 'full-reload' });
      });
    },
  };
}

/** A type's `ui.primary`: its label and the op it names, or null when it declares none whole. */
function primaryOf(value: unknown): { label: string; op: string } | null {
  if (!value || typeof value !== 'object') return null;
  const { label, op } = value as { label?: unknown; op?: unknown };
  return typeof label === 'string' && label && typeof op === 'string' && op ? { label, op } : null;
}
