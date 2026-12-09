// The Tools view reads the MCP server list from the one shared source, and says when it could not
// load, apart from there being none.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/api/mcp', () => ({ listAllMCPServers: vi.fn() }));
vi.mock('@/hooks/useWorkspace', () => ({ useWorkspace: () => ({ updateArtifact: vi.fn() }) }));
vi.mock('@/registry/content-types', () => ({
  getContentType: () => ({
    id: 'tools', label: 'Tools', icon: () => null, isContainer: true,
    containerVariant: 'tools', defaultMode: 'tree',
  }),
}));

import { listAllMCPServers } from '@/api/mcp';
import ContainerCardViewer, { ContainerTreePreview } from '../ContainerCardViewer';
import { forgetMcpServers } from '@/hooks/useMcpServers';
import type { Artifact } from '@/context/workspace/workspace.types';

const list = listAllMCPServers as unknown as ReturnType<typeof vi.fn>;
const TOOLS = { id: 'tools-1', content_type: 'application/x-tools', context: '{}' } as unknown as Artifact;

beforeEach(() => {
  forgetMcpServers();
  list.mockReset();
});

describe('the Tools view and the MCP server list', () => {
  it('says the list could not be loaded when the request fails', async () => {
    list.mockRejectedValue(new Error('Unauthorized'));
    render(<ContainerCardViewer artifact={TOOLS} mode="tree" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the MCP servers.');
    expect(screen.queryByText('No MCP servers configured')).toBeNull();
  });

  it('says there are none when the list loads empty', async () => {
    list.mockResolvedValue([]);
    render(<ContainerCardViewer artifact={TOOLS} mode="tree" />);
    expect(await screen.findByText('No MCP servers configured')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('loads the list again on retry', async () => {
    list.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);
    render(<ContainerCardViewer artifact={TOOLS} mode="tree" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No MCP servers configured')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('asks once for every reader on the page', async () => {
    list.mockResolvedValue([{ server: 'lumen', name: 'Lumen', tools: [], resources: [], status: 'ok' }]);
    render(
      <>
        <ContainerCardViewer artifact={TOOLS} mode="tree" />
        <ContainerTreePreview artifact={TOOLS} />
      </>,
    );
    await waitFor(() => expect(screen.getAllByText('Lumen').length).toBeGreaterThan(0));
    expect(list).toHaveBeenCalledTimes(1);
  });
});
