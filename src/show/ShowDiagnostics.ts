import { FireworkTypeId } from '../types';
import { resolveAscentPresentation } from './AscentCascade';
import {
  ResolvedLayerBurstDepth,
  ResolvedProjectBurstDepth,
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
} from './BurstDepth';
import { ResolvedCameraView, resolveCameraView } from './CameraState';
import { resolveCueTiming } from './FireworkTiming';
import {
  ResolvedLayerLaunchDepth,
  ResolvedProjectLaunchDepth,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
} from './LaunchDepth';
import { TrajectoryParamMode, resolveCueTrajectory } from './RocketTrajectory';
import { SHOW_LIMITS, ShowCue, ShowProject, ShowSettings } from './ShowTypes';

export type DiagnosticSeverity = 'info' | 'warning';

export type DiagnosticCategory =
  | 'empty_show'
  | 'long_gap'
  | 'spatial_overcrowding'
  | 'launch_overload'
  | 'spatial_imbalance'
  | 'hidden_layer_cues'
  | 'trailing_silence';

export interface DiagnosticIssue {
  severity: DiagnosticSeverity;
  category: DiagnosticCategory;
  message: string;
  suggestion: string;
  timeRangeSec?: { start: number; end: number };
  region?: { x: number; y: number };
  affectedLayerId?: string;
  affectedCueIds?: string[];
}

export interface ShowDiagnosticsMetrics {
  totalCues: number;
  visibleCues: number;
  hiddenCues: number;
  layerCount: number;
  trackCount: number;
  configuredDurationSec: number;
  effectiveEndSec: number;
  longestGapSec: number;
  peakSimultaneousActiveCues: number;
  peakBurstsIn1sWindow: number;
  skyDistribution: {
    leftPct: number;
    centerPct: number;
    rightPct: number;
  };
}

export interface ShowDiagnosticsReport {
  ok: boolean;
  summary: string;
  metrics: ShowDiagnosticsMetrics;
  issues: DiagnosticIssue[];
}

export interface DiagnoseOptions {
  maxGapSec?: number;
  maxClusterBursts?: number;
  maxConcurrentLaunches?: number;
  imbalanceThresholdPct?: number;
  maxTrailingSilenceSec?: number;
}

export interface InspectShowOptions {
  sourceFilePath?: string | null;
  isDirty?: boolean;
  bucketSec?: number;
  includeCues?: boolean;
  layerId?: string;
  fromSec?: number;
  toSec?: number;
  limit?: number;
  /**
   * Feature 024 — teto de `limit` aceito pelo chamador (padrão 500; o modo
   * `"compact"` do MCP sobe para 2500). Clampado a [1, maxLimit].
   */
  maxLimit?: number;
  /**
   * Feature 016 — audio blob registry (from `store.getAudioBlobs()`), used to
   * expose `hasContent` per stash item and include `audioCues[]` summaries.
   */
  audioBlobs?: ReadonlyMap<string, Uint8Array>;
}

export interface InspectedTrackSummary {
  id: string;
  name: string;
  cueCount: number;
}

export interface InspectedLayerSummary {
  id: string;
  name: string;
  kind: 'fireworks' | 'audio';
  visible: boolean;
  collapsed: boolean;
  launchDepth: ResolvedLayerLaunchDepth;
  /** Feature 015 — resolved burst (detonation) depth for this layer. */
  burstDepth: ResolvedLayerBurstDepth;
  /** Feature 023 — raw + cascade-effective ascent decisions (fireworks layers only). */
  ascent?: AscentInspectionBlock;
  trackCount: number;
  cueCount: number;
  tracks: InspectedTrackSummary[];
}

/** Feature 023 — raw local decisions (undefined = herdar) + cascade-effective states. */
export interface AscentInspectionBlock {
  hideVisuals?: boolean;
  muteAudio?: boolean;
  hideVisualsEffective: boolean;
  muteAudioEffective: boolean;
}

export interface TimelineBucketSummary {
  fromSec: number;
  toSec: number;
  startsCount: number;
  burstsCount: number;
  activeCount: number;
  types: FireworkTypeId[];
  xMin: number | null;
  xMax: number | null;
}

