/**
 * FR-004: a person's Inbox lists the invites that name them from Origin's own list, read in their
 * Origin session, so an invite made before they proved their address shows once they have. Accept
 * and decline are taken in the same session, by the invite's id; nothing is recorded at Mantle.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sessionMock = vi.fn()
vi.mock('../authority', () => ({ session: (...a: unknown[]) => sessionMock(...a) }))

import { actOnInvite, offeredInvites } from '../invites'

beforeEach(() => { sessionMock.mockReset() })

describe('invites', () => {
  it('lists the invites Origin holds for the person, each by its own id', async () => {
    sessionMock.mockResolvedValue({ invites: [
      { invite_id: 'inv-1', resource_id: 'W', resource_name: 'Party', actions: ['read'], from: 'Ann' },
      { invite_id: 'inv-2', resource_id: 'X', from: 'Bob' }] })
    expect(await offeredInvites()).toEqual([
      { id: 'inv-1', invite_id: 'inv-1', resource_id: 'W', resource_name: 'Party', actions: ['read'], from: 'Ann' },
      { id: 'inv-2', invite_id: 'inv-2', resource_id: 'X', actions: [], from: 'Bob' }])
    expect(sessionMock).toHaveBeenCalledWith('GET', '/invites/incoming')
  })

  it('lists none when Origin holds none', async () => {
    sessionMock.mockResolvedValue({})
    expect(await offeredInvites()).toEqual([])
  })

  it('accepts and declines in the Origin session', async () => {
    sessionMock.mockResolvedValue({ grant_id: 'g1' })
    expect(await actOnInvite('inv-1', 'accept')).toEqual({ grant_id: 'g1' })
    expect(sessionMock).toHaveBeenCalledWith('POST', '/invites/inv-1/accept')
    await actOnInvite('inv/2', 'decline')
    expect(sessionMock).toHaveBeenLastCalledWith('POST', '/invites/inv%2F2/decline')
  })
})
