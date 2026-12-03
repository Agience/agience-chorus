import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { devConfigJs } from '../dev-config'

type Handler = (req: { url?: string }, res: Res, next: () => void) => void
interface Res { headers: Record<string, string>; body?: string; setHeader(k: string, v: string): void; end(b: string): void }

function mount(path: string | undefined): Handler | undefined {
  let handler: Handler | undefined
  const server = { middlewares: { use: (h: Handler) => { handler = h } } }
  const plugin = devConfigJs(path)
  ;(plugin.configureServer as (s: unknown) => void)(server)
  return handler
}

function res(): Res {
  return { headers: {}, setHeader(k, v) { this.headers[k] = v }, end(b) { this.body = b } }
}

describe('devConfigJs', () => {
  it('serves the named file at /config.js, read on each request', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'devcfg-')), 'config.js')
    writeFileSync(f, 'window.__AGIENCE_CONFIG__ = {a: 1}')
    const h = mount(f)!
    const r = res()
    h({ url: '/config.js?v=1' }, r, () => { throw new Error('passed on') })
    expect(r.body).toBe('window.__AGIENCE_CONFIG__ = {a: 1}')
    expect(r.headers['Cache-Control']).toBe('no-store')
    writeFileSync(f, 'window.__AGIENCE_CONFIG__ = {a: 2}')
    const r2 = res()
    h({ url: '/config.js' }, r2, () => {})
    expect(r2.body).toBe('window.__AGIENCE_CONFIG__ = {a: 2}')
  })

  it('passes every other path on', () => {
    const h = mount(join(tmpdir(), 'unused.js'))!
    let passed = false
    h({ url: '/config.json' }, res(), () => { passed = true })
    expect(passed).toBe(true)
  })

  it('mounts nothing when no file is named, and never applies to a build', () => {
    expect(mount(undefined)).toBeUndefined()
    expect(devConfigJs('x').apply).toBe('serve')
  })
})
