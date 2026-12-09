import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'u@example.invalid', name: 'U' }, startLinkProvider: vi.fn(), unlinkProvider: vi.fn() }),
}));
vi.mock('../../../api/api', () => ({ get: vi.fn().mockResolvedValue([]) }));
vi.mock('../../settings/McpSettingsFrame', () => ({ default: () => null }));

import SettingsModal from '../SettingsModal';

// Settings is the app's shared Dialog: named, holding focus, closed by Escape, and on a phone its sections sit
// above the content rather than beside it.
describe('Settings is a dialog', () => {
  it('is a dialog named Settings that takes focus inside it', () => {
    render(<SettingsModal isOpen onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape and on its Close button', () => {
    const onClose = vi.fn();
    render(<SettingsModal isOpen onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Settings' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('stacks its sections above the content below the sm width, and sets them beside it from sm up', () => {
    render(<SettingsModal isOpen onClose={() => {}} />);
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    const body = nav.parentElement!.parentElement!;
    expect(body.className).toMatch(/(^|\s)flex-col(\s|$)/);
    expect(body.className).toContain('sm:flex-row');
    expect(nav.parentElement!.className).not.toMatch(/(^|\s)w-56(\s|$)/);
    expect(nav.parentElement!.className).toContain('sm:w-56');
  });

  it('renders nothing while closed', () => {
    render(<SettingsModal isOpen={false} onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
