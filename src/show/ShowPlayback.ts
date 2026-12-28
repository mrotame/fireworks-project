import {
  AudioCue,
  PlaybackState,
  ShowCue,
  ShowProject,
  sanitizeShowOffsetSec,
} from './ShowTypes';
import { resolveCueTiming } from './FireworkTiming';

export type PlaybackMode = 'preview' | 'play-show';

export interface ActiveAudioBlock {
  cue: AudioCue;
  /** Offset into the underlying AudioBuffer at the queried show timestamp. */
  offsetSec: number;
  /** Seconds remaining until trimEndSec. */
  remainingSec: number;
}

export interface ShowPlaybackCallbacks {
  onFireCue(cue: ShowCue): void;
  onAudioBlockStart?(cue: AudioCue, offsetSec: number): void;
  onAudioBlockStop?(cueId: string): void;
  onTimeUpdate?(timeSec: number): void;
  onStateChange?(state: PlaybackState, mode: PlaybackMode | null): void;
  onPreviewEnded?(resetPlayheadSec: number): void;
  onLoopRestart?(): void;
}

export const LOOP_CLEAR_DELAY_SEC = 3.0;
export const MIN_FIREWORK_SYNC_OFFSET_MS = -5000;
export const MAX_FIREWORK_SYNC_OFFSET_MS = 5000;

export function clampFireworkSyncOffsetMs(offsetMs: number): number {
  if (!Number.isFinite(offsetMs)) return 0;
  return Math.max(
    MIN_FIREWORK_SYNC_OFFSET_MS,
    Math.min(MAX_FIREWORK_SYNC_OFFSET_MS, Math.round(offsetMs))
  );
}

export function getVisibleShowCues(project: ShowProject): ShowCue[] {
  const visibleLayerIds = new Set(
    project.layers.filter((l) => l.visible).map((l) => l.id)
  );
  const activeTrackIds = new Set(
    project.tracks.filter((t) => visibleLayerIds.has(t.layerId)).map((t) => t.id)
  );
  return project.cues
    .filter((c) => activeTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime || a.id.localeCompare(b.id));
}

/**
 * Visible audio cues (FR-015): mirrors getVisibleShowCues filtering tracks
 * whose layer is both `visible === true` and `kind === 'audio'`.
 */
export function getVisibleAudioCues(project: ShowProject): AudioCue[] {
  const audioCues = project.audioCues ?? [];
  if (audioCues.length === 0) return [];
  const visibleAudioLayerIds = new Set(
    project.layers
      .filter((l) => l.visible && l.kind === 'audio')
      .map((l) => l.id)
  );
  const activeTrackIds = new Set(
    project.tracks
      .filter((t) => visibleAudioLayerIds.has(t.layerId))
      .map((t) => t.id)
  );
  return audioCues
    .filter((c) => activeTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime || a.id.localeCompare(b.id));
}

function audioCueEndSec(cue: AudioCue): number {
  return cue.startTime + Math.max(0, cue.trimEndSec - cue.trimStartSec);
}

/**
 * Computes every visible audio block active at `timeSec` with exact trim
 * offset (Q6/Q8: deterministic seek + full polyphony across tracks).
 */
export function activeAudioPlanAt(
  project: ShowProject,
  timeSec: number
): ActiveAudioBlock[] {
  return activeAudioPlanFromList(getVisibleAudioCues(project), timeSec);
}

function activeAudioPlanFromList(
  audioCues: AudioCue[],
  timeSec: number
): ActiveAudioBlock[] {
  const result: ActiveAudioBlock[] = [];
  for (const cue of audioCues) {
    const used = Math.max(0, cue.trimEndSec - cue.trimStartSec);
    if (used <= 0) continue;
    const end = cue.startTime + used;
    if (timeSec + 1e-6 >= cue.startTime && timeSec < end - 1e-6) {
      const elapsed = Math.max(0, timeSec - cue.startTime);
      result.push({
        cue,
        offsetSec: cue.trimStartSec + elapsed,
        remainingSec: Math.max(0, used - elapsed),
      });
    }
  }
  return result;
}

/**
 * Effective show end (Q4 / R6): max of project durationSec and the end of the
 * last visible audio block so Play Show / Loop waits for music to finish.
 */
export function computeEffectiveEndSec(project: ShowProject): number {
  let end = project.durationSec;
  for (const cue of getVisibleAudioCues(project)) {
    const cueEnd = audioCueEndSec(cue);
    if (cueEnd > end) end = cueEnd;
  }
  return end;
}

