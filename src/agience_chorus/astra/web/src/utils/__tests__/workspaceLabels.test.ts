import { describe, expect, it } from 'vitest';
import { workspaceLabel, workspaceLabels } from '../workspaceLabels';

const NOW = new Date('2026-11-14T20:00:00');

describe('workspaceLabels: same-name workspaces can be told apart', () => {
  it('lists a workspace Mantle leaves unmarked by the name alone', () => {
    const labels = workspaceLabels([
      { id: 'a', name: 'Research', created_time: '2026-11-01T10:00:00' },
      { id: 'b', name: 'Pilot', created_time: '2026-11-02T10:00:00' },
    ], NOW);
    expect(labels.get('a')).toBe('Research');
    expect(labels.get('b')).toBe('Pilot');
  });

  it('lists a workspace with no name as "Untitled", so no tab is blank', () => {
    const labels = workspaceLabels([
      { id: 'a', name: '', created_time: '2026-11-01T10:00:00' },
      { id: 'b', created_time: '2026-11-02T10:00:00' },
      { id: 'c', name: '   ', created_time: '2026-11-03T10:00:00', label_at: 'day' },
    ], NOW);
    expect(labels.get('a')).toBe('Untitled');
    expect(labels.get('b')).toBe('Untitled');
    expect(labels.get('c')).toBe('Untitled · 3 Nov');
  });

  it('adds the day made where Mantle marks the day', () => {
    expect(workspaceLabel({ id: 'a', name: 'Notes', created_time: '2026-11-01T10:00:00', label_at: 'day' }, NOW))
      .toBe('Notes · 1 Nov');
  });

  it('adds the time to the minute where Mantle marks it, and never the seconds', () => {
    expect(workspaceLabel({ id: 'a', name: 'Notes', created_time: '2026-11-14T09:05:00', label_at: 'minute' }, NOW))
      .toMatch(/^Notes · 14 Nov \d{2}:\d{2}$/);
    expect(workspaceLabel({ id: 'b', name: 'Notes', created_time: '2026-11-14T20:16:41', label_at: 'second' }, NOW))
      .toMatch(/^Notes · 14 Nov \d{2}:\d{2}$/);
    expect(workspaceLabel({ id: 'c', name: 'Notes', created_time: '2025-03-02T12:00:00', label_at: 'day' }, NOW))
      .toMatch(/2025/);
  });

  it('labels the Inbox "Inbox" even where another workspace shares its name', () => {
    expect(workspaceLabel({ id: 'i', name: 'Inbox', inbox: true, created_time: '2026-11-21T23:13:00', label_at: 'minute' }, NOW))
      .toBe('Inbox');
  });

  it('shows only the Inbox as "Inbox" when another workspace is named Inbox', () => {
    const labels = workspaceLabels([
      { id: 'i', name: 'Agience', inbox: true, created_time: '2026-11-09T23:27:55' },
      { id: 'n', name: 'Inbox', created_time: '2026-11-21T23:13:00' },
      { id: 'm', name: 'inbox' },
    ], NOW);
    expect(labels.get('i')).toBe('Inbox');
    expect(labels.get('n')).toBe('Inbox · 21 Nov');
    expect(labels.get('m')).toBe('inbox (2)');
    expect([...labels.values()].filter((l) => l === 'Inbox')).toHaveLength(1);
  });

  it('lists a fresh account, whose one workspace is its Inbox, with one "Inbox"', () => {
    const labels = workspaceLabels([{ id: 'i', name: 'Inbox', inbox: true, created_time: '2026-11-14T19:00:00' }], NOW);
    expect([...labels.values()]).toEqual(['Inbox']);
  });

  it('adds the number Mantle gives', () => {
    expect(workspaceLabel({ id: 'y', name: 'Draft', label_n: 2 }, NOW)).toBe('Draft (2)');
  });
});
