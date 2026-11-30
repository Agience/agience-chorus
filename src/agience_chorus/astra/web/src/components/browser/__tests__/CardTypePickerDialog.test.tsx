import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CardTypePickerDialog from '../CardTypePickerDialog';

vi.mock('@/registry/content-types', () => ({
  getCreatableTypes: () => [
    { content_type: 'application/vnd.agience.agent+json', label: 'Agent', color: '#000', icon: () => null },
    { content_type: 'application/vnd.agience.mcp-client+json', label: 'MCP client', color: '#000', icon: () => null },
  ],
}));

describe('CardTypePickerDialog', () => {
  it('shows each type by name only, with its MIME type as the tooltip', () => {
    render(<CardTypePickerDialog open onOpenChange={() => {}} onSelect={() => {}} />);
    const agent = screen.getByRole('button', { name: 'Agent' });
    expect(agent.getAttribute('title')).toBe('application/vnd.agience.agent+json');
    expect(screen.queryByText('application/vnd.agience.agent+json')).toBeNull();
    expect(screen.getByRole('button', { name: 'MCP client' })).toBeTruthy();
  });
});
