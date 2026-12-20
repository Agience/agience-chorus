import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// An owner sets, changes and clears a member's role and share expiry in the Share dialog's
// People with access rows. An invite is not changed, and the caller does not edit their own row.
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
const updateGrantMock = vi.fn();
const { ROLES } = vi.hoisted(() => ({ ROLES: [
  { name: 'viewer', actions: ['read'] }, { name: 'contributor', actions: ['create', 'read'] },
  { name: 'admin', actions: ['create', 'read', 'update', 'delete', 'evict', 'invoke', 'add', 'share', 'admin'] },
] }));
vi.mock('@/api/collections', async (orig) => ({
  ...(await orig<typeof import('@/api/collections')>()),
  listRoles: async () => ROLES,
  listGrants: (...a: unknown[]) => listGrantsMock(...a),
  markMembers: async (_id: string, gs: never[]) => (await import('./memberMarks')).marked(gs),
  updateGrant: (...a: unknown[]) => updateGrantMock(...a),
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
  previewOf: async (id: string) => ({ resource_id: id, parents: [], grantees: [], preview: 'D' }),
}));
vi.mock('@/api/artifacts', () => ({
  getArtifact: vi.fn(async (id: string) => ({ id, context: JSON.stringify({
    title: 'Plans', content_type: 'application/vnd.agience.workspace+json' }) })),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me-1' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ShareDialog } from '../ShareDialog';
import { expiryDay, expiryOf, hasExpired } from '../shareText';

const ALL = { can_read: true, can_admin: true, can_create: true, can_update: true, can_delete: true,
  can_evict: true, can_invoke: true, can_add: true, can_share: true };
const ME = { id: 'g-me', grantee_type: 'user', grantee_id: 'me-1', state: 'active', ...ALL };
const BOB = { id: 'g-bob', grantee_type: 'user', grantee_id: 'bob-1', name: 'Bob', state: 'active',
  can_read: true, expires_at: null };
const INVITE = { id: 'g-inv', grantee_type: 'invite', target_entity: 'cy@example.invalid',
  target_entity_type: 'email', state: 'active', can_read: true, claims_count: 0, max_claims: 1,
  expires_at: '2030-01-02T12:00:00Z' };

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

const bobRow = async () => (await screen.findByText('Bob')).closest('li') as HTMLElement;

describe('ShareDialog — a member\'s role and expiry', () => {
  beforeEach(() => {
    listGrantsMock.mockReset().mockResolvedValue([ME, BOB, INVITE]);
    updateGrantMock.mockReset().mockResolvedValue({});
  });

  it('sets an expiry as the end of the chosen day and reads the list again', async () => {
    renderDialog();
    const row = await bobRow();
    fireEvent.change(within(row).getByLabelText('Access for Bob expires on'), { target: { value: '2031-03-04' } });
    await waitFor(() => expect(updateGrantMock).toHaveBeenCalledTimes(1));
    const [grant, updates] = updateGrantMock.mock.calls[0];
    expect(grant.id).toBe('g-bob');
    expect(updates).toEqual({ expires_at: expiryOf('2031-03-04') });
    expect(expiryDay({ expires_at: updates.expires_at })).toBe('2031-03-04');
    await waitFor(() => expect(listGrantsMock).toHaveBeenCalledTimes(2));
  });

  it('shows a held expiry after a reload, and Clear sends none', async () => {
    const at = expiryOf('2031-03-04');
    listGrantsMock.mockResolvedValue([ME, { ...BOB, expires_at: at }, INVITE]);
    renderDialog();
    const row = await bobRow();
    expect((within(row).getByLabelText('Access for Bob expires on') as HTMLInputElement).value).toBe('2031-03-04');
    fireEvent.click(within(row).getByRole('button', { name: 'Clear the expiry for Bob' }));
    await waitFor(() => expect(updateGrantMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'g-bob' }), { expires_at: null }));
  });

  it('changes a role to exactly that role\'s actions', async () => {
    renderDialog();
    const row = await bobRow();
    expect(within(row).queryByRole('combobox')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Change the role of Bob' }));
    fireEvent.change(within(row).getByLabelText('Role for Bob'), { target: { value: 'Contributor' } });
    await waitFor(() => expect(updateGrantMock).toHaveBeenCalledTimes(1));
    const updates = updateGrantMock.mock.calls[0][1];
    expect(updates).toMatchObject({ can_read: true, can_create: true, can_update: false, can_admin: false });
  });

  it('names only the member\'s own role in the row, so it never reads as another', async () => {
    renderDialog();
    const row = await bobRow();
    expect(row.textContent).toMatch(/Viewer/);
    expect(row.textContent).not.toMatch(/Admin|Contributor/);
  });

  it('marks a share whose expiry has passed', async () => {
    listGrantsMock.mockResolvedValue([ME, { ...BOB, expires_at: '2020-01-01T00:00:00Z' }]);
    renderDialog();
    const row = await bobRow();
    expect(within(row).getByTestId('share-expired')).toBeTruthy();
  });

  it('offers no role or expiry control on the caller\'s own row or on an invite', async () => {
    renderDialog();
    await bobRow();
    const you = screen.getByText('You').closest('li') as HTMLElement;
    const invite = screen.getByText('cy@example.invalid').closest('li') as HTMLElement;
    for (const row of [you, invite]) {
      expect(within(row).queryByRole('button', { name: /Change the role/ })).toBeNull();
      expect(within(row).queryByLabelText(/expires on/)).toBeNull();
    }
    expect(invite.textContent).toMatch(/until 2030-01-02/);
  });
});

describe('share expiry days', () => {
  it('reads and writes a day in the person\'s own time zone', () => {
    expect(expiryDay({ expires_at: expiryOf('2031-12-31') })).toBe('2031-12-31');
    expect(expiryDay({ expires_at: null })).toBe('');
    expect(expiryOf('')).toBeNull();
    expect(hasExpired({ expires_at: '2020-01-01T00:00:00Z' })).toBe(true);
    expect(hasExpired({ expires_at: null })).toBe(false);
  });
});
