// context/workspace/issuedToken.tsx
//
// A type whose field issues a token (Mantle's `token` stamp: the Key) answers the create or the
// update that issues it once, under `issued`: `{field: raw token}`. The artifact keeps only the
// hash. The token is shown here, once, in the app's own dialog, and is stripped from the record
// before anything stores it, returns it to a caller, or posts it into a view.
//
// A Key that names a persona to seal its token to (`sealed_to`) is also answered with the token
// sealed to that persona's host, under `issued.sealed[field][persona]` (Pharos architecture 44,
// acting for a person in a channel). The person hands that copy to the persona, with the code its
// channel adapter sent them, through the persona's `link_channel` tool; only that host opens it.
import type { ConfirmContextValue } from '@/context/dialog/types';
import { proxyToolCall } from '@/api/mcp';

export type Issued = Record<string, string>;
/** Each persona's sealed copy of an issued token. */
export type Sealed = Record<string, Record<string, unknown>>;

/** The record without `issued`, the tokens it carried (null when it carried none), and the copies
 * sealed to a persona (undefined when there were none). */
export function takeIssued<T extends object>(response: T): { record: T; issued: Issued | null; sealed?: Sealed } {
  if (!response || typeof response !== 'object' || !('issued' in response)) {
    return { record: response, issued: null };
  }
  const { issued, ...record } = response as T & { issued?: unknown };
  const tokens: Issued = {};
  let sealed: Sealed | undefined;
  if (issued && typeof issued === 'object') {
    for (const [field, raw] of Object.entries(issued as Record<string, unknown>)) {
      if (typeof raw === 'string' && raw) tokens[field] = raw;
    }
    const byField = (issued as { sealed?: unknown }).sealed;
    if (byField && typeof byField === 'object') {
      for (const copies of Object.values(byField as Record<string, unknown>)) {
        if (!copies || typeof copies !== 'object') continue;
        for (const [persona, copy] of Object.entries(copies as Record<string, unknown>)) {
          if (copy && typeof copy === 'object') (sealed ??= {})[persona] = copy as Record<string, unknown>;
        }
      }
    }
  }
  return { record: record as T, issued: Object.keys(tokens).length ? tokens : null, sealed };
}

type ToolCall = typeof proxyToolCall;

/** Hands each sealed copy of the Key `key`'s token to its persona, with the code that persona's
 * channel adapter sent the person: asked here, once per persona. Resolves with each persona's
 * answer (`linked`, or why not); a person who closes the dialog hands nothing over. */
export async function handOverSealed(
  dialog: ConfirmContextValue | undefined,
  sealed: Sealed | undefined,
  key: { id?: unknown; root_id?: unknown },
  call: ToolCall = proxyToolCall,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const keyId = String(key.root_id ?? key.id ?? '');      // the copy is sealed to the Key's root id
  if (!dialog || !sealed || !keyId) return out;
  for (const [persona, copy] of Object.entries(sealed)) {
    let code = '';
    const go = await dialog.confirm({
      title: `Link this key to ${persona}`,
      description: `Enter the code ${persona} sent you on your channel. ${persona} alone opens this key.`,
      customContent: (
        <input
          data-testid="link-code"
          aria-label="Link code"
          className="w-full rounded border p-2 text-sm"
          onChange={(e) => { code = e.target.value.trim(); }}
        />
      ),
      confirmLabel: 'Link',
      cancelLabel: 'Not now',
    });
    if (!go || !code) continue;
    const answer = await call('link_channel', { code, key_id: keyId, sealed_key: copy }, persona);
    out[persona] = (answer.content || []).map((c) => c.text || '').join('');
  }
  return out;
}

/** Shows each issued token once. Resolves when the person closes the dialog. */
export async function showIssued(dialog: ConfirmContextValue | undefined, issued: Issued | null): Promise<void> {
  if (!issued || !dialog) return;
  for (const raw of Object.values(issued)) {
    await dialog.confirm({
      title: 'Copy your new key',
      description: 'It is shown once, here, and cannot be shown again. Archiving the Key ends it.',
      customContent: (
        <code
          data-testid="issued-token"
          className="block select-all break-all rounded bg-gray-50 p-2 text-xs"
        >
          {raw}
        </code>
      ),
      confirmLabel: 'Done',
      cancelLabel: 'Close',
      tone: 'warn',
    });
  }
}
