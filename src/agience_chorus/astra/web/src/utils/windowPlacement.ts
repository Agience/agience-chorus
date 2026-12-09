export type WindowRect = { x: number; y: number; w: number; h: number };

/** Options for opening an artifact's window. `from` is the window it was opened from, if any. */
export type OpenArtifactOptions = { startInEditMode?: boolean; from?: WindowRect };

const GAP = 12;
const EDGE = 16;

/**
 * Where a window of size w×h goes so it does not cover the window it was opened from: to its right
 * when that fits on screen, else to its left, top edges aligned. Null when neither side has room;
 * the window then takes the usual cascade.
 */
export function besideRect(
  from: WindowRect,
  w: number,
  h: number,
  vw: number,
  vh: number,
): { x: number; y: number } | null {
  const y = Math.max(EDGE, Math.min(from.y, vh - h - EDGE));
  const right = from.x + from.w + GAP;
  if (right + w <= vw - EDGE) return { x: right, y };
  const left = from.x - GAP - w;
  if (left >= EDGE) return { x: left, y };
  return null;
}

/** The smallest a window is made while the screen has room for it. */
const MIN_W = 360;
const MIN_H = 260;
/** The space a window keeps from the screen's edges, and how much of its header stays on screen. */
const MARGIN = 8;
const HEADER_KEPT = 80;

/**
 * A window's rect fitted to a vw×vh screen: never wider than the screen less its margins, its right
 * edge (where Close is) always on screen, and its header never below the bottom. On a phone the
 * window takes the screen's width; on a wide screen it keeps its size and is only moved back in.
 */
export function fitRect(r: WindowRect, vw: number, vh: number): WindowRect {
  const w = Math.max(Math.min(MIN_W, vw - 2 * MARGIN), Math.min(r.w, vw - 2 * MARGIN));
  const h = Math.max(Math.min(MIN_H, vh - 2 * MARGIN), Math.min(r.h, vh - 2 * MARGIN));
  const x = Math.max(MARGIN, Math.min(r.x, vw - w - MARGIN));
  const y = Math.max(MARGIN, Math.min(r.y, vh - HEADER_KEPT));
  return { x, y, w, h };
}
