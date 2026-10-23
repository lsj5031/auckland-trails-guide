import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TrailListView from './TrailListView';
import { createMockTrails } from '../__tests__/trail-helpers';

function defaultProps(overrides: Record<string, unknown> = {}) {
  return {
    summaries: createMockTrails(3),
    onTrailSelect: vi.fn(),
    filterFamilyBiking: false,
    onFilterChange: vi.fn(),
    searchQuery: '',
    onSearchChange: vi.fn(),
    ...overrides,
  };
}

describe('TrailListView', () => {
  it('renders the title and subtitle', () => {
    render(<TrailListView {...defaultProps()} />);
    // Title is split across two lines by a <br> tag — use level-specific role query
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Auckland Trail/);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Guide/);
    expect(screen.getByText(/Interactive guide to/)).toBeInTheDocument();
  });

  it('renders all trails when no filter is active', () => {
    render(<TrailListView {...defaultProps()} />);
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.getByText('Forest Loop')).toBeInTheDocument();
    expect(screen.getByText('Summit Track')).toBeInTheDocument();
  });

  it('shows only family biking trails when filter is on', () => {
    render(<TrailListView {...defaultProps({ filterFamilyBiking: true })} />);
    // Trails at index 0 and 2 are familyBiking = true
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.getByText('Summit Track')).toBeInTheDocument();
    // Trail at index 1 is familyBiking = false
    expect(screen.queryByText('Forest Loop')).not.toBeInTheDocument();
  });

  it('shows empty state when filter matches nothing', () => {
    const nonBikingTrails = createMockTrails(2).map((t) => ({
      ...t,
      familyBiking: false,
      name: 'Non Biking Trail',
    }));
    render(<TrailListView {...defaultProps({ summaries: nonBikingTrails, filterFamilyBiking: true })} />);
    expect(screen.getByText(/No trails match/)).toBeInTheDocument();
    expect(screen.getByText('Clear filters')).toBeInTheDocument();
  });

  it('calls onTrailSelect when a trail card is clicked', () => {
    const onSelect = vi.fn();
    render(<TrailListView {...defaultProps({ onTrailSelect: onSelect })} />);
    fireEvent.click(screen.getByText('Coastal Path'));
    expect(onSelect).toHaveBeenCalledWith('trail-1');
  });

  it('calls onFilterChange when the filter button is clicked', () => {
    const onFilterChange = vi.fn();
    render(<TrailListView {...defaultProps({ onFilterChange })} />);
    fireEvent.click(screen.getByText('Family Biking'));
    expect(onFilterChange).toHaveBeenCalledWith(true);
  });

  it('renders the search input', () => {
    render(<TrailListView {...defaultProps()} />);
    const input = screen.getByPlaceholderText(/Search trails/);
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('aria-keyshortcuts', '/');
  });

  it('focuses search with the slash shortcut', () => {
    render(<TrailListView {...defaultProps()} />);
    fireEvent.keyDown(window, { key: '/' });
    expect(screen.getByPlaceholderText(/Search trails/)).toHaveFocus();
  });

  it('announces the filtered result count politely', () => {
    render(<TrailListView {...defaultProps({ searchQuery: 'Coastal' })} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 trail match your filters.');
  });

  it('filters trails by name when searching', () => {
    render(<TrailListView {...defaultProps({ searchQuery: 'Coastal' })} />);
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.queryByText('Forest Loop')).not.toBeInTheDocument();
    expect(screen.queryByText('Summit Track')).not.toBeInTheDocument();
  });

  it('filters trails by description when searching', () => {
    render(<TrailListView {...defaultProps({ searchQuery: 'peaceful' })} />);
    expect(screen.getByText('Forest Loop')).toBeInTheDocument();
    expect(screen.queryByText('Coastal Path')).not.toBeInTheDocument();
    expect(screen.queryByText('Summit Track')).not.toBeInTheDocument();
  });

  it('search is case-insensitive', () => {
    render(<TrailListView {...defaultProps({ searchQuery: 'COASTAL' })} />);
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.queryByText('Forest Loop')).not.toBeInTheDocument();
  });

  it('shows all trails when search query is cleared', () => {
    const { rerender } = render(<TrailListView {...defaultProps({ searchQuery: 'nonexistent' })} />);
    expect(screen.queryByText('Coastal Path')).not.toBeInTheDocument();
    rerender(<TrailListView {...defaultProps({ searchQuery: '' })} />);
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.getByText('Forest Loop')).toBeInTheDocument();
    expect(screen.getByText('Summit Track')).toBeInTheDocument();
  });

  it('shows clear button when search has text', () => {
    render(<TrailListView {...defaultProps({ searchQuery: 'Coastal' })} />);
    expect(screen.getByLabelText('Clear search')).toBeInTheDocument();
  });

  it('does not show clear button when search is empty', () => {
    render(<TrailListView {...defaultProps()} />);
    expect(screen.queryByLabelText('Clear search')).not.toBeInTheDocument();
  });

  it('calls onSearchChange when typing in the search input', () => {
    const onSearchChange = vi.fn();
    render(<TrailListView {...defaultProps({ onSearchChange })} />);
    const input = screen.getByPlaceholderText(/Search trails/);
    fireEvent.change(input, { target: { value: 'Coastal' } });
    expect(onSearchChange).toHaveBeenCalledWith('Coastal');
  });

  it('calls onSearchChange with empty string when clear is clicked', () => {
    const onSearchChange = vi.fn();
    render(<TrailListView {...defaultProps({ searchQuery: 'Coastal', onSearchChange })} />);
    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(onSearchChange).toHaveBeenCalledWith('');
  });

  it('clears both search and filter from the empty state', () => {
    const onFilterChange = vi.fn();
    const onSearchChange = vi.fn();
    render(<TrailListView {...defaultProps({
      filterFamilyBiking: true,
      searchQuery: 'nonexistent',
      onFilterChange,
      onSearchChange,
    })} />);
    fireEvent.click(screen.getByText('Clear filters'));
    expect(onFilterChange).toHaveBeenCalledWith(false);
    expect(onSearchChange).toHaveBeenCalledWith('');
  });

  it('shows correct trail count in footer', () => {
    render(<TrailListView {...defaultProps()} />);
    expect(screen.getByText('3 trails available')).toBeInTheDocument();
  });
});
