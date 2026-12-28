import { AscentStyle, FireworkAudioEvents, FireworkTypeId } from '../types';

export const SPEED_OF_SOUND = 343.0;
export const ACOUSTIC_REF_DIST = 45.0;
export const ACOUSTIC_SCALE = 0.65;
export const ACOUSTIC_MAX_DELAY = 0.1; // 100ms cap for music sync during shows
export const N_PAN_SLOTS = 16;
const LONG_POOL_END = 8;

interface PanSlot {
  input: GainNode;
  lp: BiquadFilterNode;
  panner: StereoPannerNode;
  reverbSend: GainNode;
  freeAt: number;
}

export function computeDelay(dist3D: number): number {
  const linear = ((dist3D - ACOUSTIC_REF_DIST) / SPEED_OF_SOUND) * ACOUSTIC_SCALE;
  if (dist3D <= 500) {
    return Math.max(0.02, linear);
  }
  // Softly saturate extreme multi-kilometer distances (~2.2s ceiling) so horizon shows
  // retain authentic distant thunder lag without starving pan slots or arriving 15s late
  const base500 = ((500 - ACOUSTIC_REF_DIST) / SPEED_OF_SOUND) * ACOUSTIC_SCALE;
  return base500 + 1.35 * (1 - Math.exp(-(dist3D - 500) / 2200));
}

/**
 * Music-sync acoustic cap: clamps the scheduled travel delay so distant bursts
 * stay in sync with the visual/musical timeline during presentations. Distance
 * attenuation (volume, air-absorption low-pass, reverb send) is untouched —
 * only the scheduling offset shrinks. `null` restores the authentic physics.
 */
export function clampAcousticDelay(delaySec: number, capSec: number | null): number {
  if (capSec === null || !Number.isFinite(capSec)) return delaySec;
  return Math.min(delaySec, Math.max(0.02, capSec));
}

export function computeAirAbsorptionHz(dist3D: number): number {
  return Math.max(
    1400,
    Math.min(14000, 14000 * Math.exp(-0.018 * (dist3D - 50)))
  );
}

export class FireworkAudio implements FireworkAudioEvents {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbBus: ConvolverNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private readonly panSlots: PanSlot[] = [];

  private muted = false;
  /** Suppresses firework explosion audio (burst/salute/mine/crossette/crackle); ascent audio stays independent. */
  private muteBurstAudio = false;
  /** Master volume level in percent [0..100]; scales the master target (muted stays an orthogonal gate) — feature 021 */
  private volumePct = 100;
  private lastCrossetteTime = 0;
  private lastCrackleTime = 0;
  // Music-sync cap (see clampAcousticDelay). null = authentic speed-of-sound delay.
  private acousticDelayCapSec: number | null = null;

  /** Caps scheduled travel delay (seconds) for show sync; null restores physics. */
  public setAcousticDelayCap(capSec: number | null): void {
    this.acousticDelayCapSec = capSec !== null && Number.isFinite(capSec) ? Math.max(0.02, capSec) : null;
  }

  private scheduledDelay(dist3D: number): number {
    return clampAcousticDelay(computeDelay(dist3D), this.acousticDelayCapSec);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isBurstAudioMuted(): boolean {
    return this.muteBurstAudio;
  }

  public setMuteBurstAudio(muted: boolean): void {
    this.muteBurstAudio = muted;
  }

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  /** Master volume in percent [0..100]; scales the master target (classic 0.85 at 100%) — feature 021 / R5 */
  public setVolume(pct: number): void {
    const clamped = Number.isFinite(pct)
      ? Math.min(100, Math.max(0, Math.round(pct)))
      : 100;
    if (clamped === this.volumePct) return;
    this.volumePct = clamped;
    this.applyMasterGain();
  }

  private masterTarget(): number {
    return this.muted ? 0 : (0.85 * this.volumePct) / 100;
  }

  private applyMasterGain(): void {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.masterTarget(), now, 0.025);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -9;
    compressor.knee.value = 14;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.masterTarget();

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.82;

    const reverb = ctx.createConvolver();
    reverb.buffer = this.createOutdoorReverbImpulse(ctx, 2.2);

    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.42;

    dryBus.connect(compressor);
    reverb.connect(reverbGain);
    reverbGain.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.dryBus = dryBus;
    this.reverbBus = reverb;
    this.masterGain = masterGain;

    // Partitioned pool of 16 stereo slots: 0..7 for long sounds, 8..15 for micro-snaps
    this.panSlots.length = 0;
    for (let i = 0; i < N_PAN_SLOTS; i++) {
      const input = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 14000;
      lp.Q.value = 0.7;

      const panner = ctx.createStereoPanner();
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.5;

      input.connect(lp);
      lp.connect(panner);
      panner.connect(dryBus);
      panner.connect(reverbSend);
      reverbSend.connect(reverb);

      this.panSlots.push({ input, lp, panner, reverbSend, freeAt: 0 });
    }

    this.whiteNoise = this.createWhiteNoiseBuffer(ctx, 2.2);
    this.pinkNoise = this.createPinkNoiseBuffer(ctx, 3.0);
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);

