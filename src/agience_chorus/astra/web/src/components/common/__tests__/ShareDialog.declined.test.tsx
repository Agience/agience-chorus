import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// FR-004: an invite's target can decline it in the app. Origin retires it with no claim, and its
// sender's share dialog says so instead of the invite vanishing.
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
vi.mock('@/api/api', () => ({ post: vi.fn() }));
const listGrantsMock = vi.fn();
const { ROLES } = vi.hoisted(() => ({ ROLES: [
  { name: 'viewer', actions: ['read'] }, { name: 'contributor', actions: ['create', 'read'] },
  { name: 'admin', actions: ['create', 'read', 'update', 'delete', 'evict', 'invoke', 'add', 'share', 'admin'] },
] }));
vi.mock('@/api/collections', async (orig) => ({
  ...(await orig<typeof import('@/api/collections')>()),
  listRoles: async () => ROLES,
  listGrants: (...a: unknown[]) => listGrantsMock(...a),
  markMembers: async (_id: string, gs: never[]) => (await import('./memberMarks')).marked(gs),
  deleteGrant: vi.fn(),
  createGrant: vi.fn(),
}));
vi.mock('@/api/authority', async (orig) => ({
  AuthorityRefused: ((await orig()) as { AuthorityRefused: unknown }).AuthorityRefused,
  actionsOf: ((await orig()) as { actionsOf: unknown }).actionsOf,
  describeParent: ((await orig()) as { describeParent: unknown }).describeParent,
  describeItem: ((await orig()) as { describeItem: unknown }).describeItem,
  describeGrantee: ((await orig()) as { describeGrantee: unknown }).describeGrantee,
  resendInviteAtOrigin: vi.fn(),
  previewOf: async (id: string) => ({ resource_id: id, parents: [], grantees: [],
                                            preview: 'D' }),
}));
// FR-030: the dialog names the item from the store by its id.
vi.mock('@/api/artifacts', () => ({
  getArtifact: vi.fn(async (id: string) => ({ id, context: JSON.stringify({
    title: 'Plans', content_type: 'application/vnd.agience.workspace+json' }) })),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me-1' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ShareDialog } from '../ShareDialog';

const ME = { id: 'g-me', grantee_type: 'user', grantee_id: 'me-1', state: 'active', can_read: true,
  can_admin: true, can_create: true, can_update: true, can_delete: true, can_evict: true,
  can_invoke: true, can_add: true, can_share: true };
const DECLINED = { id: 'g-dec', grantee_type: 'invite', target_entity: 'bob@example.invalid',
  target_entity_type: 'email', state: 'retired', can_read: true, claims_count: 0, max_claims: 1 };
const REVOKED = { id: 'g-rev', grantee_type: 'invite', target_entity: 'cy@example.invalid',
  target_entity_type: 'email', state: 'revoked', can_read: true, claims_count: 0, max_claims: 1 };

function renderDialog() {
  render(
    <MemoryRouter initialEntries={['/ws-1']}>
      <Routes>
        <Route path="/:artifactId" element={
          <ShareDialog open onOpenChange={() => {}} workspaceId="ws-1" workspaceName="Plans" />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ShareDialog — an invite declined in the app', () => {
  beforeEach(() => {
    listGrantsMock.mockReset();
    listGrantsMock.mockResolvedValue([ME, DECLINED, REVOKED]);
  });

  it('shows a declined invite as declined, with no Resend, and leaves a revoked one out', async () => {
    renderDialog();
    await waitFor(() => expect(screen.getByText('bob@example.invalid')).toBeTruthy());
    expect(screen.getByText('Viewer · invite declined')).toBeTruthy();
    expect(screen.queryByText('Resend')).toBeNull();
    expect(screen.queryByText('cy@example.invalid')).toBeNull();
  });
});
