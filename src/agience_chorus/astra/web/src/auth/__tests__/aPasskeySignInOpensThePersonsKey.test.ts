/**
 * Key custody (architecture §61): a passkey sign-in hands the app the passkey's custody secret, and
 * the app opens the person's key at Mantle with it for the sign-in, closing it on sign-out.
 *
 * - The secret goes to Mantle as standard base64, for a working day. Mantle opens it for the sign-in
 *   the request comes from (the Origin session its token names), so the app names no holder.
 * - That it is open is kept in the tab's session storage, so a reloaded page still closes it.
 * - A node that keeps keys in its own custody answers 409: nothing is said and nothing is closed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const posted: Array<[string, unknown]> = []
let answer: () => Promise<unknown> = async () => ({ existed: true })
vi.mock('../../api/api', () => ({
  post: vi.fn(async (url: string, body: unknown) => {
    posted.push([url, body])
    return answer()
  }),
}))

afterEach(() => {
  posted.length = 0
  sessionStorage.clear()
  answer = async () => ({ existed: true })
  vi.resetModules()
})

const secretB64u = Buffer.alloc(32, 0xfb).toString('base64url')

describe("a passkey sign-in's custody secret", () => {
  it("opens the person's key at Mantle for the sign-in, and sign-out closes it", async () => {
    const { openCustody, closeCustody, OPEN_FOR_S } = await import('../custody')
    expect(await openCustody(secretB64u)).toBe(true)
    const [url, body] = posted[0] as [string, { secret: string; holder?: string; for_s: number }]
    expect(url).toBe('/custody/open')
    expect(Buffer.from(body.secret, 'base64')).toEqual(Buffer.alloc(32, 0xfb))
    expect(body.secret).toMatch(/^[A-Za-z0-9+/]+=*$/)
    expect(body.for_s).toBe(OPEN_FOR_S)
    expect(body.holder).toBeUndefined()
    await closeCustody()
    expect(posted[1]).toEqual(['/custody/close', {}])
  })

  it('a reloaded page closes the key the sign-in opened', async () => {
    const first = await import('../custody')
    await first.openCustody(secretB64u)
    vi.resetModules()                                    // the page reloads
    const { closeCustody } = await import('../custody')
    await closeCustody()
    expect(posted[1]).toEqual(['/custody/close', {}])
    await closeCustody()                                 // closed once
    expect(posted).toHaveLength(2)
  })

  it('changes nothing on a node that keeps keys in its own custody', async () => {
    const axios = (await import('axios')).default
    answer = async () => {
      throw new axios.AxiosError('conflict', '409', undefined, undefined,
        { status: 409, data: {}, statusText: '', headers: {}, config: {} as never })
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { openCustody, closeCustody } = await import('../custody')
    expect(await openCustody(secretB64u)).toBe(false)
    expect(warn).not.toHaveBeenCalled()
    await closeCustody()
    expect(posted).toHaveLength(1)
  })
})
