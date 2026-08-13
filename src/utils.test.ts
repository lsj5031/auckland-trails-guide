import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleWhenIdle } from './utils';

const originalRequestIdleCallback = window.requestIdleCallback;
const originalCancelIdleCallback = window.cancelIdleCallback;

afterEach(() => {
  vi.useRealTimers();
  window.requestIdleCallback = originalRequestIdleCallback;
  window.cancelIdleCallback = originalCancelIdleCallback;
});

describe('scheduleWhenIdle', () => {
  it('schedules via requestIdleCallback when available and cancels', () => {
    const cancelIdle = vi.fn();
    let scheduled: (() => void) | undefined;
    const idleCallback = vi.fn((callback: () => void) => {
      scheduled = callback;
      return 7;
    });
    window.requestIdleCallback = idleCallback as unknown as typeof window.requestIdleCallback;
    window.cancelIdleCallback = cancelIdle as unknown as typeof window.cancelIdleCallback;

    const task = vi.fn();
    const cancel = scheduleWhenIdle(task);

    expect(idleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 2000 });

    scheduled?.();
    expect(task).toHaveBeenCalledOnce();

    cancel();
    expect(cancelIdle).toHaveBeenCalledWith(7);
  });

  it('falls back to a timeout when requestIdleCallback is unavailable', () => {
    vi.useFakeTimers();
    window.requestIdleCallback = undefined as unknown as typeof window.requestIdleCallback;

    const task = vi.fn();
    scheduleWhenIdle(task);
    expect(task).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(task).toHaveBeenCalledOnce();

    const task2 = vi.fn();
    const cancel = scheduleWhenIdle(task2);
    cancel();
    vi.runAllTimers();
    expect(task2).not.toHaveBeenCalled();
  });
});
