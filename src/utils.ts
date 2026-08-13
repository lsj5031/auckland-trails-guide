import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

/**
 * Runs `callback` once the browser is idle (after first paint), so it doesn't
 * compete with critical rendering. Falls back to a zero-delay timeout when
 * `requestIdleCallback` is unavailable (e.g. Safari, jsdom). Returns a cancel
 * function for cleanup.
 */
export function scheduleWhenIdle(callback: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(() => callback(), { timeout: 2000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = setTimeout(callback, 0);
  return () => clearTimeout(handle);
}
