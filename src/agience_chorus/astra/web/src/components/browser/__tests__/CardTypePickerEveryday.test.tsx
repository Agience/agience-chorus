// The create list opens on the everyday types, which each type declares (`ui.everyday`), and keeps
// the rest under one More group.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import CardTypePickerDialog from '../CardTypePickerDialog';

const type = (label: string, everyday = false) => ({
  content_type: `x/${label.toLowerCase().replace(/ /g, '-')}`, label, color: '#000', icon: () => null, everyday,
});

vi.mock('@/registry/content-types', () => ({
  getCreatableTypes: () => [
    type('Agent memory'), type('Authorizer'), type('Chat', true), type('Collection', true), type('Host'),
    type('Key'), type('Markdown', true), type('MCP server'), type('Number provider'), type('Plain text', true),
  ],
}));

const tiles = () => screen.getAllByRole('button').map(b => b.textContent ?? '').filter(t => !/^More types$|^Fewer types$/.test(t));

describe('the create list', () => {
  it('opens on the everyday types, Markdown among the first few', () => {
    render(<CardTypePickerDialog open onOpenChange={() => {}} onSelect={() => {}} />);
    expect(tiles().slice(0, 4)).toContain('Markdown');
    expect(tiles()).toEqual(expect.arrayContaining(['Chat', 'Collection', 'Markdown', 'Plain text']));
    expect(screen.queryByRole('button', { name: 'Authorizer' })).toBeNull();
  });

  it('keeps the other types under one More group', () => {
    render(<CardTypePickerDialog open onOpenChange={() => {}} onSelect={() => {}} />);
    const more = screen.getByRole('button', { name: 'More types' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Fewer types' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Authorizer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'MCP server' })).toBeTruthy();
  });
});
