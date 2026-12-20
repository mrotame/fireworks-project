import * as THREE from 'three';
import { ColorPaletteId, FireworkTypeId, RGB } from '../types';
import {
  FIREWORK_PRESETS,
  GOLD_CHAMPAGNE,
  GOLD_CHARCOAL,
  GOLD_WARM,
  PISTIL_PAIRS,
  SILVER_BRIGHT,
  VIVID_CHEMICALS,
  getColorById,
  getComplementary,
  jitterRgb,
  mixRgb,
} from './presets';
import {
  MAX_FLASHES,
  MAX_SMOKE,
  MAX_SPARKS,
  SceneRenderer,
} from './SceneRenderer';
import { MAX_DYNAMIC_LIGHTS } from './shaders';

export interface FireworkAudioEvents {
  onLaunch(pan: number, style: 'standard' | 'thick-gold' | 'silver-fine' | 'crackling-tail'): void;
  onBurst(pan: number, depthFactor: number, weight: number, type: FireworkTypeId): void;
  onCrossetteSnap(pan: number): void;
  onCracklePop(pan: number): void;
}

interface Rocket {
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  vx0: number;
  vy0: number;
  vz0: number;
  gravity: number;
  flightTime: number;
  age: number;
  wobbleFreq: number;
  wobbleAmp: number;
  wobblePhase: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  shedAccum: number;
  smokeAccum: number;
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  ascentStyle: 'standard' | 'thick-gold' | 'silver-fine' | 'crackling-tail';
  boomWeight: number;
  pan: number;
  trailColor: RGB;
}

interface DynamicLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  age: number;
  duration: number;
  falloff: number;
  peakIntensity: number;
}

const BEHAVIOR_NONE = 0;
const BEHAVIOR_CROSSETTE = 1;
const BEHAVIOR_CRACKLE = 2;

