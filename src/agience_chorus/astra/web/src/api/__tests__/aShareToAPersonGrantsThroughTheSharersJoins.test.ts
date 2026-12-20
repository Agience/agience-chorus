/**
 * A share to a person (Pharos architecture 59): the people are the person records the sharer reads, found
 * by name; a new address makes a person with an unverified email handle and the sharer's same-as link;
 * a share grants to each verified sign-in through the sharer's join when they may grant, and otherwise,
 * or with no sign-in yet, invites each unverified address through its join.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { coreVisible, coreCreate, coreLink, get, makeGrant } = vi.hoisted(() => ({
  coreVisible: vi.fn(), coreCreate: vi.fn(), coreLink: vi.fn(), get: vi.fn(), makeGrant: vi.fn(),
}))
vi.mock('../core', () => ({ coreVisible, coreCreate, coreLink }))
vi.mock('../api', () => ({ get }))
vi.mock('../authority', () => ({ makeGrant }))

import { findPeople, personFromEmail, shareToPerson, HANDLE_TYPE, PERSON_TYPE, SAME_AS_TYPE } from '../people'

const BO = { id: 'p-bo', name: 'Bo' }
const INPUT = { actions: ['read'], preview: 'p1', resource_name: 'Plans' }

beforeEach(() => {
  for (const m of [coreVisible, coreCreate, coreLink, get, makeGrant]) m.mockReset()
  makeGrant.mockImplementation(async (_r: string, i: Record<string, unknown>) => ({ id: `g-${String(i.grantee_id ?? i.target_entity)}` }))
})

describe('people', () => {
  it('finds the person records the sharer reads by name', async () => {
    coreVisible.mockResolvedValue([{ id: 'p-bo', context: { title: 'Bo', name: 'Bo Lee' } },
                                   { id: 'p-x', context: '{"title":"Xi"}' }])
    expect(await findPeople('b')).toEqual([{ id: 'p-bo', name: 'Bo Lee' }, { id: 'p-x', name: 'Xi' }])
    expect(coreVisible).toHaveBeenCalledWith([PERSON_TYPE], 'read', 'b')
  })

  it('a new address makes a person, its unverified email handle and the sharer\'s same-as link', async () => {
    coreCreate.mockImplementation(async (b: { content_type: string }) => ({
      id: { [PERSON_TYPE]: 'p-1', [HANDLE_TYPE]: 'h-1', [SAME_AS_TYPE]: 'l-1' }[b.content_type] }))
    expect(await personFromEmail(' Cy@Example.com ', 'me')).toEqual({ id: 'p-1', name: 'cy@example.com' })
    expect(coreCreate).toHaveBeenCalledWith({ content_type: HANDLE_TYPE, container_id: 'p-1', context: expect.objectContaining(
      { channel: 'email', value: 'cy@example.com', verified: false }) })
    expect(coreCreate).toHaveBeenCalledWith({ content_type: SAME_AS_TYPE, container_id: 'p-1', context: expect.objectContaining(
      { relation: 'same-as', asserted_by: 'me' }) })
    expect(coreLink).toHaveBeenCalledWith('l-1', 'h-1', 'of')
    expect(coreLink).toHaveBeenCalledWith('l-1', 'p-1', 'to')
  })

  it('grants to each verified sign-in through its join when the sharer may grant', async () => {
    get.mockResolvedValue({ grantees: [{ principal: 'bob', via_link: 'l-s' }],
                            invitable: [{ channel: 'email', value: 'bo@x.test', via_link: 'l-e' }] })
    expect(await shareToPerson('doc', BO, INPUT, true)).toEqual([{ id: 'g-bob' }])
    expect(get).toHaveBeenCalledWith('/grants/to-person/p-bo')
    expect(makeGrant).toHaveBeenCalledTimes(1)
    expect(makeGrant).toHaveBeenCalledWith('doc', { ...INPUT, grantee_type: 'user', grantee_id: 'bob',
                                                    via_person: 'p-bo', via_link: 'l-s' })
  })

  it('invites each unverified address through its join otherwise, and refuses with neither', async () => {
    get.mockResolvedValue({ grantees: [{ principal: 'bob', via_link: 'l-s' }],
                            invitable: [{ channel: 'email', value: 'bo@x.test', via_link: 'l-e' },
                                        { channel: 'phone', value: '+1555', via_link: 'l-p' }] })
    await shareToPerson('doc', BO, INPUT, false)
    expect(makeGrant).toHaveBeenCalledTimes(1)
    expect(makeGrant).toHaveBeenCalledWith('doc', { ...INPUT, grantee_type: 'invite', target_entity: 'bo@x.test',
                                                    target_entity_type: 'email', via_person: 'p-bo', via_link: 'l-e' })
    get.mockResolvedValue({ grantees: [], invitable: [] })
    await expect(shareToPerson('doc', BO, INPUT, true)).rejects.toThrow(/no address to invite/)
  })
})
