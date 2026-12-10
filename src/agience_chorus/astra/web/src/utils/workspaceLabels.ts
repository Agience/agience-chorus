// utils/workspaceLabels.ts
//
// The label each workspace is listed by: its name, and, where another workspace the caller can
// reach has that name, as much of the time it was made as tells them apart, so the two differ in
// the tabs, the Dock picker, the sidebar and the command palette. A label is the same at every
// width and never shows seconds. Crystal decides which workspaces
// share a name and how much of the time each needs (`label_at`), and numbers those that still
// match (`label_n`); this only writes the label out.

import type { Workspace } from '@/api/types/workspace';
import { formatClock, formatDay } from './dates';

export type Listed = Pick<Workspace, 'id'> & Partial<Pick<Workspace, 'name' | 'created_time' | 'label_at' | 'label_n' | 'inbox'>>;

/** A workspace with no name is listed as "Untitled", as an artifact with no title is, so its tab
 *  is never blank. */
function shownName(ws: Listed): string {
  return String(ws.name ?? '').trim() || 'Untitled';
}

function shownTime(ws: Listed, now: Date): string {
  const when = ws.label_at && ws.created_time ? new Date(ws.created_time) : null;
  if (!when || Number.isNaN(when.getTime())) return '';
  const day = formatDay(when, now);
  if (ws.label_at === 'day') return ` · ${day}`;
  return ` · ${day} ${formatClock(when)}`;
}

/** The label of one workspace, from the marks Mantle listed it with. A person has one Inbox, so it is
 *  always just "Inbox", whatever else shares its name. */
export function workspaceLabel(ws: Listed, now: Date = new Date()): string {
  if (ws.inbox) return 'Inbox';
  const n = ws.label_n && ws.label_n > 1 ? ` (${ws.label_n})` : '';
  return `${shownName(ws)}${shownTime(ws, now)}${n}`;
}

/** `{workspace id: label}` for every workspace in `workspaces`. The Inbox is shown as "Inbox" whatever
 *  its own name, which Crystal does not count when it tells same-name workspaces apart. So where the
 *  list has an Inbox, any other workspace named "Inbox" is shown with the day it was made (or a
 *  number, with no time to show), and only the Inbox reads "Inbox". */
export function workspaceLabels(workspaces: readonly Listed[], now: Date = new Date()): Map<string, string> {
  const hasInbox = workspaces.some((ws) => ws.inbox);
  return new Map(workspaces.map((ws) => {
    const namedInbox = hasInbox && !ws.inbox && shownName(ws).toLowerCase() === 'inbox';
    const shown = namedInbox && !ws.label_at && !(ws.label_n && ws.label_n > 1)
      ? (ws.created_time ? { ...ws, label_at: 'day' as const } : { ...ws, label_n: 2 })
      : ws;
    return [String(ws.id), workspaceLabel(shown, now)];
  }));
}