export interface InspectedCueDetail {
  id: string;
  layerId: string;
  trackId: string;
  type: FireworkTypeId;
  colorPalette: ShowCue['colorPalette'];
  customColorHex?: string;
  seed: number;
  startTime: number;
  ascentSec: number;
  burstTime: number;
  afterglowSec: number;
  endTime: number;
  totalDurationSec: number;
  x: number;
  y: number;
  customAscentSec?: number;
  customAfterglowSec?: number;
  launchX: number;
  launchAngleDeg: number;
  swayIntensity: number;
  launchXMode: TrajectoryParamMode;
  launchAngleMode: TrajectoryParamMode;
  swayMode: TrajectoryParamMode;
  /** Feature 015 — effective manual explosion scale (100 when absent). */
  explosionScalePct: number;
  /** Feature 023 — raw + cascade-effective ascent decisions for this cue. */
  ascent: AscentInspectionBlock;
}

export interface ShowInspectionSummary {
  title: string;
  durationSec: number;
  effectiveEndSec: number;
  settings: ShowSettings;
  cameraView: ResolvedCameraView;
  launchDepth: ResolvedProjectLaunchDepth;
  /** Feature 015 — resolved project burst (detonation) depth. */
  burstDepth: ResolvedProjectBurstDepth;
  sourceFilePath?: string | null;
  isDirty: boolean;
  totalCues: number;
  audioAssetCount: number;
  audioCueCount: number;
  audioAssets?: Array<{
    id: string;
    name: string;
    format: string;
    durationSec: number;
    /** Feature 016 — false when the stash item has no bytes (pending). */
    hasContent: boolean;
  }>;
  /** Feature 016 — audio timeline blocks (ids/trims the agent needs for manage_audio). */
  audioCues?: Array<{
    id: string;
    trackId: string;
    assetId: string;
    startTime: number;
    trimStartSec: number;
    trimEndSec: number;
    durationSec: number;
  }>;
  layers: InspectedLayerSummary[];
  timelineBuckets: TimelineBucketSummary[];
  cues?: InspectedCueDetail[];
}

