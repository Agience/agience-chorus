/**
 * The actions an artifact offers, in one list every surface draws: the desktop's context menu
 * (`CardContextItems`) and the phone's More sheet. A content type's declared actions come first
 * when it has any; otherwise the state-based defaults apply. Each is offered only where Mantle
 * allows the caller what it needs (`allowed_actions`), the view has not locked it, and the
 * artifact's state admits it.
 */
import type React from 'react';
import {
  FiTrash2 as TrashIcon,
  FiArrowDownRight as RemoveIcon,
  FiArchive as ArchiveIcon,
  FiShare2 as ShareIcon,
  FiRefreshCcw as RestoreIcon,
  FiEye as OpenIcon,
  FiPlus as AddIcon,
  FiFolder as CollectionIcon,
  FiExternalLink as TabIcon,
  FiCopy as CopyIcon,
  FiLink as LinkIcon,
  FiBell as RemindIcon,
} from 'react-icons/fi';

import type { Artifact } from '@/context/workspace/workspace.types';
import type { ContentTypeDefinition } from '@/registry/content-types';
import { allows } from '@/utils/artifact-permissions';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { WORKSPACE_CONTENT_TYPE } from '@/utils/content-type';
import { TRASH_RETENTION_DAYS } from '@/constants/strings';
import { ASSIGN_TO_COLLECTIONS } from '@/components/common/assignToCollections';

/** Well-known action IDs understood by all artifact hosts. */
export type CardActionId =
  | 'open'
  | 'open-tab'
  | 'delete'
  | 'remove'
  | 'archive'
  | 'restore'
  | 'add-to-workspace'
  | 'assign-collections'
  | 'share'
  | 'links'
  | 'remind'
  | 'copy-id';

/** One action as a surface draws it. */
export interface CardAction {
  id: CardActionId | string;
  label: string;
  icon?: React.ElementType;
  destructive?: boolean;
  /** A separator goes before it when anything precedes it. */
  separator?: boolean;
  /** A short line under the label that says what the action does, where actions are easy to confuse. */
  hint?: string;
  /** Declared by the content type: its host takes it as it is, never the surface. */
  declared?: boolean;
}

/** What the surface can do and what it is showing, beyond the artifact and its type. */
export interface CardActionScene {
  isSearchResult?: boolean;
  /** The host destroys the artifact when it receives `delete`; without it Delete is never offered. */
  deleteEnabled?: boolean;
  /** The artifact is a workspace the person has open, so it can open as a tab. */
  canOpenTab?: boolean;
  /** The surface can share and edit links (its share and links dialogs are mounted). */
  canShare?: boolean;
  canLink?: boolean;
  /** The surface can set a reminder (its reminder sheet is mounted). */
  canRemind?: boolean;
  /** The actions the view in front of it has locked. */
  locked?: readonly string[];
  /** The actions this surface carries out, when it carries out only some; others are not offered. */
  takes?: readonly string[];
}

interface DefaultAction extends CardAction {
  id: CardActionId;
  /** Artifact states where this action is available. Empty = all. */
  states: string[];
  /** Offered only when this also holds. */
  when?: (artifact: Artifact, scene: CardActionScene) => boolean;
}

const DEFAULT_ACTIONS: DefaultAction[] = [
  // No separate Edit: Open puts the card in an editable window. 2026-10-23, a tester: Edit here only
  // selected the card, for an inline editor that is gone, so it did nothing visible.
  { id: 'open',    label: 'Open',            icon: OpenIcon,      states: [] },
  // A workspace shown as a card (in another workspace, or a card window) opens as a main tab, where
  // it can be shared. 2026-10-23, a tester found no way to share a workspace made as a card.
  { id: 'open-tab', label: 'Open as tab',    icon: TabIcon,       states: ['live'],
    when: (artifact, scene) => Boolean(scene.canOpenTab) && isWorkspaceCard(artifact) },
  { id: 'assign-collections', label: `${ASSIGN_TO_COLLECTIONS}…`, icon: CollectionIcon, states: [] },
  // FR-030: any artifact is shared from here, by its own id.
  { id: 'share',   label: 'Share…',          icon: ShareIcon,     states: ['live'], when: (_a, scene) => Boolean(scene.canShare) },
  // Any artifact's named links are made and removed here.
  { id: 'links',   label: 'Links…',          icon: LinkIcon,      states: ['live'], when: (_a, scene) => Boolean(scene.canLink) },
  // A reminder about any artifact the person reads, once or on a schedule.
  { id: 'remind',  label: 'Remind me…',      icon: RemindIcon,    states: ['live'], when: (_a, scene) => Boolean(scene.canRemind) },
  // Every artifact's id can be copied, to name it to someone or to a tool.
  { id: 'copy-id', label: 'Copy ID',         icon: CopyIcon,      states: [] },
  // Archive, Remove and Delete sit close together, so each says what it does.
  { id: 'archive', label: 'Archive',         icon: ArchiveIcon,   states: ['live'], separator: true,
    hint: 'Hidden from lists; restore it any time' },
  { id: 'restore', label: 'Restore',         icon: RestoreIcon,   states: ['archived'] },
  { id: 'remove',  label: 'Remove from workspace', icon: RemoveIcon, states: ['live'],
    hint: 'Only leaves this place; it stays everywhere else' },
  { id: 'delete',  label: 'Delete',          icon: TrashIcon,     states: [], destructive: true, separator: true,
    hint: `Gone from everywhere; in Trash for ${TRASH_RETENTION_DAYS} days` },
];

