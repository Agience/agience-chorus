// The create list has a filter field: what the person types narrows every type, those under More
// types too, without opening More first.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CreateTypeList from '../CreateTypeList';

const type = (label: string, everyday = false) => ({
  content_type: `x/${label.toLowerCase().replace(/ /g, '-')}`, label, color: '#000', icon: () => null, everyday,
});

vi.mock('@/registry/content-types', () => ({
  getCreatableTypes: () => [
    type('Authorizer'), type('Chat', true), type('Markdown', true), type('MCP server'), type('Plain text', true),
  ],
}));

describe('the create list filters every type as the person types', () => {
  it('finds a type under More types, hides the rest, and makes the one picked', async () => {
    const picked = vi.fn();
    render(<CreateTypeList onSelect={picked} />);
    expect(screen.queryByRole('option', { name: 'MCP server' })).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter types' }), { target: { value: 'mcp' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Markdown' })).toBeNull());
    expect(screen.queryByRole('option', { name: 'Authorizer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More types' })).toBeNull();

    fireEvent.click(screen.getByRole('option', { name: 'MCP server' }));
    expect(picked).toHaveBeenCalledWith('x/mcp-server');
  });

  it('says so when no type matches', async () => {
    render(<CreateTypeList onSelect={() => {}} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter types' }), { target: { value: 'zzzz' } });
    expect(await screen.findByText('No type matches.')).toBeTruthy();
  });
});
