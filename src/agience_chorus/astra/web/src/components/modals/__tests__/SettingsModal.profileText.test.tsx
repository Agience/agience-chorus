import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'u@example.invalid', name: 'U', has_password: true },
    startLinkProvider: vi.fn(),
    unlinkProvider: vi.fn(),
  }),
}));
vi.mock('../../../api/api', () => ({ get: vi.fn().mockResolvedValue({}) }));
vi.mock('../../settings/McpSettingsFrame', () => ({ default: () => null }));

import SettingsModal from '../SettingsModal';

describe('Settings > Profile', () => {
  it('says plainly what it holds and that a password is set', () => {
    render(<SettingsModal isOpen onClose={() => {}} />);
    expect(screen.getByText('Your name, your email and how you sign in.')).toBeTruthy();
    expect(screen.getByText('Email and password: active')).toBeTruthy();
  });
});
