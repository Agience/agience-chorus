/**
 * Every component module is imported by the app. A component nothing imports is a second version
 * of live behaviour that no one sees, and its tests keep it looking alive; it is removed, not
 * kept. A test does not count as a use.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const COMPONENTS = join(SRC, 'components');
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];

function isTest(path: string): boolean {
  return /[\\/]__tests__[\\/]/.test(path) || /\.(test|spec|stories)\.[jt]sx?$/.test(path);
}

function modules(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...modules(p));
    else if (EXTENSIONS.some((e) => name.endsWith(e)) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** The file a specifier names, from the file that names it; null for a package. */
function resolveSpecifier(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else return null;
  const candidates = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => join(base, 'index' + e))];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

function imported(): Set<string> {
  const seen = new Set<string>();
  for (const file of modules(SRC).filter((f) => !isTest(f))) {
    for (const m of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const target = resolveSpecifier(file, m[1]);
      if (target && target !== file) seen.add(target);
    }
  }
  return seen;
}

describe('every component module is imported by the app', () => {
  it('names no component module that only tests import', () => {
    const used = imported();
    const unused = modules(COMPONENTS)
      .filter((f) => !isTest(f) && !used.has(f))
      .map((f) => relative(SRC, f).split('\\').join('/'))
      .sort();
    expect(unused, 'remove these, or import them where they are used').toEqual([]);
  });
});
