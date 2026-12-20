/**
 * A permission slip, signed with the person's own passkey at Origin's own page.
 *
 * A slip (Mantle's `mantle.slip`, an artifact of {@link SLIP_CONTENT_TYPE}) says what someone
 * may do, on what and until when. The person signs it on Origin's `/slip` page, opened in a window
 * of the app's (a passkey ceremony runs only on Origin's pages): the page asks their passkey for an
 * assertion over the slip's digest and posts the signed slip back to this app alone. The app takes
 * it only when it is the very slip it asked to sign, or that slip's decline (the page's Decline),
 * and saves it on the slip's artifact. Anyone then checks the signature offline from the keys
 * Origin publishes. Approve, decline and revoke are all slips (Mantle's `slip.declining`,
 * `slip.revoke`).
 */
import { askOrigin } from './jobGrants';
import { getArtifact, readArtifactVersion, updateArtifactAtVersion } from './artifacts';

export const SLIP_CONTENT_TYPE = 'application/vnd.agience.permission-slip+json';

/** The fields a slip's signature always covers, as `mantle.slip.FIELDS`. */
export const SLIP_FIELDS = ['grantor', 'grantee', 'on', 'actions', 'until', 'uses', 'parent'] as const;
/** The fields it covers when set, as `mantle.slip.CONDITIONS`: the request it names, when it
 *  starts, and the slip it ends. */
export const SLIP_CONDITIONS = ['does', 'from', 'revokes'] as const;

export type Slip = Record<string, unknown>;

/** The slip's signed body: its fields, a missing one null, and each condition that is set. */
export function slipBody(slip: Slip): Slip {
  const body: Slip = Object.fromEntries(SLIP_FIELDS.map((k) => [k, slip[k] ?? null]));
  for (const k of SLIP_CONDITIONS) if (slip[k] !== undefined && slip[k] !== null) body[k] = slip[k];
  return body;
}

/** Python's `json.dumps(value, separators=(",", ":"), sort_keys=True, ensure_ascii=False)`, as
 *  `mantle.slip` reads a slip. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v === undefined ? null : v);
}

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The slip's decline, unsigned, as `mantle.slip.declining` makes it: no action, naming the
 *  slip's request, else the slip itself. */
export async function slipDeclining(slip: Slip): Promise<Slip> {
  const body = slipBody(slip);
  const request = body.does ?? { op: 'sign', args: await sha256Hex(canonical(body)) };
  return slipBody({ grantor: body.grantor, grantee: body.grantee, on: body.on, actions: [],
                    until: body.until, does: request });
}

/** A signed slip's digest, as `mantle.slip.digest`: what a revoke of it names. */
export function slipDigest(signed: Slip): Promise<string> {
  return sha256Hex(canonical({ ...slipBody(signed), sig: signed.sig ?? null }));
}

/** The revoke of a signed slip, unsigned, as `mantle.slip.revoke` makes it, for its grantor to
 *  sign: it ends the slip and every slip handed on from it. */
export async function slipRevoking(signed: Slip): Promise<Slip> {
  const body = slipBody(signed);
  return slipBody({ grantor: body.grantor, grantee: body.grantee, on: body.on, actions: [],
                    until: body.until, revokes: await slipDigest(signed) });
}

function words(v: unknown): string {
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
}

const two = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `iso` as the person reads it, in their own zone: 'today at 14:30', 'tomorrow at 02:48', or
 *  '18 Dec 2026 at 02:48'; a value that is no time is said as it is. */
export function whenWords(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  return `${at.getDate()} ${MONTHS[at.getMonth()]} ${at.getFullYear()} at ${time}`;
}

/** The titles of the artifacts a stored slip is on, by id, as far as the person can read them. */
export async function slipNames(content: string): Promise<Record<string, string>> {
  let on: unknown;
  try { on = (JSON.parse(content) as Slip).on; } catch { return {}; }
  const ids = (Array.isArray(on) ? on : [on]).map((v) => String(v ?? '')).filter(Boolean);
  const named = await Promise.all(ids.map(async (id) => {
    try {
      const a = await getArtifact(id);
      const ctx = JSON.parse(a.context || '{}') as { title?: unknown };
      return [id, String(ctx.title || a.name || '')] as const;
    } catch { return [id, ''] as const; }
  }));
  return Object.fromEntries(named.filter(([, title]) => title));
}