/**
 * Visual tail of a single firework cue (feature 021 / R2): the same formula
 * the engine uses in `seekShowToTime` to decide which cues overlap an instant
 * (`FireworkEngine.ts:1008`) — `startTime + max(totalDurationSec + 2.0,
 * ascentSec + 7.2)`. Keeps bar, scrub clamp and deterministic rebuild in sync.
 */
export function computeCueVisualEndSec(cue: ShowCue): number {
  const resolved = resolveCueTiming(cue);
  return (
    cue.startTime +
    Math.max(resolved.totalDurationSec + 2.0, resolved.ascentSec + 7.2)
  );
}

/**
 * Total displayed show duration (feature 021 / R2, Q9): max of the project
 * timeline, the end of the last visible audio block and the visual tail of
 * every visible firework cue. `LOOP_CLEAR_DELAY_SEC` NEVER enters (post-end
 * waiting is not show time). Never negative.
 */
export function computeTotalShowDurationSec(project: ShowProject): number {
  let total = Math.max(0, project.durationSec);
  for (const cue of getVisibleAudioCues(project)) {
    const cueEnd = audioCueEndSec(cue);
    if (cueEnd > total) total = cueEnd;
  }
  for (const cue of getVisibleShowCues(project)) {
    const visualEnd = computeCueVisualEndSec(cue);
    if (visualEnd > total) total = visualEnd;
  }
  return total;
}

export class ShowPlayback {
  private state: PlaybackState = 'stopped';
  private mode: PlaybackMode | null = null;
  /** Ephemeral transport memory (feature 021): phase frozen by pause(), restored by resume(). */
  private pausedFromState: PlaybackState | null = null;
  private sortedCues: ShowCue[] = [];
  private sortedAudioCues: AudioCue[] = [];
  private activeAudioIds = new Set<string>();
  private nextCueIndex = 0;
  private currentTimeSec = 0;
  /** Live firework-vs-music sync offset in seconds ([-5, +5]): positive delays fireworks, negative advances them. */
  private fireworkOffsetSec = 0;
  /** Project show start offset in seconds ([-3600, +3600]): negative delays start, positive advances into show. */
  private showOffsetSec = 0;
  private previewOriginSec = 0;
  private durationSec = 30;
  private effectiveEndSec = 30;
  private loopShow = false;
  private clearDelaySec = 0;
  /** Master-clock mode: when active, currentTimeSec is derived from an external
   * monotonic clock via syncToWallTime() instead of accumulating frame deltas. */
  private wallClockActive = false;
  private wallAnchorMs = 0;
  private wallBaseSec = 0;
  private readonly callbacks: ShowPlaybackCallbacks;

  constructor(callbacks: ShowPlaybackCallbacks) {
    this.callbacks = callbacks;
  }

  public getState(): PlaybackState {
    return this.state;
  }

  public getMode(): PlaybackMode | null {
    return this.mode;
  }

  public getCurrentTime(): number {
    return this.currentTimeSec;
  }

  public getFireworkOffsetMs(): number {
    return Math.round(this.fireworkOffsetSec * 1000);
  }

  public getFireworkOffsetSec(): number {
    return this.fireworkOffsetSec;
  }

  public getShowOffsetSec(): number {
    return this.showOffsetSec;
  }

  /** Effective firework timeline instant (`currentTimeSec - fireworkOffsetSec`). */
  public getFireworkTimeSec(): number {
    return this.currentTimeSec - this.fireworkOffsetSec;
  }

  /**
   * Adjusts live firework synchronization offset in milliseconds (`[-5000, +5000]`):
   * positive delays fireworks relative to music, negative advances them.
   * Re-aligns `nextCueIndex` silently without touching music playback or wall clock.
   * Returns the resulting firework timeline time in seconds.
   */
  public setFireworkOffsetMs(offsetMs: number): number {
    const clampedMs = clampFireworkSyncOffsetMs(offsetMs);
    this.fireworkOffsetSec = clampedMs / 1000;
    const cueTime = this.getFireworkTimeSec();
    this.realignNextCueIndex(cueTime, true);
    return cueTime;
  }

