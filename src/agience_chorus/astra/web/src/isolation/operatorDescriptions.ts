import { getListedArtifact } from '@/api/artifacts';
import { heldPerson } from '@/auth/mantleToken';
import { ARTIFACT_CHANGED_EVENT, changeOf } from '@/constants/strings';
import { safeParseArtifactContext } from '@/utils/artifactContext';
import { OPERATOR_CONTENT_TYPE } from '@/utils/content-type';

export type OperatorDescription = { title: string; description: string; input_schema: unknown };

/** How long a description is kept in the tab's session storage. */
export const OPERATOR_DESCRIPTION_MS = 15 * 60 * 1000;

const PREFIX = 'operator-description:';

/** Each operator's description, read once: every transform card asks for the same operators on
 *  each render and each page load, and reading them again each time flooded the server until it
 *  refused them (429). Kept in memory for the page and in the tab's session storage, for the
 *  person signed in, for OPERATOR_DESCRIPTION_MS, so a reload reads none again. One that does not
 *  read is not kept, so it is tried again; a saved change to an operator drops its entry. */
const operatorDescriptions = new Map<string, Promise<OperatorDescription | null>>();

type Kept = { until: number; d: OperatorDescription | null };

function slot(id: string): string | null {
  const person = heldPerson();
  return person ? `${PREFIX}${person}:${id}` : null;
}

function kept(id: string): Kept | null {
  const key = slot(id);
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    const k = raw ? JSON.parse(raw) as Kept : null;
    return k && typeof k.until === 'number' && k.until > Date.now() ? k : null;
  } catch {
    return null;
  }
}

function keep(id: string, d: OperatorDescription | null): void {
  const key = slot(id);
  if (!key) return;
  try { sessionStorage.setItem(key, JSON.stringify({ until: Date.now() + OPERATOR_DESCRIPTION_MS, d })); }
  catch { /* storage full or unavailable: memory still holds it */ }
}

function drop(id: string): void {
  operatorDescriptions.delete(id);
  try {
    for (const k of Object.keys(sessionStorage)) {
      if (k.startsWith(PREFIX) && k.endsWith(`:${id}`)) sessionStorage.removeItem(k);
    }
  } catch { /* none */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener(ARTIFACT_CHANGED_EVENT, (e) => {
    const change = changeOf(e);
    if (change) drop(change.id);
  });
}

/** The operator `id`'s title, description and input form, or null when it is not an operator. */
export function describeOperator(id: string): Promise<OperatorDescription | null> {
  let got = operatorDescriptions.get(id);
  if (got) return got;
  const k = kept(id);
  if (k) {
    got = Promise.resolve(k.d);
  } else {
    // Lumen lists operators from the current store, so they are read where it found them.
    got = getListedArtifact(id).then((doc) => {
      let d: OperatorDescription | null = null;
      if (doc.content_type === OPERATOR_CONTENT_TYPE) {
        const c = safeParseArtifactContext(doc.context) as Record<string, unknown>;
        d = {
          title: typeof c.title === 'string' ? c.title : '',
          description: typeof c.description === 'string' ? c.description.slice(0, 300) : '',
          input_schema: c.input_schema && typeof c.input_schema === 'object' ? c.input_schema : {},
        };
      }
      keep(id, d);
      return d;
    });
    const p = got;
    p.catch(() => { if (operatorDescriptions.get(id) === p) operatorDescriptions.delete(id); });
  }
  operatorDescriptions.set(id, got);
  return got;
}

/** Forget every operator description read: the page's and the tab's (for tests, and sign-out). */
export function forgetOperatorDescriptions(): void {
  operatorDescriptions.clear();
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch { /* none */ }
}

/** Forget what this page read, keeping the tab's copy: what a reload starts from (for tests). */
export function forgetPageOperatorDescriptions(): void {
  operatorDescriptions.clear();
}
