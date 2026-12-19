// api/reminders.ts
//
// A reminder about an artifact (Pharos design/reminders.md): a schedule in the person's Inbox whose
// target is the artifact and whose remind is the person, read on the wall clock of their time zone.
// Mantle fires it, puts a notice in their Inbox and pushes it to the devices they enrolled.

import { deleteArtifact, keyedCreate } from '@/api/artifacts';
import { coreVisible } from '@/api/core';

export const SCHEDULE_CONTENT_TYPE = 'application/vnd.agience.schedule+json';

/** When a reminder fires: once at a local date and time (`YYYY-MM-DDTHH:MM`), or monthly on a day
 *  of the month at a local time (`HH:MM`). */
export type When = { once: string } | { monthly: { day: number; time: string } };

/** This device's IANA time zone. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** A reminder's context: what it is about, whom it tells, and when, in `zone`. */
export function reminderContext(about: string, title: string, person: string, when: When,
                                zone: string = deviceZone()): Record<string, unknown> {
  const base = { content_type: SCHEDULE_CONTENT_TYPE, title, target: about, remind: person, zone };
  if ('once' in when) return { ...base, at: when.once.length === 16 ? `${when.once}:00` : when.once };
  const [h, m] = when.monthly.time.split(':').map((n) => Number(n));
  return { ...base, cron: `${m} ${h} ${when.monthly.day} * *` };
}

/** Set a reminder about `about` for `person`, kept in their Inbox. */
export function setReminder(inboxId: string, about: string, title: string, person: string, when: When) {
  return keyedCreate({
    container_id: inboxId,
    content_type: SCHEDULE_CONTENT_TYPE,
    context: JSON.stringify(reminderContext(about, title, person, when)),
  });
}

/** A reminder set about an artifact: its id and when it fires, in words. */
export interface Reminder { id: string; when: string }

function said(ctx: Record<string, unknown>): string {
  if (typeof ctx.at === 'string') return `Once, ${ctx.at.slice(0, 16).replace('T', ' ')}`;
  const [m, h, day] = String(ctx.cron || '').split(' ');
  return day && h && m ? `Monthly, day ${day} at ${h.padStart(2, '0')}:${m.padStart(2, '0')}` : 'On a schedule';
}

/** The reminders `person` has set about `about` that are still to fire, from the schedules they read. */
export async function remindersAbout(about: string, person: string): Promise<Reminder[]> {
  const out: Reminder[] = [];
  for (const a of await coreVisible([SCHEDULE_CONTENT_TYPE])) {
    let ctx: Record<string, unknown> = {};
    try { ctx = (typeof a.context === 'string' ? JSON.parse(a.context || '{}') : a.context || {}) as Record<string, unknown>; } catch { /* unreadable */ }
    if (a.id && ctx.target === about && ctx.remind === person && ctx.enabled !== false) out.push({ id: String(a.id), when: said(ctx) });
  }
  return out;
}

/** Cancel a reminder: it is deleted, and fires no more. */
export function cancelReminder(id: string): Promise<void> {
  return deleteArtifact(id);
}
