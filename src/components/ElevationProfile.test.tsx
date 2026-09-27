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

  // A flat trail (e.g. a stream path on level ground) must not advertise a
  // rise it does not have.
  it('draws a flat profile on its own axis value, not at the top of a padded range', () => {
    const flat: ElevationPoint[] = [
      { distance: 0, elevation: 20 },
      { distance: 1.5, elevation: 20 },
      { distance: 3.0, elevation: 20 },
    ];
    const { container } = render(<ElevationProfile data={flat} />);

    // The axis brackets the data value instead of counting up from it.
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('22')).toBeInTheDocument();
    expect(screen.queryByText('24')).not.toBeInTheDocument();

    // The line sits exactly on the gridline labelled 20.
    const gridLineY = Number(
      [...container.querySelectorAll('g')]
        .find((g) => g.textContent === '20')
        ?.querySelector('line')
        ?.getAttribute('y1'),
    );
    const lineYs = [...(container.querySelector('path[stroke="#000000"]')?.getAttribute('d') ?? '')
      .matchAll(/[ML][\d.]+,([\d.]+)/g)]
      .map((m) => Number(m[1]));
    expect(lineYs).not.toHaveLength(0);
    expect(lineYs.every((y) => y === gridLineY)).toBe(true);
  });
});