const SEARCH_RESULT_ACTIONS: DefaultAction[] = [
  { id: 'open',            label: 'Open',                 icon: OpenIcon,     states: [] },
  { id: 'add-to-workspace', label: 'Add to workspace',   icon: AddIcon,      states: [] },
  { id: 'assign-collections', label: `${ASSIGN_TO_COLLECTIONS}…`, icon: CollectionIcon, states: [] },
  { id: 'copy-id',         label: 'Copy ID',              icon: CopyIcon,     states: [] },
  // 2026-10-29, a tester: an archived result could be restored only by opening it.
  { id: 'restore',         label: 'Restore',              icon: RestoreIcon,  states: ['archived'], separator: true },
];

// The action Mantle must allow the caller on the artifact (its `allowed_actions`) before an action
// is offered: sharing it needs Share, deleting it Delete, and changing its links or its state Update.
const NEEDS: Partial<Record<string, string>> = {
  share: 'share', links: 'update', remind: 'read', archive: 'update', restore: 'update', delete: 'delete',
};

function isWorkspaceCard(artifact: Artifact): boolean {
  const declared = (artifact as { content_type?: string }).content_type
    ?? safeParseArtifactContext(artifact.context).content_type;
  return declared === WORKSPACE_CONTENT_TYPE;
}

/** The actions `artifact` offers on a surface showing `scene`, in the order they are drawn. */
export function cardActions(artifact: Artifact, contentType: ContentTypeDefinition, scene: CardActionScene = {}): CardAction[] {
  const state = artifact.state;
  const locked = scene.locked ?? [];
  const offered = (id: string, states?: string[]) =>
    (!NEEDS[id] || allows(artifact, NEEDS[id]!))
    && (id !== 'delete' || Boolean(scene.deleteEnabled))
    && !locked.includes(id)
    && (!scene.takes || scene.takes.includes(id))
    && (!states || states.length === 0 || states.includes(state));

  const typeActions = contentType.actions;
  if (typeActions && typeActions.length > 0) {
    const declared: CardAction[] = typeActions
      .filter((a) => offered(a.id, a.states))
      .map((a) => ({ id: a.id, label: a.label, destructive: a.destructive, declared: true }));
    const has = (id: string) => declared.some((a) => a.id === id);
    return [
      ...declared,
      ...(has('copy-id') ? [] : [{ id: 'copy-id', label: 'Copy ID', icon: CopyIcon }]),
      // Share, links and reminders are every artifact's, whatever its type declares (FR-030).
      ...(scene.canShare && state === 'live' && offered('share') && !has('share')
        ? [{ id: 'share', label: 'Share…', icon: ShareIcon }] : []),
      ...(scene.canLink && state === 'live' && offered('links') && !has('links')
        ? [{ id: 'links', label: 'Links…', icon: LinkIcon }] : []),
      ...(scene.canRemind && state === 'live' && offered('remind') && !has('remind')
        ? [{ id: 'remind', label: 'Remind me…', icon: RemindIcon }] : []),
    ];
  }

  return (scene.isSearchResult ? SEARCH_RESULT_ACTIONS : DEFAULT_ACTIONS)
    .filter((a) => (!a.when || a.when(artifact, scene)) && offered(a.id, a.states))
    .map((a) => ({ id: a.id, label: a.label, icon: a.icon, destructive: a.destructive, separator: a.separator, hint: a.hint }));
}
