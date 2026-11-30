import { describe, expect, it } from 'vitest';
import { formatShortcutCombo } from '../shortcut-utils';

describe('formatShortcutCombo', () => {
  it('names keys capitalised, as the rest of the Shortcuts tab does', () => {
    expect(formatShortcutCombo('escape')).toEqual(['Esc']);
    expect(formatShortcutCombo('Escape')).toEqual(['Esc']);
    expect(formatShortcutCombo('ctrl+a')).toEqual(['Ctrl', 'A']);
    expect(formatShortcutCombo('enter')).toEqual(['Enter']);
    expect(formatShortcutCombo('arrow-down')).toEqual(['Arrow down']);
  });
});
