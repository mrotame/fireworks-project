import { AudioCue, PlaybackState, ShowCue, ShowProject } from './ShowTypes';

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

export class ShowPlayback {
  private state: PlaybackState = 'stopped';
  private mode: PlaybackMode | null = null;
  private sortedCues: ShowCue[] = [];
  private sortedAudioCues: AudioCue[] = [];
  private activeAudioIds = new Set<string>();
  private nextCueIndex = 0;
  private currentTimeSec = 0;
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
    this.currentTimeSec = Math.max(
      0,
      this.wallBaseSec + (nowMs - this.wallAnchorMs) / 1000
    );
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
    this.previewOriginSec = effectiveStart;
    this.currentTimeSec = effectiveStart;
    this.clearDelaySec = 0;
    this.sortedCues = activeCues;
    this.sortedAudioCues = activeAudio;
    this.effectiveEndSec = this.computeEffectiveEndFromState();
    this.activeAudioIds.clear();
    this.nextCueIndex = 0;
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime < effectiveStart - 1e-6
    ) {
      this.nextCueIndex++;
    }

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
    this.previewOriginSec = 0;
    this.currentTimeSec = 0;
    this.clearDelaySec = 0;
    this.sortedCues = activeCues;
    this.sortedAudioCues = activeAudio;
    this.effectiveEndSec = this.computeEffectiveEndFromState();
    this.activeAudioIds.clear();
    this.nextCueIndex = 0;

    this.releaseWallClock();
    this.setState('playing');
    this.fireDueCues();
    this.syncAudioBlocks(0);
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
    return true;
  }

  public pause(): void {
    if (this.mode !== 'preview' || this.state !== 'playing') return;
    this.stopAllAudioBlocks();
    this.setState('paused');
  }

  public resume(project?: ShowProject): void {
    if (this.mode !== 'preview' || this.state !== 'paused') return;
    if (project) {
      this.durationSec = project.durationSec;
      this.sortedCues = this.prepareSortedCues(project);
      this.sortedAudioCues = getVisibleAudioCues(project);
      this.effectiveEndSec = this.computeEffectiveEndFromState();
      this.nextCueIndex = 0;
      while (
        this.nextCueIndex < this.sortedCues.length &&
        this.sortedCues[this.nextCueIndex].startTime <= this.currentTimeSec + 1e-6
      ) {
        this.nextCueIndex++;
      }
    }
    this.releaseWallClock();
    this.setState('playing');
    this.syncAudioBlocks(this.currentTimeSec);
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
    this.nextCueIndex = 0;
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime <= clamped + 1e-6
    ) {
      this.nextCueIndex++;
    }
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
    this.mode = null;
    this.currentTimeSec = returnTime;
    this.setState('stopped');
    return returnTime;
  }

  private fireDueCues(): void {
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime <= this.currentTimeSec + 1e-6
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
        this.currentTimeSec = 0;
        this.nextCueIndex = 0;
        this.activeAudioIds.clear();
        this.releaseWallClock();
        this.setState('playing');
        this.callbacks.onLoopRestart?.();
        this.fireDueCues();
        this.syncAudioBlocks(0);
        this.callbacks.onTimeUpdate?.(0);
      }
    }
  }
}
