import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../engine/presets';
import { estimateRocketFlightTime } from '../engine/systems/RocketSystem';
import { ColorPaletteId, FireworkTypeId } from '../types';
import {
  BurstPeak,
  CueTimingProfile,
  ResolvedCueTiming,
  SHOW_LIMITS,
  ShowCue,
} from './ShowTypes';

export const MIN_ASCENT_SEC = SHOW_LIMITS.MIN_ASCENT_SEC;
export const MAX_ASCENT_SEC = SHOW_LIMITS.MAX_ASCENT_SEC;
export const MIN_AFTERGLOW_SEC = SHOW_LIMITS.MIN_AFTERGLOW_SEC;
export const MAX_AFTERGLOW_SEC = SHOW_LIMITS.MAX_AFTERGLOW_SEC;
export const MIN_CUE_DURATION_SEC = SHOW_LIMITS.MIN_CUE_DURATION_SEC;
export const MAX_CUE_DURATION_SEC = SHOW_LIMITS.MAX_CUE_DURATION_SEC;

export interface CustomCueTimingInput {
  customAscentSec?: number;
  customAfterglowSec?: number;
}

interface PostBurstSpec {
  afterglowSec: number;
  secondaryPeaks: ReadonlyArray<{ delaySec: number; amplitude: number }>;
}

const POST_BURST_SPECS: Record<FireworkTypeId, PostBurstSpec> = {
  peony: { afterglowSec: 2.1, secondaryPeaks: [] },
  chrysanthemum: { afterglowSec: 2.9, secondaryPeaks: [] },
  willow: { afterglowSec: 4.5, secondaryPeaks: [] },
  brocade: {
    afterglowSec: 3.8,
    secondaryPeaks: [{ delaySec: 0.42, amplitude: 0.48 }],
  },
  palm: { afterglowSec: 3.5, secondaryPeaks: [] },
  crossette: {
    afterglowSec: 2.5,
    secondaryPeaks: [{ delaySec: 0.85, amplitude: 0.82 }],
  },
  pistil: {
    afterglowSec: 2.4,
    secondaryPeaks: [{ delaySec: 0.09, amplitude: 0.72 }],
  },
  strobe: {
    afterglowSec: 3.6,
    secondaryPeaks: [
      { delaySec: 0.85, amplitude: 0.38 },
      { delaySec: 1.55, amplitude: 0.34 },
      { delaySec: 2.25, amplitude: 0.28 },
    ],
  },
  crackling: {
    afterglowSec: 2.5,
    secondaryPeaks: [
      { delaySec: 0.78, amplitude: 0.64 },
      { delaySec: 1.08, amplitude: 0.76 },
      { delaySec: 1.38, amplitude: 0.58 },
    ],
  },
  kamuro: {
    afterglowSec: 4.4,
    secondaryPeaks: [{ delaySec: 0.5, amplitude: 0.44 }],
  },
  'falling-leaves': { afterglowSec: 4.2, secondaryPeaks: [] },
  ring: { afterglowSec: 2.2, secondaryPeaks: [] },
  heart: { afterglowSec: 2.4, secondaryPeaks: [] },
  saturn: { afterglowSec: 2.8, secondaryPeaks: [] },
  multibreak: {
    afterglowSec: 3.8,
    secondaryPeaks: [
      { delaySec: 0.58, amplitude: 0.86 },
      { delaySec: 1.16, amplitude: 1.0 },
    ],
  },
  timerain: {
    afterglowSec: 3.7,
    secondaryPeaks: [
      { delaySec: 1.2, amplitude: 0.58 },
      { delaySec: 1.72, amplitude: 0.7 },
      { delaySec: 2.22, amplitude: 0.52 },
    ],
  },
  mine: {
    afterglowSec: 2.5,
    secondaryPeaks: [{ delaySec: 0.26, amplitude: 0.72 }],
  },
};

const PRESET_MAP = new Map(FIREWORK_PRESETS.map((p) => [p.id, p]));
const COLOR_MAP = new Map(COLOR_OPTIONS.map((c) => [c.id, c]));

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function hasRocketAscent(type: FireworkTypeId): boolean {
  return PRESET_MAP.get(type)?.ascentStyle !== 'none';
}

export function getDefaultAfterglowDuration(type: FireworkTypeId): number {
  return POST_BURST_SPECS[type].afterglowSec;
}

export function estimateAscentDuration(
  type: FireworkTypeId,
  normalizedY = 0.28
): number {
  if (!hasRocketAscent(type)) {
    return 0;
  }
  const ny = Math.max(SHOW_LIMITS.MIN_NORM_Y, Math.min(SHOW_LIMITS.MAX_NORM_Y, normalizedY));
  // Higher in sky (smaller ny) -> greater ballistic height -> longer ascent (~0.74s..1.26s)
  const approxHeight = 10 + (1 - ny) * 44;
  return round2(estimateRocketFlightTime(approxHeight));
}

