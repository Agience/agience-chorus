/**
 * Centralized UI strings for consistency across the application.
 * Organized by feature area for easier maintenance.
 */

import { PRODUCT_NOUN, noun } from '@/product/copy';

/** Days an artifact stays in Trash before it is deleted for good (Mantle's `trash.RETENTION_DAYS`). */
export const TRASH_RETENTION_DAYS = 30;

/** The window event that opens Trash from anywhere in the app. */
export const OPEN_TRASH_EVENT = 'agience:open-trash';

/** The window event that asks for a new artifact of a type from anywhere in the app, `detail: {
 * content_type }`. The open workspace's browser makes it by the path its own New buttons take. */
export const CREATE_ARTIFACT_EVENT = 'agience:create-artifact';

export function requestCreate(contentType: string): void {
  window.dispatchEvent(new CustomEvent(CREATE_ARTIFACT_EVENT, { detail: { content_type: contentType } }));
}

/** The content type a create request names, or null. */
export function createRequestOf(e: Event): string | null {
  const t = (e as CustomEvent<{ content_type?: unknown }>).detail?.content_type;
  return typeof t === 'string' && t ? t : null;
}

/** The window event a saved change sends, `detail: { artifact }` (at least its `id`; an archive or
 * restore names its `state`), so every view on screen shows it: a container's window, search
 * results, an artifact opened again. */
export const ARTIFACT_CHANGED_EVENT = 'agience:artifact-changed';

export type ArtifactChange = { id: string; state?: string; [key: string]: unknown };

export function announceArtifactChange(artifact: ArtifactChange): void {
  window.dispatchEvent(new CustomEvent(ARTIFACT_CHANGED_EVENT, { detail: { artifact } }));
}

/** The change a window event carries, or null. */
export function changeOf(e: Event): ArtifactChange | null {
  const a = (e as CustomEvent<{ artifact?: ArtifactChange }>).detail?.artifact;
  return a && a.id ? a : null;
}

/** The window event Mantle's answer to a membership change sends, `detail: { container_id, id,
 * archived }`: an artifact left a container (archived when nothing else held it) or came back. */
export const MEMBERSHIP_CHANGED_EVENT = 'agience:membership-changed';

export type MembershipChange = { container_id?: string; id?: string; archived?: boolean };

export function announceMembershipChange(change: MembershipChange): void {
  window.dispatchEvent(new CustomEvent(MEMBERSHIP_CHANGED_EVENT, { detail: change }));
}

/** The container a membership event names, or ''. */
export function containerOf(e: Event): string {
  return String((e as CustomEvent<MembershipChange>).detail?.container_id ?? '');
}

// Artifact deletion/removal confirmations
export const CARD_CONFIRM = {
  DELETE_TITLE: `Move this ${PRODUCT_NOUN.singular.toLowerCase()} to Trash?`,
  DELETE_DESCRIPTION: `You can restore it from Trash for ${TRASH_RETENTION_DAYS} days. After that it is deleted for good.`,
  DELETE_CONFIRM: 'Move to Trash',
  DELETE_PERMANENT_TITLE: `Delete ${PRODUCT_NOUN.singular.toLowerCase()} permanently?`,
  DELETE_PERMANENT_DESCRIPTION: `Deleting this ${PRODUCT_NOUN.singular.toLowerCase()} permanently removes it and all its content. This cannot be undone.`,
  DELETE_PERMANENT_CONFIRM: 'Delete permanently',
  ARCHIVE_TITLE: `Archive this ${PRODUCT_NOUN.singular.toLowerCase()}?`,
  ARCHIVE_DESCRIPTION: `This will hide the ${PRODUCT_NOUN.singular.toLowerCase()} from active views until restored.`,
  ARCHIVE_CONFIRM: 'Archive',
} as const;

// Bulk operations confirmations
export const BULK_CONFIRM = {
  DELETE_TITLE: (count: number) => `Move ${count} ${noun(count).toLowerCase()} to Trash?`,
  DELETE_DESCRIPTION: (count: number) => `You can restore ${count === 1 ? 'it' : 'them'} from Trash for ${TRASH_RETENTION_DAYS} days. After that ${count === 1 ? 'it is' : 'they are'} deleted for good.`,
  DELETE_CONFIRM: 'Move to Trash',
  CLEAR_TAGS_TITLE: (count: number) => `Remove every tag from ${count} ${noun(count).toLowerCase()}?`,
  CLEAR_TAGS_DESCRIPTION: 'Replace with no tags queued leaves each selected artifact with no tags.',
  CLEAR_TAGS_CONFIRM: 'Remove all tags',
  ARCHIVE_TITLE: (count: number) => `Archive ${count} ${noun(count).toLowerCase()}?`,
  ARCHIVE_DESCRIPTION: (count: number) => `${count === 1 ? `This ${PRODUCT_NOUN.singular.toLowerCase()}` : `These ${PRODUCT_NOUN.plural.toLowerCase()}`} ${count === 1 ? 'will' : 'will'} be moved to archived state and can be restored later.`,
} as const;