  private realignNextCueIndex(cueTime: number, inclusive: boolean): void {
    this.nextCueIndex = 0;
    while (
      this.nextCueIndex < this.sortedCues.length &&
      (inclusive
        ? this.sortedCues[this.nextCueIndex].startTime <= cueTime + 1e-6
        : this.sortedCues[this.nextCueIndex].startTime < cueTime - 1e-6)
    ) {
      this.nextCueIndex++;
    }
  }

  public isRunning(): boolean {
    return this.state !== 'stopped';
  }

  private setState(next: PlaybackState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onStateChange?.(this.state, this.mode);
  }

  private prepareSortedCues(project: ShowProject): ShowCue[] {
    return getVisibleShowCues(project);
  }

  private syncAudioBlocks(timeSec: number): void {
    const plan = activeAudioPlanFromList(this.sortedAudioCues, timeSec);
    const shouldBeActive = new Set(plan.map((b) => b.cue.id));

    for (const id of Array.from(this.activeAudioIds)) {
      if (!shouldBeActive.has(id)) {
        this.activeAudioIds.delete(id);
        this.callbacks.onAudioBlockStop?.(id);
      }
    }

    for (const entry of plan) {
      if (!this.activeAudioIds.has(entry.cue.id)) {
        this.activeAudioIds.add(entry.cue.id);
        this.callbacks.onAudioBlockStart?.(entry.cue, entry.offsetSec);
      }
    }
  }

  private stopAllAudioBlocks(): void {
    for (const id of Array.from(this.activeAudioIds)) {
      this.callbacks.onAudioBlockStop?.(id);
    }
    this.activeAudioIds.clear();
  }

  private computeEffectiveEndFromState(): number {
    let end = this.durationSec;
    for (const cue of this.sortedAudioCues) {
      const cueEnd = audioCueEndSec(cue);
      if (cueEnd > end) end = cueEnd;
    }
    return end;
  }

  /**
   * Master clock (regra: NUNCA derivar timeSec de dt acumulado). Quando o modo
   * wall-clock está ativo, `currentTimeSec = wallBaseSec + (nowMs - anchor)/1000`
   * — derives from the real monotonic clock, so frame drops never desync the
   * timeline from the audio hardware clock. Re-anchors on start/resume/seek.
   */
  public syncToWallTime(nowMs: number): void {
    if (this.state !== 'playing') return;
    if (!this.wallClockActive) {
      // First call after start/resume/seek/loop-restart: anchor on the CURRENT
      // timeline position so switching clocks never jumps the playhead.
      this.wallClockActive = true;
      this.wallAnchorMs = nowMs;
      this.wallBaseSec = this.currentTimeSec;
      return;
    }
    const nextTime = this.wallBaseSec + (nowMs - this.wallAnchorMs) / 1000;
    this.currentTimeSec =
      this.mode === 'play-show' ? nextTime : Math.max(0, nextTime);
  }

  private releaseWallClock(): void {
    // Next syncToWallTime() re-anchors from the current position.
    this.wallClockActive = false;
  }

  public startPreview(project: ShowProject, fromSec = 0): boolean {
    const activeCues = this.prepareSortedCues(project);
    const activeAudio = getVisibleAudioCues(project);
    if (activeCues.length === 0 && activeAudio.length === 0) return false;
    const clampedStart = Math.max(0, Math.min(fromSec, project.durationSec));
    const effectiveStart = clampedStart >= project.durationSec ? 0 : clampedStart;

    this.mode = 'preview';
    this.durationSec = project.durationSec;
    this.loopShow = false;
    this.showOffsetSec = 0;
    this.previewOriginSec = effectiveStart;
    this.currentTimeSec = effectiveStart;
    this.fireworkOffsetSec = 0;
    this.clearDelaySec = 0;
    this.pausedFromState = null;
    this.sortedCues = activeCues;
    this.sortedAudioCues = activeAudio;
    this.effectiveEndSec = this.computeEffectiveEndFromState();
    this.activeAudioIds.clear();
    this.realignNextCueIndex(this.getFireworkTimeSec(), false);

    this.releaseWallClock();
    this.setState('playing');
    this.fireDueCues();
    this.syncAudioBlocks(this.currentTimeSec);
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
    return true;
  }