export function estimateTotalDuration(
  type: FireworkTypeId,
  normalizedY = 0.28
): number {
  const ascent = estimateAscentDuration(type, normalizedY);
  const spec = POST_BURST_SPECS[type];
  return round2(ascent + spec.afterglowSec);
}

export function getMinCueDuration(
  type: FireworkTypeId,
  normalizedY = 0.28
): number {
  const defaultTotal = estimateTotalDuration(type, normalizedY);
  return Math.max(MIN_CUE_DURATION_SEC, round2(defaultTotal * 0.35));
}

export function resolveCueTiming(
  cue: Pick<ShowCue, 'type' | 'y' | 'customAscentSec' | 'customAfterglowSec'>
): ResolvedCueTiming {
  const hasAscent = hasRocketAscent(cue.type);
  const defaultAscentSec = estimateAscentDuration(cue.type, cue.y);
  const defaultAfterglowSec = getDefaultAfterglowDuration(cue.type);
  const defaultTotalDurationSec = round2(defaultAscentSec + defaultAfterglowSec);

  const hasCustomAscent =
    cue.customAscentSec !== undefined && Number.isFinite(cue.customAscentSec);
  const hasCustomAfterglow =
    cue.customAfterglowSec !== undefined && Number.isFinite(cue.customAfterglowSec);

  let ascentSec = hasAscent
    ? hasCustomAscent
      ? round2(clamp(cue.customAscentSec!, MIN_ASCENT_SEC, MAX_ASCENT_SEC))
      : defaultAscentSec
    : 0;

  let afterglowSec = hasCustomAfterglow
    ? round2(clamp(cue.customAfterglowSec!, MIN_AFTERGLOW_SEC, MAX_AFTERGLOW_SEC))
    : defaultAfterglowSec;

  if (ascentSec + afterglowSec > MAX_CUE_DURATION_SEC) {
    afterglowSec = Math.max(MIN_AFTERGLOW_SEC, round2(MAX_CUE_DURATION_SEC - ascentSec));
    if (hasAscent && ascentSec + afterglowSec > MAX_CUE_DURATION_SEC) {
      ascentSec = Math.max(MIN_ASCENT_SEC, round2(MAX_CUE_DURATION_SEC - afterglowSec));
    }
  }

  const totalDurationSec = round2(ascentSec + afterglowSec);
  const particleTimeScale = defaultAfterglowSec / Math.max(MIN_AFTERGLOW_SEC, afterglowSec);

  return {
    hasAscent,
    ascentSec,
    defaultAscentSec,
    afterglowSec,
    defaultAfterglowSec,
    totalDurationSec,
    defaultTotalDurationSec,
    particleTimeScale,
    isCustomized: hasCustomAscent || hasCustomAfterglow,
  };
}

export function isCueMarkerVisible(
  cue: Pick<ShowCue, 'type' | 'y' | 'startTime' | 'customAscentSec' | 'customAfterglowSec'>,
  layerVisible: boolean,
  playheadSec: number
): boolean {
  if (!layerVisible) return false;
  const { totalDurationSec } = resolveCueTiming(cue);
  const eps = 1e-4;
  return (
    playheadSec >= cue.startTime - eps &&
    playheadSec <= cue.startTime + totalDurationSec + eps
  );
}

