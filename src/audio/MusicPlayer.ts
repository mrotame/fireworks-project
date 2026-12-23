// Feature 014 / T010 — Music playback engine scaffold (Web Audio).
// Lazily-shared AudioContext following the FireworkAudio.unlock()/mute precedent
// (src/audio/FireworkAudio.ts:70, R5). This task ships ONLY the scaffolding:
// decode-on-import (integrity verification + durationSec source + waveform peaks,
// R3) and mute plumbing. Playback scheduling (lookahead, polyphony, pause/seek)
// arrives with T022 — nothing here schedules audio yet.

/** Number of waveform buckets for the simplified timeline/stash preview (R10). */
export const AUDIO_PEAK_BUCKETS = 256;

export interface DecodedAudioFile {
  /** Decoded samples — kept by the player cache keyed by assetId (T022). */
  buffer: AudioBuffer;
  /** Decoded duration in seconds (> 0, finite) — the ONLY allowed source (R3). */
  durationSec: number;
  /** Simplified peak envelope (max |sample| per bucket) for waveform rendering. */
  peaks: Float32Array;
}

export type DecodeAudioFailure = {
  ok: false;
  /** pt-BR message ready for the discrete toast (FR-006 / edge case "corrompido"). */
  message: string;
};

const DECODE_FAILURE_MESSAGE =
  'arquivo de áudio corrompido ou em formato não decodificável por este navegador.';

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  /** Decoded buffers keyed by asset id — derived cache, dropped with the project. */
  private readonly bufferCache = new Map<string, AudioBuffer>();

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Creates/resumes the shared AudioContext on the first user gesture (R5). */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      const masterGain = this.ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 1;
      masterGain.connect(this.ctx.destination);
      this.masterGain = masterGain;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /** Global mute mirrors ShowSettings.muted — silences music together with fireworks (R5). */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.025);
    }
  }

  /** Raw AudioContext clock for future lookahead scheduling (T022/R4). */
  public get currentTime(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** Master bus for future per-block source nodes (T018/T022). */
  public get output(): GainNode | null {
    return this.masterGain;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  /**
   * Decodes raw file bytes: integrity verification + durationSec source +
   * waveform peaks (R3). Decode failure means the item NEVER enters the stash
   * and the caller shows the pt-BR toast. Works on a suspended context —
   * decoding does not require the audio unlock gesture.
   */
  public async decode(bytes: Uint8Array): Promise<DecodedAudioFile | DecodeAudioFailure> {
    this.unlock();
    if (!this.ctx) {
      return { ok: false, message: DECODE_FAILURE_MESSAGE };
    }
    // Copy into a fresh ArrayBuffer: some engines detach/consume the input.
    const copy = bytes.slice().buffer;
    let buffer: AudioBuffer;
    try {
      buffer = await this.ctx.decodeAudioData(copy);
    } catch {
      return { ok: false, message: DECODE_FAILURE_MESSAGE };
    }
    if (
      !buffer ||
      !Number.isFinite(buffer.duration) ||
      buffer.duration <= 0 ||
      buffer.length === 0
    ) {
      return { ok: false, message: DECODE_FAILURE_MESSAGE };
    }
    return {
      buffer,
      durationSec: buffer.duration,
      peaks: computePeaks(buffer, AUDIO_PEAK_BUCKETS),
    };
  }

  /** Caches a decoded buffer under an asset id (called after successful import). */
  public cacheBuffer(assetId: string, buffer: AudioBuffer): void {
    this.bufferCache.set(assetId, buffer);
  }

  public getCachedBuffer(assetId: string): AudioBuffer | null {
    return this.bufferCache.get(assetId) ?? null;
  }

  /** Drops one cached buffer (asset removed/replaced) or ALL (project swap). */
  public dropCachedBuffer(assetId?: string): void {
    if (assetId === undefined) {
      this.bufferCache.clear();
      return;
    }
    this.bufferCache.delete(assetId);
  }

  /** Replaces cache contents after loading a .fw with embedded audio (T026). */
  public resetCache(entries: Iterable<[string, AudioBuffer]>): void {
    this.bufferCache.clear();
    for (const [assetId, buffer] of entries) {
      this.bufferCache.set(assetId, buffer);
    }
  }
}

/** Simplified peak envelope: max |sample| per bucket, mixed across channels. */
export function computePeaks(
  buffer: AudioBuffer,
  buckets: number = AUDIO_PEAK_BUCKETS
): Float32Array {
  const peaks = new Float32Array(buckets);
  const length = buffer.length;
  if (length === 0) return peaks;
  const perBucket = length / buckets;
  const channelCount = Math.min(buffer.numberOfChannels, 2);
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < channelCount; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }
  for (let b = 0; b < buckets; b += 1) {
    const start = Math.floor(b * perBucket);
    const end = Math.min(length, Math.floor((b + 1) * perBucket));
    let max = 0;
    // Stride-sampled for very long files: waveform is indicative, not exact.
    const stride = Math.max(1, Math.floor((end - start) / 512));
    for (let i = start; i < end; i += stride) {
      for (let ch = 0; ch < channels.length; ch += 1) {
        const v = Math.abs(channels[ch][i]);
        if (v > max) max = v;
      }
    }
    peaks[b] = max;
  }
  return peaks;
}