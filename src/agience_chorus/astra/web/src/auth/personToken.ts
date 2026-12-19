/**
 * The person's own token, renewed in their Origin session (`POST /auth/me/authority/person-token`).
 *
 * The sign-in gives the web app the person's token for Origin's own routes, which lives a few
 * hours, and no refresh token. While the person's Origin session lasts (hours unused, days in all)
 * Origin issues the same token again, so the app renews it shortly before it expires and once when
 * a call is refused with 401, and the person is asked to sign in only when the session has ended.
 * Two tabs renewing at once each get a token, and nothing rotates, so neither signs the other out.
 *
 * One renewal is shared by every caller that asks while it is in flight. It names the person the
 * app signed in (`expect_sub`); a session for anyone else (409) or none (401) renews nothing.
 */
import { readToken, saveToken } from '../display-state/session'
import { sessionToken } from './sessionToken'

/** Renew this long before the token's `exp`. */
export const RENEW_BEFORE_MS = 5 * 60 * 1000

/** A JWT's claims, read without verifying them (Origin verified them; this only reads times). */
function claimsOf(token: string): { sub?: unknown; exp?: unknown } {
  try {
    const part = token.split('.')[1]
    if (!part) return {}
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown; exp?: unknown }
  } catch {
    return {}
  }
}

/** Whether `token` expires within `RENEW_BEFORE_MS` of now. A token with no `exp` never does. */
export function dueForRenewal(token: string, now: number = Date.now()): boolean {
  const exp = claimsOf(token).exp
  return typeof exp === 'number' && exp * 1000 - now < RENEW_BEFORE_MS
}

let renewing: Promise<string | null> | null = null

/**
 * The person's token renewed in their Origin session and kept, or null when the session cannot
 * renew it (none, another person's, or Origin unreachable): the caller then signs the person out
 * as before.
 */
export function renewPersonToken(originUri: string): Promise<string | null> {
  if (renewing) return renewing
  const held = readToken()
  if (!held) return Promise.resolve(null)
  const sub = claimsOf(held).sub
  renewing = (async () => {
    try {
      const { token } = await sessionToken(originUri, 'person-token',
                                           typeof sub === 'string' && sub ? { expect_sub: sub } : {})
      if (typeof sub === 'string' && claimsOf(token).sub !== sub) return null
      saveToken(token)
      return token
    } catch {
      return null
    } finally {
      renewing = null
    }
  })()
  return renewing
}

export function resetPersonTokenForTests(): void {
  renewing = null
}
