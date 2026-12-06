// A bulk archive says it once, with one Undo, and a bulk tagging counts what was refused: the
// store's update resolves false on a refusal rather than throwing.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import type { Artifact } from '@/context/workspace/workspace.types';
import { archiveAll, tagAll } from '../bulkActions';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

const card = (id: string, tags: string[] = []): Artifact =>
  ({ id, root_id: id, state: 'live', context: JSON.stringify({ tags }) } as unknown as Artifact);

// The provider's contract: an archive raises its own notice unless told `announce: false`.
const providerUpdate = vi.fn(async (_patch: Partial<Artifact>, _v?: undefined, options?: { announce?: boolean }) => {
  if (options?.announce !== false) toast('Archived one');
  return true;
});

beforeEach(() => { vi.clearAllMocks(); });

describe('A bulk archive', () => {
  it('archiving three cards raises exactly one notice', async () => {
    const announce = vi.fn((ids: string[]) => toast(`Archived ${ids.length} artifacts`, { action: { label: 'Undo', onClick: () => {} } }));
    const archived = await archiveAll([card('a'), card('b'), card('c')], providerUpdate, announce);
    expect(archived).toEqual(['a', 'b', 'c']);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('Archived 3 artifacts', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    expect(announce).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('announces only what the store archived, and nothing when it archived nothing', async () => {
    const update = vi.fn(async (patch: Partial<Artifact>) => patch.id !== 'b');
    const announce = vi.fn();
    expect(await archiveAll([card('a'), card('b')], update, announce)).toEqual(['a']);
    expect(announce).toHaveBeenCalledWith(['a']);
    announce.mockClear();
    await archiveAll([card('b')], update, announce);
    expect(announce).not.toHaveBeenCalled();
  });
});

describe('A bulk tagging', () => {
  it('counts a write that resolves false, and one that throws, as refused', async () => {
    const read = vi.fn(async (id: string) => card(id, ['old']));
    const update = vi.fn(async (patch: Partial<Artifact>) => {
      if (patch.id === 'c') throw new Error('gone');
      return patch.id !== 'b';
    });
    expect(await tagAll([card('a'), card('b'), card('c')], read, update, ['new'], false))
      .toEqual({ written: 1, refused: 2 });
    expect(JSON.parse(String(update.mock.calls[0][0].context)).tags).toEqual(['old', 'new']);
  });

  it('replaces the tags when asked', async () => {
    const update = vi.fn(async () => true);
    await tagAll([card('a', ['old'])], async (id) => card(id, ['old']), update, ['new'], true);
    expect(JSON.parse(String((update.mock.calls[0] as unknown as [Partial<Artifact>])[0].context)).tags).toEqual(['new']);
  });
});
