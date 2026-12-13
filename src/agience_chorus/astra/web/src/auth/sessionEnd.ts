/**
 * What a session that ended keeps for the sign-in that follows it.
 *
 * A request answered 401 outside the auth endpoints means the person's token stopped working. The
 * app keeps the page they were on, the artifact windows open on it (`trackOpenWindows`) and the
 * write that was refused (their edit), and sends them to sign in with `reason=session_ended`. The
 * reason goes with them to the identity provider's sign-in page (`signInReason`), which says so.
 * Once they are signed in again, whether by a form or at once by a session the provider still
 * holds, `SessionEndResume` sends the write once more, lands them back on the page with its windows
 * open, and says what happened; a write that still fails is named as not saved.
 *
 * A sign-out is kept the same way (`rememberSignedOut`): the provider's sign-out returns to the
 * app's bare address, so the app carries `reason=signed_out` to the sign-in page itself.
 */
import { isAxiosError } from 'axios';

export const SESSION_ENDED = 'session_ended';
const KEY = 'session_end';
const NOTE_KEY = 'session_end_note';
const WINDOWS_KEY = 'session_end_windows';
const SIGNED_OUT_KEY = 'signed_out';
export const SIGNED_OUT = 'signed_out';

let openWindows: () => string[] = () => [];

/** Name where the open artifact windows are read from when a session ends (the main layout). */
export function trackOpenWindows(read: () => string[]): () => void {
  openWindows = read;
  return () => { if (openWindows === read) openWindows = () => []; };
}

export interface UnsavedWrite {
  method: string;
  url: string;
  data?: unknown;
}

interface Kept {
  path?: string;
  write?: UnsavedWrite;
}

/** The words a sign-in page shows for a `reason`, or null for none or one it does not know. */
export function reasonSaid(search: string): string | null {
  const reason = new URLSearchParams(search).get('reason');
  if (reason === SESSION_ENDED) return 'Your session ended. Sign in again to go on.';
  if (reason === SIGNED_OUT) return 'You signed out.';
  return null;
}

/** Why the person is being sent to sign in: the `reason` in `search`, else a session that ended
 *  or a sign-out this browser kept; null for none. */
export function signInReason(search: string): string | null {
  const said = new URLSearchParams(search).get('reason');
  if (said === SESSION_ENDED || said === SIGNED_OUT) return said;
  if (read()) return SESSION_ENDED;
  try { if (sessionStorage.getItem(SIGNED_OUT_KEY)) return SIGNED_OUT; } catch { /* storage unavailable */ }
  return null;
}

/** Keep that the person signed out, for the sign-in page that follows the provider's sign-out. */
export function rememberSignedOut(): void {
  try { sessionStorage.setItem(SIGNED_OUT_KEY, '1'); } catch { /* storage unavailable */ }
}

/** Forget a sign-out once the person is signed in again. */
export function forgetSignedOut(): void {
  try { sessionStorage.removeItem(SIGNED_OUT_KEY); } catch { /* storage unavailable */ }
}

/** Whether a session that ended is kept, its page or its write not yet taken back. */
export function sessionEndKept(): boolean {
  return read() !== null;
}

/** The artifact windows open when the session ended, once; [] when none were kept. */
export function popKeptWindows(): string[] {
  try {
    const raw = sessionStorage.getItem(WINDOWS_KEY);
    sessionStorage.removeItem(WINDOWS_KEY);
    const ids = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? (ids as string[]) : [];  // written by rememberSessionEnd alone
  } catch {
    return [];
  }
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
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept));
    const windows = openWindows();
    if (windows.length) sessionStorage.setItem(WINDOWS_KEY, JSON.stringify(windows));
  } catch { /* storage unavailable */ }
}

function read(): Kept | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Kept) : null;
  } catch {
    return null;
  }
}

/** The page the session ended on, once; null when none was kept. A write not yet sent again stays
 *  kept for `replayUnsavedWrite`. */
export function popReturnPath(): string | null {
  const kept = read();
  if (!kept?.path) return null;
  try {
    if (kept.write) sessionStorage.setItem(KEY, JSON.stringify({ write: kept.write }));
    else sessionStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
  return kept.path;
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
  try {
    if (rest.path) sessionStorage.setItem(KEY, JSON.stringify(rest));
    else sessionStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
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
