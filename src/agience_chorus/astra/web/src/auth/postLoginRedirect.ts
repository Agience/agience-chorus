/**
 * Post-login redirect target.
 *
 * If an invite token is stashed in sessionStorage (by the claim page when
 * an unauthenticated user landed there), the user came here to accept an
 * invite --- send them back to the claim page, which asks them to accept it.
 *
 * If the person was sent to sign in from a page of the app (a link to an artifact opened signed
 * out, `LoginProtected`) or a service provider was waiting on the sign-in page
 * (`/login?redirect_uri=…&state=…`), back to that page, its query and fragment kept. Only a path
 * on the app's own address is kept.
 *
 * If a session ended (auth/sessionEnd), back to the page it ended on.
 *
 * Otherwise: home.
 */
import { popReturnPath } from './sessionEnd';

const PENDING_INVITE_KEY = 'pending_invite_token';
const RETURN_PATH_KEY = 'pending_return_path';

/** A path on the app's own address: one slash, then not a second slash or a backslash. */
function ownPath(path: string | null): path is string {
  return !!path && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\');
}

/** Remember the page to land on once the person is signed in; a path off the app's own address
 *  is refused. */
export function rememberReturnPath(path: string): void {
  if (!ownPath(path)) return;
  try { sessionStorage.setItem(RETURN_PATH_KEY, path); } catch { /* storage unavailable */ }
}

/** The page kept for after sign-in (`rememberReturnPath`), taken once; null when none is. */
export function popKeptPath(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_PATH_KEY);
    sessionStorage.removeItem(RETURN_PATH_KEY);
    return ownPath(path) ? path : null;
  } catch {
    return null;
  }
}

export function popPendingInviteTarget(): string | null {
  try {
    const token = sessionStorage.getItem(PENDING_INVITE_KEY);
    if (!token) return null;
    // The claim page removes the key on a successful claim or a Cancel; until
    // then it stays, so a fresh login returns the user to the page to decide.
    return `/invite/${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}

/**
 * Redirect target for a newly-authenticated user.
 * Falls back to ``/`` (home) when no invite or page is waiting.
 */
export function postLoginRedirectTarget(): string {
  return popPendingInviteTarget() ?? popKeptPath() ?? popReturnPath() ?? '/';
}
