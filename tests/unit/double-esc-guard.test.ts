import { describe, expect, it } from 'vitest';
import {
  DOUBLE_ESC_DEDUPE_MS,
  DOUBLE_ESC_WINDOW_MS,
  DoubleEscGuard,
} from '../../src/show/DoubleEscGuard';

describe('DoubleEscGuard', () => {
  it('ignores escape when inactive', () => {
    const guard = new DoubleEscGuard();
    expect(guard.handleEscape(1000)).toBe('ignore');
  });

  it('requires two ESC presses within 3000ms to exit', () => {
    const guard = new DoubleEscGuard();
    guard.activate();

    expect(guard.handleEscape(1000)).toBe('confirm');
    expect(guard.isConfirming(1500)).toBe(true);

    // Second ESC within window -> exits immediately
    expect(guard.handleEscape(2200)).toBe('exit');
    expect(guard.isActive()).toBe(false);
  });

  it('deduplicates simultaneous fullscreenchange + keydown from the same keypress', () => {
    const guard = new DoubleEscGuard();
    guard.activate();

    expect(guard.handleEscape(1000)).toBe('confirm');
    // Browser fires keydown 20ms after fullscreenchange
    expect(guard.handleEscape(1000 + DOUBLE_ESC_DEDUPE_MS - 30)).toBe('ignore');
    expect(guard.isActive()).toBe(true);
    expect(guard.isConfirming(1200)).toBe(true);

    // Genuine second keypress 500ms later exits
    expect(guard.handleEscape(1500)).toBe('exit');
  });

  it('clears confirmation after 3000ms timeout without exiting the show', () => {
    const guard = new DoubleEscGuard();
    guard.activate();

    expect(guard.handleEscape(1000)).toBe('confirm');
    expect(guard.tick(1000 + DOUBLE_ESC_WINDOW_MS - 10)).toBe(false);
    expect(guard.tick(1000 + DOUBLE_ESC_WINDOW_MS + 10)).toBe(true);
    expect(guard.isConfirming(5000)).toBe(false);
    expect(guard.isActive()).toBe(true);

    // A later ESC starts a fresh confirmation instead of exiting
    expect(guard.handleEscape(6000)).toBe('confirm');
  });
});
