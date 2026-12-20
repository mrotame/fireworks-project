export type DoubleEscAction = 'ignore' | 'confirm' | 'exit';

export const DOUBLE_ESC_WINDOW_MS = 3000;
export const DOUBLE_ESC_DEDUPE_MS = 150;

export class DoubleEscGuard {
  private active = false;
  private firstEscAtMs: number | null = null;
  private expiresAtMs: number | null = null;

  public activate(): void {
    this.active = true;
    this.firstEscAtMs = null;
    this.expiresAtMs = null;
  }

  public deactivate(): void {
    this.active = false;
    this.firstEscAtMs = null;
    this.expiresAtMs = null;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isConfirming(nowMs: number): boolean {
    return this.active && this.expiresAtMs !== null && nowMs <= this.expiresAtMs;
  }

  /**
   * Processes an ESC attempt (either keydown('Escape') or non-programmatic fullscreen exit).
   * Deduplicates rapid dual events (keydown + fullscreenchange) fired by the same physical keypress.
   */
  public handleEscape(nowMs: number): DoubleEscAction {
    if (!this.active) return 'ignore';

    // Deduplicate same physical keypress firing both fullscreenchange and keydown
    if (
      this.firstEscAtMs !== null &&
      nowMs - this.firstEscAtMs < DOUBLE_ESC_DEDUPE_MS
    ) {
      return 'ignore';
    }

    if (this.expiresAtMs !== null && nowMs <= this.expiresAtMs) {
      this.deactivate();
      return 'exit';
    }

    this.firstEscAtMs = nowMs;
    this.expiresAtMs = nowMs + DOUBLE_ESC_WINDOW_MS;
    return 'confirm';
  }

  /** Returns true if an active confirmation just expired */
  public tick(nowMs: number): boolean {
    if (!this.active || this.expiresAtMs === null) return false;
    if (nowMs > this.expiresAtMs) {
      this.firstEscAtMs = null;
      this.expiresAtMs = null;
      return true;
    }
    return false;
  }
}
