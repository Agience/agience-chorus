import { AuthorityRefused } from '@/api/authority';
import type { GrantResponse } from '@/api/types/grant';
import { formatDay } from '@/utils/dates';

export function errorDetailOf(err: unknown, fallback: string): string {
  // Origin's session routes throw AuthorityRefused(status, detail); the store's, an axios error.
  if (err instanceof AuthorityRefused) return err.detail || fallback;
  return (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;
}

/** Why an invite was not sent, in Origin's words, shown in the dialog (FR-004). An account whose
 *  address is unverified cannot sign in, so the dialog has no message of its own for that: Origin's
 *  403 for it stands, and passes through like any other refusal (BUG-071). */
export function inviteRefusal(err: unknown): string {
  return errorDetailOf(err, (err as Error)?.message || 'The invite could not be sent.');
}

/** When a pending invite was sent, as a short date (BUG-069), or '' if Origin gave none. */
export function sentOn(g: GrantResponse): string {
  const at = (g as unknown as { sent_at?: string }).sent_at;
  return formatDay(at);
}

/** A share's expiry as the day the date field shows (`YYYY-MM-DD`, the person's own time zone),
 *  or '' when it has none. */
export function expiryDay(g: Pick<GrantResponse, 'expires_at'>): string {
  const at = g.expires_at ? new Date(g.expires_at) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The moment a share chosen to expire on `day` (`YYYY-MM-DD`) ends: the end of that day in the
 *  person's own time zone, as an ISO time. Null for no day. */
export function expiryOf(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).toISOString();
}

/** Whether a share's expiry has passed. */
export function hasExpired(g: Pick<GrantResponse, 'expires_at'>, now: Date = new Date()): boolean {
  const at = g.expires_at ? new Date(g.expires_at) : null;
  return Boolean(at && !Number.isNaN(at.getTime()) && at.getTime() <= now.getTime());
}
