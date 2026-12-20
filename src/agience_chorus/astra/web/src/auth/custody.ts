/**
 * Key custody (architecture §61): where Mantle keeps each master key wrapped under the person's own
 * secrets, the person's key opens only for a holder they open it for. A passkey sign-in at Origin
 * hands this app the passkey's PRF output in the return fragment (`custody=`); the app opens the
 * person's key at Mantle with it, and keeps the secret nowhere: not in storage, not in state. Mantle
 * opens it for the sign-in the request comes from (the Origin session its token names, the same
 * through every renewal), and serves it to that sign-in alone. That it is open is kept in this tab's
 * session storage, so a reloaded page still closes it, and signing out closes it while the person's
 * token is still there to send the close.
 *
 * When one secret alone opens the key (Mantle's `secrets`), the app makes a recovery code, shows it
 * once until the person confirms they saved it, then wraps the key under it too; the code is kept
 * nowhere either. A new passkey's secret opens nothing until the key is wrapped under it: the app
 * then asks once for the recovery code and opens with it, adding the passkey's secret in the same
 * call; a person who skips leaves the key closed. A node that keeps keys in its own custody answers
 * 409, and nothing changes.
 */
import axios from 'axios'

import { post } from '../api/api'

/** Where this tab marks that the key is open for its sign-in. */
const OPEN_KEY = 'custody_open'
/** How long the key stays open for the sign-in: a working day, Mantle's longest. */
export const OPEN_FOR_S = 12 * 3600

function b64(b64u: string): string {
  const s = b64u.replace(/-/g, '+').replace(/_/g, '/')
  return s + '='.repeat((4 - (s.length % 4)) % 4)
}

/** Shows the person a recovery code, resolving once they confirm they saved it; set by the app. */
let showRecoveryCode: ((code: string) => Promise<void>) | null = null
export function askForRecoveryCode(show: typeof showRecoveryCode): void {
  showRecoveryCode = show
}

/** Asks the person for the recovery code they saved, resolving with what they typed or null when
 *  they skip; told why when asked again (a code that could not be read, or one that opens nothing). */
export type CodeProblem = 'unread' | 'wrong'
let askCodeToOpen: ((problem: CodeProblem | null) => Promise<string | null>) | null = null
export function askForCodeToOpen(ask: typeof askCodeToOpen): void {
  askCodeToOpen = ask
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** A typed recovery code as base64 for Mantle, spaces and case ignored; null unless it is 32 bytes. */
function typedCode(typed: string): string | null {
  const chars = typed.replace(/\s/g, '').toUpperCase()
  if (!/^[A-Z2-7]{52}$/.test(chars)) return null
  const bits = Array.from(chars, (c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('')
  return btoa(String.fromCharCode(...bits.slice(0, 256).match(/.{8}/g)!.map((b) => parseInt(b, 2))))
}

/** Mantle's answer when the secret opens none of the person's keys, as against no custody here. */
function refused(err: unknown): boolean {
  return axios.isAxiosError(err) && err.response?.status === 409
    && err.response.data?.detail?.error === 'secret_refused'
}

/** Opens with the recovery code the person types, and wraps the key under the passkey's `secret`
 *  in the same call, so this passkey opens it from then on. Mantle's answer; null when they skip. */
async function openWithRecoveryCode(secret: string): Promise<{ secrets?: number } | null> {
  for (let problem: CodeProblem | null = null; ;) {
    const typed = await askCodeToOpen!(problem)
    if (typed === null) return null
    const code = typedCode(typed)
    problem = 'unread'
    if (!code) continue
    try {
      return await post<{ secrets?: number }>('/custody/open', { secret: code, for_s: OPEN_FOR_S, add_secret: b64(secret) })
    } catch (err) {
      if (!refused(err)) throw err
      problem = 'wrong'
    }
  }
}

/** 32 random bytes: as base64 for Mantle, and as base32 in groups of four for the person to keep. */
function recoveryCode(): { secret: string; shown: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let bits = '', shown = ''
  for (const b of bytes) bits += b.toString(2).padStart(8, '0')
  for (let i = 0; i < bits.length; i += 5) {
    shown += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]
  }
  return { secret: btoa(String.fromCharCode(...bytes)), shown: shown.replace(/(.{4})(?!$)/g, '$1 ') }
}

/** Opens the signed-in person's key at Mantle for this sign-in, with the passkey's custody secret. */
export async function openCustody(secret: string): Promise<boolean> {
  try {
    const opened = await post<{ secrets?: number }>('/custody/open', { secret: b64(secret), for_s: OPEN_FOR_S })
      .catch(async (err) => {
        const recovered = refused(err) && askCodeToOpen ? await openWithRecoveryCode(secret) : null
        if (!recovered) throw err
        return recovered
      })
    sessionStorage.setItem(OPEN_KEY, '1')
    if (opened?.secrets === 1 && showRecoveryCode) {
      const code = recoveryCode()
      await showRecoveryCode(code.shown)
      await post('/custody/open', { secret: b64(secret), for_s: OPEN_FOR_S, add_secret: code.secret })
    }
    return true
  } catch (err) {
    if (!(axios.isAxiosError(err) && err.response?.status === 409)) {
      console.warn('[custody] the key was not opened:', err)
    }
    return false
  }
}

/** Closes the key for this sign-in: Mantle serves it to the sign-in no more. Awaited before the
 *  person's token is cleared, since the close is sent on it. */
export async function closeCustody(): Promise<void> {
  if (!sessionStorage.getItem(OPEN_KEY)) return
  sessionStorage.removeItem(OPEN_KEY)
  await post('/custody/close', {}).catch(() => undefined)
}

/** Gives an approved job its own key at Mantle, with the reach of its grant `jobGrant` wrapped to it,
 *  so its firings open what it reaches while the person is away. A node not in the person's custody,
 *  or with their key not open, answers 409 and the job goes on as before. The operator's hosted node
 *  holds a job's key only if the person allows it, asked once by `allowHosted`; false when they
 *  do not, and then the job must not go on. */
export async function keepJobKey(jobGrant: string, allowHosted: () => Promise<boolean>): Promise<boolean> {
  const ask = (approve_hosted: boolean) => post('/custody/job', { job_grant: jobGrant, approve_hosted }).then(
    () => true,
    (err) => {
      const answer = axios.isAxiosError(err) ? err.response : undefined
      if (answer?.status === 409) return true
      if (!approve_hosted && answer?.status === 403 && String(answer.data?.detail ?? '').includes('hosted node')) return false
      throw err
    })
  return await ask(false) || (await allowHosted() && await ask(true))
}
