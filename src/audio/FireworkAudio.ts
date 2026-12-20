import { FireworkAudioEvents } from '../engine/FireworkEngine';
import { FireworkTypeId } from '../types';

export class FireworkAudio implements FireworkAudioEvents {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbBus: ConvolverNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;

  private muted = false;
  private lastCrossetteTime = 0;
  private lastCrackleTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, now, 0.025);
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
    masterGain.gain.value = this.muted ? 0 : 0.85;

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
        // Open-sky atmospheric reflection: gradual onset, warm low-passed distant roll-off
        const env = Math.min(1, i / (sr * 0.04)) * Math.pow(1 - t, 2.75);
        const raw = (Math.random() * 2 - 1) * env;
        // Progressive high-frequency absorption over distance
        const alpha = 0.16 * (1 - t * 0.72);
        lp += (raw - lp) * alpha;
        data[i] = lp * 1.45;
      }
    }
    return impulse;
  }

  private makePanner(ctx: AudioContext, pan: number, sendReverb = 0.5): GainNode {
    const input = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    input.connect(panner);

    if (this.dryBus) {
      panner.connect(this.dryBus);
    }
    if (this.reverbBus && sendReverb > 0) {
      const send = ctx.createGain();
      send.gain.value = sendReverb;
      panner.connect(send);
      send.connect(this.reverbBus);
    }
    return input;
  }

  public onLaunch(
    pan: number,
    style: 'standard' | 'thick-gold' | 'silver-fine' | 'crackling-tail'
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.pinkNoise || !this.whiteNoise) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = this.makePanner(ctx, pan, 0.28);

    // 1. Mortar tube lift charge "THOOMP"
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    const startHz = style === 'thick-gold' ? 125 : 152;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.12);

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.32, now + 0.006);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);

    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);

    // 2. Propellant hiss / comet whoosh during climb
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.pinkNoise;
    hiss.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = style === 'silver-fine' ? 2.4 : 1.1;

    const dur = style === 'thick-gold' ? 0.72 : 0.56;
    const f0 = style === 'thick-gold' ? 520 : style === 'silver-fine' ? 1500 : 880;
    const f1 = style === 'thick-gold' ? 1150 : style === 'silver-fine' ? 2600 : 1850;
    bp.frequency.setValueAtTime(f0, now);
    bp.frequency.exponentialRampToValueAtTime(f1, now + dur * 0.75);
    bp.frequency.exponentialRampToValueAtTime(f0 * 0.75, now + dur);

    const hissGain = ctx.createGain();
    const peak = style === 'thick-gold' ? 0.24 : 0.14;
    hissGain.gain.setValueAtTime(0.0008, now);
    hissGain.gain.linearRampToValueAtTime(peak, now + 0.04);
    hissGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    hiss.connect(bp);
    bp.connect(hissGain);
    hissGain.connect(out);
    hiss.start(now, Math.random() * 1.2);
    hiss.stop(now + dur + 0.02);

    // 3. Extra subtle ascent sparkles for crackling-tail rockets
    if (style === 'crackling-tail') {
      for (let i = 0; i < 6; i++) {
        this.scheduleMiniSnap(ctx, out, now + 0.1 + i * 0.08 + Math.random() * 0.04, 0.055, 3400);
      }
    }
  }

  public onBurst(
    pan: number,
    depthFactor: number,
    weight: number,
    type: FireworkTypeId
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.pinkNoise || !this.whiteNoise) return;

    const ctx = this.ctx;
    // Brief subtle acoustic travel delay scaled by 3D depth
    const delay = 0.065 * depthFactor;
    const t0 = ctx.currentTime + delay;

    const out = this.makePanner(ctx, pan, 0.72);
    const scale = Math.max(0.75, Math.min(1.45, weight));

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
    sub.frequency.setValueAtTime(baseSub, t0);
    sub.frequency.exponentialRampToValueAtTime(24, t0 + 0.38 * scale);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(0.55 * scale, t0 + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42 * scale);

    sub.connect(subGain);
    subGain.connect(out);
    sub.start(t0);
    sub.stop(t0 + 0.46 * scale);

    // C. Rolling thunder boom body (swept low-pass pink noise)
    const boomDur = 1.45 * scale;
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.pinkNoise;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1150, t0);
    lp.frequency.exponentialRampToValueAtTime(170, t0 + 0.35 * scale);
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
        type === 'strobe' ? 0.055 : 0.042,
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

  public onCrossetteSnap(pan: number): void {
    if (this.muted || !this.ctx || !this.whiteNoise) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrossetteTime < 0.022) return;
    this.lastCrossetteTime = now;

    const jitterPan = pan + (Math.random() * 2 - 1) * 0.16;
    const out = this.makePanner(this.ctx, jitterPan, 0.45);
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

  public onCracklePop(pan: number): void {
    if (this.muted || !this.ctx || !this.whiteNoise) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrackleTime < 0.014) return;
    this.lastCrackleTime = now;

    const jitterPan = pan + (Math.random() * 2 - 1) * 0.22;
    const out = this.makePanner(this.ctx, jitterPan, 0.35);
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
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
