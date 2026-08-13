import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from './App';

// The map and route-audit views pull in Leaflet; stub them so App-level tests
// focus on the sidebar, deep linking, and selection behavior.
vi.mock('./components/Map', () => ({
  default: () => <div data-testid="map-stub" />,
}));

vi.mock('./components/RouteAuditView', () => ({
  default: () => <div data-testid="route-audit-stub" />,
}));

const CORNWALL_HASH = '#/trail/cornwall-park-loop';
const AMBURY_HASH = '#/trail/ambury-park';

beforeEach(() => {
  window.location.hash = '';
});

describe('App', () => {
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
});
