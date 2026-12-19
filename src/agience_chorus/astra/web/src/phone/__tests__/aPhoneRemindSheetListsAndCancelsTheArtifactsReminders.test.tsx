import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// The Remind me sheet lists the person's live reminders on the artifact, from the schedules they
// read (`/core/visible`), and Cancel deletes one. A failed read says so, with Retry.
const SCHEDULE = 'application/vnd.agience.schedule+json';
const node = (id: string, context: Record<string, unknown>) => ({
  id, content_type: SCHEDULE, context: { content_type: SCHEDULE, ...context },
  created_at: 1797451200, updated_at: 1797451200,
});
let schedules = [
  node('r-once', { target: 'a-1', remind: 'p-1', at: '2026-12-18T09:30:00' }),
  node('r-month', { target: 'a-1', remind: 'p-1', cron: '0 9 15 * *' }),
  node('r-other', { target: 'a-2', remind: 'p-1', cron: '0 9 1 * *' }),
  node('r-off', { target: 'a-1', remind: 'p-1', cron: '0 8 2 * *', enabled: false }),
];
const { get, coreDelete } = vi.hoisted(() => ({ get: vi.fn(), coreDelete: vi.fn() }));
vi.mock('../../api/api', async (real) => ({ ...(await real<typeof import('../../api/api')>()), get }));
vi.mock('../../api/artifacts', () => ({ deleteArtifact: (id: string) => coreDelete(id), keyedCreate: vi.fn() }));

import RemindSheet from '../RemindSheet';

const visible = async (url: string) => {
  if (!url.startsWith('/core/visible?')) throw new Error(`unexpected read ${url}`);
  expect(new URLSearchParams(url.split('?')[1]).getAll('content_type')).toEqual([SCHEDULE]);
  return { items: schedules };
};

beforeEach(() => {
  get.mockReset(); coreDelete.mockReset();
  schedules = schedules.slice(0, 4);
});

const sheet = () => render(<RemindSheet about="a-1" title="Weekly order" person="p-1" inboxId="inbox-1"
                                        onClose={vi.fn()} onSet={vi.fn()} />);

describe('the phone Remind me sheet', () => {
  it("lists the artifact's live reminders, and Cancel removes one", async () => {
    get.mockImplementation(visible);
    sheet();
    const list = await screen.findByRole('list', { name: 'Reminders set' });
    expect(list.textContent).toContain('Once, 2026-12-18 09:30');
    expect(list.textContent).toContain('Monthly, day 15 at 09:00');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    coreDelete.mockImplementation(async (id: string) => { schedules = schedules.filter((s) => s.id !== id); });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel the reminder: Monthly, day 15 at 09:00' }));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(coreDelete).toHaveBeenCalledWith('r-month');
  });

  it('says a failed read, and Retry reads again', async () => {
    get.mockRejectedValue(new Error('403'));
    sheet();
    expect((await screen.findByRole('alert')).textContent).toContain('could not be read');
    get.mockImplementation(visible);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('list', { name: 'Reminders set' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
