/**
 * Notices: what a workflow rule told the person, one per artifact that entered a state they are told
 * of (Mantle's `notify` rule). A notice names the artifact, its title and the state, never its content;
 * the person opens the artifact, signed in, to read it.
 */
import { post } from '@/api/api';
import { getArtifact } from '@/api/artifacts';
import type { Artifact } from '@/context/workspace/workspace.types';

export const NOTICE_CONTENT_TYPE = 'application/vnd.agience.notice+json';

/** A notice: the artifact it is about, its title, the state that artifact entered, and the notice's
 *  own status (open, snoozed or done). */
export interface Notice { id: string; about: string; title: string; state: string; status: string }

/** A notice read from an artifact row, or `null` when the row is no notice or names nothing. */
export function noticeOf(a: { id?: unknown; content_type?: unknown; context?: unknown }): Notice | null {
  if (a.content_type !== undefined && a.content_type !== NOTICE_CONTENT_TYPE) return null;
  let ctx: Record<string, unknown> = {};
  try { ctx = (typeof a.context === 'string' ? JSON.parse(a.context || '{}') : a.context || {}) as Record<string, unknown>; } catch { /* unreadable */ }
  if (!a.id || typeof ctx.about !== 'string' || !ctx.about) return null;
  return { id: String(a.id), about: ctx.about, title: String(ctx.title || 'Untitled'), state: String(ctx.state || ''), status: String(ctx.status || 'open') };
}

/** The artifact a notice is about, read in the person's session. */
export function noticeTarget(notice: Notice): Promise<Artifact> {
  return getArtifact(notice.about) as Promise<Artifact>;
}

/** Done: the notice closes, and the artifact it is about records it when the person may update it. */
export function doneNotice(notice: Notice): Promise<{ recorded?: boolean }> {
  return post(`/artifacts/${encodeURIComponent(notice.id)}/op/done`, {});
}

/** The next 09:00 on the person's own clock, as an ISO time with its offset. */
export function tomorrowMorning(now: Date = new Date()): string {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
  const off = -at.getTimezoneOffset();
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T09:00:00${off >= 0 ? '+' : '-'}${pad(off / 60)}:${pad(off % 60)}`;
}

/** Snooze: the notice is put away until `until` (an ISO time with its offset), then comes back open. */
export function snoozeNotice(notice: Notice, until: string = tomorrowMorning()): Promise<unknown> {
  return post(`/artifacts/${encodeURIComponent(notice.id)}/op/snooze`, { until });
}
