// @vitest-environment node
/**
 * The app reaches Origin at Origin's own address, in local development as deployed: Origin's pages
 * and a job grant posted to it are Origin's own, never this host's, and the dev server proxies
 * nothing.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const WEB = join(__dirname, '..', '..', '..')

function configAt(hostname: string): { originUri: string; mantleUri: string } {
  const window = { location: { hostname, protocol: 'http:' } } as Record<string, unknown>
  new Function('window', readFileSync(join(WEB, 'public', 'config.js'), 'utf8'))(window)
  return window.__AGIENCE_CONFIG__ as { originUri: string; mantleUri: string }
}

describe('Origin at its own address', () => {
  it('in local development, Origin is its own loopback port, not this host', () => {
    const cfg = configAt('localhost')
    expect(new URL(cfg.originUri).origin).toBe('http://localhost:8080')
  })

  it('deployed, Origin is its own host', () => {
    expect(configAt('my.agience.ai').originUri).toBe('http://origin.agience.ai')
  })

  it('the dev server proxies nothing', () => {
    expect(readFileSync(join(WEB, 'vite.config.ts'), 'utf8')).not.toMatch(/\bproxy\s*:/)
  })
})