/** What a stored slip allows, in one sentence a person reads before signing it: the artifacts it is
 *  on by their titles where `names` has them, its end in the person's own time, and its uses. */
export function slipTerms(content: string, names: Record<string, string> = {}, now: Date = new Date()): string {
  let slip: Slip = {};
  try {
    slip = JSON.parse(content) as Slip;
  } catch {
    return 'This slip cannot be read.';
  }
  const until = slip.until ? ` until ${whenWords(String(slip.until), now)}` : '';
  const uses = slip.uses === 1 ? ', once' : slip.uses ? `, at most ${String(slip.uses)} times` : '';
  const on = (Array.isArray(slip.on) ? slip.on : slip.on ? [slip.on] : []).map((id) => names[String(id)] || String(id));
  const op = (slip.does as { op?: unknown } | undefined)?.op;
  if (slip.revokes) return `It ends the slip ${String(slip.revokes).slice(0, 12)} and every slip handed on from it.`;
  if (!words(slip.actions) && op) return `It declines ${words(slip.grantee) || 'no one named'}'s ${String(op)} on ${words(slip.on)}.`;
  const what = op ? `, for ${String(op)}` : '';
  return `It lets ${words(slip.grantee) || 'no one named'} ${words(slip.actions) || 'do nothing named'} `
    + `on ${words(on) || 'nothing named'}${what}${until}${uses}.`;
}

function b64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The slip signed by the person's passkey at Origin: resolves only with the slip it was asked to
 *  sign, or its decline, carrying a passkey assertion. Origin's window opens at once, inside the
 *  tap that asked for it, so a phone's browser lets it open. `answer` (a swipe's) has the page show
 *  that answer's button alone. */
export function signSlipAtOrigin(slip: Slip, answer?: 'approve' | 'decline'): Promise<Slip> {
  const body = slipBody(slip);
  const declining = slipDeclining(body);
  const want = JSON.stringify(body);
  return askOrigin(
    { slip: b64url(want), ...(answer ? { answer } : {}) },
    async (data) => {
      const got = data.slip as Slip | undefined;
      const webauthn = (got?.sig as { webauthn?: Record<string, unknown> } | undefined)?.webauthn;
      if (data.type !== 'agience.slip-signed' || !got) return undefined;
      const answers: Slip[] = [body, await declining];
      const answered = answers.find((b) => JSON.stringify(slipBody(got)) === JSON.stringify(b));
      if (!answered || !webauthn || typeof webauthn.credential_id !== 'string'
          || typeof webauthn.signature !== 'string') {
        return undefined;
      }
      return { ...answered, sig: { webauthn } };
    },
    '/slip',
  );
}

/** Sign the slip stored on artifact `artifactId` and save the signed slip on it, at the version
 *  read: a slip changed meanwhile is not overwritten. */
export async function signStoredSlip(artifactId: string): Promise<Slip> {
  const { artifact, etag } = await readArtifactVersion(artifactId);
  const signed = await signSlipAtOrigin(JSON.parse(artifact.content || '{}') as Slip);
  await updateArtifactAtVersion(artifactId, { content: JSON.stringify(signed) }, etag);
  return signed;
}

/** Answer the slip `slip`, stored unsigned on artifact `artifactId` at version `etag`: the person
 *  signs it, or its decline, at Origin, and the signed answer is saved on the artifact at that
 *  version. Origin's window opens inside the tap. */
export async function answerStoredSlip(artifactId: string, slip: Slip, etag: string,
                                       answer?: 'approve' | 'decline'): Promise<Slip> {
  const signed = await signSlipAtOrigin(slip, answer);
  await updateArtifactAtVersion(artifactId, { content: JSON.stringify(signed) }, etag);
  return signed;
}
