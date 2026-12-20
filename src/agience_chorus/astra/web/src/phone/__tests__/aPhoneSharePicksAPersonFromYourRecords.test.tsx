import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Share picks a person from your records (Pharos architecture 59): typing a name offers the people whose record
// holds it, and picking one shares to that person once Origin has said what it holds; a new address makes the
// person record first, so the next share finds them by name.
const { ROLES, grants, createGrant, deleteGrant } = vi.hoisted(() => ({
  ROLES: [{ name: 'viewer', actions: ['read'] }],
  grants: [] as Array<Record<string, unknown>>,
  createGrant: vi.fn(),
  deleteGrant: vi.fn(),
}));
const { findPeople, personFromEmail, shareToPerson } = vi.hoisted(() => ({
  findPeople: vi.fn(), personFromEmail: vi.fn(), shareToPerson: vi.fn(),
}));
vi.mock('@/api/people', () => ({ findPeople, personFromEmail, shareToPerson }));
vi.mock('@/api/collections', async (orig) => ({
  ...(await orig<typeof import('@/api/collections')>()),
  listRoles: async () => ROLES,
  listGrants: async () => grants.slice(),
  markMembers: async (_id: string, gs: never[]) => gs,
  createGrant,
  deleteGrant,
}));
vi.mock('@/api/artifacts', async (orig) => ({
  ...(await orig<typeof import('@/api/artifacts')>()),
  getArtifact: async (id: string) => ({
    id, context: { title: 'Field notes', content_type: 'text/markdown' }, allowed_actions: ['read', 'share'],
  }),
}));
vi.mock('@/api/authority', async (orig) => ({
  ...(await orig<typeof import('@/api/authority')>()),
  previewOf: async (id: string) => ({ resource_id: id, parents: [], grantees: [], preview: 'p1' }),
  resendInviteAtOrigin: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me-1', name: 'Me' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ShareSheet from '../ShareSheet';

const BO = { id: 'p-bo', name: 'Bo Lee' };

describe('Share on the phone picks a person from your records', () => {
  beforeEach(() => {
    grants.length = 0;
    findPeople.mockReset().mockImplementation(async (q: string) => ('Bo Lee'.toLowerCase().includes(q.toLowerCase()) ? [BO] : []));
    personFromEmail.mockReset().mockImplementation(async (e: string) => ({ id: 'p-new', name: e }));
    shareToPerson.mockReset().mockResolvedValue([{}]);
    createGrant.mockReset().mockResolvedValue({});
  });

  it('offers the people whose name holds what is typed, and a pick shares to that person', async () => {
    render(<ShareSheet artifactId="a-1" onClose={() => {}} />);
    await screen.findByText('No one else yet.');
    fireEvent.change(screen.getByLabelText('Name or email'), { target: { value: 'bo' } });
    const pick = await screen.findByTestId('phone-share-person');
    expect(pick.textContent).toBe('Bo Lee');
    expect((screen.getByRole('button', { name: 'Invite' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect((pick as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(pick);
    await screen.findByTestId('phone-share-confirm');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send invite' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(shareToPerson).toHaveBeenCalledWith('a-1', BO,
      expect.objectContaining({ actions: ['read'], preview: 'p1' }), false));
    expect(personFromEmail).not.toHaveBeenCalled();
    expect(createGrant).not.toHaveBeenCalled();
  });

  it('a new address makes the person record, and the share goes to it', async () => {
    render(<ShareSheet artifactId="a-1" onClose={() => {}} />);
    await screen.findByText('No one else yet.');
    fireEvent.change(screen.getByLabelText('Name or email'), { target: { value: 'Cy@Example.com' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Invite' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    await screen.findByTestId('phone-share-confirm');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send invite' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(personFromEmail).toHaveBeenCalledWith('cy@example.com', 'me-1'));
    expect(shareToPerson).toHaveBeenCalledWith('a-1', { id: 'p-new', name: 'cy@example.com' },
      expect.objectContaining({ actions: ['read'] }), false);
  });
});
