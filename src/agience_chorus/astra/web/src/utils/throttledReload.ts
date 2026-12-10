/** A reload that runs `run` at most once every `gapMs`, and never two at once: calls that come
 *  while one is waiting or running are folded into a single read after it, so a burst of changes
 *  costs one or two reads, not one each. A run that fails is the caller's to report; the next call
 *  runs again. */
export function throttledReload(run: () => Promise<unknown>, gapMs = 1000): () => void {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let pending = false;
  const fire = () => {
    timer = null;
    if (busy) { pending = true; return; }
    busy = true;
    last = Date.now();
    Promise.resolve()
      .then(run)
      .catch(() => undefined)
      .finally(() => {
        busy = false;
        if (pending) { pending = false; schedule(); }
      });
  };
  const schedule = () => {
    if (timer) return;
    if (busy) { pending = true; return; }
    timer = setTimeout(fire, Math.max(0, last + gapMs - Date.now()));
  };
  return schedule;
}
