// The filter drawer's All and Archived chips say which one is on, so a screen reader hears it.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import FilterBar from '../FilterBar';

const bar = (activeFilter: 'all' | 'archived') => render(
  <FilterBar counts={{ total: 3, archived: 1 }} activeFilter={activeFilter} onFilterChange={() => {}}
    sortBy="recent" onSortChange={() => {}} viewMode="grid" onViewChange={() => {}} isOpen />,
);

describe('FilterBar state chips', () => {
  it('say the Archived chip is on while it is shown', () => {
    bar('archived');
    expect(screen.getByRole('button', { name: /Archived/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('say the Archived chip is off while All is shown', () => {
    bar('all');
    expect(screen.getByRole('button', { name: /Archived/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
