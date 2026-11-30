/**
 * Review 11, H3: what the web app sends Crystal and the personas in place of the person's own
 * token: a delegation narrowed to one audience, the persona whose surface is called
 * (`/personas/{name}/...`), or Crystal for everything else Crystal does. Origin issues it in the
 * person's Origin session (review 23, H1: `POST /auth/me/authority/narrow`), never for a bearer.
 * A delegation is five minutes long and is kept per audience until it nears expiry, in the tab's
 * session storage, so a reload reuses it and Crystal's exchange for it is still held. Calls that
 * need one at once share one request. If Origin will not issue one, the call is refused here; the
 * person's full token never leaves for Crystal.
 */
import { sessionToken } from './sessionToken'

/** The audience a Crystal-bound call is narrowed to. */
export function crystalAudience(url: string): string {
  const m = /^\/personas\/([^/?#]+)\//.exec(url)
  return m ? decodeURIComponent(m[1]) : 'crystal'
}

type Kept = { subject: string; token: string; until: number }

const PREFIX = 'narrowed:'
const pending = new Map<string, Promise<string>>()

/** What keys a kept delegation to its person: the tail of their own token (its signature), so
 * the full token is not stored again. */
function mark(subject: string): string {
  return subject.slice(-32)
}

function read(audience: string): Kept | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + audience)
    return raw ? (JSON.parse(raw) as Kept) : null
  } catch {
    return null
  }
}

function keep(audience: string, kept: Kept): void {
  try { sessionStorage.setItem(PREFIX + audience, JSON.stringify(kept)) } catch { /* none */ }
}

async function issue(subject: string, audience: string, originUri: string): Promise<string> {
  const now = Date.now()
  const { token, expiresIn } = await sessionToken(originUri, 'narrow', { audience })
  if (token === subject) throw new Error(`Origin issued no delegation for ${audience}`)
  keep(audience, { subject: mark(subject), token,
                   until: now + Math.max(0, expiresIn - 30) * 1000 })
  return token
}

/** The delegation Origin narrows to `audience` for the person signed in as `subject` (their own
 * token, which keys what is kept and is never sent). Throws when Origin issues none. */
export async function narrowedFor(subject: string, audience: string,
                                  originUri: string): Promise<string> {
  const kept = read(audience)
  if (kept && kept.subject === mark(subject) && kept.until > Date.now()) return kept.token
  const key = `${audience} ${mark(subject)}`
  let p = pending.get(key)
  if (!p) {
    p = issue(subject, audience, originUri).finally(() => pending.delete(key))
    pending.set(key, p)
  }
  return p
}

export function resetNarrowedForTests(): void {
  pending.clear()
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k)
  } catch { /* none */ }
}
