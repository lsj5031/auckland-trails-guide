import { renderToStaticMarkup } from 'react-dom/server';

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

/**
 * Builds the inner HTML for a trail parking marker. The element is a
 * focusable button so keyboard users can Tab to a trail and press Enter/Space.
 */
export function createCustomIconHtml(isActive: boolean, trailName: string): string {
  return renderToStaticMarkup(
    <div
      role="button"
      tabIndex={0}
      aria-label={`Select trail: ${trailName}`}
      aria-current={isActive ? 'true' : undefined}
      className="trail-marker"
      style={{
        width: '32px',
        height: '32px',
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
        backgroundColor: isActive ? '#f9a916' : '#27262b',
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke={isActive ? '#000000' : '#ffffff'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polygon points="3 11 22 2 13 21 11 13 3 11" />
      </svg>
    </div>,
  );
}
