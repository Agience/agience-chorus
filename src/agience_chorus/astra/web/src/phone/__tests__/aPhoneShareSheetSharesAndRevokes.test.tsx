import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Share on the phone (B-9268): the sheet lists who has the artifact, each share a grant the person can revoke,
// and adds a person by email once Origin has said what it holds. It draws the same state as the desktop dialog.
const { ROLES, grants, createGrant, deleteGrant } = vi.hoisted(() => ({
  ROLES: [{ name: 'viewer', actions: ['read'] }],
  grants: [] as Array<Record<string, unknown>>,
  createGrant: vi.fn(),
  deleteGrant: vi.fn(),
}));
// A share goes to a person record: a new address makes one, and the share to it is the invite.
vi.mock('@/api/people', async () => {
  const c = await import('@/api/collections');
  return {
    findPeople: async () => [],
    personFromEmail: async (e: string) => ({ id: `p-${e}`, name: e }),
    shareToPerson: async (rid: string, p: { name: string }, input: Record<string, unknown>) =>
      [await c.createGrant(rid, { ...input, grantee_type: 'invite', target_entity: p.name, target_entity_type: 'email' })],
  };
});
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

describe('the phone Share sheet', () => {
  beforeEach(() => {
    grants.length = 0;
    grants.push({ id: 'g-ann', grantee_id: 'ann', name: 'Ann', mark: 'member', resource_id: 'a-1' });
    createGrant.mockReset().mockResolvedValue({});
    deleteGrant.mockReset().mockResolvedValue(undefined);
  });

  it('shows who has it, and revokes a share', async () => {
    render(<ShareSheet artifactId="a-1" onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText('Share Field notes')).toBeTruthy());
    const ann = await screen.findByText('Ann');
    expect(ann).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(deleteGrant).toHaveBeenCalledWith(expect.objectContaining({ id: 'g-ann' })));
  });

  it('adds a person by email once Origin says what it holds', async () => {
    render(<ShareSheet artifactId="a-1" onClose={() => {}} />);
    await screen.findByText('Ann');
    fireEvent.change(screen.getByLabelText('Name or email'), { target: { value: 'Bob@Example.com' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Invite' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    await screen.findByTestId('phone-share-confirm');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send invite' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(createGrant).toHaveBeenCalledWith('a-1', expect.objectContaining({
      grantee_type: 'invite', target_entity: 'bob@example.com', actions: ['read'], preview: 'p1' })));
  });
});