interface ResolvedCueEntry {
  cue: ShowCue;
  layerId: string;
  layerVisible: boolean;
  startTime: number;
  ascentSec: number;
  burstTime: number;
  afterglowSec: number;
  endTime: number;
  totalDurationSec: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function resolveProjectCues(project: ShowProject): ResolvedCueEntry[] {
  const layerById = new Map(project.layers.map((l) => [l.id, l]));
  const trackById = new Map(project.tracks.map((t) => [t.id, t]));

  const entries: ResolvedCueEntry[] = [];
  for (const cue of project.cues) {
    const track = trackById.get(cue.trackId);
    const layer = track ? layerById.get(track.layerId) : undefined;
    const timing = resolveCueTiming(cue);
    entries.push({
      cue,
      layerId: layer?.id ?? project.layers[0]?.id ?? 'layer-1',
      layerVisible: layer ? layer.visible : true,
      startTime: cue.startTime,
      ascentSec: timing.ascentSec,
      burstTime: round3(cue.startTime + timing.ascentSec),
      afterglowSec: timing.afterglowSec,
      endTime: round3(cue.startTime + timing.totalDurationSec),
      totalDurationSec: timing.totalDurationSec,
    });
  }
  entries.sort((a, b) => a.startTime - b.startTime || a.cue.id.localeCompare(b.cue.id));
  return entries;
}

export function inspectShow(
  project: ShowProject,
  options: InspectShowOptions = {}
): ShowInspectionSummary {
  const entries = resolveProjectCues(project);
  const trackCueCounts = new Map<string, number>();
  for (const e of entries) {
    trackCueCounts.set(e.cue.trackId, (trackCueCounts.get(e.cue.trackId) ?? 0) + 1);
  }

  const layers: InspectedLayerSummary[] = project.layers.map((layer) => {
    const layerTracks = project.tracks
      .filter((t) => t.layerId === layer.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        cueCount: trackCueCounts.get(t.id) ?? 0,
      }));
    const cueCount = layerTracks.reduce((sum, t) => sum + t.cueCount, 0);
    // Feature 023 — ascent decisions ride along for fireworks layers only
    // (audio layers never carry them; parity with the burst-depth policy).
    const ascentBlock: AscentInspectionBlock | undefined =
      layer.kind === 'audio'
        ? undefined
        : (() => {
            const resolved = resolveAscentPresentation(
              undefined,
              layer,
              project.settings
            );
            return {
              ...(layer.hideAscentVisuals !== undefined
                ? { hideVisuals: layer.hideAscentVisuals }
                : {}),
              ...(layer.muteLaunchAudio !== undefined
                ? { muteAudio: layer.muteLaunchAudio }
                : {}),
              hideVisualsEffective: resolved.hideVisuals,
              muteAudioEffective: resolved.muteAudio,
            };
          })();
    return {
      id: layer.id,
      name: layer.name,
      kind: layer.kind === 'audio' ? 'audio' : 'fireworks',
      visible: layer.visible,
      collapsed: layer.collapsed,
      launchDepth: resolveLayerLaunchDepth(project, layer),
      burstDepth: resolveLayerBurstDepth(project, layer),
      ...(ascentBlock ? { ascent: ascentBlock } : {}),
      trackCount: layerTracks.length,
      cueCount,
      tracks: layerTracks,
    };
  });

  const visibleEntries = entries.filter((e) => e.layerVisible);
  const endSource = visibleEntries.length > 0 ? visibleEntries : entries;
  const effectiveEndSec =
    endSource.length > 0
      ? round2(Math.max(...endSource.map((e) => e.endTime)))
      : 0;

  const autoBucketSec = project.durationSec <= 60 ? 2 : 5;
  const rawBucket = options.bucketSec ?? autoBucketSec;
  const bucketSec = Math.max(0.5, Math.min(60, Number.isFinite(rawBucket) ? rawBucket : autoBucketSec));
  const spanEnd = Math.max(project.durationSec, effectiveEndSec);
  const totalBuckets = Math.max(1, Math.ceil(spanEnd / bucketSec));
  const sparseMode = totalBuckets > 30;

  const timelineBuckets: TimelineBucketSummary[] = [];
  for (let b = 0; b < totalBuckets; b++) {
    const fromSec = round2(b * bucketSec);
    const toSec = round2(Math.min(spanEnd, (b + 1) * bucketSec));

    let startsCount = 0;
    let burstsCount = 0;
    let activeCount = 0;
    const typeSet = new Set<FireworkTypeId>();
    let xMin = Infinity;
    let xMax = -Infinity;

    for (const e of entries) {
      const startsIn = e.startTime >= fromSec && e.startTime < toSec + (b === totalBuckets - 1 ? 1e-6 : 0);
      const burstsIn = e.burstTime >= fromSec && e.burstTime < toSec + (b === totalBuckets - 1 ? 1e-6 : 0);
      const overlaps = e.startTime < toSec && e.endTime > fromSec;

      if (startsIn) startsCount++;
      if (burstsIn) burstsCount++;
      if (overlaps || startsIn || burstsIn) {
        activeCount++;
        typeSet.add(e.cue.type);
        if (e.cue.x < xMin) xMin = e.cue.x;
        if (e.cue.x > xMax) xMax = e.cue.x;
      }
    }

    if (sparseMode && activeCount === 0 && startsCount === 0 && burstsCount === 0) {
      continue;
    }

    timelineBuckets.push({
      fromSec,
      toSec,
      startsCount,
      burstsCount,
      activeCount,
      types: Array.from(typeSet),
      xMin: Number.isFinite(xMin) ? round2(xMin) : null,
      xMax: Number.isFinite(xMax) ? round2(xMax) : null,
    });
  }

  const summary: ShowInspectionSummary = {
    title: project.title,
    durationSec: project.durationSec,
    effectiveEndSec,
    settings: {
      ...project.settings,
      ...(project.settings.camera
        ? { camera: { ...project.settings.camera } }
        : {}),
      // Feature 019 (T013/R5) — inspect reports EFFECTIVE states (undefined ⇒ false).
      hideAscentVisuals: project.settings.hideAscentVisuals === true,
      muteLaunchAudio: project.settings.muteLaunchAudio === true,
      muteBurstAudio: project.settings.muteBurstAudio === true,
      // Feature 021 / T012 — volumePct is ALWAYS reported (undefined ⇒ 100).
      volumePct:
        project.settings.volumePct ?? SHOW_LIMITS.DEFAULT_VOLUME_PCT,
      showOffsetSec:
        project.settings.showOffsetSec ?? SHOW_LIMITS.DEFAULT_SHOW_OFFSET_SEC,
    },
    cameraView: resolveCameraView(
      project.settings.camera,
      project.settings.scenario
    ),
    launchDepth: resolveProjectLaunchDepth(project.settings),
    burstDepth: resolveProjectBurstDepth(project.settings),
    ...(options.sourceFilePath !== undefined
      ? { sourceFilePath: options.sourceFilePath }
      : {}),
    isDirty: Boolean(options.isDirty),
    totalCues: entries.length,
    audioAssetCount: (project.audioAssets ?? []).length,
    audioCueCount: (project.audioCues ?? []).length,
    ...((project.audioAssets ?? []).length > 0
      ? {
          audioAssets: (project.audioAssets ?? []).map((a) => ({
            id: a.id,
            name: a.name,
            format: a.format,
            durationSec: round2(a.durationSec),
            // Feature 016 — pending items have no registered bytes.
            hasContent: (options.audioBlobs?.get(a.blobId)?.byteLength ?? 0) > 0,
          })),
        }
      : {}),
    ...((project.audioCues ?? []).length > 0
      ? {
          audioCues: (project.audioCues ?? []).map((c) => ({
            id: c.id,
            trackId: c.trackId,
            assetId: c.assetId,
            startTime: round3(c.startTime),
            trimStartSec: round3(c.trimStartSec),
            trimEndSec: round3(c.trimEndSec),
            durationSec: round3(c.trimEndSec - c.trimStartSec),
          })),
        }
      : {}),
    layers,
    timelineBuckets,
  };

  if (options.includeCues) {
    const limit = Math.max(1, Math.min(options.maxLimit ?? 500, Math.round(options.limit ?? 100)));
    // Feature 023 — layer lookup for per-cue cascade resolution.
    const layerByIdCues = new Map(project.layers.map((l) => [l.id, l]));
    const filtered = entries.filter((e) => {
      if (options.layerId && e.layerId !== options.layerId) return false;
      if (options.fromSec !== undefined && e.startTime < options.fromSec - 1e-6) {
        return false;
      }
      if (options.toSec !== undefined && e.startTime > options.toSec + 1e-6) {
        return false;
      }
      return true;
    });

    summary.cues = filtered.slice(0, limit).map((e) => {
      const traj = resolveCueTrajectory(e.cue);
      return {
        id: e.cue.id,
        layerId: e.layerId,
        trackId: e.cue.trackId,
        type: e.cue.type,
        colorPalette: e.cue.colorPalette,
        ...(e.cue.customColorHex !== undefined
          ? { customColorHex: e.cue.customColorHex }
          : {}),
        seed: e.cue.seed,
        startTime: e.startTime,
        ascentSec: e.ascentSec,
        burstTime: e.burstTime,
        afterglowSec: e.afterglowSec,
        endTime: e.endTime,
        totalDurationSec: e.totalDurationSec,
        x: e.cue.x,
        y: e.cue.y,
        ...(e.cue.customAscentSec !== undefined
          ? { customAscentSec: e.cue.customAscentSec }
          : {}),
        ...(e.cue.customAfterglowSec !== undefined
          ? { customAfterglowSec: e.cue.customAfterglowSec }
          : {}),
        launchX: traj.launchX,
        launchAngleDeg: traj.launchAngleDeg,
        swayIntensity: traj.swayIntensity,
        launchXMode: traj.launchXMode,
        launchAngleMode: traj.launchAngleMode,
        swayMode: traj.swayMode,
        explosionScalePct:
          e.cue.explosionScalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT,
        // Feature 023 — cue-level ascent block (raw + cascade-effective).
        ascent: (() => {
          const resolved = resolveAscentPresentation(
            e.cue,
            layerByIdCues.get(e.layerId),
            project.settings
          );
          return {
            ...(e.cue.hideAscentVisuals !== undefined
              ? { hideVisuals: e.cue.hideAscentVisuals }
              : {}),
            ...(e.cue.muteLaunchAudio !== undefined
              ? { muteAudio: e.cue.muteLaunchAudio }
              : {}),
            hideVisualsEffective: resolved.hideVisuals,
            muteAudioEffective: resolved.muteAudio,
          };
        })(),
      };
    });
  }

  return summary;
}

