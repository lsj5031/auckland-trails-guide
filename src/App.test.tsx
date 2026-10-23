import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import App from './App';
import * as repository from './trail-repository';
import type { TrailMapProps } from './components/Map';

// The map and route-audit views pull in Leaflet; stub them so App-level tests
// focus on the sidebar, deep linking, and selection behavior.
vi.mock('./components/Map', () => ({
  default: ({ summaries }: TrailMapProps) => <div data-testid="map-stub" data-trails={summaries.map((t) => t.id).join(',')} />,
}));

vi.mock('./components/RouteAuditView', () => ({
  default: () => <div data-testid="route-audit-stub" />,
}));

const CORNWALL_HASH = '#/trail/cornwall-park-loop';
const AMBURY_HASH = '#/trail/ambury-park';

beforeEach(() => {
  window.location.hash = '';
});

afterEach(() => vi.restoreAllMocks());

describe('App', () => {
  it('shows a summaries error and retries without changing the URL', async () => {
    const load = vi.spyOn(repository, 'loadTrailSummaries').mockRejectedValueOnce(new Error('offline'));
    window.location.hash = '#/?family=1&q=coastal';
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    expect(screen.queryByText('Loading trails…')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByPlaceholderText(/Search trails/)).toHaveValue('coastal');
    expect(window.location.hash).toBe('#/?family=1&q=coastal');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('retries a failed trail load and retains the selected URL', async () => {
    const load = vi.spyOn(repository, 'getTrailById').mockRejectedValueOnce(new Error('offline'));
    window.location.hash = CORNWALL_HASH;
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 2, name: /^Cornwall Park/ })).toBeInTheDocument();
    expect(window.location.hash).toBe(CORNWALL_HASH);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('offers recovery for missing trail data and preserves filters on back navigation', async () => {
    vi.spyOn(repository, 'getTrailById').mockResolvedValueOnce(undefined);
    window.location.hash = `${CORNWALL_HASH}?family=1&q=park`;
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('currently unavailable');
    expect(screen.queryByText('Loading trail…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to trails' }));
    expect(window.location.hash).toBe('#/?family=1&q=park');
    expect(await screen.findByPlaceholderText(/Search trails/)).toHaveValue('park');
  });

  it('ignores a late rejection after selection changes and can revisit that trail', async () => {
    let rejectFirst!: (error: Error) => void;
    const load = vi.spyOn(repository, 'getTrailById').mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectFirst = reject;
    }));
    window.location.hash = CORNWALL_HASH;
    render(<App />);
    await screen.findByText('Loading trail…');
    window.location.hash = AMBURY_HASH;
    expect(await screen.findByRole('heading', { level: 2, name: /Ambury Foreshore Path/ })).toBeInTheDocument();
    await act(async () => rejectFirst(new Error('late failure')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(window.location.hash).toBe(AMBURY_HASH);
    window.location.hash = CORNWALL_HASH;
    expect(await screen.findByRole('heading', { level: 2, name: /^Cornwall Park/ })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('deep-links to a trail on initial load', async () => {
    window.location.hash = CORNWALL_HASH;
    render(<App />);

    expect(await screen.findByRole('heading', { level: 2, name: /Cornwall Park/ })).toBeInTheDocument();
  });

  it('selecting a trail updates the hash and shows its detail', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Cornwall Park Loop Path/ }));

    expect(window.location.hash).toBe(CORNWALL_HASH);
    expect(await screen.findByRole('heading', { level: 2, name: /Cornwall Park/ })).toBeInTheDocument();
  });

  it('returns to the list and clears the hash via the back button', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Cornwall Park Loop Path/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Back to trails/ }));

    expect(window.location.hash).toBe('#/');
    expect(await screen.findByRole('heading', { level: 1, name: /Auckland Trail/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('responds to back/forward navigation via the hash', async () => {
    window.location.hash = CORNWALL_HASH;
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: /Cornwall Park/ });

    // Back to the list.
    window.location.hash = '#/';
    expect(await screen.findByRole('heading', { level: 1, name: /Auckland Trail/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();

    // Forward to a different trail.
    window.location.hash = AMBURY_HASH;
    expect(await screen.findByRole('heading', { level: 2, name: /Ambury Foreshore Path/ })).toBeInTheDocument();
  });

  it('falls back to the list for an unknown trail hash', async () => {
    window.location.hash = '#/trail/does-not-exist';
    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: /Auckland Trail/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('opens a focus-trapped mobile map and restores focus after Escape', async () => {
    render(<App />);
    const trigger = await screen.findByRole('button', { name: 'Map' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Trail map' });
    expect(dialog).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('persists the family-biking filter to the hash', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Family Biking/ }));

    expect(window.location.hash).toBe('#/?family=1');
  });

  it('persists the search query to the hash', async () => {
    render(<App />);

    fireEvent.change(await screen.findByPlaceholderText(/Search trails/), {
      target: { value: 'coastal' },
    });

    expect(window.location.hash).toBe('#/?q=coastal');
  });

  it('restores the filter and search query from the hash', async () => {
    window.location.hash = '#/?family=1&q=coastal';
    render(<App />);

    expect(await screen.findByRole('button', { name: /Family Biking/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByPlaceholderText(/Search trails/)).toHaveValue('coastal');
  });

  it('shares discovery results with the map, preserves them on back, and clears them together', async () => {
    const trails = await repository.loadTrailSummaries();
    window.location.hash = '#/?family=1&q=park&maxDuration=60&difficulty=Easy&sort=distance';
    render(<App />);
    await screen.findByRole('combobox', { name: 'Maximum duration' });
    const expected = trails.filter((t) => t.familyBiking && /park/i.test(`${t.name} ${t.description}`) && t.durationMinutes <= 60 && t.difficulty === 'Easy')
      .sort((a, b) => a.distanceKm - b.distanceKm).map((t) => t.id).join(',');
    expect((await screen.findByTestId('map-stub')).getAttribute('data-trails')).toBe(expected);
    fireEvent.click(screen.getByRole('button', { name: /Te Whau Pathway/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to trails' }));
    expect(screen.getByRole('combobox', { name: 'Maximum duration' })).toHaveValue('60');
    expect(window.location.hash).toBe('#/?family=1&q=park&maxDuration=60&difficulty=Easy&sort=distance');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.hash).toBe('#/');
    expect(screen.getByRole('combobox', { name: 'Difficulty' })).toHaveValue('all');
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue('default');
    expect(screen.getByRole('button', { name: 'Family Biking' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('textbox', { name: 'Search trails' })).toHaveValue('');
    expect(screen.getByTestId('map-stub')).toHaveAttribute('data-trails', trails.map((t) => t.id).join(','));
  });
});
