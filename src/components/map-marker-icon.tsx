/**
 * Static HTML for trail parking markers, shared by the Leaflet and MapLibre
 * renderers. Plain template string on purpose: the marker is static markup,
 * and pulling in react-dom/server for it cost ~190 kB of shipped chunk.
 *
 * The element is a focusable button so keyboard users can Tab to a trail and
 * press Enter/Space (activation is wired by the renderers via
 * handleMarkerKeydown).
 */

/** Keys that activate a focused trail marker, matching native button behavior. */
const MARKER_ACTIVATION_KEYS = new Set(['Enter', ' ', 'Spacebar']);

export interface MarkerKeydownEvent {
  originalEvent: {
    key: string;
    preventDefault: () => void;
  };
}

/**
 * Handles a keydown on a trail marker. Enter and Space (including the legacy
 * "Spacebar" value) activate the marker, matching the native button behavior
 * of the focusable inner element.
 */
export function handleMarkerKeydown(
  event: MarkerKeydownEvent,
  onActivate: () => void,
): void {
  if (MARKER_ACTIVATION_KEYS.has(event.originalEvent.key)) {
    event.originalEvent.preventDefault();
    onActivate();
  }
}

/** Escape a value for safe interpolation into the attribute below. */
function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function createCustomIconHtml(isActive: boolean, trailName: string): string {
  const label = escapeAttr(`Select trail: ${trailName}`);
  const background = isActive ? '#d95c2b' : '#17201a';
  const stroke = isActive ? '#17201a' : '#fbf9f3';
  const current = isActive ? ' aria-current="true"' : '';
  return `<div role="button" tabindex="0" aria-label="${label}"${current} class="trail-marker" style="width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer; box-shadow: 0 10px 18px -8px rgb(23 32 26 / 0.55), 0 2px 4px -2px rgb(23 32 26 / 0.25); background-color: ${background};"><svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"></polygon></svg></div>`;
}
