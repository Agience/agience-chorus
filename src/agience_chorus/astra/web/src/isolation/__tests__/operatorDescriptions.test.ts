import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = vi.fn();
let person: string | null = 'person-a';
vi.mock('@/api/artifacts', () => ({ getListedArtifact: (...a: unknown[]) => read(...a) }));
vi.mock('@/auth/mantleToken', () => ({ heldPerson: () => person }));

import { describeOperator, forgetOperatorDescriptions, forgetPageOperatorDescriptions,
         OPERATOR_DESCRIPTION_MS } from '../operatorDescriptions';
import { announceArtifactChange } from '@/constants/strings';

const operator = (id: string) => ({ id, content_type: 'application/vnd.agience.operator+json',
                                    context: JSON.stringify({ title: `T ${id}` }) });

// B-7099 (rc.14): the page kept what it read, but each page load read all 61 operators again,
// about 20 reads each in one run, and the server refused them (429).
describe('operator descriptions', () => {
  beforeEach(() => {
    read.mockReset();
    read.mockImplementation(async (id: string) => operator(id));
    person = 'person-a';
    forgetOperatorDescriptions();
  });

  it('are read once a session, not once a page load', async () => {
    expect((await describeOperator('op-1'))?.title).toBe('T op-1');
    forgetPageOperatorDescriptions();  // a reload
    expect((await describeOperator('op-1'))?.title).toBe('T op-1');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('are kept for the person who read them, not for whoever signs in next', async () => {
    await describeOperator('op-1');
    forgetPageOperatorDescriptions();
    person = 'person-b';
    await describeOperator('op-1');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('are read again after a saved change, after they expire, and after a failed read', async () => {
    await describeOperator('op-1');
    announceArtifactChange({ id: 'op-1' });
    await describeOperator('op-1');
    expect(read).toHaveBeenCalledTimes(2);

    vi.useFakeTimers({ now: Date.now() });
    try {
      forgetPageOperatorDescriptions();
      vi.setSystemTime(Date.now() + OPERATOR_DESCRIPTION_MS + 1);
      await describeOperator('op-1');
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }

    read.mockImplementationOnce(async () => { throw new Error('429'); });
    await expect(describeOperator('op-2')).rejects.toThrow('429');
    expect((await describeOperator('op-2'))?.title).toBe('T op-2');
  });

  it('keep nothing in the tab while no person is signed in', async () => {
    person = null;
    await describeOperator('op-1');
    forgetPageOperatorDescriptions();
    await describeOperator('op-1');
    expect(read).toHaveBeenCalledTimes(2);
  });
});
