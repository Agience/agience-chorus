/**
 * Recovery is the person's own (architecture §61). A new passkey's secret opens nothing until the
 * key is wrapped under it: Mantle answers 409 `secret_refused`. The app then asks once for the
 * recovery code, opens with it, and wraps the key under the passkey's secret in the same call.
 *
 * - A right code opens, and the passkey's secret is sent as `add_secret` on that one open.
 * - A typed code is read with spaces and case ignored; one of the wrong length is refused plainly.
 * - A wrong code says so and adds nothing; skipping leaves the key closed.
 * - A node that keeps no keys in the person's custody (a plain 409) asks nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import axios from 'axios'
import type { ReactNode } from 'react'

const recovery = Buffer.alloc(32, 0x5a)
const posted: Array<[string, { secret: string; add_secret?: string }]> = []
let custodyHere = true
vi.mock('../../api/api', () => ({
  post: vi.fn(async (url: string, body: { secret: string; add_secret?: string }) => {
    posted.push([url, body])
    const detail = custodyHere ? { error: 'secret_refused', message: 'that secret opens none' } : 'no custody here'
    if (!custodyHere || body.secret !== recovery.toString('base64')) {
      throw new axios.AxiosError('conflict', '409', undefined, undefined,
        { status: 409, data: { detail }, statusText: '', headers: {}, config: {} as never })
    }
    return { existed: true, secrets: 2 }
  }),
}))

afterEach(() => {
  posted.length = 0
  custodyHere = true
  sessionStorage.clear()
  vi.resetModules()
})

const passkeyB64u = Buffer.alloc(32, 0xfb).toString('base64url')
const passkeyB64 = Buffer.alloc(32, 0xfb).toString('base64')

function base32(bytes: Buffer): string {
  const bits = Array.from(bytes, (b) => b.toString(2).padStart(8, '0')).join('').padEnd(260, '0')
  return bits.match(/.{5}/g)!.map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(c, 2)]).join('')
    .replace(/(.{4})(?!$)/g, '$1 ')
}

describe('a passkey whose secret opens nothing', () => {
  it('asks for the recovery code, opens with it and adds the passkey in the same call', async () => {
    const { askForCodeToOpen, openCustody } = await import('../custody')
    const ask = vi.fn(async () => base32(recovery).toLowerCase().replace(/ /g, '  '))
    askForCodeToOpen(ask)
    expect(await openCustody(passkeyB64u)).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask).toHaveBeenCalledWith(null)
    expect(posted).toHaveLength(2)
    expect(posted[1]).toEqual(['/custody/open',
      { secret: recovery.toString('base64'), for_s: 12 * 3600, add_secret: passkeyB64 }])
    expect(sessionStorage.getItem('custody_open')).toBe('1')
  })

  it('says a wrong code is wrong, adds nothing, and lets the person skip', async () => {
    const { askForCodeToOpen, openCustody } = await import('../custody')
    const ask = vi.fn().mockResolvedValueOnce(base32(Buffer.alloc(32, 1))).mockResolvedValueOnce(null)
    askForCodeToOpen(ask)
    expect(await openCustody(passkeyB64u)).toBe(false)
    expect(ask.mock.calls).toEqual([[null], ['wrong']])
    expect(posted).toHaveLength(2)                        // the passkey's open, the wrong code's
    expect(sessionStorage.getItem('custody_open')).toBeNull()
  })

  it('refuses a code of the wrong length plainly, without sending it', async () => {
    const { askForCodeToOpen, openCustody } = await import('../custody')
    const ask = vi.fn().mockResolvedValueOnce('ABCD EFGH').mockResolvedValueOnce(base32(recovery))
    askForCodeToOpen(ask)
    expect(await openCustody(passkeyB64u)).toBe(true)
    expect(ask.mock.calls).toEqual([[null], ['unread']])
    expect(posted).toHaveLength(2)
  })

  it('asks nothing on a node that keeps no keys in the person\'s custody', async () => {
    custodyHere = false
    const { askForCodeToOpen, openCustody } = await import('../custody')
    const ask = vi.fn(async () => null)
    askForCodeToOpen(ask)
    expect(await openCustody(passkeyB64u)).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(posted).toHaveLength(1)
  })

  it('is asked in the existing dialog, which says when a code was wrong', async () => {
    const { ConfirmContext } = await import('@/context/dialog/ConfirmContext')
    const { default: RecoveryCodePrompt } = await import('../RecoveryCodePrompt')
    const { RECOVERY_WORDS } = await import('../recoveryWords')
    const { openCustody } = await import('../custody')
    const confirm = vi.fn(async (o: { customContent?: ReactNode }) => {
      render(<>{o.customContent}</>)
      const typed = confirm.mock.calls.length === 1 ? base32(Buffer.alloc(32, 1)) : base32(recovery)
      fireEvent.change(screen.getAllByLabelText(RECOVERY_WORDS.field).pop()!, { target: { value: typed } })
      return true
    })
    render(<ConfirmContext.Provider value={{ confirm }}><RecoveryCodePrompt /></ConfirmContext.Provider>)
    expect(await openCustody(passkeyB64u)).toBe(true)
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: RECOVERY_WORDS.title, description: RECOVERY_WORDS.why })
    await waitFor(() => expect(confirm.mock.calls[1][0]).toMatchObject({ description: RECOVERY_WORDS.wrong }))
    expect(posted[2][1].add_secret).toBe(passkeyB64)
  })
})