    // Paul Kellet's pink noise filter for warm, natural acoustic roar
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      data[i] = pink * 0.14;
    }
    return buf;
  }

  private createOutdoorReverbImpulse(
    ctx: AudioContext,
    duration: number
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * duration);
    const impulse = ctx.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.min(1, i / (sr * 0.04)) * Math.pow(1 - t, 2.75);
        const raw = (Math.random() * 2 - 1) * env;
        const alpha = 0.16 * (1 - t * 0.72);
        lp += (raw - lp) * alpha;
        data[i] = lp * 1.45;
      }
    }
    return impulse;
  }

  private acquirePanSlot(
    pan: number,
    dist3D: number,
    sendReverb: number,
    startTime: number,
    durationSec: number,
    poolKind: 'long' | 'short'
  ): GainNode | null {
    if (this.panSlots.length < N_PAN_SLOTS) return null;

    const start = poolKind === 'long' ? 0 : LONG_POOL_END;
    const end = poolKind === 'long' ? LONG_POOL_END : this.panSlots.length;
    let chosen = this.panSlots[start];

    for (let i = start; i < end; i++) {
      const slot = this.panSlots[i];
      if (slot.freeAt <= startTime) {
        chosen = slot;
        break;
      }
      if (slot.freeAt < chosen.freeAt) {
        chosen = slot;
      }
    }

    const clampedPan = Math.max(-0.9, Math.min(0.9, pan));
    const fc = computeAirAbsorptionHz(dist3D);
    const ramp = chosen.freeAt > startTime ? 0.012 : 0.002;

    chosen.panner.pan.setTargetAtTime(clampedPan, startTime, ramp);
    chosen.lp.frequency.setTargetAtTime(fc, startTime, ramp);
    chosen.reverbSend.gain.setTargetAtTime(sendReverb, startTime, ramp);
    chosen.freeAt = startTime + durationSec;

    return chosen.input;
  }

  public onLaunch(
    pan: number,
    style: AscentStyle,
    flightTimeSec?: number,
    dist3D = 66
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.pinkNoise || !this.whiteNoise) return;

    const ctx = this.ctx;
    const safeDist = Number.isFinite(dist3D) ? Math.max(20, dist3D) : 66;
    const launchDelay =
      Math.abs(safeDist - 66) < 2 ? 0 : Math.max(0, this.scheduledDelay(safeDist) * 0.65);
    const now = ctx.currentTime + launchDelay;
    const distAtten = Math.max(0.52, Math.min(1.15, 66 / Math.max(safeDist, 35)));
    const rawFlight = flightTimeSec ?? 0.72;
    const whistleDur = Math.max(0.22, Math.min(3.5, rawFlight));
    const defaultHissDur = style === 'thick-gold' ? 0.72 : 0.56;
    const hissDur =
      flightTimeSec !== undefined
        ? Math.max(0.20, Math.min(2.6, rawFlight * 0.88))
        : defaultHissDur;
    const slotDur = Math.min(
      2.8,
      style === 'whistle' ? whistleDur + 0.05 : hissDur + 0.06
    );
    const out = this.acquirePanSlot(pan, safeDist, 0.28, now, slotDur, 'long');
    if (!out) return;

    // 1. Mortar tube lift charge "THOOMP"
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    const startHz = style === 'thick-gold' ? 125 : 152;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.12);

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.32 * distAtten, now + 0.006);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);

    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);

    // 2. Whistle tube ascent (M12) or standard propellant hiss
    if (style === 'whistle') {
      const peakT = whistleDur * 0.48;
      const carrier = ctx.createOscillator();
      carrier.type = 'sawtooth';
      carrier.frequency.setValueAtTime(2200, now);
      carrier.frequency.exponentialRampToValueAtTime(3600, now + peakT);
      carrier.frequency.exponentialRampToValueAtTime(1800, now + whistleDur);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 28;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(carrier.frequency);

      const resBp = ctx.createBiquadFilter();
      resBp.type = 'bandpass';
      resBp.Q.value = 6.5;
      resBp.frequency.setValueAtTime(2400, now);
      resBp.frequency.exponentialRampToValueAtTime(3400, now + peakT);
      resBp.frequency.exponentialRampToValueAtTime(1900, now + whistleDur);

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0008, now);
      wGain.gain.linearRampToValueAtTime(0.11 * distAtten, now + 0.045);
      wGain.gain.exponentialRampToValueAtTime(0.0008, now + whistleDur);

      carrier.connect(resBp);
      resBp.connect(wGain);
      wGain.connect(out);

      lfo.start(now);
      carrier.start(now);
      lfo.stop(now + whistleDur + 0.03);
      carrier.stop(now + whistleDur + 0.03);
    } else {
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.pinkNoise;
      hiss.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = style === 'silver-fine' ? 2.4 : 1.1;

      const dur = hissDur;
      const f0 =
        style === 'thick-gold' ? 520 : style === 'silver-fine' ? 1500 : 880;
      const f1 =
        style === 'thick-gold' ? 1150 : style === 'silver-fine' ? 2600 : 1850;
      bp.frequency.setValueAtTime(f0, now);
      bp.frequency.exponentialRampToValueAtTime(f1, now + dur * 0.75);
      bp.frequency.exponentialRampToValueAtTime(f0 * 0.75, now + dur);

      const hissGain = ctx.createGain();
      const peak = (style === 'thick-gold' ? 0.24 : 0.14) * distAtten;
      hissGain.gain.setValueAtTime(0.0008, now);
      hissGain.gain.linearRampToValueAtTime(peak, now + Math.min(0.04, dur * 0.2));
      hissGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

      hiss.connect(bp);
      bp.connect(hissGain);
      hissGain.connect(out);
      hiss.start(now, Math.random() * 1.2);
      hiss.stop(now + dur + 0.02);
    }

    // 3. Extra subtle ascent sparkles for crackling-tail rockets
    if (style === 'crackling-tail') {
      const span = Math.max(0.18, Math.min(2.2, rawFlight * 0.8));
      const step = span / 6;
      for (let i = 0; i < 6; i++) {
        this.scheduleMiniSnap(
          ctx,
          out,
          now + Math.min(0.1, span * 0.15) + i * step + Math.random() * Math.min(0.04, step * 0.4),
          0.055 * distAtten,
          3400
        );
      }
    }
  }

  public onBurst(
    pan: number,
    dist3D: number,
    weight: number,
    type: FireworkTypeId
  ): void {
    if (this.muted || this.muteBurstAudio) return;
    this.unlock();
    if (!this.ctx || !this.pinkNoise || !this.whiteNoise) return;

    const ctx = this.ctx;
    const delay = this.scheduledDelay(dist3D);
    const t0 = ctx.currentTime + delay;
    const distAtten = Math.max(0.55, Math.min(1.15, 66 / Math.max(dist3D, 35)));
    const scale = Math.max(0.75, Math.min(1.45, weight)) * distAtten;
    const boomDur = 1.45 * Math.max(0.75, Math.min(1.45, weight));

    const out = this.acquirePanSlot(
      pan,
      dist3D,
      0.72,
      t0,
      boomDur + 0.1,
      'long'
    );
    if (!out) return;

    // A. Sharp initial shell break crack (high-mid transient)
    const crack = ctx.createBufferSource();
    crack.buffer = this.whiteNoise;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(type === 'strobe' ? 1900 : 1250, t0);
    crackFilter.Q.value = 0.85;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, t0);
    crackGain.gain.linearRampToValueAtTime(0.46 * scale, t0 + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);

    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(out);
    crack.start(t0, Math.random() * 0.8);
    crack.stop(t0 + 0.09);

    // B. Visceral low-end chest-punch sub-bass thud
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const baseSub = type === 'kamuro' || type === 'brocade' ? 88 : 104;
    const wScale = Math.max(0.75, Math.min(1.45, weight));
    sub.frequency.setValueAtTime(baseSub, t0);
    sub.frequency.exponentialRampToValueAtTime(24, t0 + 0.38 * wScale);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(0.55 * scale, t0 + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42 * wScale);

    sub.connect(subGain);
    subGain.connect(out);
    sub.start(t0);
    sub.stop(t0 + 0.46 * wScale);

    // C. Rolling thunder boom body (swept low-pass pink noise)
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.pinkNoise;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1150, t0);
    lp.frequency.exponentialRampToValueAtTime(170, t0 + 0.35 * wScale);
    lp.frequency.exponentialRampToValueAtTime(75, t0 + boomDur);

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, t0);
    rumbleGain.gain.linearRampToValueAtTime(0.78 * scale, t0 + 0.012);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0008, t0 + boomDur);

    rumble.connect(lp);
    lp.connect(rumbleGain);
    rumbleGain.connect(out);
    rumble.start(t0, Math.random() * 0.5);
    rumble.stop(t0 + boomDur + 0.05);

    // D. Signature delicate shimmer fizzle for Brocade, Kamuro, Willow & Strobe
    if (
      type === 'brocade' ||
      type === 'kamuro' ||
      type === 'strobe' ||
      type === 'willow'
    ) {
      const shimmerDur = type === 'kamuro' || type === 'brocade' ? 2.2 : 1.5;
      const fizz = ctx.createBufferSource();
      fizz.buffer = this.whiteNoise;
      fizz.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = type === 'strobe' ? 4800 : 3400;

      const fizzGain = ctx.createGain();
      fizzGain.gain.setValueAtTime(0.0005, t0 + 0.12);
      fizzGain.gain.linearRampToValueAtTime(
        (type === 'strobe' ? 0.055 : 0.042) * distAtten,
        t0 + 0.35
      );
      fizzGain.gain.exponentialRampToValueAtTime(0.0005, t0 + shimmerDur);

      fizz.connect(hp);
      hp.connect(fizzGain);
      fizzGain.connect(out);
      fizz.start(t0 + 0.1, Math.random());
      fizz.stop(t0 + shimmerDur + 0.05);
    }
  }

  public onSalute(pan: number, dist3D: number, weight: number): void {
    if (this.muted || this.muteBurstAudio) return;
    this.unlock();
    if (!this.ctx || !this.whiteNoise) return;

    const ctx = this.ctx;
    const t0 = ctx.currentTime + this.scheduledDelay(dist3D);
    const distAtten = Math.max(0.55, Math.min(1.15, 66 / Math.max(dist3D, 35)));
    const scale = Math.max(0.75, Math.min(1.4, weight)) * distAtten;
    const out = this.acquirePanSlot(pan, dist3D, 0.80, t0, 0.65, 'long');
    if (!out) return;

    const burst = ctx.createBufferSource();
    burst.buffer = this.whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 180;
    bp.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.95 * scale, t0 + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.055);

    burst.connect(bp);
    bp.connect(g);
    g.connect(out);
    burst.start(t0, Math.random() * 0.6);
    burst.stop(t0 + 0.08);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, t0);
    sub.frequency.exponentialRampToValueAtTime(26, t0 + 0.24);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.001, t0);
    subG.gain.linearRampToValueAtTime(0.95 * scale, t0 + 0.005);
    subG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.28);

    sub.connect(subG);
    subG.connect(out);
    sub.start(t0);
    sub.stop(t0 + 0.30);
  }

  public onMineLaunch(pan: number, dist3D: number, weight = 1.0): void {
    if (this.muted || this.muteBurstAudio) return;
    this.unlock();
    if (!this.ctx || !this.pinkNoise || !this.whiteNoise) return;

    const ctx = this.ctx;
    const t0 = ctx.currentTime + this.scheduledDelay(dist3D);
    const distAtten = Math.max(0.55, Math.min(1.15, 66 / Math.max(dist3D, 35)));
    const scale = Math.max(0.75, Math.min(1.4, weight)) * distAtten;
    const dur = 1.08;
    const out = this.acquirePanSlot(pan, dist3D, 0.55, t0, dur + 0.12, 'long');
    if (!out) return;

    // 1. Ground mortar thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(140, t0);
    thump.frequency.exponentialRampToValueAtTime(32, t0 + 0.18);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, t0);
    tg.gain.linearRampToValueAtTime(0.62 * scale, t0 + 0.006);
    tg.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
    thump.connect(tg);
    tg.connect(out);
    thump.start(t0);
    thump.stop(t0 + 0.24);

    // 2. Continuous conical fountain/ejection roar
    const jet = ctx.createBufferSource();
    jet.buffer = this.pinkNoise;
    jet.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.75;
    bp.frequency.setValueAtTime(680, t0);
    bp.frequency.exponentialRampToValueAtTime(1950, t0 + 0.25);
    bp.frequency.exponentialRampToValueAtTime(520, t0 + dur);
    const jg = ctx.createGain();
    jg.gain.setValueAtTime(0.001, t0);
    jg.gain.linearRampToValueAtTime(0.42 * scale, t0 + 0.045);
    jg.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    jet.connect(bp);
    bp.connect(jg);
    jg.connect(out);
    jet.start(t0, Math.random() * 0.8);
    jet.stop(t0 + dur + 0.05);
  }

  public onCrossetteSnap(pan: number, dist3D = 66): void {
    if (this.muted || this.muteBurstAudio || !this.ctx || !this.whiteNoise) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrossetteTime < 0.022) return;
    this.lastCrossetteTime = now;

    const jitterPan = pan + (Math.random() * 2 - 1) * 0.16;
    const out = this.acquirePanSlot(jitterPan, dist3D, 0.45, now, 0.09, 'short');
    if (!out) return;

    this.scheduleMiniSnap(
      this.ctx,
      out,
      now + Math.random() * 0.015,
      0.16 + Math.random() * 0.08,
      1900 + Math.random() * 1100
    );

    // Crisp dry secondary pop punch
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210 + Math.random() * 70, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.065);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public onCracklePop(pan: number, dist3D = 66): void {
    if (this.muted || this.muteBurstAudio || !this.ctx || !this.whiteNoise) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrackleTime < 0.014) return;
    this.lastCrackleTime = now;

    const jitterPan = pan + (Math.random() * 2 - 1) * 0.22;
    const out = this.acquirePanSlot(jitterPan, dist3D, 0.35, now, 0.06, 'short');
    if (!out) return;

    this.scheduleMiniSnap(
      this.ctx,
      out,
      now + Math.random() * 0.012,
      0.14 + Math.random() * 0.14,
      3200 + Math.random() * 3400
    );
  }

  private scheduleMiniSnap(
    ctx: AudioContext,
    dest: AudioNode,
    time: number,
    volume: number,
    freq: number
  ): void {
    if (!this.whiteNoise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = freq;

    const gain = ctx.createGain();
    const dur = 0.018 + Math.random() * 0.024;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(time, Math.random() * 1.5);
    src.stop(time + dur + 0.005);
  }

  public dispose(): void {
    for (let i = 0; i < this.panSlots.length; i++) {
      const slot = this.panSlots[i];
      slot.input.disconnect();
      slot.lp.disconnect();
      slot.panner.disconnect();
      slot.reverbSend.disconnect();
    }
    this.panSlots.length = 0;
    this.dryBus?.disconnect();
    this.reverbBus?.disconnect();
    this.masterGain?.disconnect();
    this.dryBus = null;
    this.reverbBus = null;
    this.masterGain = null;

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