  public startPlayShow(project: ShowProject): boolean {
    const activeCues = this.prepareSortedCues(project);
    const activeAudio = getVisibleAudioCues(project);
    if (activeCues.length === 0 && activeAudio.length === 0) return false;

    this.mode = 'play-show';
    this.durationSec = project.durationSec;
    this.loopShow = project.settings.loopShow;
    this.showOffsetSec = sanitizeShowOffsetSec(project.settings.showOffsetSec ?? 0);
    this.previewOriginSec = 0;
    this.currentTimeSec = this.showOffsetSec;
    this.clearDelaySec = 0;
    this.pausedFromState = null;
    this.sortedCues = activeCues;
    this.sortedAudioCues = activeAudio;
    this.effectiveEndSec = this.computeEffectiveEndFromState();
    this.activeAudioIds.clear();
    this.realignNextCueIndex(this.getFireworkTimeSec(), false);

    this.releaseWallClock();
    this.setState('playing');
    this.fireDueCues();
    this.syncAudioBlocks(this.currentTimeSec);
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
    return true;
  }

  public pause(): void {
    if (this.state === 'paused') return;
    if (this.mode === 'preview') {
      if (this.state !== 'playing') return;
      this.pausedFromState = 'playing';
      this.stopAllAudioBlocks();
      this.setState('paused');
      return;
    }
    // Feature 021 / R1: play-show pause is mode-aware — it may freeze the
    // countdown of waiting-clear / waiting-loop-delay too (pausedFromState).
    if (
      this.mode === 'play-show' &&
      (this.state === 'playing' ||
        this.state === 'waiting-clear' ||
        this.state === 'waiting-loop-delay')
    ) {
      this.pausedFromState = this.state;
      this.stopAllAudioBlocks();
      this.setState('paused');
    }
  }

  public resume(project?: ShowProject): void {
    if (this.state !== 'paused') return;
    if (project) {
      this.durationSec = project.durationSec;
      this.sortedCues = this.prepareSortedCues(project);
      this.sortedAudioCues = getVisibleAudioCues(project);
      this.effectiveEndSec = this.computeEffectiveEndFromState();
      this.realignNextCueIndex(this.getFireworkTimeSec(), true);
    }
    this.releaseWallClock();
    if (this.mode === 'play-show') {
      // Feature 021: restore the exact frozen phase (playing | waiting-*).
      const restore = this.pausedFromState ?? 'playing';
      this.pausedFromState = null;
      this.setState(restore);
      if (restore === 'playing') {
        this.syncAudioBlocks(this.currentTimeSec);
      }
      return;
    }
    this.setState('playing');
    this.syncAudioBlocks(this.currentTimeSec);
  }

  /**
   * Mode-aware seek for Play Show transport (feature 021 / T004b): clamps to
   * [0, computeTotalShowDurationSec], rebuilds nextCueIndex SILENTLY (cues
   * before the target are consumed without firing — the sky rebuild happens in
   * the wiring via engine.seekShowToTime) and stops audio blocks.
   */
  public seekShow(timeSec: number): void {
    if (this.mode !== 'play-show') return;
    const total = this.totalDurationFromState();
    const clamped = Math.max(0, Math.min(Number.isFinite(timeSec) ? timeSec : 0, total));
    this.currentTimeSec = clamped;
    this.realignNextCueIndex(this.getFireworkTimeSec(), true);
    this.releaseWallClock();
    this.stopAllAudioBlocks();
    if (this.state === 'playing') {
      this.syncAudioBlocks(clamped);
    }
    this.callbacks.onTimeUpdate?.(clamped);
  }

  /**
   * Restart from 0.0s when Play/Space is pressed in finished-dark
   * (feature 021 / T008, contract §Fim do show sem loop): rebuilds
   * nextCueIndex and re-fires the timeline from the start; the wiring clears
   * the sky via engine.seekShowToTime(0).
   */
  public restartFromStart(): void {
    if (this.mode !== 'play-show' || this.state !== 'finished-dark') return;
    this.pausedFromState = null;
    this.currentTimeSec = this.showOffsetSec;
    this.realignNextCueIndex(this.getFireworkTimeSec(), false);
    this.clearDelaySec = 0;
    this.activeAudioIds.clear();
    this.releaseWallClock();
    this.setState('playing');
    this.fireDueCues();
    this.syncAudioBlocks(this.currentTimeSec);
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
  }

  /** Total displayed duration derived from the current playback state (R2). */
  private totalDurationFromState(): number {
    let total = Math.max(0, this.durationSec);
    for (const cue of this.sortedAudioCues) {
      const cueEnd = audioCueEndSec(cue);
      if (cueEnd > total) total = cueEnd;
    }
    for (const cue of this.sortedCues) {
      const visualEnd = computeCueVisualEndSec(cue);
      if (visualEnd > total) total = visualEnd;
    }
    return total;
  }

