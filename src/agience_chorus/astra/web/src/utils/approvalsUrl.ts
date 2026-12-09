import { getRuntimeConfig } from '@/config/runtime';

/** Origin's approvals page, where a person approves or declines what was asked of them; with
 * `req`, the page opens that one request. */
export function approvalsUrl(req?: string): string {
  const origin = String(getRuntimeConfig().originUri || '').replace(/\/+$/, '');
  return `${origin}/approvals${req ? `?req=${encodeURIComponent(req)}` : ''}`;
}
