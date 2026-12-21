import { PlaybackState, ShowCue, ShowProject } from './ShowTypes';

export type PlaybackMode = 'preview' | 'play-show';

export interface ShowPlaybackCallbacks {
  onFireCue(cue: ShowCue): void;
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

export class ShowPlayback {
  private state: PlaybackState = 'stopped';
  private mode: PlaybackMode | null = null;
  private sortedCues: ShowCue[] = [];
  private nextCueIndex = 0;
  private currentTimeSec = 0;
  private previewOriginSec = 0;
  private durationSec = 30;
  private loopShow = false;
  private clearDelaySec = 0;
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

  public startPreview(project: ShowProject, fromSec = 0): boolean {
    const activeCues = this.prepareSortedCues(project);
    if (activeCues.length === 0) return false;
    const clampedStart = Math.max(0, Math.min(fromSec, project.durationSec));
    const effectiveStart = clampedStart >= project.durationSec ? 0 : clampedStart;

    this.mode = 'preview';
    this.durationSec = project.durationSec;
    this.loopShow = false;
    this.previewOriginSec = effectiveStart;
    this.currentTimeSec = effectiveStart;
    this.clearDelaySec = 0;
    this.sortedCues = activeCues;
    this.nextCueIndex = 0;
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime < effectiveStart - 1e-6
    ) {
      this.nextCueIndex++;
    }

    this.setState('playing');
    this.fireDueCues();
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
    return true;
  }

  public startPlayShow(project: ShowProject): boolean {
    const activeCues = this.prepareSortedCues(project);
    if (activeCues.length === 0) return false;

    this.mode = 'play-show';
    this.durationSec = project.durationSec;
    this.loopShow = project.settings.loopShow;
    this.previewOriginSec = 0;
    this.currentTimeSec = 0;
    this.clearDelaySec = 0;
    this.sortedCues = activeCues;
    this.nextCueIndex = 0;

    this.setState('playing');
    this.fireDueCues();
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
    return true;
  }

  public pause(): void {
    if (this.mode !== 'preview' || this.state !== 'playing') return;
    this.setState('paused');
  }

  public resume(project?: ShowProject): void {
    if (this.mode !== 'preview' || this.state !== 'paused') return;
    if (project) {
      this.durationSec = project.durationSec;
      this.sortedCues = this.prepareSortedCues(project);
      this.nextCueIndex = 0;
      while (
        this.nextCueIndex < this.sortedCues.length &&
        this.sortedCues[this.nextCueIndex].startTime <= this.currentTimeSec + 1e-6
      ) {
        this.nextCueIndex++;
      }
    }
    this.setState('playing');
  }

  public seekPreview(timeSec: number, project?: ShowProject): void {
    if (this.mode !== 'preview') return;
    if (project) {
      this.durationSec = project.durationSec;
      this.sortedCues = this.prepareSortedCues(project);
    }
    const clamped = Math.max(0, Math.min(timeSec, this.durationSec));
    this.currentTimeSec = clamped;
    this.nextCueIndex = 0;
    while (
      this.nextCueIndex < this.sortedCues.length &&
      this.sortedCues[this.nextCueIndex].startTime <= clamped + 1e-6
    ) {
      this.nextCueIndex++;
    }
    this.callbacks.onTimeUpdate?.(this.currentTimeSec);
  }

  public stop(): number {
    const returnTime = this.mode === 'preview' ? this.previewOriginSec : this.currentTimeSec;
    this.sortedCues = [];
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

  public step(dt: number, isEngineIdle: () => boolean): void {
    if (this.state === 'stopped' || this.state === 'paused' || this.state === 'finished-dark') {
      return;
    }

    const safeDt = Math.max(0, Math.min(dt, 0.1));

    if (this.state === 'playing') {
      this.currentTimeSec += safeDt;
      this.fireDueCues();
      this.callbacks.onTimeUpdate?.(this.currentTimeSec);

      const allFired = this.nextCueIndex >= this.sortedCues.length;

      if (this.mode === 'preview') {
        if (allFired && this.currentTimeSec >= this.durationSec) {
          const origin = this.previewOriginSec;
          this.stop();
          this.callbacks.onPreviewEnded?.(origin);
        }
      } else if (this.mode === 'play-show') {
        if (allFired) {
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
      if (isEngineIdle()) {
        this.clearDelaySec = 0;
        this.setState('waiting-loop-delay');
      }
      return;
    }

    if (this.state === 'waiting-loop-delay') {
      if (!isEngineIdle()) {
        // Still some residual effect; wait until completely dark again
        this.clearDelaySec = 0;
        this.setState('waiting-clear');
        return;
      }
      this.clearDelaySec += safeDt;
      if (this.clearDelaySec >= LOOP_CLEAR_DELAY_SEC - 1e-6) {
        this.clearDelaySec = 0;
        this.currentTimeSec = 0;
        this.nextCueIndex = 0;
        this.setState('playing');
        this.callbacks.onLoopRestart?.();
        this.fireDueCues();
        this.callbacks.onTimeUpdate?.(0);
      }
    }
  }
}
