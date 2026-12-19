// An artifact edited in two places says so, with who wrote the other version and when; both versions
// are compared side by side, and keeping either one or saving a merge settles the fork through the
// settle route. An artifact with no fork shows nothing, and a person who cannot edit is offered no
// settle.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listForksMock = vi.fn();
const settleForkMock = vi.fn();
vi.mock('@/api/forks', () => ({
  listForks: (...args: unknown[]) => listForksMock(...args),
  settleFork: (...args: unknown[]) => settleForkMock(...args),
}));
const patchArtifactLocallyMock = vi.fn();
let editable = true;
vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ isEditable: () => editable, patchArtifactLocally: patchArtifactLocallyMock }),
}));
vi.mock('@/hooks/useCurrentUserId', () => ({ useCurrentUserId: () => 'me-1' }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { ForkNotice } from '../ForkNotice';

const CARD = { id: 'card-1', context: JSON.stringify({ title: 'Plan' }), content: 'ship on Friday' } as never;
const FORK = {
  origin: 'laptop', seq: 7, parent: ['home', 3], by: 'ann-12345678', at: '2026-12-11T15:04:00Z',
  context: { title: 'Plan, moved' }, content: 'ship on Monday',
};

describe('ForkNotice — an artifact edited in two places', () => {
  beforeEach(() => {
    editable = true;
    listForksMock.mockReset();
    listForksMock.mockResolvedValue([FORK]);
    settleForkMock.mockReset();
    settleForkMock.mockResolvedValue({ id: 'card-1', context: JSON.stringify({ title: 'Plan' }), content: 'settled' });
    patchArtifactLocallyMock.mockReset();
  });

  it('says who wrote the other version and when, and compares both', async () => {
    render(<ForkNotice artifact={CARD} />);
    const notice = await screen.findByTestId('fork-notice');
    expect(notice.textContent).toMatch(/Someone else \(ann-1234\) also wrote a version on /);
    expect(listForksMock).toHaveBeenCalledWith('card-1');
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(screen.getByTestId('fork-mine').textContent).toContain('ship on Friday');
    expect(screen.getByTestId('fork-mine').textContent).toContain('Plan');
    expect(screen.getByTestId('fork-theirs').textContent).toContain('ship on Monday');
    expect(screen.getByTestId('fork-theirs').textContent).toContain('Plan, moved');
  });

  it('keeps this version through the settle route', async () => {
    render(<ForkNotice artifact={CARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep this version' }));
    await waitFor(() => expect(settleForkMock).toHaveBeenCalledWith('card-1', FORK, {}));
    await waitFor(() => expect(patchArtifactLocallyMock).toHaveBeenCalled());
  });

  it('keeps the other version, its text and its context', async () => {
    render(<ForkNotice artifact={CARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep the other version' }));
    await waitFor(() => expect(settleForkMock).toHaveBeenCalledWith(
      'card-1', FORK, { content: 'ship on Monday', context: { title: 'Plan, moved' } }));
  });

  it('settles with a merge written here', async () => {
    render(<ForkNotice artifact={CARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge them' }));
    const box = screen.getByLabelText('The merged text') as HTMLTextAreaElement;
    expect(box.value).toBe('ship on Friday');
    fireEvent.change(box, { target: { value: 'ship on Monday, demo on Friday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the merge' }));
    await waitFor(() => expect(settleForkMock).toHaveBeenCalledWith(
      'card-1', FORK, { content: 'ship on Monday, demo on Friday' }));
  });

  it('shows nothing for an artifact with no fork', async () => {
    listForksMock.mockResolvedValue([]);
    const { container } = render(<ForkNotice artifact={CARD} />);
    await waitFor(() => expect(listForksMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('offers no settle to a person who cannot edit', async () => {
    editable = false;
    render(<ForkNotice artifact={CARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    expect(screen.getByTestId('fork-theirs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep this version' })).toBeNull();
  });
});