export function generateCueWaveform(
  type: FireworkTypeId,
  normalizedY = 0.28,
  barCount = 48,
  customTiming?: CustomCueTimingInput
): CueTimingProfile {
  const count = Math.max(8, Math.min(256, Math.round(barCount)));
  const resolved = resolveCueTiming({
    type,
    y: normalizedY,
    customAscentSec: customTiming?.customAscentSec,
    customAfterglowSec: customTiming?.customAfterglowSec,
  });

  const { ascentSec, afterglowSec, defaultAfterglowSec, totalDurationSec } = resolved;
  const spec = POST_BURST_SPECS[type];
  const preset = PRESET_MAP.get(type);

  const mainAmp = Math.min(
    1.0,
    Math.max(0.84, 0.78 + (preset?.boomWeight ?? 1.0) * 0.16)
  );
  const mainBurstOffset = type === 'mine' ? Math.min(0.08, totalDurationSec * 0.15) : ascentSec;
  const afterglowScale = afterglowSec / Math.max(0.1, defaultAfterglowSec);

  const burstPeaks: BurstPeak[] = [
    { offsetSec: mainBurstOffset, amplitude: mainAmp },
    ...spec.secondaryPeaks.map((p) => ({
      offsetSec: Math.min(
        Math.max(mainBurstOffset + 0.04, totalDurationSec - 0.08),
        mainBurstOffset + p.delaySec * afterglowScale
      ),
      amplitude: p.amplitude,
    })),
  ];

  const waveform = new Float32Array(count);
  const barWidthSec = totalDurationSec / count;
  const attackSigma = Math.max(0.05, Math.min(0.45, Math.max(0.065 * afterglowScale, barWidthSec * 0.75)));
  const decaySigma = Math.max(0.1, Math.min(0.9, Math.max(0.16 * afterglowScale, barWidthSec * 1.45)));

  for (let i = 0; i < count; i++) {
    const t = ((i + 0.5) / count) * totalDurationSec;
    // Deterministic micro-variation for organic waveform bars
    const hash =
      Math.sin((i + 1) * 12.9898 + (preset?.boomWeight ?? 1) * 78.233) * 43758.5453;
    const jitter = (hash - Math.floor(hash)) * 0.11;

    let energy = 0.06;

    // Mortar launch thump near t = 0
    if (type !== 'mine') {
      const launchWindow = Math.max(0.12, Math.min(0.32, ascentSec * 0.25));
      const launchDist = t / launchWindow;
      if (launchDist < 2.2) {
        energy = Math.max(energy, 0.34 * Math.exp(-launchDist * launchDist));
      }
      // Subtle ascent sizzle/whistle before main detonation
      if (t < mainBurstOffset) {
        const ascentBase =
          preset?.ascentStyle === 'whistle'
            ? 0.22
            : preset?.ascentStyle === 'thick-gold' ||
                preset?.ascentStyle === 'crackling-tail'
              ? 0.18
              : 0.12;
        energy = Math.max(energy, ascentBase + jitter * 0.7);
      }
    }

    // Burst spikes (sharp attack, short decay)
    for (let p = 0; p < burstPeaks.length; p++) {
      const peak = burstPeaks[p];
      const dt = t - peak.offsetSec;
      const sigma = dt < 0 ? attackSigma : decaySigma;
      const spike = peak.amplitude * Math.exp(-(dt * dt) / (2 * sigma * sigma));
      energy = Math.max(energy, spike);
    }

    // Post-burst visual/acoustic afterglow tail
    if (t > mainBurstOffset) {
      const tailProgress = (t - mainBurstOffset) / Math.max(afterglowSec, 0.35);
      const decay = Math.pow(Math.max(0, 1 - tailProgress), 1.65) * 0.34;
      energy = Math.max(energy, 0.05 + decay + jitter * (1 - tailProgress * 0.7));
    }

    waveform[i] = Math.max(0.05, Math.min(1.0, energy));
  }

  // Guarantee exact bar at main burst peak hits high visibility
  const mainIdx = Math.min(
    count - 1,
    Math.max(0, Math.floor((mainBurstOffset / totalDurationSec) * count))
  );
  waveform[mainIdx] = Math.max(waveform[mainIdx], mainAmp);

  return { ascentSec, totalDurationSec, burstPeaks, waveform };
}

export function getCueTimingProfile(
  type: FireworkTypeId,
  normalizedY = 0.28,
  barCount = 48,
  customTiming?: CustomCueTimingInput
): CueTimingProfile {
  return generateCueWaveform(type, normalizedY, barCount, customTiming);
}

export function resolveCueColorHex(
  type: FireworkTypeId,
  colorPalette: ColorPaletteId
): string {
  if (colorPalette === 'authentic') {
    return PRESET_MAP.get(type)?.accentHex ?? '#ffbe55';
  }
  const opt = COLOR_MAP.get(colorPalette);
  if (!opt) return '#ffbe55';
  if (opt.rgb) {
    const r = Math.round(opt.rgb.r * 255)
      .toString(16)
      .padStart(2, '0');
    const g = Math.round(opt.rgb.g * 255)
      .toString(16)
      .padStart(2, '0');
    const b = Math.round(opt.rgb.b * 255)
      .toString(16)
      .padStart(2, '0');
    return `#${r}${g}${b}`;
  }
  return PRESET_MAP.get(type)?.accentHex ?? '#ffbe55';
}

export function resolveCueSwatchCss(
  type: FireworkTypeId,
  colorPalette: ColorPaletteId
): string {
  if (colorPalette === 'authentic') {
    return resolveCueColorHex(type, 'authentic');
  }
  return COLOR_MAP.get(colorPalette)?.swatchCss ?? resolveCueColorHex(type, colorPalette);
}