export function diagnoseShow(
  project: ShowProject,
  options: DiagnoseOptions = {}
): ShowDiagnosticsReport {
  const maxGapSec = options.maxGapSec ?? 4.5;
  const maxClusterBursts = options.maxClusterBursts ?? 4;
  const maxConcurrentLaunches = options.maxConcurrentLaunches ?? 16;
  const imbalanceThresholdPct = options.imbalanceThresholdPct ?? 75;
  const maxTrailingSilenceSec = options.maxTrailingSilenceSec ?? 8.0;

  const entries = resolveProjectCues(project);
  const visible = entries.filter((e) => e.layerVisible);
  const hidden = entries.filter((e) => !e.layerVisible);
  const issues: DiagnosticIssue[] = [];

  // 1. Hidden layers containing cues
  for (const layer of project.layers) {
    if (layer.visible) continue;
    const layerHiddenCues = hidden.filter((e) => e.layerId === layer.id);
    if (layerHiddenCues.length > 0) {
      issues.push({
        severity: 'warning',
        category: 'hidden_layer_cues',
        message: `A camada oculta "${layer.name}" contém ${layerHiddenCues.length} fogo(s) que não serão disparados na apresentação.`,
        suggestion: `Ative a visibilidade da camada "${layer.name}" (manage_layer set_visibility visible: true) se desejar incluí-los no show, ou remova-os se forem rascunho.`,
        affectedLayerId: layer.id,
        affectedCueIds: layerHiddenCues.map((e) => e.cue.id),
      });
    }
  }

  // 2. Empty show (no cues or no visible cues)
  if (entries.length === 0) {
    issues.push({
      severity: 'warning',
      category: 'empty_show',
      message: 'O show não possui nenhum fogo cadastrado na timeline.',
      suggestion:
        'Adicione fogos com compose_choreography ou add_cues para montar o espetáculo.',
    });
  } else if (visible.length === 0) {
    issues.push({
      severity: 'warning',
      category: 'empty_show',
      message: `O show possui ${entries.length} fogo(s), mas todos estão em camadas ocultas (nenhum dispara).`,
      suggestion:
        'Torne pelo menos uma camada com fogos visível usando manage_layer (action: set_visibility, visible: true).',
    });
  }

  // Metrics computed over visible cues
  let effectiveEndSec = 0;
  let longestGapSec = 0;
  let peakSimultaneousActiveCues = 0;
  let peakBurstsIn1sWindow = 0;
  let leftCount = 0;
  let centerCount = 0;
  let rightCount = 0;

  if (visible.length > 0) {
    effectiveEndSec = round2(Math.max(...visible.map((e) => e.endTime)));

    // Peak simultaneous active cues (sweep line)
    const events: Array<{ t: number; delta: number }> = [];
    for (const e of visible) {
      events.push({ t: e.startTime, delta: 1 });
      events.push({ t: e.endTime, delta: -1 });
    }
    events.sort((a, b) => a.t - b.t || a.delta - b.delta);
    let currentActive = 0;
    for (const ev of events) {
      currentActive += ev.delta;
      if (currentActive > peakSimultaneousActiveCues) {
        peakSimultaneousActiveCues = currentActive;
      }
    }

    // Peak bursts in any 1.0s sliding window
    const byBurst = [...visible].sort((a, b) => a.burstTime - b.burstTime);
    let r = 0;
    for (let l = 0; l < byBurst.length; l++) {
      while (r < byBurst.length && byBurst[r].burstTime - byBurst[l].burstTime <= 1.0) {
        r++;
      }
      if (r - l > peakBurstsIn1sWindow) {
        peakBurstsIn1sWindow = r - l;
      }
    }

    // 3. Long gaps (merged active intervals)
    const intervals = visible
      .map((e) => ({ start: e.startTime, end: e.endTime }))
      .sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number }> = [intervals[0]];
    for (let i = 1; i < intervals.length; i++) {
      const prev = merged[merged.length - 1];
      const cur = intervals[i];
      if (cur.start <= prev.end) {
        if (cur.end > prev.end) prev.end = cur.end;
      } else {
        merged.push({ ...cur });
      }
    }

    if (merged[0].start > maxGapSec) {
      const gap = round2(merged[0].start);
      if (gap > longestGapSec) longestGapSec = gap;
      issues.push({
        severity: 'warning',
        category: 'long_gap',
        message: `Abertura vazia de ${gap}s antes do primeiro fogo ativo (0.0s → ${round2(merged[0].start)}s).`,
        suggestion:
          'Antecipe o início da abertura ou adicione fogos iniciais (ex.: minas ou onda suave) nos primeiros segundos.',
        timeRangeSec: { start: 0, end: round2(merged[0].start) },
      });
    }

    for (let i = 1; i < merged.length; i++) {
      const gapStart = round2(merged[i - 1].end);
      const gapEnd = round2(merged[i].start);
      const gap = round2(gapEnd - gapStart);
      if (gap > longestGapSec) longestGapSec = gap;
      if (gap > maxGapSec) {
        issues.push({
          severity: 'warning',
          category: 'long_gap',
          message: `Lacuna prolongada de céu escuro de ${gap}s entre ${gapStart}s e ${gapEnd}s (limite sugerido: ${maxGapSec}s).`,
          suggestion:
            'Preencha a transição com fogos suaves (ex.: willow, falling-leaves, strobe) ou aproxime o ato seguinte.',
          timeRangeSec: { start: gapStart, end: gapEnd },
        });
      }
    }

    // 4. Spatial overcrowding (bursts within 0.8s and normalized radius < 0.10)
    const reportedClusterIds = new Set<string>();
    for (let i = 0; i < byBurst.length; i++) {
      const anchor = byBurst[i];
      if (reportedClusterIds.has(anchor.cue.id)) continue;

      const neighbors: ResolvedCueEntry[] = [anchor];
      for (let j = i + 1; j < byBurst.length; j++) {
        const other = byBurst[j];
        if (other.burstTime - anchor.burstTime > 0.8) break;
        const dist = Math.hypot(
          other.cue.x - anchor.cue.x,
          other.cue.y - anchor.cue.y
        );
        if (dist < 0.1) {
          neighbors.push(other);
        }
      }

      if (neighbors.length >= maxClusterBursts) {
        for (const n of neighbors) reportedClusterIds.add(n.cue.id);
        const avgX = round2(
          neighbors.reduce((s, n) => s + n.cue.x, 0) / neighbors.length
        );
        const avgY = round2(
          neighbors.reduce((s, n) => s + n.cue.y, 0) / neighbors.length
        );
        const tStart = round2(neighbors[0].burstTime);
        const tEnd = round2(neighbors[neighbors.length - 1].burstTime);
        issues.push({
          severity: 'warning',
          category: 'spatial_overcrowding',
          message: `Acúmulo espacial detectado: ${neighbors.length} explosões simultâneas próximas em (${avgX}, ${avgY}) entre ${tStart}s e ${tEnd}s.`,
          suggestion:
            'Espalhe as coordenadas X e Y desses fogos pelo céu para melhorar a legibilidade visual e evitar saturação localizada.',
          timeRangeSec: { start: tStart, end: tEnd },
          region: { x: avgX, y: avgY },
          affectedCueIds: neighbors.map((n) => n.cue.id),
        });
      }
    }

    // 5. Launch overload (>= maxConcurrentLaunches starts within 0.5s)
    let overloadWindowEnd = -1;
    let rightIdx = 0;
    for (let i = 0; i < visible.length; i++) {
      while (
        rightIdx < visible.length &&
        visible[rightIdx].startTime - visible[i].startTime <= 0.5
      ) {
        rightIdx++;
      }
      const count = rightIdx - i;
      if (count >= maxConcurrentLaunches && visible[i].startTime > overloadWindowEnd) {
        const slice = visible.slice(i, rightIdx);
        const tStart = round2(slice[0].startTime);
        const tEnd = round2(slice[slice.length - 1].startTime);
        overloadWindowEnd = tEnd + 0.5;
        issues.push({
          severity: 'warning',
          category: 'launch_overload',
          message: `Sobrecarga de disparos simultâneos: ${count} fogos disparando em janela de 0.5s (${tStart}s–${tEnd}s).`,
          suggestion:
            'Escalone parte dos disparos em pequenas diferenças de 0.15s–0.4s para manter clareza visual e fluidez.',
          timeRangeSec: { start: tStart, end: tEnd },
          affectedCueIds: slice.map((s) => s.cue.id),
        });
      }
    }

    // 6. Spatial horizontal balance
    let leftHalf = 0;
    let rightHalf = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const e of visible) {
      if (e.cue.x < 0.36) leftCount++;
      else if (e.cue.x > 0.64) rightCount++;
      else centerCount++;

      if (e.cue.x < 0.45) leftHalf++;
      if (e.cue.x > 0.55) rightHalf++;
      if (e.cue.x < minX) minX = e.cue.x;
      if (e.cue.x > maxX) maxX = e.cue.x;
    }

    if (visible.length >= 6) {
      const leftHalfPct = round2((leftHalf / visible.length) * 100);
      const rightHalfPct = round2((rightHalf / visible.length) * 100);
      const spanX = round2(maxX - minX);

      if (leftHalfPct >= imbalanceThresholdPct) {
        issues.push({
          severity: 'warning',
          category: 'spatial_imbalance',
          message: `Desequilíbrio horizontal: ${leftHalfPct}% dos fogos estão concentrados no lado esquerdo do céu (x < 0.45).`,
          suggestion:
            'Distribua parte dos fogos para o centro e lado direito (x entre 0.50 e 0.88) ou use pares simétricos.',
        });
      } else if (rightHalfPct >= imbalanceThresholdPct) {
        issues.push({
          severity: 'warning',
          category: 'spatial_imbalance',
          message: `Desequilíbrio horizontal: ${rightHalfPct}% dos fogos estão concentrados no lado direito do céu (x > 0.55).`,
          suggestion:
            'Distribua parte dos fogos para o centro e lado esquerdo (x entre 0.12 e 0.50) ou use pares simétricos.',
        });
      } else if (spanX < 0.15) {
        issues.push({
          severity: 'warning',
          category: 'spatial_imbalance',
          message: `Ocupação horizontal muito estreita: todos os ${visible.length} fogos estão contidos em uma faixa de largura ${spanX} (${round2(minX)}–${round2(maxX)}).`,
          suggestion:
            'Amplie a abertura horizontal no céu usando leques, ondas ou pares simétricos entre x=0.14 e x=0.86.',
        });
      }
    }

    // 7. Trailing silence
    const trailingSilence = round2(project.durationSec - effectiveEndSec);
    if (trailingSilence > maxTrailingSilenceSec) {
      issues.push({
        severity: 'warning',
        category: 'trailing_silence',
        message: `Tempo vazio excessivo ao final do show: ${trailingSilence}s de céu escuro após o término do último fogo (${effectiveEndSec}s até ${project.durationSec}s).`,
        suggestion: `Ajuste a duração do show (update_show_settings durationSec: ${Math.max(5, Math.ceil(effectiveEndSec + 2))}) ou adicione um encerramento nesse trecho.`,
        timeRangeSec: { start: effectiveEndSec, end: project.durationSec },
      });
    }
  }

  const denom = Math.max(1, visible.length);
  const skyDistribution = {
    leftPct: visible.length > 0 ? round2((leftCount / denom) * 100) : 0,
    centerPct: visible.length > 0 ? round2((centerCount / denom) * 100) : 0,
    rightPct: visible.length > 0 ? round2((rightCount / denom) * 100) : 0,
  };

  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const ok = warningCount === 0;
  const summary = ok
    ? `Diagnóstico concluído sem alertas: ${visible.length} fogo(s) visível(is) em ${project.layers.length} camada(s), término efetivo em ${effectiveEndSec}s.`
    : `Diagnóstico encontrou ${warningCount} alerta(s) não bloqueante(s) em ${visible.length} fogo(s) visível(is). Você pode ajustá-los ou salvar o show mesmo assim.`;

  return {
    ok,
    summary,
    metrics: {
      totalCues: entries.length,
      visibleCues: visible.length,
      hiddenCues: hidden.length,
      layerCount: project.layers.length,
      trackCount: project.tracks.length,
      configuredDurationSec: project.durationSec,
      effectiveEndSec,
      longestGapSec,
      peakSimultaneousActiveCues,
      peakBurstsIn1sWindow,
      skyDistribution,
    },
    issues,
  };
}
