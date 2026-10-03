import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TrailDetailView from './TrailDetailView';
import { createMockTrail } from '../__tests__/trail-helpers';

describe('TrailDetailView', () => {
  it('renders trail name and description', () => {
    const trail = createMockTrail({
      name: 'Coastal Path',
      description: 'A beautiful coastal walk.',
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Coastal Path')).toBeInTheDocument();
    expect(screen.getByText('A beautiful coastal walk.')).toBeInTheDocument();
  });

  it('renders difficulty badge', () => {
    const trail = createMockTrail({ difficulty: 'Hard' });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Hard')).toBeInTheDocument();
  });

  it('renders duration and distance badges', () => {
    const trail = createMockTrail({ durationMinutes: 90, distanceKm: 5.2 });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText(/90 mins/)).toBeInTheDocument();
    expect(screen.getByText(/5.2 km/)).toBeInTheDocument();
  });

  it('renders route review status when geometry metadata is available', () => {
    const trail = createMockTrail({
      geometry: {
        source: 'council',
        quality: 'verified',
        reviewedOn: '2026-05-22',
        sourceIds: ['council-arcgis:itemid/1'],
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Council route')).toBeInTheDocument();
  });

  it('labels partial council routes as official council lines', () => {
    const trail = createMockTrail({
      geometry: {
        source: 'council',
        quality: 'partial',
        reviewedOn: '2026-05-22',
        sourceIds: ['council-arcgis:itemid/1'],
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Council line')).toBeInTheDocument();
  });

  it('labels OSM verified routes as matches rather than reviewed routes', () => {
    const trail = createMockTrail({
      geometry: {
        source: 'osm',
        quality: 'verified',
        reviewedOn: '2026-05-22',
        sourceIds: ['way/1'],
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('OSM match')).toBeInTheDocument();
  });

  it('renders suggested start information', () => {
    const trail = createMockTrail({
      parking: {
        name: 'Test Start Point',
        description: 'Start beside the reserve entrance.',
        coordinate: { lat: -36.85, lng: 174.77 },
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Suggested Start / Access')).toBeInTheDocument();
    expect(screen.getByText('Test Start Point')).toBeInTheDocument();
    expect(screen.getByText('Start beside the reserve entrance.')).toBeInTheDocument();
  });

  it('renders a directions-to-start link', () => {
    const trail = createMockTrail({
      parking: {
        name: 'Start',
        description: 'Trail start.',
        coordinate: { lat: -36.85, lng: 174.77 },
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    const link = screen.getByText('Directions to start');
    expect(link).toBeInTheDocument();
    expect(link.closest('a')).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
  });

  it('renders family biking section when applicable', () => {
    const trail = createMockTrail({ familyBiking: true });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Great for Family Biking')).toBeInTheDocument();
  });

  it('does not render family biking section when not applicable', () => {
    const trail = createMockTrail({ familyBiking: false });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.queryByText('Great for Family Biking')).not.toBeInTheDocument();
  });

  it('renders the ElevationProfile component', () => {
    const trail = createMockTrail();
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Elevation Profile (m)')).toBeInTheDocument();
  });

  it('calls onBack when back button is clicked', () => {
    const onBack = vi.fn();
    const trail = createMockTrail();
    render(<TrailDetailView trail={trail} onBack={onBack} />);
    fireEvent.click(screen.getByText('Back to trails'));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('moves focus to the trail heading on mount', () => {
    render(<TrailDetailView trail={createMockTrail({ name: 'Coastal Path' })} onBack={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
  });

  it('distinguishes dated visitor advice from geometry review', () => {
    const trail = createMockTrail({
      access: { notes: ['Cross the coast at low tide.'], sourceUrl: 'https://www.aucklandcouncil.govt.nz/park', checkedOn: '2026-10-03' },
      geometry: { source: 'osm', quality: 'partial', reviewedOn: '2026-08-19', sourceIds: [], sourceUrl: 'https://www.openstreetmap.org/way/1' },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Cross the coast at low tide.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Official visitor information' })).toHaveAttribute('href', trail.access!.sourceUrl);
    expect(screen.getByRole('link', { name: 'Route geometry source' })).toHaveAttribute('href', trail.geometry!.sourceUrl);
    expect(screen.getByText(/This is not a current track status check/)).toHaveTextContent('2026-08-19');
    expect(screen.getByText(/Advice checked/)).toHaveTextContent('2026-10-03');
  });

  it.each([[8, true], [7, false]])('warns about limited relief only when at least 80%% of samples repeat (%s)', (repeated, warning) => {
    const trail = createMockTrail({
      elevationProfile: Array.from({ length: 10 }, (_, index) => ({ distance: index / 10, elevation: index < repeated ? 20 : 20 + index })),
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(!!screen.queryByText(/A flat profile does not confirm step-free access/)).toBe(warning);
  });
});
