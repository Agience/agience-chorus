import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const { ROLES } = vi.hoisted(() => ({ ROLES: [
  { name: 'viewer', actions: ['read'] },
  { name: 'contributor', actions: ['create', 'read'] },
  { name: 'editor', actions: ['create', 'read', 'update', 'delete'] },
  { name: 'admin', actions: ['create', 'read', 'update', 'delete', 'evict', 'invoke', 'add', 'share', 'admin'] },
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
  listGrants: async () => [],
  markMembers: async (_id: string, gs: never[]) => (await import('./memberMarks')).marked(gs),
  deleteGrant: vi.fn(),
  createGrant: vi.fn(),
}));
vi.mock('@/api/authority', async (orig) => ({
  describeParent: ((await orig()) as { describeParent: unknown }).describeParent,
  describeItem: ((await orig()) as { describeItem: unknown }).describeItem,
  describeGrantee: ((await orig()) as { describeGrantee: unknown }).describeGrantee,
  resendInviteAtOrigin: vi.fn(),
  previewOf: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me-1' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ShareDialog } from '../ShareDialog';

const MEANINGS = [
  'Viewer: can read.',
  'Contributor: can read and add artifacts, but not change what others made.',
  'Editor: can change artifacts: add, edit and delete them.',
  'Admin: can change artifacts, run and share them, and manage who has access.',
];

function renderShare() {
  render(
    <MemoryRouter initialEntries={['/ws-1']}>
      <Routes>
        <Route path="/:artifactId" element={
          <ShareDialog open onOpenChange={() => {}} workspaceId="ws-1" workspaceName="REG-WS" />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ShareDialog role list', () => {
  it('gives every role its one-line meaning, not only the chosen one', async () => {
    renderShare();
    const list = await waitFor(() => screen.getByTestId('share-role-hints'));
    const lines = () => within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(lines()).toEqual(MEANINGS);
    const options = within(screen.getByLabelText('Role')).getAllByRole('option') as HTMLOptionElement[];
    expect(options.map((o) => `${o.textContent}: ${o.title}`)).toEqual(MEANINGS);

    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'editor' } });
    expect(lines()).toEqual(MEANINGS);
    expect(screen.getByTestId('share-role-hint').textContent).toBe(MEANINGS[2]);
    expect(list.querySelector('[aria-current="true"]')?.textContent).toBe(MEANINGS[2]);
  });
});
