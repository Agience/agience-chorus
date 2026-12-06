// An import links each id in order and reports the ones that failed, so the drop can say how many
// were not added instead of opening short with no message.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { addToContainerMock } = vi.hoisted(() => ({ addToContainerMock: vi.fn() }));
vi.mock('../../api/artifacts', () => ({ addToContainer: addToContainerMock }));

import { importAll, notAddedMessage } from '../importAll';

describe('importAll', () => {
  beforeEach(() => { addToContainerMock.mockReset(); });

  it('links every id in order, reports the one that was refused, and says "1 of 3 not added"', async () => {
    addToContainerMock
      .mockResolvedValueOnce({ id: 'l-1' })
      .mockRejectedValueOnce(new Error('403'))
      .mockResolvedValueOnce({ id: 'l-3' });

    const failed = await importAll('ws-1', ['a', 'b', 'c'], 'm-9');

    expect(addToContainerMock.mock.calls).toEqual([
      ['ws-1', 'a', 'm-9'],
      ['ws-1', 'b', 'm-9'],
      ['ws-1', 'c', 'm-9'],
    ]);
    expect(failed).toEqual(['b']);
    expect(notAddedMessage(failed.length, 3)).toBe('1 of 3 not added');
  });

  it('reports nothing when every link succeeds', async () => {
    addToContainerMock.mockResolvedValue({ id: 'l' });
    await expect(importAll('ws-1', ['a', 'b'])).resolves.toEqual([]);
    expect(addToContainerMock).toHaveBeenCalledWith('ws-1', 'a', undefined);
  });
});