  public seekPreview(timeSec: number, project?: ShowProject): void {
    if (this.mode !== 'preview') return;
    if (project) {
      this.durationSec = project.durationSec;
      this.sortedCues = this.prepareSortedCues(project);
      this.sortedAudioCues = getVisibleAudioCues(project);
      this.effectiveEndSec = this.computeEffectiveEndFromState();
    }
    const clamped = Math.max(0, Math.min(timeSec, this.effectiveEndSec));
    this.currentTimeSec = clamped;
    this.realignNextCueIndex(this.getFireworkTimeSec(), true);
    this.releaseWallClock();
    this.stopAllAudioBlocks();
    if (this.state === 'playing') {
      this.syncAudioBlocks(clamped);
    }
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
  }

  public stop(): number {
    const returnTime = this.mode === 'preview' ? this.previewOriginSec : this.currentTimeSec;
    this.stopAllAudioBlocks();
    this.sortedCues = [];
    this.sortedAudioCues = [];
    this.nextCueIndex = 0;
    this.clearDelaySec = 0;
    this.pausedFromState = null;
    this.mode = null;
    this.currentTimeSec = returnTime;
    this.setState('stopped');
    return returnTime;
  }

  private fireDueCues(): void {
    const cueTime = this.getFireworkTimeSec();
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime <= cueTime + 1e-6
    ) {
      const cue = this.sortedCues[this.nextCueIndex++];
      this.callbacks.onFireCue(cue);
    }
  }

  private hasPendingOrActiveAudio(): boolean {
    if (this.activeAudioIds.size > 0) return true;
    return this.sortedAudioCues.some(
      (c) => audioCueEndSec(c) > this.currentTimeSec + 1e-6
    );
  }

  public step(dt: number, isEngineIdle: () => boolean): void {
    if (this.state === 'stopped' || this.state === 'paused' || this.state === 'finished-dark') {
      return;
    }

    const safeDt = Math.max(0, Math.min(dt, 0.1));

    if (this.state === 'playing') {
      // Master clock: when syncToWallTime() drives timeSec, frame deltas must
      // NEVER be added on top — they would double-count real time.
      if (!this.wallClockActive) {
        this.currentTimeSec += safeDt;
      }
      this.fireDueCues();
      this.syncAudioBlocks(this.currentTimeSec);
      this.callbacks.onTimeUpdate?.(this.currentTimeSec);

      const allFired = this.nextCueIndex >= this.sortedCues.length;
      const audioDone = !this.hasPendingOrActiveAudio();

      if (this.mode === 'preview') {
        if (allFired && audioDone && this.currentTimeSec >= this.effectiveEndSec) {
          const origin = this.previewOriginSec;
          this.stop();
          this.callbacks.onPreviewEnded?.(origin);
        }
      } else if (this.mode === 'play-show') {
        if (allFired && audioDone) {
          if (this.loopShow) {
            this.clearDelaySec = 0;
            this.setState('waiting-clear');
          } else {
            this.setState('finished-dark');
          }
        }
      }
      return;
    }

    if (this.state === 'waiting-clear') {
      if (isEngineIdle() && this.activeAudioIds.size === 0) {
        this.clearDelaySec = 0;
        this.setState('waiting-loop-delay');
      }
      return;
    }

    if (this.state === 'waiting-loop-delay') {
      if (!isEngineIdle() || this.activeAudioIds.size > 0) {
        // Still some residual effect or audio; wait until completely dark/quiet again
        this.clearDelaySec = 0;
        this.setState('waiting-clear');
        return;
      }
      this.clearDelaySec += safeDt;
      if (this.clearDelaySec >= LOOP_CLEAR_DELAY_SEC - 1e-6) {
        this.clearDelaySec = 0;
        this.currentTimeSec = this.showOffsetSec;
        this.realignNextCueIndex(this.getFireworkTimeSec(), false);
        this.activeAudioIds.clear();
        this.releaseWallClock();
        this.setState('playing');
        this.callbacks.onLoopRestart?.();
        this.fireDueCues();
        this.syncAudioBlocks(this.currentTimeSec);
        this.callbacks.onTimeUpdate?.(this.currentTimeSec);
      }
    }
  }
}
