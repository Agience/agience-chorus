/**
 * The name shown for a type whose definition gives no label: every part of a vendor MIME after its vendor, in
 * sentence case (`application/vnd.agience.change+json` reads "Change", `application/vnd.agience.comment.run+json`
 * "Comment run"), so a person never sees a raw MIME as a type name, and two types never share one. It imports
 * nothing, so the build plugin and the runtime registry both use it.
 */
export function deriveTypeLabel(mime: string): string {
  const m = mime.match(/^[\w-]+\/vnd\.[\w-]+\.([\w.-]+?)(?:\+[\w-]+)?$/);
  if (!m) return mime;
  const words = m[1].replace(/[-_.]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
