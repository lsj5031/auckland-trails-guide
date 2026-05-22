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

  it('renders parking information', () => {
    const trail = createMockTrail({
      parking: {
        name: 'Test Parking Lot',
        description: 'Free parking available.',
        coordinate: { lat: -36.85, lng: 174.77 },
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    expect(screen.getByText('Test Parking Lot')).toBeInTheDocument();
    expect(screen.getByText('Free parking available.')).toBeInTheDocument();
  });

  it('renders a "Get Directions" link', () => {
    const trail = createMockTrail({
      parking: {
        name: 'Parking',
        description: 'Parking spot.',
        coordinate: { lat: -36.85, lng: 174.77 },
      },
    });
    render(<TrailDetailView trail={trail} onBack={vi.fn()} />);
    const link = screen.getByText('Get Directions');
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
});
