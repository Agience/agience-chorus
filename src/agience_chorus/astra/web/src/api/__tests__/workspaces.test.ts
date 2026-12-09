import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api', () => ({
	get: vi.fn(),
	getList: vi.fn(),
	LIST_PAGE: 500,
	post: vi.fn(),
	patch: vi.fn(),
	del: vi.fn(),
	put: vi.fn(),
}));

import { get } from '../api';
import { listWorkspaceArtifacts } from '../workspaces';

const mockedGet = get as unknown as ReturnType<typeof vi.fn>;

describe('api/workspaces (TypeScript helpers)', () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	it('returns the members the core lists in an items envelope', async () => {
		mockedGet.mockResolvedValueOnce({
			items: [
				{ id: 'c1', content_type: 'text/markdown', created_at: 1, updated_at: 2, context: {}, content: 'Artifact 1' },
			],
			next: null,
		});

		const result = await listWorkspaceArtifacts('ws-1');

		expect(result).toEqual({
			items: [
				expect.objectContaining({ id: 'c1', content: 'Artifact 1', state: 'live' }),
			],
		});
	});
});