// API key/share deletion confirmations
export const API_KEY_CONFIRM = {
  DELETE_TITLE: (name: string) => `Delete API key "${name}"?`,
  DELETE_DESCRIPTION: 'This will immediately revoke access for any systems using this key. They will need to re-authenticate with a new key.',
  DELETE_CONFIRM: 'Delete key',
} as const;

// Workspace inbound key confirmations
export const INBOUND_KEY_CONFIRM = {
  DELETE_TITLE: 'Delete inbound key?',
  DELETE_DESCRIPTION: 'This will revoke access for any external systems using this key. This action cannot be undone.',
  DELETE_CONFIRM: 'Delete key',
} as const;

// Workspace streaming key confirmations
export const STREAM_KEY_CONFIRM = {
  ROTATE_TITLE: 'Generate/rotate streaming key?',
  ROTATE_DESCRIPTION: 'This will invalidate the previous streaming key for this workspace. Update any OBS profiles (and transcription gateways) that use it.',
  ROTATE_CONFIRM: 'Rotate key',
} as const;

// Collection status labels
export const COLLECTION_STATUS = {
  READ_ONLY: 'read-only',
  ARCHIVED: 'archived',
  BLOCKED: 'blocked',
} as const;

// Artifact state labels
export const CARD_STATE = {
  LIVE: 'live',
  ARCHIVED: 'archived',
} as const;

// Keyboard shortcut descriptions
export const SHORTCUTS = {
  SELECT_ALL: {
    LABEL: `Select all ${PRODUCT_NOUN.plural.toLowerCase()}`,
    DESCRIPTION: `Select all visible ${PRODUCT_NOUN.plural.toLowerCase()} in the current workspace`,
  },
  CLEAR_SELECTION: {
    LABEL: 'Clear selection',
    DESCRIPTION: `Clear all selected ${PRODUCT_NOUN.plural.toLowerCase()}`,
  },
  OPEN_SHORTCUTS: {
    LABEL: 'Show keyboard shortcuts',
    DESCRIPTION: 'View all available keyboard shortcuts',
  },
  OPEN_COMMAND_PALETTE: {
    LABEL: 'Open command palette',
    DESCRIPTION: 'Quick access to commands and navigation',
  },
  FOCUS_SEARCH: {
    LABEL: 'Focus global search',
    DESCRIPTION: 'Jump to the search input',
  },
} as const;

// Common button labels
export const BUTTON_LABELS = {
  CANCEL: 'Cancel',
  CLOSE: 'Close',
  DELETE: 'Delete',
  SAVE: 'Save',
  CONFIRM: 'Confirm',
} as const;

// Browser empty states
export const EMPTY_STATE = {
  CREATE_WORKSPACE: 'Create a workspace',
  NEW_CARD: 'New artifact',
  UPLOAD: 'Upload',
  NO_SOURCE_TITLE: 'No workspace open',
  NO_SOURCE_BODY: 'Create one, or find one and open it.',
  NO_ARTIFACTS_TITLE: 'Nothing here yet',
  NO_ARTIFACTS_INBOX_BODY: 'Create an artifact right here, drop a file, or double-click an empty space.',
  NO_ARTIFACTS_BODY: 'Create an artifact, drop a file, or double-click an empty space.',
  NO_SEARCH_RESULTS_TITLE: 'No matches',
  NO_SEARCH_RESULTS_FOR: (query: string) => `No results for "${query}"`,
  // Where else to look: the whole of what the person can open when the search was narrowed, else
  // what a search reaches at all.
  NO_SEARCH_RESULTS_HINT: (narrowed: boolean) => (narrowed
    ? 'Set Search in to All to look in your workspaces and collections both.'
    : 'Search reaches only what you can open. Try other words, or fewer.'),
  SEARCHING_FOR: (query: string) => (query ? `Searching for "${query}"…` : 'Searching…'),
  NO_SEARCH_RESULTS_BODY: (query: string) => `Nothing here matches "${query}".`,
  NO_SEARCH_RESULTS_IN: (query: string, place: string) => `Nothing in ${place} matches "${query}".`,
  NO_FILTER_RESULTS_BODY: 'The active filters hide every artifact here.',
  CLEAR_SEARCH: 'Clear search',
  CLEAR_FILTERS: 'Clear filters',
} as const;
