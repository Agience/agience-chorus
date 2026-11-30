/**
 * On a touch screen every control is at least 44 px each way. The rule is one stylesheet rule
 * outside the Tailwind layers, so a size utility on a control (h-4, w-6) cannot undo it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(join(__dirname, '..', 'index.css'), 'utf8');

function coarseBlock(): string {
  const at = CSS.indexOf('@media (pointer: coarse)');
  expect(at).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = CSS.indexOf('{', at); i < CSS.length; i++) {
    if (CSS[i] === '{') depth++;
    if (CSS[i] === '}' && --depth === 0) return CSS.slice(at, i + 1);
  }
  throw new Error('unclosed @media (pointer: coarse) block');
}

/** How many @layer blocks are open at pos: each open brace is pushed, marked when it opens a layer. */
function layerDepthAt(pos: number): number {
  const stack: boolean[] = [];
  for (const m of CSS.slice(0, pos).matchAll(/@layer[^{;]*\{|\{|\}/g)) {
    if (m[0] === '}') stack.pop();
    else stack.push(m[0].startsWith('@layer'));
  }
  return stack.filter(Boolean).length;
}

describe('touch targets meet the tap size', () => {
  it('every control kind gets 44 px min width and height on a coarse pointer', () => {
    const block = coarseBlock();
    for (const sel of ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
      '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]', '[role="checkbox"]',
      '[role="switch"]']) {
      expect(block).toContain(sel);
    }
    expect(block).toMatch(/min-width:\s*44px/);
    expect(block).toMatch(/min-height:\s*44px/);
  });

  it('the rule sits outside every @layer', () => {
    expect(layerDepthAt(CSS.indexOf('@media (pointer: coarse)'))).toBe(0);
  });
});
