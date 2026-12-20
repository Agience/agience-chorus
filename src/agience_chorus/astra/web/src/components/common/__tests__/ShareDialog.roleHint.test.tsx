import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const { ROLES } = vi.hoisted(() => ({ ROLES: [
  { name: 'viewer', actions: ['read'] }, { name: 'contributor', actions: ['create', 'read'] },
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

describe('ShareDialog text', () => {
  it('says what a person who opens the link without an invite sees', async () => {
    renderShare();
    const label = screen.getByText('Copy link');
    expect(label.nextElementSibling?.textContent).toBe(
      'Only people you invite can open this link. Anyone else who opens it is told it has not been shared with them and to ask you for an invitation.');
  });

  it('says what the chosen role may do', async () => {
    renderShare();
    await waitFor(() => expect(screen.getByTestId('share-role-hint').textContent).toBe('Viewer: can read.'));
    fireEvent.change(screen.getByDisplayValue('Viewer'), { target: { value: 'contributor' } });
    expect(screen.getByTestId('share-role-hint').textContent)
      .toBe('Contributor: can read and add artifacts, but not change what others made.');
    fireEvent.change(screen.getByDisplayValue('Contributor'), { target: { value: 'admin' } });
    expect(screen.getByTestId('share-role-hint').textContent)
      .toBe('Admin: can change artifacts, run and share them, and manage who has access.');
  });
});
