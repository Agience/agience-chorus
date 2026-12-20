import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildDefinitions } from '../content-types-plugin';

// The types built into the app keep the marks the registry selects by: `everyday` (Create's list) and
// `audience` (search leaves out the platform's types).
describe('a built type keeps its everyday and audience marks', () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

  const root = (types: Record<string, object>) => {
    const r = mkdtempSync(join(tmpdir(), 'types-'));
    roots.push(r);
    for (const [ct, def] of Object.entries(types)) {
      mkdirSync(join(r, ct), { recursive: true });
      writeFileSync(join(r, ct, 'type.json'), JSON.stringify(def));
    }
    return r;
  };

  it('carries the marks from type.json, and leaves them out where a type has none', () => {
    const r = root({
      'text/markdown': { audience: 'person', ui: { label: 'Note', creatable: true, everyday: true } },
      'text/x-log': { audience: 'platform', ui: { label: 'Log', creatable: true } },
      'text/x-bare': { ui: { label: 'Bare' } },
    });
    const by = Object.fromEntries(buildDefinitions([r]).map((t) => [t.content_type, t]));
    expect([by['text/markdown'].everyday, by['text/markdown'].audience]).toEqual([true, 'person']);
    expect([by['text/x-log'].everyday, by['text/x-log'].audience]).toEqual([undefined, 'platform']);
    expect([by['text/x-bare'].everyday, by['text/x-bare'].audience]).toEqual([undefined, undefined]);
  });
});
