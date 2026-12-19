/**
 * CardContextItems
 *
 * The context menu for any artifact: the actions `cardActions` resolves for it (its type's declared
 * actions, else the state-based defaults, each gated by what Mantle allows the caller), drawn as menu
 * items. Used inside all artifact shells (CardGridItem, CardListItem, CardTreeItem) and the
 * FloatingCardWindow header; the phone's More sheet draws the same list.
 *
 * Hosts (Browser, WorkspacePanel, …) supply handlers via the `onAction` callback. The action `id`
 * string is passed to `onAction`; hosts map it to the correct async operation (dangerConfirm +
 * service call). Opening a tab, sharing, links and copying the id are taken here.
 */
import { useContext } from 'react';
import { copyId } from '@/utils/copyId';
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ui/context-menu';
import type { Artifact } from '../../context/workspace/workspace.types';
import type { ContentTypeDefinition } from '@/registry/content-types';
import { useLockedActions } from '@/context/view/useLockedActions';
import { WorkspacesContext } from '@/context/workspaces/WorkspacesContext';

import { useShare } from '@/context/share/useShare';
import { useLinks } from '@/context/links/useLinks';
import { cardActions, type CardActionId } from '@/api/artifactActions';

export type { CardActionId } from '@/api/artifactActions';

export interface CardContextItemsProps {
  artifact: Artifact;
  contentType: ContentTypeDefinition;
  /** Called when the user activates a menu item. */
  onAction: (actionId: CardActionId | string, artifact: Artifact) => void;
  /** Whether the artifact is being shown as a search result (affects available actions). */
  isSearchResult?: boolean;
  /** Optional override for the default remove label in host-specific contexts. */
  removeLabel?: string;
  /**
   * The host destroys the artifact when it receives the `delete` action. Without it, Delete is
   * never offered: a host whose remove handler only drops the card from its own list would turn a
   * "Delete" into something else.
   */
  deleteEnabled?: boolean;
}

export function CardContextItems({
  artifact,
  contentType,
  onAction,
  isSearchResult = false,
  removeLabel,
  deleteEnabled = false,
}: CardContextItemsProps) {
  // Opening a tab is the workspaces' own act, not a host's, so it is taken here when offered.
  const tabs = useContext(WorkspacesContext);
  const share = useShare();
  const links = useLinks();
  const locked = useLockedActions(artifact);
  const actions = cardActions(artifact, contentType, {
    isSearchResult, deleteEnabled, locked, canShare: Boolean(share), canLink: Boolean(links),
    canOpenTab: Boolean(tabs?.workspaces.some((w) => w.id === String(artifact.id))),
  });
  const act = (actionId: CardActionId | string) => {
    if (actionId === 'open-tab' && tabs) tabs.openWorkspaceTab(String(artifact.id));
    else if (actionId === 'share' && share) share.openShare(String(artifact.id));
    else if (actionId === 'links' && links) links.openLinks(String(artifact.id));
    else if (actionId === 'copy-id') void copyId(String(artifact.id));
    else onAction(actionId, artifact);
  };

  return (
    <>
      {actions.map((action, i) => {
        const Icon = action.icon;
        const label = action.id === 'remove' && removeLabel ? removeLabel : action.label;
        return [
          action.separator && i > 0 ? <ContextMenuSeparator key={`sep-${action.id}`} /> : null,
          <ContextMenuItem
            key={action.id}
            onClick={(e) => {
              e.stopPropagation();
              // A type's declared action is its host's, whatever its id.
              if (action.declared) onAction(action.id, artifact);
              else act(action.id);
            }}
            className={action.destructive ? 'text-red-600 focus:text-red-600' : undefined}
          >
            {Icon ? <Icon className="mr-2 h-4 w-4 shrink-0" />
              : <span className="mr-2 h-4 w-4 inline-flex items-center justify-center opacity-70" />}
            {action.hint ? (
              <span className="flex flex-col">
                <span>{label}</span>
                <span className="text-xs opacity-70">{action.hint}</span>
              </span>
            ) : label}
          </ContextMenuItem>,
        ];
      })}
    </>
  );
}

export default CardContextItems;
