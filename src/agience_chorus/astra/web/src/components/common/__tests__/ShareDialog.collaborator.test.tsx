import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Whether a person may invite is their own Share on the item, as the store answers it with the item.
// Mantle lists a resource's grants only to its creator or an admin of it, so a Collaborator, who holds
// Share, is refused the list and still invites.
let actions: string[] | undefined = undefined;
let listGrantsCalls = 0;
const { ROLES } = vi.hoisted(() => ({ ROLES: [
  { name: 'viewer', actions: ['read'] },
  { name: 'collaborator', actions: ['create', 'read', 'update', 'share'] },
] }));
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
  listGrants: () => {
    listGrantsCalls += 1;
    return Promise.reject(Object.assign(new Error('forbidden'), { response: { status: 403 } }));
  },
  markMembers: async (_id: string, gs: never[]) => gs,
  deleteGrant: vi.fn(),
  createGrant: vi.fn(),
}));
vi.mock('@/api/artifacts', async (orig) => ({
  ...(await orig<typeof import('@/api/artifacts')>()),
  getArtifact: async (id: string) => ({
    id, context: { title: 'Field notes', content_type: 'application/vnd.agience.workspace+json' },
    allowed_actions: actions,
  }),
}));
vi.mock('@/api/authority', async (orig) => ({
  describeParent: ((await orig()) as { describeParent: unknown }).describeParent,
  describeItem: ((await orig()) as { describeItem: unknown }).describeItem,
  describeGrantee: ((await orig()) as { describeGrantee: unknown }).describeGrantee,
  resendInviteAtOrigin: vi.fn(),
  previewOf: () => new Promise(() => {}),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me-1' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ShareDialog } from '../ShareDialog';

function renderShare() {
  render(
    <MemoryRouter initialEntries={['/ws-1']}>
      <Routes>
        <Route path="/:artifactId" element={
          <ShareDialog open onOpenChange={() => {}} workspaceId="ws-1" />} />
      </Routes>
    </MemoryRouter>,
  );
}

const input = () => screen.getByPlaceholderText('Name or email') as HTMLInputElement;

describe('ShareDialog reads the right to invite from the person\'s own Share', () => {
  beforeEach(() => { listGrantsCalls = 0; });

  it('lets a Collaborator invite though the grant list is refused', async () => {
    actions = ['create', 'read', 'share', 'update'];
    renderShare();
    await waitFor(() => expect(screen.getByText('Share Field notes')).toBeTruthy());
    await waitFor(() => expect(listGrantsCalls).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByTestId('share-members')).toBeNull());
    expect(input().disabled).toBe(false);
    expect(screen.queryByTestId('invite-not-permitted')).toBeNull();
  });

  it('keeps the form off for a person without Share, and says why', async () => {
    actions = ['read'];
    renderShare();
    await waitFor(() => expect(screen.getByTestId('invite-not-permitted')).toBeTruthy());
    expect(input().disabled).toBe(true);
    expect((screen.getByText('Send invite') as HTMLButtonElement).disabled).toBe(true);
  });

  it('falls back to the refused list when the store answers no actions', async () => {
    actions = undefined;
    renderShare();
    await waitFor(() => expect(screen.getByTestId('invite-not-permitted')).toBeTruthy());
    expect(input().disabled).toBe(true);
  });
});
