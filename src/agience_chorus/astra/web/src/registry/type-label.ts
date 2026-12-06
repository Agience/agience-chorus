/**
 * The name shown for a type whose definition gives no label: the last part of a vendor MIME in sentence case
 * (`application/vnd.agience.change+json` reads "Change"), so a person never sees a raw MIME as a type name. It imports
 * nothing, so the build plugin and the runtime registry both use it.
 */
export function deriveTypeLabel(mime: string): string {
  const m = mime.match(/^[\w-]+\/vnd\.(?:[\w-]+\.)*([\w-]+?)(?:\+[\w-]+)?$/);
  if (!m) return mime;
  const words = m[1].replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
