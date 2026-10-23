import { describe, it, expect, vi } from 'vitest';
import { createClusterIconHtml, createCustomIconHtml, handleMarkerKeydown } from './map-marker-icon';

describe('handleMarkerKeydown', () => {
  const makeEvent = (key: string) => ({
    originalEvent: { key, preventDefault: vi.fn() },
  });

  it.each([
    { key: 'Enter', label: 'Enter' },
    { key: ' ', label: 'Space' },
    { key: 'Spacebar', label: 'legacy Spacebar' },
  ])('activates the marker on $label', ({ key }) => {
    const onActivate = vi.fn();
    const event = makeEvent(key);

    handleMarkerKeydown(event, onActivate);

    expect(event.originalEvent.preventDefault).toHaveBeenCalledOnce();
    expect(onActivate).toHaveBeenCalledOnce();
  });

  it('ignores other keys without activating or preventing default', () => {
    const onActivate = vi.fn();
    const event = makeEvent('Tab');

    handleMarkerKeydown(event, onActivate);

    expect(event.originalEvent.preventDefault).not.toHaveBeenCalled();
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe('createClusterIconHtml', () => {
  it('renders a focusable cluster button with a zoom label', () => {
    const html = createClusterIconHtml(7);
    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-label="Cluster of 7 trailheads. Zoom in for individual trails."');
    expect(html).toContain('class="trail-cluster"');
    expect(html).toContain('>7<');
  });

  it('normalises absurd counts for the visible label', () => {
    expect(createClusterIconHtml(0)).toContain('>1<');
    expect(createClusterIconHtml(4.8)).toContain('>4<');
  });
});

describe('createCustomIconHtml', () => {
  it('renders a focusable, labelled button', () => {
    const html = createCustomIconHtml(false, 'Mt Eden Summit');
    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-label="Select trail: Mt Eden Summit"');
  });

  it('marks the active trail with aria-current', () => {
    expect(createCustomIconHtml(true, 'Mt Eden Summit')).toContain('aria-current="true"');
    expect(createCustomIconHtml(false, 'Mt Eden Summit')).not.toContain('aria-current');
  });

  it('treats the inner glyph as decorative', () => {
    expect(createCustomIconHtml(false, 'Mt Eden Summit')).toContain('aria-hidden="true"');
  });
});
