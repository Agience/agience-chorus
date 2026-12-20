/**
 * Recovery is the person's own (architecture §61). When Mantle answers that one secret alone opens
 * the person's key (`secrets: 1`), the app makes a recovery code, shows it once until the person
 * confirms they saved it, and only then wraps the key under it (`add_secret` on the same open).
 *
 * - The code is 32 random bytes, shown as base32 in groups of four, and it is the secret sent.
 * - Nothing is sent until the person confirms, and nothing of it is kept in the browser.
 * - A person whose key two or more secrets open is not asked.
 * - The dialog comes back until the person confirms they saved the code.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'

const posted: Array<[string, { secret: string; add_secret?: string }]> = []
let secrets = 1
vi.mock('../../api/api', () => ({
  post: vi.fn(async (url: string, body: { secret: string; add_secret?: string }) => {
    posted.push([url, body])
    return { existed: true, secrets: body.add_secret ? secrets + 1 : secrets }
  }),
}))

afterEach(() => {
  posted.length = 0
  secrets = 1
  sessionStorage.clear()
  localStorage.clear()
  vi.resetModules()
})

const secretB64u = Buffer.alloc(32, 0xfb).toString('base64url')

function base32Bytes(code: string): Buffer {
  const bits = Array.from(code.replace(/ /g, ''), (c) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
}

describe('a key one secret alone opens', () => {
  it('gets a recovery code, wrapped under it only once the person has saved it', async () => {
    const { askForRecoveryCode, openCustody } = await import('../custody')
    let saved: () => void = () => undefined
    const shown: string[] = []
    askForRecoveryCode((code) => {
      shown.push(code)
      return new Promise<void>((resolve) => { saved = resolve })
    })
    const opening = openCustody(secretB64u)
    await waitFor(() => expect(shown).toHaveLength(1))
    expect(shown[0]).toMatch(/^([A-Z2-7]{4} ){12}[A-Z2-7]{4}$/)
    expect(posted).toHaveLength(1)                       // nothing sent before it is saved
    saved()
    expect(await opening).toBe(true)
    const [url, body] = posted[1]
    expect(url).toBe('/custody/open')
    expect(Buffer.from(body.secret, 'base64')).toEqual(Buffer.alloc(32, 0xfb))
    expect(Buffer.from(body.add_secret!, 'base64')).toEqual(base32Bytes(shown[0]))
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain(body.add_secret)
  })

  it('is not asked again once two secrets open it', async () => {
    secrets = 2
    const { askForRecoveryCode, openCustody } = await import('../custody')
    const show = vi.fn(async () => undefined)
    askForRecoveryCode(show)
    expect(await openCustody(secretB64u)).toBe(true)
    expect(show).not.toHaveBeenCalled()
    expect(posted).toHaveLength(1)
  })

  it('shows the code again until the person confirms they saved it', async () => {
    const { ConfirmContext } = await import('@/context/dialog/ConfirmContext')
    const { default: RecoveryCodePrompt } = await import('../RecoveryCodePrompt')
    const { openCustody } = await import('../custody')
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<ConfirmContext.Provider value={{ confirm }}><RecoveryCodePrompt /></ConfirmContext.Provider>)
    expect(await openCustody(secretB64u)).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(confirm.mock.calls[1][0]).toEqual(confirm.mock.calls[0][0])
    expect(posted[1][1].add_secret).toBeDefined()
  })
})
