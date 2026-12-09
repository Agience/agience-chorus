/**
 * What a session that ended keeps for the sign-in that follows it.
 *
 * A request answered 401 outside the auth endpoints means the person's token stopped working. The
 * app keeps the page they were on (the open artifact is in its path) and the write that was refused
 * (their edit), and sends them to sign in with `reason=session_ended`, which the sign-in pages read
 * to say so. Once they sign in again, the write is sent once more and they land back on the page;
 * a write that still fails is named as not saved.
 */
import { isAxiosError } from 'axios';

export const SESSION_ENDED = 'session_ended';
const KEY = 'session_end';
const NOTE_KEY = 'session_end_note';

export interface UnsavedWrite {
  method: string;
  url: string;
  data?: unknown;
}

interface Kept {
  path: string;
  write?: UnsavedWrite;
}

/** The words a sign-in page shows for a `reason`, or null for none or one it does not know. */
export function reasonSaid(search: string): string | null {
  const reason = new URLSearchParams(search).get('reason');
  if (reason === SESSION_ENDED) return 'Your session ended. Sign in again to go on.';
  if (reason === 'signed_out') return 'You signed out.';
  return null;
}

/** Keep the page (an app path) and the refused write, if it was an edit. */
export function rememberSessionEnd(path: string, write?: UnsavedWrite): void {
  const kept: Kept = { path: path.startsWith('/') && !path.startsWith('//') ? path : '/' };
  if (write && ['patch', 'put', 'post'].includes(write.method.toLowerCase())) {
    // axios keeps a sent body as its JSON text; kept parsed, it is sent again as JSON.
    let data = write.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch { /* not JSON: kept as sent */ }
    }
    kept.write = { ...write, data };
  }
  try { sessionStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage unavailable */ }
}

function read(): Kept | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Kept) : null;
  } catch {
    return null;
  }
}

/** The page the session ended on, once; null when none was kept. */
export function popReturnPath(): string | null {
  const kept = read();
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  return kept?.path ?? null;
}

/**
 * Send the kept write once with the new sign-in. One that fails leaves a note for the page the person
 * lands on (`takeSessionEndNote`). The page path stays kept for `popReturnPath`.
 */
export async function replayUnsavedWrite(
  send: (write: UnsavedWrite) => Promise<unknown>,
): Promise<boolean | null> {
  const kept = read();
  if (!kept?.write) return null;
  const { write, ...rest } = kept;
  try { sessionStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* storage unavailable */ }
  try {
    await send(write);
    return true;
  } catch (e) {
    const status = isAxiosError(e) ? e.response?.status : undefined;
    try {
      sessionStorage.setItem(NOTE_KEY, `Your last edit was not saved${status ? ` (${status})` : ''}. Make it again.`);
    } catch { /* storage unavailable */ }
    return false;
  }
}

/** The note a failed replay left, once. */
export function takeSessionEndNote(): string | null {
  try {
    const note = sessionStorage.getItem(NOTE_KEY);
    sessionStorage.removeItem(NOTE_KEY);
    return note;
  } catch {
    return null;
  }
}
