import { ColorPaletteId, FireworkTypeId } from '../types';
import { hasRocketAscent, resolveCueTiming } from './FireworkTiming';
import { ShowStore, isValidColorPalette, isValidFireworkType } from './ShowStore';
import { SHOW_LIMITS } from './ShowTypes';

export interface SalvoPatternSpec {
  pattern: 'salvo';
  count: number;
  timeSec: number;
  syncByBurstTime?: boolean;
  types: FireworkTypeId[];
  colors: ColorPaletteId[];
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface FanPatternSpec {
  pattern: 'fan';
  count: number;
  startTime: number;
  stepSec?: number;
  direction?: 'outward' | 'inward' | 'simultaneous';
  syncByBurstTime?: boolean;
  types: FireworkTypeId[];
  colors: ColorPaletteId[];
  xMin?: number;
  xMax?: number;
  yCenter?: number;
  yEdge?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface WavePatternSpec {
  pattern: 'wave';
  count: number;
  startTime: number;
  durationSec: number;
  direction?: 'left-to-right' | 'right-to-left' | 'center-out';
  syncByBurstTime?: boolean;
  types: FireworkTypeId[];
  colors: ColorPaletteId[];
  xMin?: number;
  xMax?: number;
  yStart?: number;
  yEnd?: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface SymmetricPairPatternSpec {
  pattern: 'symmetric_pair';
  pairs: number;
  startTime: number;
  stepSec?: number;
  spreadX?: number;
  y?: number;
  yStep?: number;
  syncByBurstTime?: boolean;
  types: FireworkTypeId[];
  colors: ColorPaletteId[];
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface RhythmPatternSpec {
  pattern: 'rhythm';
  beats: number;
  startTime: number;
  bpm?: number;
  intervalSec?: number;
  types: FireworkTypeId[];
  colors: ColorPaletteId[];
  xPattern?: 'alternate' | 'sweep' | 'center-spread' | 'balanced';
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  syncByBurstTime?: boolean;
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface FinalePatternSpec {
  pattern: 'finale';
  startTime: number;
  durationSec: number;
  intensity?: 'medium' | 'high' | 'epic';
  colors: ColorPaletteId[];
  includeGroundMines?: boolean;
  syncByBurstTime?: boolean;
}

export type ChoreographyPatternSpec =
  | SalvoPatternSpec
  | FanPatternSpec
  | WavePatternSpec
  | SymmetricPairPatternSpec
  | RhythmPatternSpec
  | FinalePatternSpec;

export interface ExpandedCueDraft {
  type: FireworkTypeId;
  colorPalette: ColorPaletteId;
  startTime: number;
  x: number;
  y: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
}

export interface ChoreographyResult {
  layerId: string;
  layerName: string;
  createdCueIds: string[];
  createdTrackIds: string[];
  timeSpanSec: { start: number; end: number };
  cueCount: number;
}

export class ChoreographyValidationError extends Error {
  public readonly code: string;
  public readonly hint?: string;

  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = 'ChoreographyValidationError';
    this.code = code;
    this.hint = hint;
  }
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function clampX(v: number): number {
  return round3(clamp(v, SHOW_LIMITS.MIN_NORM_X, SHOW_LIMITS.MAX_NORM_X));
}

function clampY(v: number): number {
  return round3(clamp(v, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y));
}

function clampTime(t: number): number {
  return round3(clamp(t, 0, SHOW_LIMITS.MAX_DURATION_SEC));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function validateTypes(types: readonly string[]): FireworkTypeId[] {
  if (!Array.isArray(types) || types.length === 0) {
    throw new ChoreographyValidationError(
      'INVALID_INPUT',
      'Informe pelo menos 1 tipo de fogo em types.'
    );
  }
  const out: FireworkTypeId[] = [];
  for (const t of types) {
    if (!isValidFireworkType(t)) {
      throw new ChoreographyValidationError(
        'INVALID_FIREWORK_TYPE',
        `Tipo de fogo inválido na coreografia: "${t}".`
      );
    }
    out.push(t);
  }
  return out;
}

function validateColors(colors: readonly string[]): ColorPaletteId[] {
  if (!Array.isArray(colors) || colors.length === 0) {
    throw new ChoreographyValidationError(
      'INVALID_INPUT',
      'Informe pelo menos 1 paleta de cor em colors.'
    );
  }
  const out: ColorPaletteId[] = [];
  for (const c of colors) {
    if (!isValidColorPalette(c)) {
      throw new ChoreographyValidationError(
        'INVALID_COLOR_PALETTE',
        `Paleta de cor inválida na coreografia: "${c}".`
      );
    }
    out.push(c);
  }
  return out;
}

function validateIntRange(name: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ChoreographyValidationError(
      'INVALID_INPUT',
      `Parâmetro ${name} inválido (${value}). Deve ser um inteiro entre ${min} e ${max}.`
    );
  }
  return value;
}

function validateNumberRange(name: string, value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new ChoreographyValidationError(
      'INVALID_INPUT',
      `Parâmetro ${name} inválido (${value}). Deve estar entre ${min} e ${max}.`
    );
  }
  return value;
}

function validateCustomTimings(
  types: readonly FireworkTypeId[],
  customAscentSec?: number,
  customAfterglowSec?: number
): void {
  if (customAscentSec !== undefined) {
    if (!Number.isFinite(customAscentSec)) {
      throw new ChoreographyValidationError(
        'INVALID_TIMING',
        'customAscentSec deve ser um número finito.'
      );
    }
    if (customAscentSec > 0 && types.some((t) => !hasRocketAscent(t))) {
      throw new ChoreographyValidationError(
        'MINE_HAS_NO_ASCENT',
        'Não é possível definir customAscentSec > 0 quando "mine" está incluído no padrão.',
        'Remova customAscentSec ou separe "mine" em uma chamada própria.'
      );
    }
    if (
      customAscentSec > 0 &&
      (customAscentSec < SHOW_LIMITS.MIN_ASCENT_SEC ||
        customAscentSec > SHOW_LIMITS.MAX_ASCENT_SEC)
    ) {
      throw new ChoreographyValidationError(
        'INVALID_TIMING',
        `customAscentSec (${customAscentSec}s) fora do limite [${SHOW_LIMITS.MIN_ASCENT_SEC}, ${SHOW_LIMITS.MAX_ASCENT_SEC}].`
      );
    }
  }
  if (customAfterglowSec !== undefined) {
    if (
      !Number.isFinite(customAfterglowSec) ||
      customAfterglowSec < SHOW_LIMITS.MIN_AFTERGLOW_SEC ||
      customAfterglowSec > SHOW_LIMITS.MAX_AFTERGLOW_SEC
    ) {
      throw new ChoreographyValidationError(
        'INVALID_TIMING',
        `customAfterglowSec (${customAfterglowSec}s) fora do limite [${SHOW_LIMITS.MIN_AFTERGLOW_SEC}, ${SHOW_LIMITS.MAX_AFTERGLOW_SEC}].`
      );
    }
  }
}

function computeStartForTime(
  targetTime: number,
  syncByBurstTime: boolean,
  type: FireworkTypeId,
  y: number,
  customAscentSec?: number,
  customAfterglowSec?: number
): number {
  if (!syncByBurstTime) {
    return clampTime(targetTime);
  }
  const resolved = resolveCueTiming({
    type,
    y,
    customAscentSec: hasRocketAscent(type) ? customAscentSec : undefined,
    customAfterglowSec,
  });
  return clampTime(Math.max(0, targetTime - resolved.ascentSec));
}

export function defaultLayerNameForPattern(pattern: ChoreographyPatternSpec['pattern']): string {
  switch (pattern) {
    case 'salvo':
      return 'Salva Simultânea';
    case 'fan':
      return 'Leque';
    case 'wave':
      return 'Onda Horizontal';
    case 'symmetric_pair':
      return 'Pares Simétricos';
    case 'rhythm':
      return 'Cadência Ritmada';
    case 'finale':
      return 'Gran Finale';
  }
}

export function expandChoreographyPattern(
  spec: ChoreographyPatternSpec
): ExpandedCueDraft[] {
  const drafts: ExpandedCueDraft[] = [];

  switch (spec.pattern) {
    case 'salvo': {
      const count = validateIntRange('count', spec.count, 2, 24);
      const timeSec = validateNumberRange('timeSec', spec.timeSec, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      const types = validateTypes(spec.types);
      const colors = validateColors(spec.colors);
      validateCustomTimings(types, spec.customAscentSec, spec.customAfterglowSec);

      const xMin = clampX(spec.xMin ?? 0.12);
      const xMax = clampX(spec.xMax ?? 0.88);
      const yMin = clampY(spec.yMin ?? 0.22);
      const yMax = clampY(spec.yMax ?? 0.32);
      const syncBurst = Boolean(spec.syncByBurstTime);

      for (let i = 0; i < count; i++) {
        const u = count === 1 ? 0.5 : i / (count - 1);
        const x = clampX(lerp(xMin, xMax, u));
        // Gentle symmetric arch in Y between yMin (center) and yMax (edges)
        const edgeDist = Math.abs(u * 2 - 1);
        const y = clampY(lerp(yMin, yMax, edgeDist * edgeDist));
        const type = types[i % types.length];
        const colorPalette = colors[i % colors.length];
        const startTime = computeStartForTime(
          timeSec,
          syncBurst,
          type,
          y,
          spec.customAscentSec,
          spec.customAfterglowSec
        );
        drafts.push({
          type,
          colorPalette,
          startTime,
          x,
          y,
          ...(hasRocketAscent(type) && spec.customAscentSec !== undefined
            ? { customAscentSec: round2(spec.customAscentSec) }
            : {}),
          ...(spec.customAfterglowSec !== undefined
            ? { customAfterglowSec: round2(spec.customAfterglowSec) }
            : {}),
        });
      }
      return drafts;
    }

    case 'fan': {
      const count = validateIntRange('count', spec.count, 3, 24);
      const startTime = validateNumberRange('startTime', spec.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      const stepSec = validateNumberRange('stepSec', spec.stepSec ?? 0.18, 0, 3);
      const direction = spec.direction ?? 'outward';
      const types = validateTypes(spec.types);
      const colors = validateColors(spec.colors);
      validateCustomTimings(types, spec.customAscentSec, spec.customAfterglowSec);

      const xMin = clampX(spec.xMin ?? 0.1);
      const xMax = clampX(spec.xMax ?? 0.9);
      const yCenter = clampY(spec.yCenter ?? 0.2);
      const yEdge = clampY(spec.yEdge ?? 0.38);
      const syncBurst = Boolean(spec.syncByBurstTime);
      const centerIdx = (count - 1) / 2;

      for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        const normDist = Math.abs(i - centerIdx) / Math.max(0.5, centerIdx);
        const x = clampX(lerp(xMin, xMax, u));
        const y = clampY(lerp(yCenter, yEdge, normDist * normDist));

        let stepOrder = 0;
        if (direction === 'outward') {
          stepOrder = Math.floor(Math.abs(i - centerIdx) + 0.001);
        } else if (direction === 'inward') {
          stepOrder = Math.floor(centerIdx - Math.abs(i - centerIdx) + 0.001);
        }

        const type = types[i % types.length];
        const colorPalette = colors[i % colors.length];
        const cueStart = computeStartForTime(
          startTime + stepOrder * stepSec,
          syncBurst,
          type,
          y,
          spec.customAscentSec,
          spec.customAfterglowSec
        );
        drafts.push({
          type,
          colorPalette,
          startTime: cueStart,
          x,
          y,
          ...(hasRocketAscent(type) && spec.customAscentSec !== undefined
            ? { customAscentSec: round2(spec.customAscentSec) }
            : {}),
          ...(spec.customAfterglowSec !== undefined
            ? { customAfterglowSec: round2(spec.customAfterglowSec) }
            : {}),
        });
      }
      return drafts;
    }

    case 'wave': {
      const count = validateIntRange('count', spec.count, 3, 36);
      const startTime = validateNumberRange('startTime', spec.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      const durationSec = validateNumberRange('durationSec', spec.durationSec, 0.2, 60);
      const direction = spec.direction ?? 'left-to-right';
      const types = validateTypes(spec.types);
      const colors = validateColors(spec.colors);
      validateCustomTimings(types, spec.customAscentSec, spec.customAfterglowSec);

      const xMin = clampX(spec.xMin ?? 0.08);
      const xMax = clampX(spec.xMax ?? 0.92);
      const yStart = clampY(spec.yStart ?? 0.26);
      const yEnd = clampY(spec.yEnd ?? 0.26);
      const syncBurst = Boolean(spec.syncByBurstTime);
      const centerIdx = (count - 1) / 2;

      for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        const x = clampX(lerp(xMin, xMax, u));
        const y = clampY(lerp(yStart, yEnd, u));
        let timeFrac: number;
        if (direction === 'right-to-left') {
          timeFrac = 1 - u;
        } else if (direction === 'center-out') {
          timeFrac = Math.abs(i - centerIdx) / Math.max(0.5, centerIdx);
        } else {
          timeFrac = u;
        }
        const type = types[i % types.length];
        const colorPalette = colors[i % colors.length];
        const cueStart = computeStartForTime(
          startTime + timeFrac * durationSec,
          syncBurst,
          type,
          y,
          spec.customAscentSec,
          spec.customAfterglowSec
        );
        drafts.push({
          type,
          colorPalette,
          startTime: cueStart,
          x,
          y,
          ...(hasRocketAscent(type) && spec.customAscentSec !== undefined
            ? { customAscentSec: round2(spec.customAscentSec) }
            : {}),
          ...(spec.customAfterglowSec !== undefined
            ? { customAfterglowSec: round2(spec.customAfterglowSec) }
            : {}),
        });
      }
      return drafts;
    }

    case 'symmetric_pair': {
      const pairs = validateIntRange('pairs', spec.pairs, 1, 16);
      const startTime = validateNumberRange('startTime', spec.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      const stepSec = validateNumberRange('stepSec', spec.stepSec ?? 1.2, 0, 10);
      const spreadX = validateNumberRange('spreadX', spec.spreadX ?? 0.24, 0.06, 0.44);
      const baseY = validateNumberRange('y', spec.y ?? 0.26, SHOW_LIMITS.MIN_NORM_Y, SHOW_LIMITS.MAX_NORM_Y);
      const yStep = spec.yStep ?? 0;
      const types = validateTypes(spec.types);
      const colors = validateColors(spec.colors);
      validateCustomTimings(types, spec.customAscentSec, spec.customAfterglowSec);
      const syncBurst = Boolean(spec.syncByBurstTime);

      for (let p = 0; p < pairs; p++) {
        const targetTime = startTime + p * stepSec;
        const y = clampY(baseY + p * yStep);
        const type = types[p % types.length];
        const colorPalette = colors[p % colors.length];
        const cueStart = computeStartForTime(
          targetTime,
          syncBurst,
          type,
          y,
          spec.customAscentSec,
          spec.customAfterglowSec
        );
        const leftX = clampX(0.5 - spreadX);
        const rightX = clampX(0.5 + spreadX);

        for (const x of [leftX, rightX]) {
          drafts.push({
            type,
            colorPalette,
            startTime: cueStart,
            x,
            y,
            ...(hasRocketAscent(type) && spec.customAscentSec !== undefined
              ? { customAscentSec: round2(spec.customAscentSec) }
              : {}),
            ...(spec.customAfterglowSec !== undefined
              ? { customAfterglowSec: round2(spec.customAfterglowSec) }
              : {}),
          });
        }
      }
      return drafts;
    }

    case 'rhythm': {
      const beats = validateIntRange('beats', spec.beats, 2, 64);
      const startTime = validateNumberRange('startTime', spec.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      let intervalSec: number;
      if (spec.bpm !== undefined) {
        const bpm = validateNumberRange('bpm', spec.bpm, 30, 240);
        intervalSec = 60 / bpm;
      } else {
        intervalSec = validateNumberRange('intervalSec', spec.intervalSec ?? 0.75, 0.15, 10);
      }
      const types = validateTypes(spec.types);
      const colors = validateColors(spec.colors);
      validateCustomTimings(types, spec.customAscentSec, spec.customAfterglowSec);

      const xPattern = spec.xPattern ?? 'balanced';
      const xMin = clampX(spec.xMin ?? 0.12);
      const xMax = clampX(spec.xMax ?? 0.88);
      const yMin = clampY(spec.yMin ?? 0.2);
      const yMax = clampY(spec.yMax ?? 0.34);
      const syncBurst = Boolean(spec.syncByBurstTime);
      const balancedSlots = [0.5, 0.24, 0.76, 0.37, 0.63, 0.16, 0.84];

      for (let i = 0; i < beats; i++) {
        let u: number;
        switch (xPattern) {
          case 'alternate':
            u = i % 2 === 0 ? 0.15 : 0.85;
            break;
          case 'sweep':
            u = beats === 1 ? 0.5 : i / (beats - 1);
            break;
          case 'center-spread': {
            const tier = Math.floor(i / 2);
            const sign = i % 2 === 0 ? -1 : 1;
            const spread = Math.min(0.5, (tier % 4) * 0.15);
            u = i === 0 ? 0.5 : 0.5 + sign * spread;
            break;
          }
          case 'balanced':
          default:
            u = balancedSlots[i % balancedSlots.length];
            break;
        }

        const x = clampX(lerp(xMin, xMax, clamp(u, 0, 1)));
        const y = clampY(lerp(yMin, yMax, (i % 3) / 2));
        const type = types[i % types.length];
        const colorPalette = colors[i % colors.length];
        const targetTime = startTime + i * intervalSec;
        const cueStart = computeStartForTime(
          targetTime,
          syncBurst,
          type,
          y,
          spec.customAscentSec,
          spec.customAfterglowSec
        );

        drafts.push({
          type,
          colorPalette,
          startTime: cueStart,
          x,
          y,
          ...(hasRocketAscent(type) && spec.customAscentSec !== undefined
            ? { customAscentSec: round2(spec.customAscentSec) }
            : {}),
          ...(spec.customAfterglowSec !== undefined
            ? { customAfterglowSec: round2(spec.customAfterglowSec) }
            : {}),
        });
      }
      return drafts;
    }

    case 'finale': {
      const startTime = validateNumberRange('startTime', spec.startTime, 0, SHOW_LIMITS.MAX_DURATION_SEC);
      const durationSec = validateNumberRange('durationSec', spec.durationSec, 4, 30);
      const intensity = spec.intensity ?? 'high';
      const colors = validateColors(spec.colors);
      const includeGroundMines = spec.includeGroundMines ?? true;
      const syncBurst = Boolean(spec.syncByBurstTime);

      const scale = intensity === 'medium' ? 0.75 : intensity === 'epic' ? 1.35 : 1.0;

      // Subphase 1 (0%..42%): accelerating aerial rhythm + optional ground mines fan
      const p1End = startTime + durationSec * 0.42;
      const p1AerialCount = Math.max(4, Math.round(6 * scale));
      const p1Types: FireworkTypeId[] = ['chrysanthemum', 'crackling', 'timerain', 'brocade'];
      for (let i = 0; i < p1AerialCount; i++) {
        const frac = i / Math.max(1, p1AerialCount - 1);
        // Accelerate spacing smoothly (quadratic easing)
        const eased = Math.pow(frac, 0.78);
        const targetTime = lerp(startTime, p1End, eased);
        const slots = [0.22, 0.78, 0.36, 0.64, 0.5, 0.16, 0.84];
        const type = p1Types[i % p1Types.length];
        const y = clampY(0.24 + (i % 3) * 0.05);
        drafts.push({
          type,
          colorPalette: colors[i % colors.length],
          startTime: computeStartForTime(targetTime, syncBurst, type, y),
          x: clampX(slots[i % slots.length]),
          y,
        });
      }

      if (includeGroundMines) {
        const mineCount = Math.max(4, Math.round(5 * scale));
        for (let i = 0; i < mineCount; i++) {
          const u = mineCount === 1 ? 0.5 : i / (mineCount - 1);
          const y = clampY(0.68);
          drafts.push({
            type: 'mine',
            colorPalette: colors[i % colors.length],
            startTime: computeStartForTime(startTime + u * (durationSec * 0.25), syncBurst, 'mine', y),
            x: clampX(lerp(0.12, 0.88, u)),
            y,
          });
        }
      }

      // Subphase 2 (42%..82%): dense golden/themed dome of brocade, kamuro, chrysanthemum, crackling
      const p2Start = startTime + durationSec * 0.42;
      const p2End = startTime + durationSec * 0.82;
      const p2Count = Math.max(6, Math.round(10 * scale));
      const p2Types: FireworkTypeId[] = ['brocade', 'kamuro', 'chrysanthemum', 'crackling'];
      for (let i = 0; i < p2Count; i++) {
        const frac = i / Math.max(1, p2Count - 1);
        const targetTime = lerp(p2Start, p2End, frac);
        const x = clampX(lerp(0.14, 0.86, (i * 0.37 + 0.15) % 1));
        const y = clampY(0.14 + (i % 4) * 0.05);
        const type = p2Types[i % p2Types.length];
        drafts.push({
          type,
          colorPalette: colors[i % colors.length],
          startTime: computeStartForTime(targetTime, syncBurst, type, y),
          x,
          y,
        });
      }

      // Subphase 3 (~84%): grand simultaneous symmetric crowning salvo
      const crownTime = startTime + durationSec * 0.84;
      const crownCount = intensity === 'epic' ? 7 : intensity === 'high' ? 5 : 4;
      const crownTypes: FireworkTypeId[] = ['kamuro', 'brocade', 'chrysanthemum'];
      for (let i = 0; i < crownCount; i++) {
        const u = i / (crownCount - 1);
        const edge = Math.abs(u * 2 - 1);
        const type = i === Math.floor(crownCount / 2) ? 'kamuro' : crownTypes[i % crownTypes.length];
        const y = clampY(0.14 + edge * edge * 0.14);
        drafts.push({
          type,
          colorPalette: colors[i % colors.length],
          startTime: computeStartForTime(crownTime, syncBurst, type, y),
          x: clampX(lerp(0.12, 0.88, u)),
          y,
        });
      }

      if (includeGroundMines) {
        const endMineCount = intensity === 'epic' ? 5 : 3;
        for (let i = 0; i < endMineCount; i++) {
          const u = i / (endMineCount - 1);
          const y = clampY(0.7);
          drafts.push({
            type: 'mine',
            colorPalette: colors[i % colors.length],
            startTime: computeStartForTime(crownTime + 0.35, syncBurst, 'mine', y),
            x: clampX(lerp(0.16, 0.84, u)),
            y,
          });
        }
      }

      return drafts;
    }
  }
}

export function applyChoreographyToStore(
  store: ShowStore,
  layerId: string,
  spec: ChoreographyPatternSpec
): ChoreographyResult {
  const layer = store.getLayerById(layerId);
  if (!layer) {
    throw new ChoreographyValidationError(
      'LAYER_NOT_FOUND',
      `Camada "${layerId}" não encontrada.`
    );
  }

  const drafts = expandChoreographyPattern(spec);

  const existingTrackIds = new Set(store.getTracksInLayer(layerId).map((t) => t.id));
  const createdCueIds: string[] = [];
  let minStart = Infinity;
  let maxEnd = 0;

  for (const draft of drafts) {
    const timing = resolveCueTiming({
      type: draft.type,
      y: draft.y,
      customAscentSec: draft.customAscentSec,
      customAfterglowSec: draft.customAfterglowSec,
    });
    const trackId = store.findTrackInLayerForDrop(
      { layerId },
      draft.startTime,
      timing.totalDurationSec
    );
    const added = store.addCue({
      trackId,
      type: draft.type,
      colorPalette: draft.colorPalette,
      startTime: draft.startTime,
      x: draft.x,
      y: draft.y,
      customAscentSec: draft.customAscentSec,
      customAfterglowSec: draft.customAfterglowSec,
    });
    if (!added) {
      throw new ChoreographyValidationError(
        'INVALID_INPUT',
        'Não foi possível inserir um fogo da coreografia (entrada inválida).'
      );
    }
    createdCueIds.push(added.id);
    if (added.startTime < minStart) minStart = added.startTime;
    const end = round3(added.startTime + timing.totalDurationSec);
    if (end > maxEnd) maxEnd = end;
  }

  const afterTracks = store.getTracksInLayer(layerId);
  const createdTrackIds = afterTracks
    .filter((t) => !existingTrackIds.has(t.id))
    .map((t) => t.id);

  return {
    layerId: layer.id,
    layerName: layer.name,
    createdCueIds,
    createdTrackIds,
    timeSpanSec: {
      start: Number.isFinite(minStart) ? round2(minStart) : 0,
      end: round2(maxEnd),
    },
    cueCount: createdCueIds.length,
  };
}
