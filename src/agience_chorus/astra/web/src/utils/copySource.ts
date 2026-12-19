/**
 * Where a copy came from, so a paste of the same text names it (FR-044): a paste of text copied out of an artifact
 * is recorded as pasted from that artifact, which the claim check counts as the author's own when they own it.
 *
 * A copy or cut inside an element marked `data-artifact-id` notes that id and the copied text, in this page. A paste
 * whose text is the noted text (whitespace aside) takes the artifact as its source; any other paste is from the
 * clipboard.
 */
import type { Source } from './pasteRanges';

let last: { id: string; text: string } | null = null;
let watching = false;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The text a copy or cut takes from `target`: a text field's selection, else the document's. */
export function copiedText(target: EventTarget | null): string {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    const { selectionStart: s, selectionEnd: e, value } = target;
    return s != null && e != null ? value.slice(s, e) : '';
  }
  return typeof window === 'undefined' ? '' : window.getSelection()?.toString() ?? '';
}

/** Note that `text` was copied out of artifact `id`. */
export function noteCopy(id: string, text: string): void {
  if (!id || !norm(text)) return;
  last = { id, text: norm(text) };
}

/** The source of a paste of `text`: the artifact it was copied out of, or null when it was not. */
export function sourceOfPaste(text: string): Source | null {
  return last && norm(text) && norm(text) === last.text ? { artifact: last.id } : null;
}

function onCopy(e: Event): void {
  const node = e.target as Node | null;
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const host = el?.closest('[data-artifact-id]');
  const id = host?.getAttribute('data-artifact-id');
  if (id) noteCopy(id, copiedText(e.target));
}

/** Watch every copy and cut in the document, once. */
export function watchCopies(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('cut', onCopy, true);
}
