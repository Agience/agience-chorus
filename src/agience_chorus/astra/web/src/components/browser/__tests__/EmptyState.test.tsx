import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import EmptyState from '../EmptyState';
import { EMPTY_STATE } from '@/constants/strings';

describe('EmptyState', () => {
  it('with no workspace open, offers both create actions and wires them', () => {
    const onCreateWorkspace = vi.fn();
    const onCreateCard = vi.fn();
    render(<EmptyState type="no-source" onCreateWorkspace={onCreateWorkspace} onCreateCard={onCreateCard} />);

    fireEvent.click(screen.getByRole('button', { name: EMPTY_STATE.NEW_CARD }));
    fireEvent.click(screen.getByRole('button', { name: EMPTY_STATE.CREATE_WORKSPACE }));

    expect(onCreateCard).toHaveBeenCalledTimes(1);
    expect(onCreateWorkspace).toHaveBeenCalledTimes(1);
  });

  it('inside an empty workspace, offers only what fills it: New artifact, Upload, drop a file', () => {
    const onCreateCard = vi.fn();
    const onUploadFiles = vi.fn();
    render(<EmptyState type="no-artifacts" onCreateWorkspace={vi.fn()} onCreateCard={onCreateCard}
                       onUploadFiles={onUploadFiles} />);

    expect(screen.queryByRole('button', { name: EMPTY_STATE.CREATE_WORKSPACE })).toBeNull();
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual([EMPTY_STATE.NEW_CARD, EMPTY_STATE.UPLOAD]);
    expect(screen.getByText(EMPTY_STATE.NO_ARTIFACTS_BODY)).toHaveTextContent(/drop a file/);

    fireEvent.click(screen.getByRole('button', { name: EMPTY_STATE.NEW_CARD }));
    expect(onCreateCard).toHaveBeenCalledTimes(1);
    const file = new File(['hi'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByTestId('empty-state-upload'), { target: { files: [file] } });
    expect(onUploadFiles).toHaveBeenCalledWith([file]);
  });

  it.each(['no-artifacts', 'no-source'] as const)('%s renders no buttons without handlers', (type) => {
    render(<EmptyState type={type} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('tells an Inbox user they can create a card right here', () => {
    render(<EmptyState type="no-artifacts" isInbox onCreateCard={() => {}} />);
    expect(screen.getByText(EMPTY_STATE.NO_ARTIFACTS_INBOX_BODY)).toBeInTheDocument();
  });

  it('offers no create actions for search results, only clearing the search', () => {
    const onClearSearch = vi.fn();
    render(
      <EmptyState
        type="no-search-results"
        searchQuery="zzz"
        onClearSearch={onClearSearch}
        onCreateWorkspace={() => {}}
        onCreateCard={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: EMPTY_STATE.NEW_CARD })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: EMPTY_STATE.CLEAR_SEARCH }));
    expect(onClearSearch).toHaveBeenCalledTimes(1);
  });

  it('offers Clear filters when filters, not search text, hide every card', () => {
    const onClearFilters = vi.fn();
    render(<EmptyState type="no-search-results" onClearFilters={onClearFilters} />);

    expect(screen.getByText(EMPTY_STATE.NO_FILTER_RESULTS_BODY)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: EMPTY_STATE.CLEAR_SEARCH })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: EMPTY_STATE.CLEAR_FILTERS }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });
});