const GRAVITY = 9.8;
const WIND_X = 0.75;
const WIND_Z = -0.2;

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class FireworkEngine {
  private readonly renderer: SceneRenderer;
  private readonly audio?: FireworkAudioEvents;

  private elapsedTime = 0;
  private readonly rockets: Rocket[] = [];
  private readonly dynLights: DynamicLight[] = [];

  // ------------------------------------------------------------------
  // Flat SoA Pool: Sparks & Stars (swap-remove compacted)
  // ------------------------------------------------------------------
  private sparkCount = 0;
  private readonly px = new Float32Array(MAX_SPARKS);
  private readonly py = new Float32Array(MAX_SPARKS);
  private readonly pz = new Float32Array(MAX_SPARKS);
  private readonly vx = new Float32Array(MAX_SPARKS);
  private readonly vy = new Float32Array(MAX_SPARKS);
  private readonly vz = new Float32Array(MAX_SPARKS);
  private readonly age = new Float32Array(MAX_SPARKS);
  private readonly maxLife = new Float32Array(MAX_SPARKS);

  private readonly cr = new Float32Array(MAX_SPARKS);
  private readonly cg = new Float32Array(MAX_SPARKS);
  private readonly cb = new Float32Array(MAX_SPARKS);
  private readonly endR = new Float32Array(MAX_SPARKS);
  private readonly endG = new Float32Array(MAX_SPARKS);
  private readonly endB = new Float32Array(MAX_SPARKS);

  private readonly size = new Float32Array(MAX_SPARKS);
  private readonly brightness = new Float32Array(MAX_SPARKS);
  private readonly heatInit = new Float32Array(MAX_SPARKS);
  private readonly streakTime = new Float32Array(MAX_SPARKS);

  private readonly quadDrag = new Float32Array(MAX_SPARKS);
  private readonly linDrag = new Float32Array(MAX_SPARKS);
  private readonly gravScale = new Float32Array(MAX_SPARKS);
  private readonly turbulence = new Float32Array(MAX_SPARKS);

  private readonly flickerFreq = new Float32Array(MAX_SPARKS);
  private readonly flickerPhase = new Float32Array(MAX_SPARKS);
  private readonly flickerMode = new Float32Array(MAX_SPARKS);

  private readonly shedRate = new Float32Array(MAX_SPARKS);
  private readonly shedAccum = new Float32Array(MAX_SPARKS);
  private readonly shedLife = new Float32Array(MAX_SPARKS);
  private readonly shedSize = new Float32Array(MAX_SPARKS);
  private readonly shedR = new Float32Array(MAX_SPARKS);
  private readonly shedG = new Float32Array(MAX_SPARKS);
  private readonly shedB = new Float32Array(MAX_SPARKS);
  private readonly shedFlicker = new Float32Array(MAX_SPARKS);

  private readonly behavior = new Uint8Array(MAX_SPARKS);
  private readonly triggerTime = new Float32Array(MAX_SPARKS);
  private readonly panAttr = new Float32Array(MAX_SPARKS);

  // ------------------------------------------------------------------
  // Flat SoA Pool: Smoke Plumes
  // ------------------------------------------------------------------
  private smokeCount = 0;
  private readonly smX = new Float32Array(MAX_SMOKE);
  private readonly smY = new Float32Array(MAX_SMOKE);
  private readonly smZ = new Float32Array(MAX_SMOKE);
  private readonly smVx = new Float32Array(MAX_SMOKE);
  private readonly smVy = new Float32Array(MAX_SMOKE);
  private readonly smVz = new Float32Array(MAX_SMOKE);
  private readonly smAge = new Float32Array(MAX_SMOKE);
  private readonly smMaxLife = new Float32Array(MAX_SMOKE);
  private readonly smStartSize = new Float32Array(MAX_SMOKE);
  private readonly smEndSize = new Float32Array(MAX_SMOKE);
  private readonly smBaseAlpha = new Float32Array(MAX_SMOKE);
  private readonly smRot = new Float32Array(MAX_SMOKE);
  private readonly smRotSpeed = new Float32Array(MAX_SMOKE);
  private readonly smSeed = new Float32Array(MAX_SMOKE);

  // ------------------------------------------------------------------
  // Flat SoA Pool: Core Detonation Flashes
  // ------------------------------------------------------------------
  private flashCount = 0;
  private readonly flX = new Float32Array(MAX_FLASHES);
  private readonly flY = new Float32Array(MAX_FLASHES);
  private readonly flZ = new Float32Array(MAX_FLASHES);
  private readonly flR = new Float32Array(MAX_FLASHES);
  private readonly flG = new Float32Array(MAX_FLASHES);
  private readonly flB = new Float32Array(MAX_FLASHES);
  private readonly flAge = new Float32Array(MAX_FLASHES);
  private readonly flMaxLife = new Float32Array(MAX_FLASHES);
  private readonly flStartSize = new Float32Array(MAX_FLASHES);
  private readonly flEndSize = new Float32Array(MAX_FLASHES);
  private readonly flPeak = new Float32Array(MAX_FLASHES);

  // Reusable helpers to avoid allocations
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpVec = new THREE.Vector3();

  constructor(renderer: SceneRenderer, audio?: FireworkAudioEvents) {
    this.renderer = renderer;
    this.audio = audio;
  }

  public launchAtScreenPoint(
    clientX: number,
    clientY: number,
    type: FireworkTypeId,
    colorPalette: ColorPaletteId
  ): void {
    const targetZ = rand(-8, 5);
    const target = this.renderer.screenToWorld(clientX, clientY, targetZ);
    const bottomY = this.renderer.getBottomWorldY(targetZ);

    // Ensure clicks near the very bottom still climb visibly before exploding
    const minBurstY = bottomY + 10;
    if (target.y < minBurstY) {
      target.y = minBurstY;
    }

    const preset =
      FIREWORK_PRESETS.find((p) => p.id === type) ?? FIREWORK_PRESETS[0];

    const startX = target.x + rand(-5.5, 5.5);
    const startY = bottomY - 1.5;
    const startZ = targetZ + rand(-2.5, 2.5);
    const height = Math.max(target.y - startY, 8);

    // Snappy yet natural ascent duration scaled by climb height
    const flightTime = THREE.MathUtils.clamp(
      0.55 + Math.sqrt(height) * 0.088,
      0.62,
      1.32
    );

    // Exact ballistic parabola peaking gracefully right at the clicked point
    const vApex = 4.2;
    const gRocket = Math.max(
      12,
      (2 * (height - vApex * flightTime)) / (flightTime * flightTime)
    );
    const vy0 = vApex + gRocket * flightTime;
    const vx0 = (target.x - startX) / flightTime;
    const vz0 = (target.z - startZ) / flightTime;

    const pan = THREE.MathUtils.clamp(
      (clientX / Math.max(window.innerWidth, 1)) * 2 - 1,
      -0.8,
      0.8
    );

    const trailColor =
      preset.ascentStyle === 'silver-fine'
        ? SILVER_BRIGHT
        : preset.ascentStyle === 'thick-gold'
          ? GOLD_WARM
          : { r: 1.0, g: 0.76, b: 0.36 };

    this.rockets.push({
      startX,
      startY,
      startZ,
      targetX: target.x,
      targetY: target.y,
      targetZ: target.z,
      vx0,
      vy0,
      vz0,
      gravity: gRocket,
      flightTime,
      age: 0,
      wobbleFreq: rand(14, 22),
      wobbleAmp: rand(0.18, 0.42),
      wobblePhase: rand(0, Math.PI * 2),
      prevX: startX,
      prevY: startY,
      prevZ: startZ,
      shedAccum: 0,
      smokeAccum: 0,
      type,
      colorPalette,
      ascentStyle: preset.ascentStyle,
      boomWeight: preset.boomWeight,
      pan,
      trailColor,
    });

    this.audio?.onLaunch(pan, preset.ascentStyle);
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this.elapsedTime += clampedDt;

    this.updateRockets(clampedDt);
    this.updateSparks(clampedDt);
    this.updateSmoke(clampedDt);
    this.updateFlashes(clampedDt);
    this.updateDynamicLights(clampedDt);
    this.writeGpuBuffers();
  }

  private updateRockets(dt: number): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const t = Math.min(r.age, r.flightTime);
      const progress = t / r.flightTime;

      // Subtle aerodynamic wobble that smoothly vanishes at launch & apex
      const wobbleEnv = Math.sin(progress * Math.PI);
      const wobbleX =
        Math.sin(t * r.wobbleFreq + r.wobblePhase) * r.wobbleAmp * wobbleEnv;
      const wobbleZ =
        Math.cos(t * r.wobbleFreq * 0.85 + r.wobblePhase) *
        r.wobbleAmp *
        0.5 *
        wobbleEnv;

      const x = r.startX + r.vx0 * t + wobbleX;
      const y = r.startY + r.vy0 * t - 0.5 * r.gravity * t * t;
      const z = r.startZ + r.vz0 * t + wobbleZ;

      const vx = (x - r.prevX) / Math.max(dt, 0.001);
      const vy = (y - r.prevY) / Math.max(dt, 0.001);
      const vz = (z - r.prevZ) / Math.max(dt, 0.001);

      // Render rocket head glowing ember & continuous sub-stepped ascent tail
      const isThickGold = r.ascentStyle === 'thick-gold';
      const isSilver = r.ascentStyle === 'silver-fine';
      const isCracklingTail = r.ascentStyle === 'crackling-tail';

      // Bright incandescent rocket head (smooth velocity-stretched comet tip)
      this.spawnSpark({
        x,
        y,
        z,
        vx: vx * 0.85,
        vy: vy * 0.85,
        vz: vz * 0.85,
        maxLife: Math.max(dt * 1.85, 0.034),
        color: r.trailColor,
        endColor: r.trailColor,
        size: isThickGold ? 0.42 : 0.27,
        brightness: isThickGold ? 1.65 : 1.35,
        heat: 1.0,
        streakTime: isThickGold ? 0.068 : 0.052,
        quadDrag: 0.02,
        linDrag: 0.2,
        gravScale: 0.2,
        turbulence: 0,
      });

      // Sub-stepped ascent sparks along segment prev -> current (zero gaps!)
      const rate = isThickGold ? 175 : isCracklingTail ? 140 : 105;
      r.shedAccum += rate * dt;
      const count = Math.floor(r.shedAccum);
      r.shedAccum -= count;

      for (let s = 0; s < count; s++) {
        const frac = (s + Math.random()) / Math.max(count, 1);
        const sx = r.prevX + (x - r.prevX) * frac + rand(-0.08, 0.08);
        const sy = r.prevY + (y - r.prevY) * frac + rand(-0.08, 0.08);
        const sz = r.prevZ + (z - r.prevZ) * frac + rand(-0.08, 0.08);

        const spread = isThickGold ? 2.6 : isCracklingTail ? 3.8 : 1.7;
        const life = isThickGold
          ? rand(0.75, 1.35)
          : isSilver
            ? rand(0.32, 0.62)
            : rand(0.38, 0.72);

        const col = isThickGold
          ? jitterRgb(GOLD_WARM, 0.07)
          : isSilver
            ? jitterRgb(SILVER_BRIGHT, 0.05)
            : jitterRgb(r.trailColor, 0.08);

        this.spawnSpark({
          x: sx,
          y: sy,
          z: sz,
          vx: -vx * 0.05 + rand(-spread, spread),
          vy: -vy * 0.06 + rand(-spread * 0.7, spread * 0.4),
          vz: -vz * 0.05 + rand(-spread, spread),
          maxLife: life,
          color: col,
          endColor: isSilver ? { r: 0.35, g: 0.45, b: 0.65 } : { r: 0.75, g: 0.22, b: 0.04 },
          size: isThickGold ? rand(0.16, 0.28) : rand(0.1, 0.18),
          brightness: isThickGold ? rand(0.85, 1.25) : rand(0.55, 0.95),
          heat: isThickGold ? 0.65 : 0.45,
          streakTime: isThickGold ? 0.048 : 0.032,
          quadDrag: 0.22,
          linDrag: 1.8,
          gravScale: isThickGold ? 0.45 : 0.6,
          turbulence: isThickGold ? 2.8 : 1.8,
          flickerFreq: isThickGold || isCracklingTail ? rand(26, 48) : 0,
          flickerMode: isCracklingTail ? 1.0 : isThickGold ? 0.5 : 0,
        });
      }

      // Faint rocket smoke wisp (illuminated by the rocket itself and later bursts!)
      r.smokeAccum += (isThickGold ? 16 : 9) * dt;
      while (r.smokeAccum >= 1) {
        r.smokeAccum -= 1;
        this.spawnSmoke(
          x + rand(-0.3, 0.3),
          y + rand(-0.3, 0.3),
          z + rand(-0.3, 0.3),
          rand(-0.4, 0.4),
          rand(0.2, 0.7),
          rand(-0.3, 0.3),
          rand(1.2, 2.0),
          rand(3.8, 5.8),
          rand(3.2, 5.2),
          isThickGold ? 0.22 : 0.14
        );
      }

      r.prevX = x;
      r.prevY = y;
      r.prevZ = z;

      if (r.age >= r.flightTime) {
        this.detonateRocket(r);
        this.rockets.splice(i, 1);
      }
    }
  }

  private detonateRocket(r: Rocket): void {
    const cx = r.targetX;
    const cy = r.targetY;
    const cz = r.targetZ;

    const resolved = this.resolveShellColors(r.type, r.colorPalette);
    const primary = resolved.primary;
    const secondary = resolved.secondary;

    // 1. Core detonation flash + sky scatter veil
    this.spawnFlash(
      cx,
      cy,
      cz,
      mixRgb(primary, { r: 1, g: 0.96, b: 0.9 }, 0.35),
      2.6 * r.boomWeight,
      19.5 * r.boomWeight,
      0.24,
      1.35 * r.boomWeight
    );

    // 2. Dynamic light source for illuminating the smoke plume (bright flash + sustained burn glow)
    this.addDynamicLight(
      cx,
      cy,
      cz,
      primary,
      0.0085,
      2.8 * r.boomWeight,
      0.32
    );
    this.addDynamicLight(
      cx,
      cy - 1.5,
      cz,
      mixRgb(primary, secondary, 0.35),
      0.0042,
      1.15 * r.boomWeight,
      r.type === 'kamuro' || r.type === 'willow' || r.type === 'brocade' ? 3.2 : 1.85
    );

    // 3. Gunpowder smoke cloud around detonation (invisible on black unless illuminated!)
    const smokePuffs = r.type === 'kamuro' || r.type === 'brocade' ? 16 : 12;
    for (let i = 0; i < smokePuffs; i++) {
      const ang1 = rand(0, Math.PI * 2);
      const ang2 = Math.acos(rand(-1, 1));
      const rad = rand(0.6, 3.8);
      const dx = Math.sin(ang2) * Math.cos(ang1);
      const dy = Math.cos(ang2);
      const dz = Math.sin(ang2) * Math.sin(ang1);

      this.spawnSmoke(
        cx + dx * rad,
        cy + dy * rad,
        cz + dz * rad,
        dx * rand(1.2, 3.2) + WIND_X * 0.4,
        dy * rand(1.0, 2.6) + 0.75,
        dz * rand(1.0, 2.4),
        rand(3.0, 4.8),
        rand(8.5, 14.2) * r.boomWeight,
        rand(4.2, 6.8),
        rand(0.15, 0.25)
      );
    }

    // 4. Generate authentic pyrotechnic burst geometry
    switch (r.type) {
      case 'peony':
        this.burstPeony(cx, cy, cz, primary, secondary, r.colorPalette);
        break;
      case 'chrysanthemum':
        this.burstChrysanthemum(cx, cy, cz, primary, r.colorPalette);
        break;
      case 'willow':
        this.burstWillow(cx, cy, cz, primary, r.colorPalette);
        break;
      case 'brocade':
        this.burstBrocade(cx, cy, cz, primary, r.colorPalette);
        break;
      case 'palm':
        this.burstPalm(cx, cy, cz, primary, r.colorPalette);
        break;
      case 'crossette':
        this.burstCrossette(cx, cy, cz, primary, r.colorPalette, r.pan);
        break;
      case 'pistil':
        this.burstPistil(cx, cy, cz, primary, secondary, r.colorPalette);
        break;
      case 'strobe':
        this.burstStrobe(cx, cy, cz, primary, r.colorPalette);
        break;
      case 'crackling':
        this.burstCrackling(cx, cy, cz, primary, r.colorPalette, r.pan);
        break;
      case 'kamuro':
        this.burstKamuro(cx, cy, cz, primary, r.colorPalette);
        break;
    }

    // 5. Distance-aware synchronized audio trigger
    const depthFactor = THREE.MathUtils.clamp((66 - cz) / 80, 0.65, 1.35);
    this.audio?.onBurst(r.pan, depthFactor, r.boomWeight, r.type);
  }

  private resolveShellColors(
    type: FireworkTypeId,
    palette: ColorPaletteId
  ): { primary: RGB; secondary: RGB } {
    if (palette === 'multicolor') {
      const a = pick(VIVID_CHEMICALS);
      const b = getComplementary(a);
      return { primary: a, secondary: b };
    }

    const chosen = getColorById(palette);
    if (chosen) {
      return {
        primary: chosen,
        secondary: getComplementary(chosen),
      };
    }

    // Authentic mode: iconic colors for each real-world shell type
    switch (type) {
      case 'willow':
        return { primary: GOLD_CHARCOAL, secondary: GOLD_WARM };
      case 'brocade':
        return { primary: GOLD_CHAMPAGNE, secondary: GOLD_WARM };
      case 'kamuro':
        return { primary: GOLD_WARM, secondary: GOLD_CHAMPAGNE };
      case 'palm':
        return { primary: GOLD_WARM, secondary: { r: 1.0, g: 0.45, b: 0.14 } };
      case 'strobe': {
        const tints: RGB[] = [
          SILVER_BRIGHT,
          { r: 1.0, g: 0.9, b: 0.65 },
          { r: 0.72, g: 0.92, b: 1.0 },
          { r: 1.0, g: 0.76, b: 0.88 },
        ];
        const c = pick(tints);
        return { primary: c, secondary: SILVER_BRIGHT };
      }
      case 'pistil': {
        const pair = pick(PISTIL_PAIRS);
        return { primary: pair[0], secondary: pair[1] };
      }
      default: {
        const primary = pick(VIVID_CHEMICALS);
        return { primary, secondary: getComplementary(primary) };
      }
    }
  }

  private randomOrientation(): THREE.Quaternion {
    this.tmpEuler.set(
      rand(0, Math.PI * 2),
      rand(0, Math.PI * 2),
      rand(0, Math.PI * 2)
    );
    this.tmpQuat.setFromEuler(this.tmpEuler);
    return this.tmpQuat;
  }

  private fibonacciDirection(
    index: number,
    total: number,
    quat: THREE.Quaternion,
    jitter = 0.08
  ): THREE.Vector3 {
    const phi = Math.acos(1 - (2 * (index + 0.5)) / total);
    const theta = Math.PI * (1 + Math.sqrt(5)) * index;

    const x = Math.sin(phi) * Math.cos(theta) + rand(-jitter, jitter);
    const y = Math.cos(phi) + rand(-jitter, jitter);
    const z = Math.sin(phi) * Math.sin(theta) + rand(-jitter, jitter);

    this.tmpVec.set(x, y, z).normalize().applyQuaternion(quat);
    return this.tmpVec;
  }

  // ==================================================================
  // 1. PEONY — Crisp, clean luminous sphere with minimal trailing sparks
  // ==================================================================
  private burstPeony(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    secondary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 240;
    const baseSpeed = rand(27, 32);
    const shiftTips = palette === 'authentic' && Math.random() < 0.45;

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.07);
      const speed = baseSpeed * rand(0.92, 1.08);
      const starCol =
        palette === 'multicolor'
          ? jitterRgb(pick(VIVID_CHEMICALS), 0.05)
          : jitterRgb(primary, 0.06);

      const endCol = shiftTips
        ? jitterRgb(secondary, 0.06)
        : mixRgb(starCol, { r: 0.45, g: 0.14, b: 0.08 }, 0.35);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(1.45, 1.95),
        color: starCol,
        endColor: endCol,
        size: rand(0.24, 0.34),
        brightness: rand(1.1, 1.45),
        heat: 0.95,
        streakTime: 0.044,
        quadDrag: 0.095,
        linDrag: 0.48,
        gravScale: 0.72,
        turbulence: 0.45,
        shedRate: 4, // Very subtle crisp dust, keeping Peony's clean look
        shedLife: 0.16,
        shedSize: 0.08,
        shedColor: starCol,
      });
    }
  }

  // ==================================================================
  // 2. CHRYSANTHEMUM — Full spherical bloom with long curved glowing petals
  // ==================================================================
  private burstChrysanthemum(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 195;
    const baseSpeed = rand(30, 35);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.065);
      const speed = baseSpeed * rand(0.91, 1.09);
      const tipCol =
        palette === 'multicolor'
          ? jitterRgb(pick(VIVID_CHEMICALS), 0.05)
          : jitterRgb(primary, 0.06);
      const tailCol = mixRgb(GOLD_WARM, tipCol, 0.28);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(1.85, 2.35),
        color: tipCol,
        endColor: mixRgb(tipCol, GOLD_CHARCOAL, 0.45),
        size: rand(0.23, 0.32),
        brightness: rand(1.15, 1.45),
        heat: 0.95,
        streakTime: 0.068,
        quadDrag: 0.075,
        linDrag: 0.42,
        gravScale: 0.85,
        turbulence: 0.55,
        shedRate: 36,
        shedLife: 0.58,
        shedSize: 0.14,
        shedColor: tailCol,
      });
    }
  }

  // ==================================================================
  // 3. WILLOW — Heavy slow-burning weeping golden arcs drooping far down
  // ==================================================================
  private burstWillow(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 155;
    const baseSpeed = rand(21, 26);

    const willowBase =
      palette === 'authentic'
        ? GOLD_CHARCOAL
        : palette === 'multicolor'
          ? GOLD_WARM
          : mixRgb(GOLD_CHARCOAL, primary, 0.55);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.11);
      // Slight upward lift bias so the weeping arches have majestic vertical fall
      dir.y = dir.y * 0.92 + 0.16;
      dir.normalize();

      const speed = baseSpeed * rand(0.84, 1.14);
      const headCol =
        palette === 'multicolor'
          ? mixRgb(GOLD_WARM, pick(VIVID_CHEMICALS), 0.45)
          : jitterRgb(willowBase, 0.06);

      const emberCol = mixRgb(headCol, { r: 0.95, g: 0.42, b: 0.08 }, 0.45);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(3.3, 4.4),
        color: headCol,
        endColor: { r: 0.72, g: 0.2, b: 0.03 },
        size: rand(0.21, 0.29),
        brightness: rand(0.95, 1.25),
        heat: 0.72,
        streakTime: 0.085,
        quadDrag: 0.056,
        linDrag: 0.34,
        gravScale: 1.05,
        turbulence: 1.1,
        shedRate: 30,
        shedLife: 0.92,
        shedSize: 0.13,
        shedColor: emberCol,
        shedFlicker: 0.5,
      });
    }
  }

  // ==================================================================
  // 4. BROCADE CROWN — Dense shimmering champagne-gold spiderweb lace
  // ==================================================================
  private burstBrocade(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 230;
    const baseSpeed = rand(28, 34);

    const brocadeMain =
      palette === 'authentic'
        ? GOLD_CHAMPAGNE
        : palette === 'multicolor'
          ? GOLD_CHAMPAGNE
          : mixRgb(GOLD_CHAMPAGNE, primary, 0.45);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.09);
      // Slight crown umbrella profile
      dir.y = dir.y * 0.88 + 0.12;
      dir.normalize();

      const speed = baseSpeed * rand(0.82, 1.12);
      const starCol =
        palette === 'multicolor'
          ? mixRgb(GOLD_CHAMPAGNE, pick(VIVID_CHEMICALS), 0.35)
          : jitterRgb(brocadeMain, 0.06);

      const laceCol = mixRgb(GOLD_WARM, starCol, 0.3);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(2.9, 3.85),
        color: starCol,
        endColor: { r: 0.9, g: 0.46, b: 0.1 },
        size: rand(0.22, 0.31),
        brightness: rand(1.15, 1.5),
        heat: 0.9,
        streakTime: 0.08,
        quadDrag: 0.086,
        linDrag: 0.44,
        gravScale: 0.88,
        turbulence: 1.35,
        flickerFreq: rand(22, 42),
        flickerMode: 0.5, // Brocade crystalline glitter!
        shedRate: 34,
        shedLife: 0.88,
        shedSize: 0.135,
        shedColor: laceCol,
        shedFlicker: 0.5,
      });
    }
  }

  // ==================================================================
  // 5. PALM — Thick golden trunk + 10 heavy sweeping tropical fronds
  // ==================================================================
  private burstPalm(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const frondCount = 10;
    const baseAngle = rand(0, Math.PI * 2);

    const frondBaseColor =
      palette === 'authentic'
        ? GOLD_WARM
        : palette === 'multicolor'
          ? GOLD_WARM
          : mixRgb(GOLD_WARM, primary, 0.52);

    for (let f = 0; f < frondCount; f++) {
      // Spread fronds in an unmistakable tropical umbrella crown facing nicely toward viewer
      const azimuth =
        baseAngle + (f / frondCount) * Math.PI * 2 + rand(-0.14, 0.14);
      const isUpper = f % 2 === 0;
      const elev = isUpper ? rand(0.32, 0.88) : rand(-0.08, 0.35);

      const dirX = Math.cos(elev) * Math.cos(azimuth);
      const dirY = Math.sin(elev) + 0.18;
      const dirZ = Math.cos(elev) * Math.sin(azimuth) * 0.72;
      const len = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
      const nx = dirX / len;
      const ny = dirY / len;
      const nz = dirZ / len;

      const frondSpeed = rand(23, 28);
      const col =
        palette === 'multicolor'
          ? mixRgb(GOLD_WARM, pick(VIVID_CHEMICALS), 0.5)
          : jitterRgb(frondBaseColor, 0.05);

      // Each frond is a dense bundle of 6 tight comet stars forming one thick sweeping bough
      const bundleSize = 6;
      for (let b = 0; b < bundleSize; b++) {
        const isLeader = b === 0;
        const speedMul = isLeader ? 1.0 : rand(0.84, 0.97);
        const coneJitter = isLeader ? 0.01 : 0.048;

        this.spawnSpark({
          x: cx + nx * 0.5,
          y: cy + ny * 0.5,
          z: cz + nz * 0.5,
          vx: (nx + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          vy: (ny + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          vz: (nz + rand(-coneJitter, coneJitter)) * frondSpeed * speedMul,
          maxLife: rand(2.15, 2.75),
          color: isLeader ? mixRgb(col, SILVER_BRIGHT, 0.25) : col,
          endColor: { r: 0.82, g: 0.26, b: 0.04 },
          size: isLeader ? 0.42 : rand(0.24, 0.34),
          brightness: isLeader ? 1.65 : 1.15,
          heat: isLeader ? 1.0 : 0.8,
          streakTime: 0.088,
          quadDrag: 0.062,
          linDrag: 0.32,
          gravScale: 1.18, // Heavy graceful downward frond droop
          turbulence: 0.9,
          flickerFreq: rand(18, 32),
          flickerMode: 0.5,
          shedRate: isLeader ? 58 : 30,
          shedLife: rand(0.75, 1.15),
          shedSize: isLeader ? 0.2 : 0.14,
          shedColor: col,
          shedFlicker: 0.5,
        });
      }
    }

    // Small glowing "coconut" crackling center cluster
    const coreColor =
      palette === 'authentic' ? { r: 0.22, g: 1.0, b: 0.5 } : getComplementary(primary);
    for (let c = 0; c < 36; c++) {
      const a1 = rand(0, Math.PI * 2);
      const a2 = Math.acos(rand(-1, 1));
      const spd = rand(5, 11);
      this.spawnSpark({
        x: cx,
        y: cy,
        z: cz,
        vx: Math.sin(a2) * Math.cos(a1) * spd,
        vy: Math.cos(a2) * spd,
        vz: Math.sin(a2) * Math.sin(a1) * spd,
        maxLife: rand(0.75, 1.2),
        color: jitterRgb(coreColor, 0.07),
        endColor: GOLD_CHARCOAL,
        size: rand(0.16, 0.24),
        brightness: 1.1,
        heat: 0.85,
        streakTime: 0.04,
        quadDrag: 0.14,
        linDrag: 0.8,
        gravScale: 0.7,
        turbulence: 1.6,
        flickerFreq: rand(30, 52),
        flickerMode: 1.0,
      });
    }
  }

  // ==================================================================
  // 6. CROSSETTE — Large comet stars that cleanly split into 4-way crosses
  // ==================================================================
  private burstCrossette(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId,
    pan: number
  ): void {
    const quat = this.randomOrientation();
    const parentCount = 16;
    const baseSpeed = rand(24, 28);

    for (let i = 0; i < parentCount; i++) {
      const dir = this.fibonacciDirection(i, parentCount, quat, 0.08);
      const speed = baseSpeed * rand(0.92, 1.08);
      const col =
        palette === 'multicolor'
          ? jitterRgb(pick(VIVID_CHEMICALS), 0.05)
          : jitterRgb(primary, 0.06);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(0.56, 0.68),
        color: col,
        endColor: col,
        size: 0.38,
        brightness: 1.55,
        heat: 1.0,
        streakTime: 0.07,
        quadDrag: 0.068,
        linDrag: 0.35,
        gravScale: 0.72,
        turbulence: 0.25,
        shedRate: 42,
        shedLife: 0.42,
        shedSize: 0.15,
        shedColor: mixRgb(col, GOLD_WARM, 0.35),
        behavior: BEHAVIOR_CROSSETTE,
        triggerTime: rand(0.46, 0.56),
        pan,
      });
    }
  }

  private triggerCrossetteSplit(index: number): void {
    const x = this.px[index];
    const y = this.py[index];
    const z = this.pz[index];
    const pvx = this.vx[index];
    const pvy = this.vy[index];
    const pvz = this.vz[index];
    const col: RGB = { r: this.cr[index], g: this.cg[index], b: this.cb[index] };
    const pan = this.panAttr[index];

    // Mini crisp flash right at the split point
    this.spawnFlash(x, y, z, col, 0.8, 5.2, 0.14, 0.72);
    this.audio?.onCrossetteSnap(pan);

    // Construct an orthonormal cross (+) oriented mostly readable to the camera with natural 3D tilt
    const roll = rand(0, Math.PI * 0.5);
    const tiltX = rand(-0.38, 0.38);
    const tiltY = rand(-0.38, 0.38);

    const ax1 = new THREE.Vector3(Math.cos(roll), Math.sin(roll), tiltX).normalize();
    const ax2 = new THREE.Vector3(-Math.sin(roll), Math.cos(roll), tiltY);
    // Gram-Schmidt orthogonalization for exact 90-degree cross
    ax2.addScaledVector(ax1, -ax2.dot(ax1)).normalize();

    const dirs = [
      ax1,
      ax1.clone().negate(),
      ax2,
      ax2.clone().negate(),
    ];

    const splitSpeed = rand(14.5, 18.0);
    for (let d = 0; d < 4; d++) {
      const dir = dirs[d];
      const subCol = jitterRgb(col, 0.05);
      this.spawnSpark({
        x,
        y,
        z,
        vx: pvx * 0.38 + dir.x * splitSpeed,
        vy: pvy * 0.38 + dir.y * splitSpeed,
        vz: pvz * 0.38 + dir.z * splitSpeed,
        maxLife: rand(1.15, 1.55),
        color: subCol,
        endColor: mixRgb(subCol, GOLD_CHARCOAL, 0.35),
        size: rand(0.24, 0.31),
        brightness: 1.35,
        heat: 0.95,
        streakTime: 0.068,
        quadDrag: 0.09,
        linDrag: 0.45,
        gravScale: 0.8,
        turbulence: 0.4,
        shedRate: 30,
        shedLife: 0.42,
        shedSize: 0.12,
        shedColor: mixRgb(subCol, GOLD_CHAMPAGNE, 0.3),
      });
    }
  }

  // ==================================================================
  // 7. PISTIL — Concentric double sphere (inner core + outer contrasting bloom)
  // ==================================================================
  private burstPistil(
    cx: number,
    cy: number,
    cz: number,
    outerColor: RGB,
    innerColor: RGB,
    palette: ColorPaletteId
  ): void {
    const quatOuter = this.randomOrientation();
    const outerCount = 195;
    const outerSpeed = rand(30, 35);

    for (let i = 0; i < outerCount; i++) {
      const dir = this.fibonacciDirection(i, outerCount, quatOuter, 0.07);
      const speed = outerSpeed * rand(0.93, 1.07);
      const col =
        palette === 'multicolor'
          ? jitterRgb(pick(VIVID_CHEMICALS), 0.05)
          : jitterRgb(outerColor, 0.06);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(1.9, 2.35),
        color: col,
        endColor: mixRgb(col, { r: 0.6, g: 0.2, b: 0.08 }, 0.3),
        size: rand(0.24, 0.32),
        brightness: rand(1.15, 1.45),
        heat: 0.95,
        streakTime: 0.058,
        quadDrag: 0.082,
        linDrag: 0.42,
        gravScale: 0.78,
        turbulence: 0.45,
        shedRate: 24,
        shedLife: 0.42,
        shedSize: 0.12,
        shedColor: mixRgb(col, GOLD_WARM, 0.35),
      });
    }

    // Tight high-contrast inner pistil ball
    const quatInner = this.randomOrientation();
    const innerCount = 115;
    const innerSpeed = rand(13.5, 16.5);

    for (let i = 0; i < innerCount; i++) {
      const dir = this.fibonacciDirection(i, innerCount, quatInner, 0.08);
      const speed = innerSpeed * rand(0.9, 1.1);
      const col = jitterRgb(innerColor, 0.05);

      this.spawnSpark({
        x: cx + dir.x * 0.25,
        y: cy + dir.y * 0.25,
        z: cz + dir.z * 0.25,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(1.5, 1.9),
        color: col,
        endColor: col,
        size: rand(0.23, 0.31),
        brightness: rand(1.3, 1.6),
        heat: 1.0,
        streakTime: 0.042,
        quadDrag: 0.11,
        linDrag: 0.55,
        gravScale: 0.68,
        turbulence: 0.5,
      });
    }
  }

  // ==================================================================
  // 8. STROBE / GLITTER — Liquid-light cloud of blinking magnesium stars
  // ==================================================================
  private burstStrobe(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 265;
    const baseSpeed = rand(23, 29);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.15);
      // Fill volume slightly more organically (varying shell thickness)
      const radialShell = rand(0.65, 1.12);
      const speed = baseSpeed * radialShell;

      const starCol =
        palette === 'multicolor'
          ? mixRgb(pick(VIVID_CHEMICALS), SILVER_BRIGHT, 0.38)
          : mixRgb(jitterRgb(primary, 0.06), SILVER_BRIGHT, 0.25);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(3.1, 4.35),
        color: starCol,
        endColor: starCol,
        size: rand(0.24, 0.35),
        brightness: rand(1.2, 1.65),
        heat: 0.95,
        streakTime: 0.025, // Crisp glinting diamonds rather than long smears
        quadDrag: 0.135, // Brakes sharply and floats like falling stardust!
        linDrag: 0.75,
        gravScale: 0.48,
        turbulence: 1.9,
        flickerFreq: rand(26, 56),
        flickerMode: 1.0, // High-contrast magnesium strobe!
        shedRate: 5,
        shedLife: 0.24,
        shedSize: 0.08,
        shedColor: SILVER_BRIGHT,
      });
    }
  }

  // ==================================================================
  // 9. CRACKLING (Dragon Eggs) — Stars ending in chaotic white-gold bursts
  // ==================================================================
  private burstCrackling(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId,
    pan: number
  ): void {
    const quat = this.randomOrientation();
    const count = 105;
    const baseSpeed = rand(25, 31);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.1);
      const speed = baseSpeed * rand(0.86, 1.14);
      const col =
        palette === 'multicolor'
          ? jitterRgb(pick(VIVID_CHEMICALS), 0.05)
          : jitterRgb(primary, 0.06);

      const trigger = rand(0.75, 1.3);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: trigger + 0.08,
        color: col,
        endColor: GOLD_CHAMPAGNE,
        size: rand(0.24, 0.32),
        brightness: 1.3,
        heat: 0.9,
        streakTime: 0.06,
        quadDrag: 0.088,
        linDrag: 0.45,
        gravScale: 0.8,
        turbulence: 0.7,
        shedRate: 24,
        shedLife: 0.38,
        shedSize: 0.12,
        shedColor: mixRgb(GOLD_WARM, col, 0.4),
        behavior: BEHAVIOR_CRACKLE,
        triggerTime: trigger,
        pan,
      });
    }
  }

  private triggerCrackleBurst(index: number): void {
    const x = this.px[index];
    const y = this.py[index];
    const z = this.pz[index];
    const pvx = this.vx[index];
    const pvy = this.vy[index];
    const pvz = this.vz[index];
    const pan = this.panAttr[index];

    this.audio?.onCracklePop(pan);

    // Blazing white-gold micro-pop core flash (lightweight spark pop)
    this.spawnSpark({
      x,
      y,
      z,
      vx: pvx * 0.1,
      vy: pvy * 0.1,
      vz: pvz * 0.1,
      maxLife: 0.08,
      color: { r: 1.0, g: 0.94, b: 0.75 },
      endColor: GOLD_WARM,
      size: 0.52,
      brightness: 1.9,
      heat: 1.0,
      streakTime: 0.01,
      quadDrag: 0.2,
      linDrag: 2.0,
      gravScale: 0.1,
      turbulence: 0,
    });

    // 7-9 chaotic darting titanium dragon-egg micro-sparks
    const microCount = 7 + Math.floor(Math.random() * 3);
    for (let m = 0; m < microCount; m++) {
      const a1 = rand(0, Math.PI * 2);
      const a2 = Math.acos(rand(-1, 1));
      const spd = rand(8.5, 16.5);
      const dx = Math.sin(a2) * Math.cos(a1);
      const dy = Math.cos(a2);
      const dz = Math.sin(a2) * Math.sin(a1);

      this.spawnSpark({
        x,
        y,
        z,
        vx: pvx * 0.22 + dx * spd,
        vy: pvy * 0.22 + dy * spd,
        vz: pvz * 0.22 + dz * spd,
        maxLife: rand(0.18, 0.36),
        color: { r: 1.0, g: 0.91, b: 0.64 },
        endColor: { r: 1.0, g: 0.56, b: 0.12 },
        size: rand(0.13, 0.2),
        brightness: rand(1.3, 1.85),
        heat: 1.0,
        streakTime: 0.042,
        quadDrag: 0.22,
        linDrag: 1.8,
        gravScale: 0.5,
        turbulence: 4.5,
        flickerFreq: rand(45, 75),
        flickerMode: 0.5,
      });
    }
  }

  // ==================================================================
  // 10. KAMURO — Grand Japanese dome of dense hanging molten-gold hair
  // ==================================================================
  private burstKamuro(
    cx: number,
    cy: number,
    cz: number,
    primary: RGB,
    palette: ColorPaletteId
  ): void {
    const quat = this.randomOrientation();
    const count = 265;
    const baseSpeed = rand(32, 38);

    const kamuroGold =
      palette === 'authentic'
        ? GOLD_WARM
        : palette === 'multicolor'
          ? GOLD_WARM
          : mixRgb(GOLD_WARM, primary, 0.42);

    for (let i = 0; i < count; i++) {
      const dir = this.fibonacciDirection(i, count, quat, 0.08);
      const speed = baseSpeed * rand(0.84, 1.12);

      const starCol =
        palette === 'multicolor'
          ? mixRgb(GOLD_WARM, pick(VIVID_CHEMICALS), 0.32)
          : jitterRgb(kamuroGold, 0.05);

      const hairCol = mixRgb(GOLD_CHAMPAGNE, starCol, 0.35);

      this.spawnSpark({
        x: cx + dir.x * 0.4,
        y: cy + dir.y * 0.4,
        z: cz + dir.z * 0.4,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        maxLife: rand(3.5, 4.7),
        color: mixRgb(starCol, SILVER_BRIGHT, 0.2),
        endColor: { r: 0.9, g: 0.36, b: 0.05 },
        size: rand(0.24, 0.34),
        brightness: rand(1.2, 1.55),
        heat: 0.95,
        streakTime: 0.095,
        quadDrag: 0.118, // Huge initial bloom, then brakes dramatically and hangs!
        linDrag: 0.52,
        gravScale: 0.72,
        turbulence: 1.55,
        flickerFreq: rand(24, 46),
        flickerMode: 0.5,
        shedRate: 40,
        shedLife: 1.08,
        shedSize: 0.145,
        shedColor: hairCol,
        shedFlicker: 0.5,
      });
    }
  }

  // ==================================================================
  // Pool Spawners & Tight Physics Loops
  // ==================================================================
  private spawnSpark(opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    maxLife: number;
    color: RGB;
    endColor: RGB;
    size: number;
    brightness: number;
    heat: number;
    streakTime: number;
    quadDrag: number;
    linDrag: number;
    gravScale: number;
    turbulence: number;
    flickerFreq?: number;
    flickerMode?: number;
    shedRate?: number;
    shedLife?: number;
    shedSize?: number;
    shedColor?: RGB;
    shedFlicker?: number;
    behavior?: number;
    triggerTime?: number;
    pan?: number;
  }): void {
    if (this.sparkCount >= MAX_SPARKS) return;
    const i = this.sparkCount++;

    this.px[i] = opts.x;
    this.py[i] = opts.y;
    this.pz[i] = opts.z;
    this.vx[i] = opts.vx;
    this.vy[i] = opts.vy;
    this.vz[i] = opts.vz;
    this.age[i] = 0;
    this.maxLife[i] = opts.maxLife;

    this.cr[i] = opts.color.r;
    this.cg[i] = opts.color.g;
    this.cb[i] = opts.color.b;
    this.endR[i] = opts.endColor.r;
    this.endG[i] = opts.endColor.g;
    this.endB[i] = opts.endColor.b;

    this.size[i] = opts.size;
    this.brightness[i] = opts.brightness;
    this.heatInit[i] = opts.heat;
    this.streakTime[i] = opts.streakTime;

    this.quadDrag[i] = opts.quadDrag;
    this.linDrag[i] = opts.linDrag;
    this.gravScale[i] = opts.gravScale;
    this.turbulence[i] = opts.turbulence;

    this.flickerFreq[i] = opts.flickerFreq ?? 0;
    this.flickerPhase[i] = Math.random() * Math.PI * 2;
    this.flickerMode[i] = opts.flickerMode ?? 0;

    this.shedRate[i] = opts.shedRate ?? 0;
    this.shedAccum[i] = Math.random();
    this.shedLife[i] = opts.shedLife ?? 0.35;
    this.shedSize[i] = opts.shedSize ?? 0.1;
    const sc = opts.shedColor ?? opts.color;
    this.shedR[i] = sc.r;
    this.shedG[i] = sc.g;
    this.shedB[i] = sc.b;
    this.shedFlicker[i] = opts.shedFlicker ?? 0;

    this.behavior[i] = opts.behavior ?? BEHAVIOR_NONE;
    this.triggerTime[i] = opts.triggerTime ?? 999;
    this.panAttr[i] = opts.pan ?? 0;
  }

  private removeSpark(i: number): void {
    const last = --this.sparkCount;
    if (i === last) return;

    this.px[i] = this.px[last];
    this.py[i] = this.py[last];
    this.pz[i] = this.pz[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.vz[i] = this.vz[last];
    this.age[i] = this.age[last];
    this.maxLife[i] = this.maxLife[last];

    this.cr[i] = this.cr[last];
    this.cg[i] = this.cg[last];
    this.cb[i] = this.cb[last];
    this.endR[i] = this.endR[last];
    this.endG[i] = this.endG[last];
    this.endB[i] = this.endB[last];

    this.size[i] = this.size[last];
    this.brightness[i] = this.brightness[last];
    this.heatInit[i] = this.heatInit[last];
    this.streakTime[i] = this.streakTime[last];

    this.quadDrag[i] = this.quadDrag[last];
    this.linDrag[i] = this.linDrag[last];
    this.gravScale[i] = this.gravScale[last];
    this.turbulence[i] = this.turbulence[last];

    this.flickerFreq[i] = this.flickerFreq[last];
    this.flickerPhase[i] = this.flickerPhase[last];
    this.flickerMode[i] = this.flickerMode[last];

    this.shedRate[i] = this.shedRate[last];
    this.shedAccum[i] = this.shedAccum[last];
    this.shedLife[i] = this.shedLife[last];
    this.shedSize[i] = this.shedSize[last];
    this.shedR[i] = this.shedR[last];
    this.shedG[i] = this.shedG[last];
    this.shedB[i] = this.shedB[last];
    this.shedFlicker[i] = this.shedFlicker[last];

    this.behavior[i] = this.behavior[last];
    this.triggerTime[i] = this.triggerTime[last];
    this.panAttr[i] = this.panAttr[last];
  }

  private updateSparks(dt: number): void {
    const tNow = this.elapsedTime;
    // Snapshot current active count so newly shed sparks start moving on next frame cleanly
    let i = 0;
    while (i < this.sparkCount) {
      const nextAge = this.age[i] + dt;
      const lifeMax = this.maxLife[i];

      // Check multi-stage sub-burst triggers before expiry
      const beh = this.behavior[i];
      if (beh !== BEHAVIOR_NONE && nextAge >= this.triggerTime[i]) {
        this.behavior[i] = BEHAVIOR_NONE;
        if (beh === BEHAVIOR_CROSSETTE) {
          this.triggerCrossetteSplit(i);
          this.removeSpark(i);
          continue;
        } else if (beh === BEHAVIOR_CRACKLE) {
          this.triggerCrackleBurst(i);
          this.removeSpark(i);
          continue;
        }
      }

      if (nextAge >= lifeMax) {
        this.removeSpark(i);
        continue;
      }

      this.age[i] = nextAge;
      const lifeRatio = nextAge / lifeMax;

      const oldX = this.px[i];
      const oldY = this.py[i];
      const oldZ = this.pz[i];

      let vxi = this.vx[i];
      let vyi = this.vy[i];
      let vzi = this.vz[i];

      // Quadratic aerodynamic drag + age-increasing mass-loss drag
      const speed = Math.sqrt(vxi * vxi + vyi * vyi + vzi * vzi);
      const effQuadDrag = this.quadDrag[i] * (1.0 + 0.95 * lifeRatio);
      const damp = 1.0 / (1.0 + (effQuadDrag * speed + this.linDrag[i]) * dt);

      vxi *= damp;
      vyi = vyi * damp - GRAVITY * this.gravScale[i] * dt;
      vzi *= damp;

      // Subtle atmospheric breeze & organic turbulence on burning embers
      const turb = this.turbulence[i];
      if (turb > 0.01) {
        const phase = this.flickerPhase[i];
        const turbScale = turb * (0.25 + 0.75 * lifeRatio) * dt;
        vxi +=
          (WIND_X * 0.45 * dt) +
          Math.sin(tNow * 3.1 + oldY * 0.35 + phase) * turbScale;
        vyi += Math.cos(tNow * 2.6 + oldX * 0.35 + phase) * turbScale * 0.55;
        vzi +=
          (WIND_Z * 0.45 * dt) +
          Math.sin(tNow * 2.9 + oldZ * 0.35 + phase * 1.3) * turbScale;
      }

      const newX = oldX + vxi * dt;
      const newY = oldY + vyi * dt;
      const newZ = oldZ + vzi * dt;

      this.vx[i] = vxi;
      this.vy[i] = vyi;
      this.vz[i] = vzi;
      this.px[i] = newX;
      this.py[i] = newY;
      this.pz[i] = newZ;

      // Continuous sub-stepped trail ember shedding for Chrysanthemum, Willow, Brocade, Palm, Kamuro
      const rate = this.shedRate[i];
      if (rate > 0 && lifeRatio < 0.88 && this.sparkCount < MAX_SPARKS - 64) {
        // Taper emission slightly near burnout
        const activeRate = rate * (1.0 - lifeRatio * 0.55);
        this.shedAccum[i] += activeRate * dt;
        const emitCount = Math.min(4, Math.floor(this.shedAccum[i]));
        if (emitCount > 0) {
          this.shedAccum[i] -= emitCount;
          const sLifeBase = this.shedLife[i];
          const sSizeBase = this.shedSize[i];
          const sr = this.shedR[i];
          const sg = this.shedG[i];
          const sb = this.shedB[i];
          const sFlick = this.shedFlicker[i];

          for (let e = 0; e < emitCount; e++) {
            const frac = (e + Math.random()) / emitCount;
            const ex = oldX + (newX - oldX) * frac;
            const ey = oldY + (newY - oldY) * frac;
            const ez = oldZ + (newZ - oldZ) * frac;

            this.spawnSpark({
              x: ex,
              y: ey,
              z: ez,
              vx: vxi * 0.14 + rand(-0.95, 0.95),
              vy: vyi * 0.14 + rand(-0.95, 0.75),
              vz: vzi * 0.14 + rand(-0.95, 0.95),
              maxLife: sLifeBase * rand(0.68, 1.25) * (1.0 - lifeRatio * 0.35),
              color: { r: sr, g: sg, b: sb },
              endColor: { r: sr * 0.55, g: sg * 0.22, b: sb * 0.08 },
              size: sSizeBase * rand(0.75, 1.18),
              brightness: rand(0.52, 0.88) * (1.0 - lifeRatio * 0.4),
              heat: 0.35 * (1.0 - lifeRatio * 0.5),
              streakTime: 0.036,
              quadDrag: 0.32,
              linDrag: 2.2,
              gravScale: 0.38,
              turbulence: 2.2,
              flickerFreq: sFlick > 0 ? rand(24, 48) : 0,
              flickerMode: sFlick,
            });
          }
        }
      }

      i++;
    }
  }

  private spawnSmoke(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    baseAlpha: number
  ): void {
    if (this.smokeCount >= MAX_SMOKE) return;
    const i = this.smokeCount++;
    this.smX[i] = x;
    this.smY[i] = y;
    this.smZ[i] = z;
    this.smVx[i] = vx;
    this.smVy[i] = vy;
    this.smVz[i] = vz;
    this.smAge[i] = 0;
    this.smMaxLife[i] = maxLife;
    this.smStartSize[i] = startSize;
    this.smEndSize[i] = endSize;
    this.smBaseAlpha[i] = baseAlpha;
    this.smRot[i] = rand(0, Math.PI * 2);
    this.smRotSpeed[i] = rand(-0.18, 0.18);
    this.smSeed[i] = Math.random();
  }

  private removeSmoke(i: number): void {
    const last = --this.smokeCount;
    if (i === last) return;
    this.smX[i] = this.smX[last];
    this.smY[i] = this.smY[last];
    this.smZ[i] = this.smZ[last];
    this.smVx[i] = this.smVx[last];
    this.smVy[i] = this.smVy[last];
    this.smVz[i] = this.smVz[last];
    this.smAge[i] = this.smAge[last];
    this.smMaxLife[i] = this.smMaxLife[last];
    this.smStartSize[i] = this.smStartSize[last];
    this.smEndSize[i] = this.smEndSize[last];
    this.smBaseAlpha[i] = this.smBaseAlpha[last];
    this.smRot[i] = this.smRot[last];
    this.smRotSpeed[i] = this.smRotSpeed[last];
    this.smSeed[i] = this.smSeed[last];
  }

  private updateSmoke(dt: number): void {
    let i = 0;
    while (i < this.smokeCount) {
      const nextAge = this.smAge[i] + dt;
      if (nextAge >= this.smMaxLife[i]) {
        this.removeSmoke(i);
        continue;
      }
      this.smAge[i] = nextAge;
      const damp = 1.0 / (1.0 + 1.35 * dt);
      this.smVx[i] = this.smVx[i] * damp + WIND_X * 0.25 * dt;
      this.smVy[i] = this.smVy[i] * damp + 0.35 * dt; // Gentle thermal buoyancy
      this.smVz[i] = this.smVz[i] * damp + WIND_Z * 0.2 * dt;

      this.smX[i] += this.smVx[i] * dt;
      this.smY[i] += this.smVy[i] * dt;
      this.smZ[i] += this.smVz[i] * dt;
      this.smRot[i] += this.smRotSpeed[i] * dt;
      i++;
    }
  }

  private spawnFlash(
    x: number,
    y: number,
    z: number,
    color: RGB,
    startSize: number,
    endSize: number,
    maxLife: number,
    peak: number
  ): void {
    if (this.flashCount >= MAX_FLASHES) return;
    const i = this.flashCount++;
    this.flX[i] = x;
    this.flY[i] = y;
    this.flZ[i] = z;
    this.flR[i] = color.r;
    this.flG[i] = color.g;
    this.flB[i] = color.b;
    this.flAge[i] = 0;
    this.flMaxLife[i] = maxLife;
    this.flStartSize[i] = startSize;
    this.flEndSize[i] = endSize;
    this.flPeak[i] = peak;
  }

  private removeFlash(i: number): void {
    const last = --this.flashCount;
    if (i === last) return;
    this.flX[i] = this.flX[last];
    this.flY[i] = this.flY[last];
    this.flZ[i] = this.flZ[last];
    this.flR[i] = this.flR[last];
    this.flG[i] = this.flG[last];
    this.flB[i] = this.flB[last];
    this.flAge[i] = this.flAge[last];
    this.flMaxLife[i] = this.flMaxLife[last];
    this.flStartSize[i] = this.flStartSize[last];
    this.flEndSize[i] = this.flEndSize[last];
    this.flPeak[i] = this.flPeak[last];
  }

  private updateFlashes(dt: number): void {
    let i = 0;
    while (i < this.flashCount) {
      const nextAge = this.flAge[i] + dt;
      if (nextAge >= this.flMaxLife[i]) {
        this.removeFlash(i);
        continue;
      }
      this.flAge[i] = nextAge;
      i++;
    }
  }

  private addDynamicLight(
    x: number,
    y: number,
    z: number,
    color: RGB,
    falloff: number,
    peakIntensity: number,
    duration: number
  ): void {
    this.dynLights.push({
      x,
      y,
      z,
      r: color.r,
      g: color.g,
      b: color.b,
      age: 0,
      duration,
      falloff,
      peakIntensity,
    });
    if (this.dynLights.length > MAX_DYNAMIC_LIGHTS * 2) {
      this.dynLights.shift();
    }
  }

  private updateDynamicLights(dt: number): void {
    for (let i = this.dynLights.length - 1; i >= 0; i--) {
      const l = this.dynLights[i];
      l.age += dt;
      if (l.age >= l.duration) {
        this.dynLights.splice(i, 1);
      }
    }

    let lightSlot = 0;

    // Upload strongest active burst lights first
    for (let i = this.dynLights.length - 1; i >= 0 && lightSlot < MAX_DYNAMIC_LIGHTS; i--) {
      const l = this.dynLights[i];
      const u = l.age / l.duration;
      // Fast rise, smooth exponential decay
      const envelope = Math.pow(1 - u, 1.85);
      const intensity = l.peakIntensity * envelope;
      this.renderer.setDynamicLight(
        lightSlot++,
        l.x,
        l.y,
        l.z,
        l.falloff,
        l.r * intensity,
        l.g * intensity,
        l.b * intensity
      );
    }

    // Use remaining light slots for climbing rockets so they gently backlight their own trail smoke
    for (let i = 0; i < this.rockets.length && lightSlot < MAX_DYNAMIC_LIGHTS; i++) {
      const r = this.rockets[i];
      this.renderer.setDynamicLight(
        lightSlot++,
        r.prevX,
        r.prevY,
        r.prevZ,
        0.045,
        r.trailColor.r * 0.7,
        r.trailColor.g * 0.7,
        r.trailColor.b * 0.7
      );
    }

    this.renderer.clearDynamicLightsFrom(lightSlot);
  }

  private writeGpuBuffers(): void {
    // 1. Sparks
    const sb = this.renderer.sparkBuffers;
    for (let i = 0; i < this.sparkCount; i++) {
      const i3 = i * 3;
      const lifeRatio = this.age[i] / this.maxLife[i];

      const x = this.px[i];
      const y = this.py[i];
      const z = this.pz[i];

      // Frame-rate independent photographic shutter streak!
      const shutter = this.streakTime[i] * (1.0 - lifeRatio * 0.25);

      sb.pos[i3] = x;
      sb.pos[i3 + 1] = y;
      sb.pos[i3 + 2] = z;

      sb.prevPos[i3] = x - this.vx[i] * shutter;
      sb.prevPos[i3 + 1] = y - this.vy[i] * shutter;
      sb.prevPos[i3 + 2] = z - this.vz[i] * shutter;

      // Smooth thermal / chemical color cooling
      const colorT = Math.min(1, lifeRatio * lifeRatio * 1.15);
      sb.color[i3] = this.cr[i] + (this.endR[i] - this.cr[i]) * colorT;
      sb.color[i3 + 1] = this.cg[i] + (this.endG[i] - this.cg[i]) * colorT;
      sb.color[i3 + 2] = this.cb[i] + (this.endB[i] - this.cb[i]) * colorT;

      // Star shrinks gradually as pyrotechnic compound burns out
      const fadeOut =
        lifeRatio < 0.65
          ? 1.0 - lifeRatio * 0.22
          : Math.pow(Math.max(0, 1.0 - (lifeRatio - 0.65) / 0.35), 1.45) * 0.857;
      const fadeIn = Math.min(1.0, this.age[i] * 35.0);

      sb.size[i] = this.size[i] * (0.45 + 0.55 * (1.0 - lifeRatio));
      sb.alpha[i] = this.brightness[i] * fadeOut * fadeIn;
      sb.heat[i] = this.heatInit[i] * Math.pow(1.0 - lifeRatio, 1.4);

      sb.flicker[i3] = this.flickerFreq[i];
      sb.flicker[i3 + 1] = this.flickerPhase[i];
      sb.flicker[i3 + 2] = this.flickerMode[i];
    }

    // 2. Smoke
    const smb = this.renderer.smokeBuffers;
    for (let i = 0; i < this.smokeCount; i++) {
      const i3 = i * 3;
      const u = this.smAge[i] / this.smMaxLife[i];
      const expand = 1.0 - Math.pow(1.0 - u, 2.2);
      const fadeIn = Math.min(1.0, u * 6.5);
      const fadeOut = Math.pow(1.0 - u, 1.4);

      smb.pos[i3] = this.smX[i];
      smb.pos[i3 + 1] = this.smY[i];
      smb.pos[i3 + 2] = this.smZ[i];
      smb.size[i] = this.smStartSize[i] + (this.smEndSize[i] - this.smStartSize[i]) * expand;
      smb.alpha[i] = this.smBaseAlpha[i] * fadeIn * fadeOut;
      smb.rotation[i] = this.smRot[i];
      smb.seed[i] = this.smSeed[i];
    }

    // 3. Flashes
    const fb = this.renderer.flashBuffers;
    for (let i = 0; i < this.flashCount; i++) {
      const i3 = i * 3;
      const u = this.flAge[i] / this.flMaxLife[i];
      const expand = 1.0 - Math.pow(1.0 - u, 3.0);

      fb.pos[i3] = this.flX[i];
      fb.pos[i3 + 1] = this.flY[i];
      fb.pos[i3 + 2] = this.flZ[i];
      fb.color[i3] = this.flR[i];
      fb.color[i3 + 1] = this.flG[i];
      fb.color[i3 + 2] = this.flB[i];
      fb.size[i] = this.flStartSize[i] + (this.flEndSize[i] - this.flStartSize[i]) * expand;
      fb.intensity[i] = this.flPeak[i] * Math.pow(1.0 - u, 2.4);
    }

    this.renderer.commitBuffers(
      this.sparkCount,
      this.smokeCount,
      this.flashCount,
      this.elapsedTime
    );
  }

  public getStats(): { rockets: number; sparks: number; smoke: number } {
    return {
      rockets: this.rockets.length,
      sparks: this.sparkCount,
      smoke: this.smokeCount,
    };
  }
}
