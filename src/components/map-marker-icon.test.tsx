import { describe, it, expect, vi } from 'vitest';
import { createCustomIconHtml, handleMarkerKeydown } from './map-marker-icon';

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
