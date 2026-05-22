import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ElevationProfile from './ElevationProfile';
import type { ElevationPoint } from '../types';

describe('ElevationProfile', () => {
  const sampleData: ElevationPoint[] = [
    { distance: 0, elevation: 40 },
    { distance: 1.0, elevation: 80 },
    { distance: 2.0, elevation: 120 },
    { distance: 3.0, elevation: 60 },
    { distance: 4.0, elevation: 40 },
  ];

  it('renders the heading', () => {
    render(<ElevationProfile data={sampleData} />);
    expect(screen.getByText('Elevation Profile (m)')).toBeInTheDocument();
  });

  it('renders an SVG element', () => {
    const { container } = render(<ElevationProfile data={sampleData} />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
  });

  it('renders nothing when data is empty', () => {
    const { container } = render(<ElevationProfile data={[]} />);
    expect(container.textContent).toBe('');
  });

  it('renders nothing when data is a single point', () => {
    const single: ElevationPoint[] = [{ distance: 0, elevation: 100 }];
    const { container } = render(<ElevationProfile data={single} />);
    // Should still render an SVG with one point
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('renders Y-axis labels with elevation values', () => {
    render(<ElevationProfile data={sampleData} />);
    // min elevation is 40, max is 120 — Y-axis labels should include these
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
  });

  it('renders X-axis labels with distance values in km', () => {
    render(<ElevationProfile data={sampleData} />);
    // First and last distance values
    expect(screen.getByText('0.0km')).toBeInTheDocument();
    expect(screen.getByText('4.0km')).toBeInTheDocument();
  });
});
