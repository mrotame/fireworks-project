import { ACOUSTIC_MAX_DELAY, FireworkAudio } from './audio/FireworkAudio';
import { MusicPlayer } from './audio/MusicPlayer';
import { PlayShowBar } from './ui/PlayShowBar';
import { FIXED_SIM_DT, FireworkEngine } from './engine/FireworkEngine';
import {
  computeBurstHeatmap,
  heatmapAreaPctToRadius,
  HEATMAP_DEFAULT_AREA_PCT,
  HEATMAP_DEFAULT_SENSITIVITY_PCT,
  HEATMAP_GRID_H,
  HEATMAP_GRID_W,
} from './show/BurstHeatmap';
import type { HeatmapScope } from './show/BurstHeatmap';
import { SceneRenderer } from './engine/SceneRenderer';
import { FULL_SPECTRUM_COLORS } from './engine/presets';
import {
  DEFAULT_CUSTOM_COLOR_HEX,
  RandomColorDeck,
  generateRandomSeed,
} from './show/SeededRandom';
import { DoubleEscGuard } from './show/DoubleEscGuard';
import { estimateTotalDuration, resolveCueTiming } from './show/FireworkTiming';
import {
  resolveCueLaunchDepth,
  resolveLayerLaunchDepth,
  resolveProjectLaunchDepth,
} from './show/LaunchDepth';
import {
  resolveCueBurstDepth,
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
} from './show/BurstDepth';
import { getScenarioDefinition } from './show/ScenarioCatalog';
import { resolveAscentPresentation } from './show/AscentCascade';
import {
  FwFileError,
  decodeFwFileWithBlobs,
  encodeFwFile,
} from './show/FwFormat';
import {
  ShowPlayback,
  computeTotalShowDurationSec,
  getVisibleShowCues,
} from './show/ShowPlayback';
import { UndoHistory, buildUndoRestorePatch } from './show/UndoHistory';
import {
  parseClipboardText,
  serializeCuesToClipboard,
  serializeLayerToClipboard,
} from './show/ShowClipboard';
import { ShowStore, createDefaultShowProject, snapTime } from './show/ShowStore';
import {
  CACHE_SCHEMA_VERSION,
  createSessionAutosaveState,
  isValidCacheRecord,
  markQuotaWarned,
  markWritten,
  observeRevision,
  realignAfterProjectReplace,
  shouldOfferRestore,
} from './show/SessionAutosavePolicy';
import {
  clearSessionCache,
  readSessionCache,
  writeSessionCache,
} from './ui/SessionCacheStore';
import {
  SaveFormat,
  SAVE_FORMAT_EXTENSIONS,
  buildSaveFilename,
  formatFromFileName,
} from './show/SaveFormat';
import {
  detectAudioFile,
  generateCopyName,
} from './show/AudioStash';
import { SHOW_LIMITS, LayerKind, ShowCue, ShowProject } from './show/ShowTypes';
import { AppMode, ColorPaletteId, FireworkTypeId } from './types';
import { AudioStashPanel } from './ui/AudioStashPanel';
import { CameraController3D } from './ui/CameraController3D';
import { FileDropOverlay } from './ui/FileDropOverlay';
import { AudioCueContextMenu, CueContextMenu } from './ui/CueContextMenu';
import { LayerTabsBar } from './ui/LayerTabsBar';
import { DepthDragTarget, LaunchDepthOverlay } from './ui/LaunchDepthOverlay';
import { HeatmapOverlay } from './ui/HeatmapOverlay';
import {
  McpBridgeClient,
  PreviewCommandAction,
  PreviewCommandOutcome,
  extractAndStripMcpParamsFromUrl,
} from './ui/McpBridgeClient';
import { SettingsModal } from './ui/SettingsModal';
import { SandboxAscentPanel } from './ui/SandboxAscentPanel';
import { Sidebar } from './ui/Sidebar';
import { SandboxVisualPanel } from './ui/SandboxVisualPanel';
import { SkyStageOverlay } from './ui/SkyStageOverlay';
import { TimelineView } from './ui/TimelineView';
import { ToastOverlay } from './ui/ToastOverlay';
import { TopBar } from './ui/TopBar';

const TIMELINE_HEIGHT_STORAGE_KEY = 'pyrolab.timelineHeightPx';

const params = new URLSearchParams(window.location.search);
const forceCpu = params.get('cpu') === '1';
const showDebug = params.get('debug') === '1';
const initialMcpParams = extractAndStripMcpParamsFromUrl(
  window.location.href,
  (cleanUrl) => {
    try {
      window.history.replaceState(null, '', cleanUrl);
    } catch {
      // Ignore history restrictions
    }
  }
);

const appEl = document.getElementById('app')!;
const canvas = document.getElementById('fireworks-canvas') as HTMLCanvasElement;
const launchHint = document.getElementById('launch-hint');
const sandboxCameraBtn = document.getElementById(
  'sandbox-camera-btn'
) as HTMLButtonElement | null;
const sandboxCameraResetBtn = document.getElementById(
  'sandbox-camera-reset-btn'
) as HTMLButtonElement | null;
const sandboxVisualBtn = document.getElementById(
  'sandbox-visual-btn'
) as HTMLButtonElement | null;
const sandboxVisualPopover = document.getElementById(
  'sandbox-visual-popover'
);

const audio = new FireworkAudio();
// Feature 014 / T010 — music playback engine scaffold (decode-on-import,
// mute mirroring, buffer cache). Playback scheduling arrives with US3.
const musicPlayer = new MusicPlayer();
const sceneRenderer = new SceneRenderer(canvas, { forceCpu });
const engine = new FireworkEngine(sceneRenderer, audio, { forceCpu });
const store = new ShowStore();
// Global undo history (feature 012 / T002). Captures are pre-mutation
// structural snapshots; view state stays out of the history (FR-009).
const undoHistory = new UndoHistory();
const toast = new ToastOverlay();
const escGuard = new DoubleEscGuard();

// Feature 021 / T006: the Play Show transport bar (lazy singleton, mounted on
// first entry to play-show and disposed on exit — zero builder-side footprint).
let playShowBar: PlayShowBar | null = null;

function ensurePlayShowBar(): void {
  if (playShowBar) return;
  playShowBar = new PlayShowBar({
    togglePause: () => handlePlayShowTogglePause(),
    seekBy: (deltaSec: number) => handlePlayShowSeekBy(deltaSec),
    scrubStart: () => handlePlayShowScrubStart(),
    scrubMove: (timeSec: number) => handlePlayShowScrubMove(timeSec),
    scrubEnd: () => handlePlayShowScrubEnd(),
    toggleMute: () => handlePlayShowToggleMute(),
    setVolumePct: (pct: number, commit: boolean) => applyPlayShowVolume(pct, commit),
    ...(import.meta.env.DEV
      ? {
          setSyncOffsetMs: (offsetMs: number, commit: boolean) =>
            handlePlayShowSyncOffset(offsetMs, commit),
        }
      : {}),
  });
  playShowBar.mount(document.body);
}

function disposePlayShowBar(): void {
  if (!playShowBar) return;
  playShowBar.dispose();
  playShowBar = null;
}

// Edge-zone reveal (Q6): hovering the bottom edge shows the bar; leaving the
// zone (or idle 3s) hides it again. Keyboard focus inside the bar keeps it shown.
window.addEventListener('pointermove', (e) => {
  if (appMode !== 'play-show' || !playShowBar) return;
  playShowBar.handlePointerMove(e.clientY, window.innerHeight);
});
document.addEventListener('focusin', (e) => {
  if (!playShowBar) return;
  const target = e.target as Node | null;
  if (target && playShowBar.containsNode(target)) playShowBar.handleFocusIn();
});

// ---------------------------------------------------------------------------
// Feature 012 / T013 — Global undo capture wiring (FR-007..FR-009, R2).
// Every planner edit entry point converges on the store mutators wired in
// this file. Continuous streams (drags, sliders, color pickers) invoke their
// callbacks per pointer movement; the flag below ensures only the FIRST
// mutation of a gesture captures the pre-mutation state, and it re-arms on
// pointerup/pointercancel/keyup so each new gesture captures exactly once.
// Pure view state (playhead, zoom, snap, timeline height, active tab) is
// never captured here (FR-009).
let gestureCaptureDone = false;

function resetGestureCapture(): void {
  gestureCaptureDone = false;
}

// Reset em fase de CAPTURA: handlers de componentes chamam stopPropagation()
// nos pointerdown dos handles/clipes/marcadores, o que cegaria um listener em
// fase de bolha — a captura garante que todo gesto novo rearma a flag.
window.addEventListener('pointerdown', resetGestureCapture, true);
window.addEventListener('pointerup', resetGestureCapture, true);
window.addEventListener('pointercancel', resetGestureCapture, true);
window.addEventListener('keyup', resetGestureCapture, true);

/** Captures the pre-mutation state once per UI edit gesture. */
function captureGestureEdit(label: string): boolean {
  if (gestureCaptureDone) return false;
  undoHistory.capture(store.getProject(), label);
  gestureCaptureDone = true;
  return true;
}

/** Discards an orphaned capture when the mutation turned out to be a no-op,
 * re-arming the flag so the next real change of the same gesture captures. */
function discardGestureCapture(captured: boolean): void {
  if (!captured) return;
  undoHistory.undo();
  gestureCaptureDone = false;
}

// Feature 013 — Transient UI-only layer states (outside .fw v7, undo and MCP).
// selectedLayerId: explicit selection for Ctrl+C (invariant: selected => active).
// previewHiddenLayerIds: eye icon toggle — hidden ONLY in editor preview,
// NEVER affects play-show presentation.
let selectedLayerId: string | null = null;
const previewHiddenLayerIds = new Set<string>();

function getPreviewVisibleCues(project: ShowProject): ShowCue[] {
  const visible = getVisibleShowCues(project);
  if (previewHiddenLayerIds.size === 0) return visible;
  const hiddenTrackIds = new Set(
    project.tracks
      .filter((t) => previewHiddenLayerIds.has(t.layerId))
      .map((t) => t.id)
  );
  return visible.filter((c) => !hiddenTrackIds.has(c.trackId));
}

function isCuePreviewHidden(cue: ShowCue): boolean {
  if (previewHiddenLayerIds.size === 0) return false;
  const track = store.getProject().tracks.find((t) => t.id === cue.trackId);
  return track ? previewHiddenLayerIds.has(track.layerId) : false;
}

function setLayerSelection(layerId: string | null): void {
  selectedLayerId = layerId;
  layerTabs.applySelection(selectedLayerId);
}

function clearTransientLayerUiStates(): void {
  selectedLayerId = null;
  previewHiddenLayerIds.clear();
  layerTabs.applySelection(null);
  layerTabs.setPreviewHiddenLayerIds(previewHiddenLayerIds);
  skyOverlay.setPreviewHiddenLayerIds(previewHiddenLayerIds);
}

/** Shared layer-deletion flow (timeline header + red trash + context menu). */
function requestRemoveLayer(layerId: string): void {
  const layer = store.getLayerById(layerId);
  if (!layer) return;
  const cueCount = store.getLayerCueCount(layerId);
  const trackCount = store.getTracksInLayer(layerId).length;
  const description =
    cueCount === 0
      ? `Esta camada está vazia (${trackCount} faixa${trackCount === 1 ? '' : 's'}). Deseja excluí-la?`
      : `Esta camada possui ${trackCount} faixa${trackCount === 1 ? '' : 's'} e ${cueCount} fogo${cueCount === 1 ? '' : 's'} posicionado${cueCount === 1 ? '' : 's'}. Deseja excluir a camada e todos os seus elementos?`;
  void toast
    .confirmAction(
      `Excluir camada "${layer.name}"?`,
      description,
      'Excluir camada',
      'Cancelar'
    )
    .then((ok) => {
      if (!ok) return;
      const captured = captureGestureEdit('excluir camada');
      if (!store.removeLayer(layerId, cueCount > 0)) {
        discardGestureCapture(captured);
      }
    });
}

/** Shared layer-creation flow (FR-001/T009): BOTH "+" triggers converge here —
 * creates the chosen kind, activates/selects it, one undo entry per creation. */
function addLayerOfKind(kind: LayerKind): void {
  const captured = captureGestureEdit(
    kind === 'audio' ? 'adicionar camada de áudio' : 'adicionar camada'
  );
  const created = store.addLayer(undefined, kind === 'audio' ? { kind } : undefined);
  if (!created) {
    discardGestureCapture(captured);
    return;
  }
  store.updateView({ activeLayerId: created.layer.id, selectedCueIds: [] });
  setLayerSelection(created.layer.id);
}

// ---------------------------------------------------------------------------
// Feature 014 / T012 — Audio stash import pipeline (US1). Drop/picked files
// converge here: pure detection (AudioStash) → browser decode/integrity
// (MusicPlayer) → name-conflict prompt (FR-017) → store mutator with ONE undo
// entry each. Rejections show a discrete pt-BR toast explaining the reason
// (FR-006). The stash is shared across audio layers (FR-008/SC-006).
// ---------------------------------------------------------------------------

async function handleImportAudioFiles(files: File[]): Promise<void> {
  for (const file of files) {
    const detection = detectAudioFile({
      fileName: file.name,
      mimeType: file.type,
    });
    if (!detection.ok) {
      toast.showToast(`"${file.name}": ${detection.message}`, 'warning', 4600);
      continue;
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      toast.showToast(`Não foi possível ler "${file.name}".`, 'error', 4200);
      continue;
    }

    const decoded = await musicPlayer.decode(bytes);
    if (!('buffer' in decoded)) {
      toast.showToast(`"${detection.name}": ${decoded.message}`, 'error', 4600);
      continue;
    }

    // Identity by original name (Q9): conflicts prompt Substituir/cópia.
    let importName = detection.name;
    const existingNames = new Set(
      (store.getProject().audioAssets ?? []).map((a) => a.name)
    );
    if (existingNames.has(detection.name)) {
      const choice = await toast.chooseAction(
        `Importar "${detection.name}"?`,
        'Já existe uma música com esse nome no stash. Substituir atualiza o conteúdo dos blocos existentes (trechos clampados à nova duração); Adicionar cópia cria um item independente.',
        ['Substituir', 'Adicionar cópia']
      );
      if (choice === 'Substituir') {
        const existing = (store.getProject().audioAssets ?? []).find(
          (a) => a.name === detection.name
        );
        if (!existing) continue;
        undoHistory.capture(store.getProject(), 'substituir música');
        const result = store.replaceAudioAssetContent(
          existing.id,
          bytes,
          decoded.durationSec
        );
        if (!result.ok) {
          undoHistory.undo();
          toast.showToast(result.message ?? 'Substituição recusada.', 'warning', 4200);
          continue;
        }
        musicPlayer.dropCachedBuffer(existing.id);
        musicPlayer.cacheBuffer(existing.id, decoded.buffer);
        continue;
      }
      if (choice !== 'Adicionar cópia') continue; // Cancelar = no-op.
      importName = generateCopyName(detection.name, existingNames);
    }

    undoHistory.capture(store.getProject(), 'importar música');
    const result = store.importAudioAsset({
      name: importName,
      format: detection.format,
      durationSec: decoded.durationSec,
      bytes,
    });
    if (!result.ok || !result.asset) {
      undoHistory.undo();
      toast.showToast(
        result.message ?? `Não foi possível importar "${importName}".`,
        'warning',
        4200
      );
      continue;
    }
    musicPlayer.cacheBuffer(result.asset.id, decoded.buffer);
  }
}

/** FR-014: delete an asset + its blocks as ONE undo entry, with Desfazer toast. */
function handleDeleteAudioAsset(assetId: string): void {
  const asset = (store.getProject().audioAssets ?? []).find(
    (a) => a.id === assetId
  );
  if (!asset) return;
  undoHistory.capture(store.getProject(), 'remover música');
  const captured = undoHistory.peek();
  if (!store.deleteAudioAsset(assetId)) {
    undoHistory.undo();
    return;
  }
  toast.showToast(`"${asset.name}" removida do stash.`, 'info', 4600, {
    label: 'Desfazer',
    onClick: () => {
      if (!captured || undoHistory.peek() !== captured) return;
      undoHistory.undoAndPushRedo(store.getProject());
      store.applyStructuralPatch(buildUndoRestorePatch(captured));
    },
  });
}

function findCueById(cueId: string): ShowCue | null {
  return store.getProject().cues.find((c) => c.id === cueId) ?? null;
}

function editCueColor(
  cueId: string,
  colorPalette: ColorPaletteId,
  customColorHex?: string
): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if (
    cue.colorPalette === colorPalette &&
    (colorPalette !== 'custom' || cue.customColorHex === customColorHex)
  ) {
    return; // Sem mudança real → nem captura nem muta.
  }
  const captured = captureGestureEdit('alterar cor');
  if (!store.updateCue(cueId, { colorPalette, customColorHex })) {
    discardGestureCapture(captured);
  }
}

function editCueSeed(cueId: string, seed: number): void {
  const cue = findCueById(cueId);
  if (!cue || cue.seed === seed) return;
  const captured = captureGestureEdit('alterar seed');
  if (!store.updateCue(cueId, { seed })) discardGestureCapture(captured);
}

function editCueLaunchX(cueId: string, launchX: number | null): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if ((cue.launchX ?? null) === (launchX ?? null)) return;
  const captured = captureGestureEdit('definir ponto de partida');
  if (!store.updateCue(cueId, { launchX })) discardGestureCapture(captured);
}

function editCueLaunchAngle(
  cueId: string,
  launchAngleDeg: number | null
): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if ((cue.launchAngleDeg ?? null) === (launchAngleDeg ?? null)) return;
  const captured = captureGestureEdit('definir ângulo de disparo');
  if (!store.updateCue(cueId, { launchAngleDeg })) {
    discardGestureCapture(captured);
  }
}

function editCueSway(cueId: string, swayIntensity: number | null): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if ((cue.swayIntensity ?? null) === (swayIntensity ?? null)) return;
  const captured = captureGestureEdit('definir balanço lateral');
  if (!store.updateCue(cueId, { swayIntensity })) {
    discardGestureCapture(captured);
  }
}

// Feature 015 (T019/FR-008): per-cue explosion scale — null restores the 100%
// default (field removed), mirroring the trajectory "Auto" semantics.
function editCueExplosionScale(cueId: string, scalePct: number | null): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  const current = cue.explosionScalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
  const next = scalePct ?? SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT;
  if (current === next) return;
  const captured = captureGestureEdit(
    scalePct === null ? 'restaurar escala de explosão' : 'definir escala de explosão'
  );
  // The store sanitizes/clamps to [MIN..MAX]; undefined removes the field.
  if (!store.updateCue(cueId, { explosionScalePct: scalePct })) {
    discardGestureCapture(captured);
  }
}

// Feature 023 (T013): tri-state cue ascent overrides shared by the inspector and
// the context menu — one undo entry per real change; null ⇒ herdar.
function editCueAscentVisuals(cueId: string, value: boolean | null): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if ((cue.hideAscentVisuals ?? undefined) === (value ?? undefined)) return;
  const captured = captureGestureEdit(
    value === null
      ? 'herdar ocultação de subida do evento'
      : value
        ? 'ocultar subida do evento'
        : 'exibir subida do evento'
  );
  if (!store.updateCue(cueId, { hideAscentVisuals: value })) {
    discardGestureCapture(captured);
  }
}

function editCueMuteLaunchAudio(cueId: string, value: boolean | null): void {
  const cue = findCueById(cueId);
  if (!cue) return;
  if ((cue.muteLaunchAudio ?? undefined) === (value ?? undefined)) return;
  const captured = captureGestureEdit(
    value === null
      ? 'herdar mudo de subida do evento'
      : value
        ? 'silenciar subida do evento'
        : 'reativar áudio de subida do evento'
  );
  if (!store.updateCue(cueId, { muteLaunchAudio: value })) {
    discardGestureCapture(captured);
  }
}

new FileDropOverlay({
  isDropEnabled: () => appMode === 'builder',
  onDropFwFile: (file) => {
    void handleOpenFile(file);
  },
  onRejectInvalidFile: (filename) => {
    toast.showToast(
      `Formato inválido ("${filename}"): arraste um arquivo de show ".fw" ou ".fwc" do PyroLab.`,
      'error',
      4200
    );
  },
});

let appMode: AppMode = 'builder';
let activeType: FireworkTypeId = 'chrysanthemum';
let activeColor: ColorPaletteId = 'authentic';
let activeCustomColorHex: string = DEFAULT_CUSTOM_COLOR_HEX;
const sandboxRandomColorDeck = new RandomColorDeck(FULL_SPECTRUM_COLORS.length);
let hasLaunchedSandboxOnce = false;
let preShowPlayheadSec = 0;
let exitingFullscreenProgrammatically = false;
let pointerDown = false;
let lastX = 0;
let lastY = 0;
let holdTimer: number | null = null;
let currentTimelineHeightPx: number = SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX;
let simAccumulator = 0;
let lastTime = performance.now();
let previewOverrideCueId: string | null = null;
let inBuilderFixedStepLoop = false;
let builderUiDirty = false;

function syncBuilderPlaybackUi(timeSec: number, autoScroll: boolean): void {
  timeline.setPlayheadFast(timeSec);
  if (autoScroll) {
    timeline.ensurePlayheadVisible(timeSec);
  }
  topBar.updateTimeReadout(timeSec);
  skyOverlay.updatePlayhead(timeSec);
}

/** Anchors playback wall-clock + frame timer synchronously at the exact instant
 * audio starts/resumes/seeks so fullscreen transitions or heavy seeks never
 * introduce a constant offset between music and fireworks. */
function anchorPlaybackClockNow(): void {
  const now = performance.now();
  lastTime = now;
  playback.syncToWallTime(now);
}

interface WritableFileHandleLike {
  name?: string;
  createWritable(): Promise<{
    write(data: Blob | ArrayBuffer): Promise<void>;
    close(): Promise<void>;
  }>;
}

let currentFileHandle: WritableFileHandleLike | null = null;
// Feature 016 (data-model §3): transient session state — the save format memory.
// `null` = project never saved (first "Salvar" asks, FR-004). Set by the first-save
// choice, the opened file's extension (T014) or "Salvar como…" (T020, FR-008).
let currentSaveFormat: SaveFormat | null = null;
// True when the opened file decoded with ≥ 1 audio blob having byteLength > 0;
// drives the FR-014 discard confirmation when the current format is light.
// First reader: the FR-014 discard confirmation in handleSaveFile (T016).
let openedFileHadEmbeddedAudio = false;

const SAVE_FORMAT_CHOICE_FW = 'Projeto simples (.fw)';
const SAVE_FORMAT_CHOICE_FWC = 'Projeto completo (.fwc)';

/**
 * Feature 016 (T007): thin typed wrapper over the existing multi-option
 * ToastOverlay.chooseAction dialog. Resolves the chosen SaveFormat, or null on
 * cancel/ESC/click-outside (abort without writing anything — US1 scenario 3).
 */
async function chooseSaveFormat(): Promise<SaveFormat | null> {
  const choice = await toast.chooseAction(
    'Salvar show',
    'Projeto simples (.fw) é leve e não embute as músicas; projeto completo (.fwc) é autocontido e preserva todo o áudio.',
    [SAVE_FORMAT_CHOICE_FW, SAVE_FORMAT_CHOICE_FWC],
    'Cancelar'
  );
  if (choice === SAVE_FORMAT_CHOICE_FW) return 'fw';
  if (choice === SAVE_FORMAT_CHOICE_FWC) return 'fwc';
  return null;
}

const resolveCueDepthForProject = (cue: ShowCue) => {
  const project = store.getProject();
  const launch = resolveCueLaunchDepth(project, cue);
  // Feature 015 (T009): effective burst plane — FIXED only (layer override or project
  // default). Automatic mode leaves burstDepthCm undefined so the engine keeps the exact
  // legacy behavior (burst on the launch plane with per-seed jitter) — FR-003/FR-004.
  const burst = resolveCueBurstDepth(project, cue);
  return {
    ...launch,
    burstDepthCm: burst.source === 'launch-plane' ? undefined : burst.effectiveCm,
  };
};

// Feature 023 (T010): presentation cascade resolver — cue → camada do cue → projeto.
const resolveAscentForProject = (cue: ShowCue) => {
  const project = store.getProject();
  const track = project.tracks.find((t) => t.id === cue.trackId);
  const layer = track ? (project.layers.find((l) => l.id === track.layerId) ?? undefined) : undefined;
  return resolveAscentPresentation(cue, layer, project.settings);
};

function resolveSkyDropDepthForProject() {
  const project = store.getProject();
  const targetLayer =
    project.layers.find((l) => l.visible) ?? project.layers[0];
  return resolveLayerLaunchDepth(project, targetLayer);
}

// Feature 015 (FR-011): burst-plane resolvers for the sky overlay markers/guides and
// sky drops — the drop point projects on the destination layer's effective burst plane.
const resolveCueBurstDepthForProject = (cue: ShowCue) =>
  resolveCueBurstDepth(store.getProject(), cue);

function resolveSkyDropBurstWorldZForProject(): number {
  const project = store.getProject();
  const targetLayer =
    project.layers.find((l) => l.visible) ?? project.layers[0];
  return resolveLayerBurstDepth(project, targetLayer).worldZ;
}

function syncBuilderSkyToPlayhead(forceRebuild = false): void {
  if (appMode !== 'builder') return;
  if (playback.getState() === 'playing') return;

  const project = store.getProject();
  if (previewOverrideCueId) {
    const cue = project.cues.find((c) => c.id === previewOverrideCueId);
    if (cue) {
      engine.previewSingleCue(cue, undefined, resolveCueDepthForProject, resolveAscentForProject);
      return;
    }
    previewOverrideCueId = null;
  }

  const targetSec =
    playback.getMode() === 'preview'
      ? playback.getCurrentTime()
      : project.view.playheadSec;
  engine.seekShowToTime(
    getPreviewVisibleCues(project),
    targetSec,
    forceRebuild,
    resolveCueDepthForProject,
    resolveAscentForProject
  );
}

function readStoredTimelineHeight(): number | null {
  try {
    const raw = window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (
      Number.isFinite(parsed) &&
      parsed >= SHOW_LIMITS.MIN_TIMELINE_HEIGHT_PX &&
      parsed <= SHOW_LIMITS.MAX_TIMELINE_HEIGHT_PX
    ) {
      return Math.round(parsed);
    }
  } catch {
    // Ignore storage access failures in restricted environments
  }
  return null;
}

function writeStoredTimelineHeight(heightPx: number): void {
  try {
    window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(Math.round(heightPx)));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function stopHoldBarrage(): void {
  pointerDown = false;
  if (holdTimer !== null) {
    window.clearInterval(holdTimer);
    holdTimer = null;
  }
}

function isEditableFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function syncDebugOverlayOffset(): void {
  if (!debugEl) return;
  debugEl.style.bottom =
    appMode === 'builder' ? `${currentTimelineHeightPx + 20}px` : '12px';
}

const playback = new ShowPlayback({
  onFireCue: (cue) => {
    // Eye icon hides ONLY in editor preview; play-show always fires visible layers.
    if (playback.getMode() === 'preview' && isCuePreviewHidden(cue)) return;
    const timing = resolveCueTiming(cue);
    const depth = resolveCueDepthForProject(cue);
    const ascent = resolveAscentForProject(cue);
    engine.launchAtNormalizedPoint(cue.x, cue.y, cue.type, cue.colorPalette, {
      ascentSec: timing.hasAscent ? timing.ascentSec : undefined,
      particleTimeScale: timing.particleTimeScale,
      seed: cue.seed,
      customColorHex: cue.customColorHex,
      launchX: cue.launchX,
      launchAngleDeg: cue.launchAngleDeg,
      swayIntensity: cue.swayIntensity,
      launchDepthCm: depth.effectiveCm,
      usesClassicScreenBase: depth.usesClassicScreenBase,
      // Feature 015 (T009): fixed burst plane when configured; undefined = automatic.
      burstDepthCm: depth.burstDepthCm,
      // Feature 015 (T017): per-cue explosion scale (25..400) — detonation-only.
      explosionScalePct: cue.explosionScalePct,
      // Feature 023 (T010): effective cascade-resolved ascent gates (FR-008: immediate on next launches).
      hideVisuals: ascent.hideVisuals,
      muteAudio: ascent.muteAudio,
    });
  },
  onAudioBlockStart: (cue, offsetSec) => {
    // Sandbox never schedules layer audio (R5 / US3).
    if (appMode === 'sandbox') return;
    musicPlayer.startBlock(cue.id, cue.assetId, offsetSec, cue.trimEndSec);
  },
  onAudioBlockStop: (cueId) => {
    musicPlayer.stopBlock(cueId);
  },
  onTimeUpdate: (timeSec) => {
    if (appMode === 'builder') {
      // During the fixed-step catch-up loop, defer DOM/scroll updates until
      // after the loop so each frame updates the UI at most once.
      if (inBuilderFixedStepLoop) {
        builderUiDirty = true;
        return;
      }
      syncBuilderPlaybackUi(timeSec, playback.getState() === 'playing');
    }
  },
  onStateChange: (state) => {
    if (appMode === 'builder') {
      topBar.syncPlaybackState(state);
    }
    // Feature 021 / T005 (R3): pause congela áudio no MESMO instante — ganho
    // zero temporário nos dois consumidores + blocos de música parados (o
    // próprio playback.stopAllAudioBlocks já dispara onAudioBlockStop). O mudo
    // do PROJETO é restaurado ao sair de 'paused' (gate ortogonal, Q8).
    if (appMode === 'play-show') {
      if (state === 'paused') {
        audio.setMuted(true);
        musicPlayer.setMuted(true);
        simAccumulator = 0;
      } else {
        const projectMuted = store.getProject().settings.muted;
        audio.setMuted(projectMuted);
        musicPlayer.setMuted(projectMuted);
      }
    }
    mcpBridge.notifyStatusChange();
  },
  onPreviewEnded: (resetPlayheadSec) => {
    simAccumulator = 0;
    store.updateView({ playheadSec: resetPlayheadSec });
    timeline.setPlayheadFast(resetPlayheadSec);
    topBar.updateTimeReadout(resetPlayheadSec);
    topBar.syncPlaybackState('stopped');
    skyOverlay.updatePlayhead(resetPlayheadSec);
    syncBuilderSkyToPlayhead(true);
  },
  onLoopRestart: () => {
    simAccumulator = 0;
    musicPlayer.stopAllBlocks();
    rebuildPlayShowSky(store.getProject(), playback.getFireworkTimeSec());
  },
});

const timeline = new TimelineView({
  onSelectCue: (cueId) => {
    if (cueId !== null) setLayerSelection(null);
    store.updateView({ selectedCueIds: cueId === null ? [] : [cueId] });
  },
  onSelectCues: (cueIds) => {
    if (cueIds.length > 0) setLayerSelection(null);
    store.updateView({ selectedCueIds: cueIds });
  },
  // FR-017 / T021: "Ir para camada" do banner do inspetor — ativação de aba é
  // view pura, nunca capturada no undo (FR-009).
  onGoToLayer: (layerId) => {
    store.updateView({ activeLayerId: layerId });
  },
  onDropNewCue: (type, colorPalette, target, startTime, cueDurationSec) => {
    const trackId = store.findTrackInLayerForDrop(target, startTime, cueDurationSec);
    const captured = captureGestureEdit('adicionar elemento');
    if (
      !store.addCue({
        trackId,
        type,
        colorPalette,
        customColorHex: colorPalette === 'custom' ? activeCustomColorHex : undefined,
        startTime,
        cueDurationSec,
      })
    ) {
      discardGestureCapture(captured);
    }
  },
  onMoveCue: (cueId, trackId, startTime) => {
    // Chamado pelo campo "Início" do inspetor (discreto) e pelo arraste do
    // bloco (contínuo): a flag de gesto colapsa o arraste em UMA entrada (R2).
    const before = findCueById(cueId);
    if (!before) return;
    const prevTrackId = before.trackId;
    const prevStart = before.startTime;
    const captured = captureGestureEdit('mover elemento');
    store.moveCueNonOverlapping(cueId, trackId, startTime);
    const after = findCueById(cueId);
    if (
      captured &&
      (!after ||
        (after.trackId === prevTrackId && after.startTime === prevStart))
    ) {
      discardGestureCapture(true);
    }
  },
  onMoveCues: (cueIds, deltaSec) => {
    store.moveCues(cueIds, deltaSec);
  },
  onBeginGroupDragCapture: (label) => {
    undoHistory.capture(store.getProject(), label);
  },
  onChangeCuePeak: (cueId, nextAscentSec) => {
    const before = findCueById(cueId);
    if (!before) return;
    const prevAscent = before.customAscentSec;
    const prevAfterglow = before.customAfterglowSec;
    const captured = captureGestureEdit('ajustar pico de explosão');
    store.updateCuePeak(cueId, nextAscentSec);
    const after = findCueById(cueId);
    if (
      captured &&
      (!after ||
        (after.customAscentSec === prevAscent &&
          after.customAfterglowSec === prevAfterglow))
    ) {
      discardGestureCapture(true);
    }
  },
  onResizeCueDuration: (cueId, nextTotalSec, peakRatio) => {
    const before = findCueById(cueId);
    if (!before) return;
    const prevAscent = before.customAscentSec;
    const prevAfterglow = before.customAfterglowSec;
    const captured = captureGestureEdit('redimensionar elemento');
    store.resizeCueDuration(cueId, nextTotalSec, peakRatio);
    const after = findCueById(cueId);
    if (
      captured &&
      (!after ||
        (after.customAscentSec === prevAscent &&
          after.customAfterglowSec === prevAfterglow))
    ) {
      discardGestureCapture(true);
    }
  },
  onCueStartRejected: () => {
    toast.showToast('Horário ocupado por outro bloco nesta faixa.');
  },
  onChangeCueColor: (cueId, colorPalette, customColorHex) => {
    editCueColor(cueId, colorPalette, customColorHex);
  },
  onChangeCueLaunchX: (cueId, launchX) => {
    editCueLaunchX(cueId, launchX);
  },
  onChangeCueLaunchAngle: (cueId, launchAngleDeg) => {
    editCueLaunchAngle(cueId, launchAngleDeg);
  },
  onChangeCueSway: (cueId, swayIntensity) => {
    editCueSway(cueId, swayIntensity);
  },
  // Feature 015 (T019): inspector explosion-scale field + one-click restore.
  onChangeCueExplosionScale: (cueId, scalePct) => {
    editCueExplosionScale(cueId, scalePct);
  },
  // Feature 023 (T013): inspector tri-state ascent overrides.
  onChangeCueAscentVisuals: (cueId, value) => {
    editCueAscentVisuals(cueId, value);
  },
  onChangeCueMuteLaunchAudio: (cueId, value) => {
    editCueMuteLaunchAudio(cueId, value);
  },
  onOpenCueContextMenu: (cueId, clientX, clientY) => {
    if (appMode !== 'builder') return;
    const cue = store.getProject().cues.find((c) => c.id === cueId);
    if (!cue) return;
    const playhead =
      playback.getState() === 'stopped'
        ? store.getProject().view.playheadSec
        : playback.getCurrentTime();
    const windowEnd = cue.startTime + resolveCueTiming(cue).totalDurationSec + 2;
    previewOverrideCueId =
      playhead >= cue.startTime - 1e-6 && playhead <= windowEnd ? null : cueId;
    cueContextMenu.open(cueId, clientX, clientY);
    syncBuilderSkyToPlayhead(true);
  },
  onDuplicateCue: (cueId, cueDurationSec) => {
    const captured = captureGestureEdit('duplicar elemento');
    if (!store.duplicateCue(cueId, cueDurationSec)) {
      discardGestureCapture(captured);
    }
  },
  onDeleteCue: (cueId) => {
    const captured = captureGestureEdit('excluir elemento');
    if (!store.removeCue(cueId)) discardGestureCapture(captured);
  },
  onScrubPlayhead: (timeSec) => {
    previewOverrideCueId = null;
    simAccumulator = 0;
    const project = store.getProject();
    const prevPlayhead = project.view.playheadSec;
    // T029 / FR-004: seekPreview runs BEFORE updateView so the subscriber's
    // playhead fast path (syncBuilderSkyToPlayhead reads playback time in
    // preview mode) seeks the engine exactly once per scrub step — the old
    // duplicate skyOverlay.updatePlayhead + engine.seekShowToTime calls here
    // are gone.
    if (playback.getMode() === 'preview') {
      playback.seekPreview(timeSec, project);
      anchorPlaybackClockNow();
    }
    store.updateView({ playheadSec: timeSec });
    // Edge: scrubbing onto the SAME second emits nothing — refresh the sky
    // visuals manually so a cleared preview override never goes stale.
    if (store.getProject().view.playheadSec === prevPlayhead) {
      skyOverlay.updatePlayhead(timeSec);
      syncBuilderSkyToPlayhead(false);
    }
  },
  onChangeZoom: (zoomPxPerSec) => {
    store.updateView({ zoomPxPerSec });
  },
  onToggleSnap: (snapEnabled) => {
    store.updateView({ snapEnabled });
  },
  onAddLayer: (kind) => {
    addLayerOfKind(kind);
  },
  onRenameLayer: (layerId, name) => {
    const captured = captureGestureEdit('renomear camada');
    if (!store.renameLayer(layerId, name)) discardGestureCapture(captured);
  },
  // T019: onToggleLayerCollapsed removido do timeline — o recolher por camada
  // perdeu função com uma camada exibida por vez (FR-013). O store mantém
  // toggleLayerCollapsed para compatibilidade (.fw + MCP).
  onToggleLayerVisible: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    captureGestureEdit(layer.visible ? 'ocultar camada' : 'mostrar camada');
    store.toggleLayerVisible(layerId);
  },
  onChangeLayerLaunchDepth: (layerId, depthCm) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    const captured = captureGestureEdit(
      depthCm === null
        ? 'herdar profundidade da camada'
        : `definir profundidade de "${layer.name}"`
    );
    if (!store.setLayerLaunchDepth(layerId, depthCm)) {
      discardGestureCapture(captured);
    }
  },
  onStartVisualLayerDepthDrag: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer || appMode !== 'builder') return;
    startVisualDepthDrag({
      kind: 'layer',
      layerId: layer.id,
      layerName: layer.name,
    });
  },
  // Feature 015 (T012): per-layer burst depth mutators + visual drag session.
  onChangeLayerBurstDepth: (layerId, depthCm) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    const captured = captureGestureEdit(
      depthCm === null
        ? 'herdar explosão da camada'
        : `definir explosão de "${layer.name}"`
    );
    if (!store.setLayerBurstDepth(layerId, depthCm)) {
      discardGestureCapture(captured);
    }
  },
  onStartVisualLayerBurstDrag: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer || appMode !== 'builder') return;
    startVisualDepthDrag({
      kind: 'layer',
      layerId: layer.id,
      layerName: layer.name,
      plane: 'burst',
    });
  },
  onRemoveLayer: (layerId) => {
    requestRemoveLayer(layerId);
  },
  onAddTrack: (layerId) => {
    const captured = captureGestureEdit('adicionar faixa');
    if (!store.addTrack(layerId)) discardGestureCapture(captured);
  },
  onRenameTrack: (trackId, name) => {
    const captured = captureGestureEdit('renomear faixa');
    if (!store.renameTrack(trackId, name)) discardGestureCapture(captured);
  },
  onRemoveTrack: (trackId) => {
    const track = store.getTrackById(trackId);
    if (!track) return;
    const cueCount = store.getTrackCueCount(trackId);
    if (cueCount === 0) {
      const captured = captureGestureEdit('excluir faixa');
      if (!store.removeTrack(trackId, false)) discardGestureCapture(captured);
      return;
    }
    void toast
      .confirmAction(
        `Excluir faixa "${track.name}"?`,
        `Esta faixa possui ${cueCount} fogo${cueCount === 1 ? '' : 's'} posicionado${cueCount === 1 ? '' : 's'}. Deseja excluir a faixa e remover esses elementos?`,
        'Excluir faixa',
        'Cancelar'
      )
      .then((ok) => {
        if (!ok) return;
        const captured = captureGestureEdit('excluir faixa');
        if (!store.removeTrack(trackId, true)) discardGestureCapture(captured);
      });
  },
  onChangeDuration: (durationSec) => {
    const prev = store.getProject().durationSec;
    const captured = captureGestureEdit('alterar duração do show');
    store.setDuration(durationSec);
    if (captured && store.getProject().durationSec === prev) {
      discardGestureCapture(true);
    }
  },
  onResizeTimelineHeight: (heightPx, commit) => {
    currentTimelineHeightPx = heightPx;
    syncDebugOverlayOffset();
    skyOverlay.refreshLayout();
    if (commit) {
      store.updateView({ timelineHeightPx: heightPx });
      writeStoredTimelineHeight(heightPx);
    }
  },
  // Feature 014 / T017–T018 — Audio timeline wiring
  onDropNewAudioCue: (assetId, target, startTime) => {
    const project = store.getProject();
    const asset = (project.audioAssets ?? []).find((a) => a.id === assetId);
    if (!asset) return;
    let trackId = target.trackId;
    if (!trackId) {
      const layerId = target.layerId ?? store.getActiveLayerId();
      if (!layerId) return;
      const alloc = store.findAudioTrackForDrop(layerId, startTime, asset.durationSec);
      if (!alloc) return;
      trackId = alloc.trackId;
    }
    const captured = captureGestureEdit('adicionar música na timeline');
    if (!store.addAudioCue({ trackId, assetId, startTime })) {
      discardGestureCapture(captured);
    }
  },
  onMoveAudioCue: (cueId, trackId, startTime) => {
    const before = store.getAudioCueById(cueId);
    if (!before) return;
    const prevTrackId = before.trackId;
    const prevStart = before.startTime;
    const captured = captureGestureEdit('mover música');
    store.moveAudioCue(cueId, trackId, startTime);
    const after = store.getAudioCueById(cueId);
    if (
      captured &&
      (!after || (after.trackId === prevTrackId && after.startTime === prevStart))
    ) {
      discardGestureCapture(true);
    }
  },
  onResizeAudioCueTrim: (cueId, trimStartSec, trimEndSec) => {
    const before = store.getAudioCueById(cueId);
    if (!before) return;
    const prevStart = before.trimStartSec;
    const prevEnd = before.trimEndSec;
    const captured = captureGestureEdit('aparar música');
    store.resizeAudioCueTrim(cueId, trimStartSec, trimEndSec);
    const after = store.getAudioCueById(cueId);
    if (
      captured &&
      (!after || (after.trimStartSec === prevStart && after.trimEndSec === prevEnd))
    ) {
      discardGestureCapture(true);
    }
  },
  onDuplicateAudioCue: (cueId) => {
    const captured = captureGestureEdit('duplicar música');
    if (!store.duplicateAudioCue(cueId)) discardGestureCapture(captured);
  },
  onDeleteAudioCue: (cueId) => {
    if (musicPlayer.getPreviewingCueId() === cueId) musicPlayer.stopPreview();
    const captured = captureGestureEdit('excluir música');
    if (!store.removeAudioCue(cueId)) discardGestureCapture(captured);
  },
  onOpenAudioCueContextMenu: (cueId, clientX, clientY) => {
    if (appMode !== 'builder') return;
    audioCueContextMenu.open(cueId, clientX, clientY);
  },
  onCrossTypeDropRejected: (message) => {
    toast.showToast(message, 'warning', 3200);
  },
  getAudioPeaks: (assetId) => musicPlayer.getCachedPeaks(assetId),
  getPreviewingAudioCueId: () => musicPlayer.getPreviewingCueId(),
});

const cueContextMenu = new CueContextMenu({
  getCue: (cueId) => store.getProject().cues.find((c) => c.id === cueId) ?? null,
  onChangeType: (cueId, nextType) => {
    const captured = captureGestureEdit('alterar tipo de fogo');
    const res = store.updateCue(cueId, { type: nextType });
    if (!res || res.type !== nextType) {
      // Mutação recusada (sem espaço na faixa) → descarta a captura órfã.
      discardGestureCapture(captured);
      if (!res) {
        toast.showToast(
          'Sem espaço livre na faixa para este tipo de fogo. Mova o próximo bloco ou escolha outro tipo.',
          'warning',
          3600
        );
      }
      return false;
    }
    return true;
  },
  onChangeSeed: (cueId, seed) => {
    editCueSeed(cueId, seed);
  },
  onChangeColor: (cueId, palette, customColorHex) => {
    editCueColor(cueId, palette, customColorHex);
  },
  onChangeLaunchX: (cueId, launchX) => {
    editCueLaunchX(cueId, launchX);
  },
  onChangeLaunchAngle: (cueId, launchAngleDeg) => {
    editCueLaunchAngle(cueId, launchAngleDeg);
  },
  onChangeSway: (cueId, swayIntensity) => {
    editCueSway(cueId, swayIntensity);
  },
  // Feature 023 (T013): context-menu tri-state ascent overrides.
  onChangeCueAscentVisuals: (cueId, value) => {
    editCueAscentVisuals(cueId, value);
  },
  onChangeCueMuteLaunchAudio: (cueId, value) => {
    editCueMuteLaunchAudio(cueId, value);
  },
  onDuplicate: (cueId) => {
    const cue = findCueById(cueId);
    if (!cue) return;
    const captured = captureGestureEdit('duplicar elemento');
    if (!store.duplicateCue(cueId, resolveCueTiming(cue).totalDurationSec)) {
      discardGestureCapture(captured);
    }
  },
  onDelete: (cueId) => {
    const captured = captureGestureEdit('excluir elemento');
    if (!store.removeCue(cueId)) discardGestureCapture(captured);
  },
  onClose: () => {
    previewOverrideCueId = null;
    syncBuilderSkyToPlayhead(true);
  },
});

const audioCueContextMenu = new AudioCueContextMenu({
  getAudioCue: (cueId) => store.getAudioCueById(cueId),
  getAssetName: (assetId) =>
    (store.getProject().audioAssets ?? []).find((a) => a.id === assetId)?.name ??
    'Áudio',
  isPreviewing: (cueId) => musicPlayer.getPreviewingCueId() === cueId,
  onTogglePreview: (cueId) => {
    if (musicPlayer.getPreviewingCueId() === cueId) {
      musicPlayer.stopPreview();
      timeline.render(store.getProject());
      return;
    }
    const cue = store.getAudioCueById(cueId);
    if (!cue) return;
    const ok = musicPlayer.playPreview(
      cue.id,
      cue.assetId,
      cue.trimStartSec,
      cue.trimEndSec,
      () => {
        if (appMode === 'builder') timeline.render(store.getProject());
      }
    );
    if (!ok) {
      toast.showToast(
        'Não foi possível tocar este trecho — reimporte a música se necessário.',
        'warning',
        3400
      );
      return;
    }
    timeline.render(store.getProject());
  },
  onDuplicate: (cueId) => {
    const captured = captureGestureEdit('duplicar música');
    if (!store.duplicateAudioCue(cueId)) discardGestureCapture(captured);
  },
  onDelete: (cueId) => {
    if (musicPlayer.getPreviewingCueId() === cueId) musicPlayer.stopPreview();
    const captured = captureGestureEdit('excluir música');
    if (!store.removeAudioCue(cueId)) discardGestureCapture(captured);
  },
  onClose: () => {
    // Keep isolated audition running until re-toggled, outside pointerdown, or Play.
  },
});

// FR-018: clicking outside stops any active isolated audio audition.
document.addEventListener('pointerdown', (e) => {
  if (!musicPlayer.getPreviewingCueId()) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('.audio-cue-context-menu')) return;
  musicPlayer.stopPreview();
  if (appMode === 'builder') timeline.render(store.getProject());
});

// Feature 013 — Vertical Layers Panel docked right of the timeline inside .tl-body.
// selectedLayerId & previewHiddenLayerIds stay UI-local (outside .fw v7/undo/MCP).
const layerTabs = new LayerTabsBar(timeline.getLayersPanelMount(), {
  onSelectLayer: (layerId) => {
    // Mutually exclusive with element selection (Windows-folder model).
    store.updateView({ activeLayerId: layerId, selectedCueIds: [] });
    setLayerSelection(layerId);
  },
  onLayerSelectionDismiss: () => {
    if (selectedLayerId !== null) setLayerSelection(null);
  },
  onAddLayer: (kind) => {
    addLayerOfKind(kind);
  },
  onRenameLayer: (layerId, name) => {
    const captured = captureGestureEdit('renomear camada');
    if (!store.renameLayer(layerId, name)) discardGestureCapture(captured);
  },
  onTogglePreviewHidden: (layerId) => {
    if (previewHiddenLayerIds.has(layerId)) {
      previewHiddenLayerIds.delete(layerId);
    } else {
      previewHiddenLayerIds.add(layerId);
    }
    layerTabs.setPreviewHiddenLayerIds(previewHiddenLayerIds);
    skyOverlay.setPreviewHiddenLayerIds(previewHiddenLayerIds);
    layerTabs.render(store.getProject());
    if (appMode === 'builder') {
      syncBuilderSkyToPlayhead(true);
    }
  },
  onToggleLayerVisible: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    captureGestureEdit(layer.visible ? 'desativar camada' : 'ativar camada');
    store.toggleLayerVisible(layerId);
  },
  onDuplicateLayer: (layerId) => {
    const captured = captureGestureEdit('duplicar camada');
    const created = store.duplicateLayer(layerId);
    if (!created) {
      discardGestureCapture(captured);
      return;
    }
    store.updateView({ activeLayerId: created.id, selectedCueIds: [] });
    setLayerSelection(created.id);
  },
  onOpenLayerSettings: (layerId) => {
    if (appMode !== 'builder') return;
    const layer = store.getLayerById(layerId);
    if (!layer || layer.kind === 'audio') return;
    if (cameraController.isActive()) {
      cameraController.setActive(false);
    }
    if (launchDepthOverlay.isActive()) {
      launchDepthOverlay.cancelAndClose();
    }
    timeline.closePopovers();
    settingsModal.openLayer(store.getProject(), layerId);
  },
  onRemoveLayer: (layerId) => {
    requestRemoveLayer(layerId);
  },
  onReorderLayer: (layerId, toIndex) => {
    const captured = captureGestureEdit('reordenar camada');
    if (!store.moveLayer(layerId, toIndex)) discardGestureCapture(captured);
  },
});

// Feature 020 — burst heatmap: ephemeral UI state + overlay (builder only, R6).
const heatmapState = {
  enabled: false,
  view: 'front' as 'front' | 'top',
  includeHiddenLayers: false,
  sensitivityPct: HEATMAP_DEFAULT_SENSITIVITY_PCT,
  areaPct: HEATMAP_DEFAULT_AREA_PCT,
};
const heatmapBuffer = new Float32Array(HEATMAP_GRID_W * HEATMAP_GRID_H);
// Feature 022 / US5 (T021): the heatmap front canvas tracks the STAGE region
// (#stage-viewport), not the whole window, so it stays aligned with the 3D canvas.
const heatmapOverlay = new HeatmapOverlay(
  document.getElementById('stage-viewport') as HTMLElement
);

function heatmapScopeFromProject(project: ShowProject): HeatmapScope {
  const selected = project.view.selectedCueIds;
  return {
    view: heatmapState.view,
    includeHiddenLayers: heatmapState.includeHiddenLayers,
    // Selection has priority and ignores layer visibility (US2#3); empty => global.
    cueIds: selected.length > 0 ? selected : undefined,
    splatRadius: heatmapAreaPctToRadius(heatmapState.areaPct),
  };
}

function refreshHeatmap(): void {
  if (!heatmapState.enabled || appMode !== 'builder') return;
  const project = store.getProject();
  heatmapOverlay.render(
    computeBurstHeatmap(project, heatmapScopeFromProject(project), heatmapBuffer)
  );
}

const skyOverlay = new SkyStageOverlay({
  onSelectCue: (cueId) => {
    if (cueId !== null) setLayerSelection(null);
    store.updateView({ selectedCueIds: cueId === null ? [] : [cueId] });
  },
  onMoveCueTarget: (cueId, nx, ny) => {
    const cue = findCueById(cueId);
    if (!cue || (cue.x === nx && cue.y === ny)) return;
    const captured = captureGestureEdit('mover elemento no céu');
    if (!store.updateCue(cueId, { x: nx, y: ny })) {
      discardGestureCapture(captured);
    }
  },
  onChangeCueLaunchX: (cueId, launchX) => {
    editCueLaunchX(cueId, launchX);
  },
  onChangeCueLaunchAngle: (cueId, launchAngleDeg) => {
    editCueLaunchAngle(cueId, launchAngleDeg);
  },
  // Feature 015 (T018): single commit of the radial scale drag — one undo
  // entry per gesture via captureGestureEdit, net-zero discards itself.
  onChangeExplosionScale: (cueId, scalePct) => {
    editCueExplosionScale(cueId, scalePct);
  },
  // Feature 015 (T018): px-per-meter on a stage plane for the guide circle.
  stagePxPerMeter: (planeZ, ny, nx) =>
    sceneRenderer.stagePixelsPerMeter(planeZ, nx, ny),
  resolveCueDepth: resolveCueDepthForProject,
  resolveCueBurstDepth: resolveCueBurstDepthForProject,
  resolveSkyDropDepth: resolveSkyDropDepthForProject,
  resolveSkyDropBurstWorldZ: resolveSkyDropBurstWorldZForProject,
  projectStageToScreen: (nx, ny, planeZ = 0) =>
    sceneRenderer.projectStageNormalizedToScreen(nx, ny, planeZ),
  projectSurfaceToScreen: (nx, planeZ) =>
    sceneRenderer.projectSurfacePointToScreen(nx, planeZ),
  screenToStageNormalized: (clientX, clientY, planeZ = 0) =>
    sceneRenderer.screenToStageNormalized(clientX, clientY, planeZ),
});

const settingsModal = new SettingsModal({
  onChangeProjectDepth: (depthCm) => {
    const current = store.getProject().settings.launchDepthCm ?? null;
    if (current === (depthCm ?? null)) return; // Sem mudança real → no-op.
    captureGestureEdit(
      depthCm === null
        ? 'usar profundidade padrão'
        : 'definir profundidade do projeto'
    );
    store.updateSettings({ launchDepthCm: depthCm });
  },
  onStartVisualProjectDepthDrag: () => {
    if (appMode !== 'builder') return;
    startVisualDepthDrag({ kind: 'project' });
  },
  // Feature 015 (T011): project burst depth — null ⇒ automatic (= launch plane).
  onChangeProjectBurstDepth: (depthCm) => {
    const current = store.getProject().settings.burstDepthCm ?? null;
    if (current === (depthCm ?? null)) return; // Sem mudança real → no-op.
    captureGestureEdit(
      depthCm === null
        ? 'usar profundidade de explosão padrão'
        : 'definir profundidade de explosão do projeto'
    );
    store.updateSettings({ burstDepthCm: depthCm });
  },
  onStartVisualProjectBurstDrag: () => {
    if (appMode !== 'builder') return;
    startVisualDepthDrag({ kind: 'project', plane: 'burst' });
  },
  onChangeLayerDepth: (layerId, depthCm) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    const current = layer.launchDepthCm ?? null;
    if (current === (depthCm ?? null)) return;
    const captured = captureGestureEdit(
      depthCm === null
        ? 'herdar profundidade da camada'
        : `definir profundidade de "${layer.name}"`
    );
    if (!store.setLayerLaunchDepth(layerId, depthCm)) {
      discardGestureCapture(captured);
    }
  },
  onStartVisualLayerDepthDrag: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer || appMode !== 'builder') return;
    startVisualDepthDrag({
      kind: 'layer',
      layerId: layer.id,
      layerName: layer.name,
    });
  },
  onChangeLayerBurstDepth: (layerId, depthCm) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    const current = layer.burstDepthCm ?? null;
    if (current === (depthCm ?? null)) return;
    const captured = captureGestureEdit(
      depthCm === null
        ? 'herdar explosão da camada'
        : `definir explosão de "${layer.name}"`
    );
    if (!store.setLayerBurstDepth(layerId, depthCm)) {
      discardGestureCapture(captured);
    }
  },
  onStartVisualLayerBurstDrag: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer || appMode !== 'builder') return;
    startVisualDepthDrag({
      kind: 'layer',
      layerId: layer.id,
      layerName: layer.name,
      plane: 'burst',
    });
  },
  // Feature 019 (T009): project ascent presentation checkboxes — one undo entry
  // each via captureGestureEdit; the store subscriber re-syncs the engine.
  onChangeHideAscentVisuals: (enabled) => {
    const current = store.getProject().settings.hideAscentVisuals ?? false;
    if (current === enabled) return; // Sem mudança real → no-op.
    captureGestureEdit(
      enabled ? 'ocultar foguetes na subida' : 'exibir foguetes na subida'
    );
    store.updateSettings({ hideAscentVisuals: enabled });
  },
  onChangeMuteLaunchAudio: (enabled) => {
    const current = store.getProject().settings.muteLaunchAudio ?? false;
    if (current === enabled) return; // Sem mudança real → no-op.
    captureGestureEdit(
      enabled ? 'silenciar áudio de subida' : 'reativar áudio de subida'
    );
    store.updateSettings({ muteLaunchAudio: enabled });
  },
  onChangeMuteBurstAudio: (enabled) => {
    const current = store.getProject().settings.muteBurstAudio ?? false;
    if (current === enabled) return; // Sem mudança real → no-op.
    captureGestureEdit(
      enabled ? 'silenciar som das explosões' : 'reativar som das explosões'
    );
    store.updateSettings({ muteBurstAudio: enabled });
  },
  onChangeShowOffsetSec: (offsetSec) => {
    const current = store.getProject().settings.showOffsetSec ?? null;
    const normalized = offsetSec === 0 ? null : offsetSec;
    if (current === normalized) return; // Sem mudança real → no-op.
    captureGestureEdit(
      normalized === null ? 'zerar show offset' : 'definir show offset'
    );
    store.updateSettings({ showOffsetSec: normalized });
  },
  getLightStackGain: () => sceneRenderer.getLightStackGain(),
  onChangeLightStackGain: (gain) => {
    const pct = Math.round(Math.max(0, Math.min(1, gain)) * 100);
    sceneRenderer.setLightStackGain(pct / 100);
    const current = store.getProject().settings.lightStackPct ?? 75;
    if (current === pct) return;
    store.updateSettings({ lightStackPct: pct });
  },
  onPreviewVisualGrade: (rocket, firework) => {
    if (appMode !== 'sandbox') {
      sceneRenderer.setVisualColorAdjust(rocket, firework);
    }
  },
  onChangeVisualGrade: (rocket, firework) => {
    if (appMode !== 'sandbox') {
      sceneRenderer.setVisualColorAdjust(rocket, firework);
    }
    store.updateSettings({ rocketGrade: rocket, fireworkGrade: firework });
  },
  // Feature 023 (T012): per-layer ascent overrides via setLayerAscent — one undo
  // entry per real change; null returns the layer to "herdar do projeto".
  onChangeLayerAscentVisuals: (layerId, value) => {
    const current =
      store.getProject().layers.find((l) => l.id === layerId)?.hideAscentVisuals;
    if (current === (value ?? undefined)) return; // Sem mudança real → no-op.
    captureGestureEdit(
      value === null ? 'herdar ocultação de subida da camada' : value ? 'ocultar subida na camada' : 'exibir subida na camada'
    );
    store.setLayerAscent(layerId, { hideAscentVisuals: value });
  },
  onChangeLayerMuteLaunchAudio: (layerId, value) => {
    const current =
      store.getProject().layers.find((l) => l.id === layerId)?.muteLaunchAudio;
    if (current === (value ?? undefined)) return; // Sem mudança real → no-op.
    captureGestureEdit(
      value === null ? 'herdar mudo de subida da camada' : value ? 'silenciar subida na camada' : 'reativar áudio de subida na camada'
    );
    store.setLayerAscent(layerId, { muteLaunchAudio: value });
  },
});

// Feature 012 / T013 (FR-008/R2): a visual depth session counts as ONE undo
// action — the first real change of the session captures once, and a net-zero
// session (e.g. Cancelar after dragging) discards its own orphan capture.
// Feature 015: sessions also position the BURST plane (target.plane === 'burst'),
// reading/writing burstDepthCm instead of launchDepthCm with identical guards.
let depthSessionTarget: DepthDragTarget | null = null;
let depthSessionBaselineCm: number | undefined;
let depthSessionCapturedEntry: ReturnType<UndoHistory['peek']> = null;

function readStoredDepthCm(target: DepthDragTarget): number | undefined {
  if (target.kind === 'layer') {
    const layer = store.getLayerById(target.layerId);
    return target.plane === 'burst' ? layer?.burstDepthCm : layer?.launchDepthCm;
  }
  return target.plane === 'burst'
    ? store.getProject().settings.burstDepthCm
    : store.getProject().settings.launchDepthCm;
}

function applyLiveDepthChange(target: DepthDragTarget, depthCm: number | null): void {
  if (target.kind === 'layer') {
    if (target.plane === 'burst') {
      store.setLayerBurstDepth(target.layerId, depthCm);
    } else {
      store.setLayerLaunchDepth(target.layerId, depthCm);
    }
  } else if (target.plane === 'burst') {
    store.updateSettings({ burstDepthCm: depthCm });
  } else {
    store.updateSettings({ launchDepthCm: depthCm });
  }
}

const launchDepthOverlay = new LaunchDepthOverlay(appEl, {
  getProject: () => store.getProject(),
  projectSurfacePointToScreen: (nx, planeZ) =>
    sceneRenderer.projectSurfacePointToScreen(nx, planeZ),
  projectBurstSkyPointToScreen: (nx, planeZ) =>
    sceneRenderer.projectBurstSkyPointToScreen(nx, planeZ),
  screenToLaunchDepthCm: (clientX, clientY, fallbackDepthCm) =>
    sceneRenderer.screenToLaunchDepthCm(clientX, clientY, fallbackDepthCm),
  screenToBurstSkyDepthCm: (clientX, clientY, fallbackDepthCm) =>
    sceneRenderer.screenToBurstSkyDepthCm(clientX, clientY, fallbackDepthCm),
  onLiveDepthChange: (target, depthCm) => {
    // null ≡ "herdar" (undefined) no store; igual ao atual → no-op silencioso.
    if (readStoredDepthCm(target) === (depthCm ?? undefined)) return;
    if (!depthSessionCapturedEntry && depthSessionTarget) {
      undoHistory.capture(
        store.getProject(),
        target.kind === 'layer'
          ? target.plane === 'burst'
            ? `ajustar explosão de "${target.layerName}"`
            : `ajustar profundidade de "${target.layerName}"`
          : target.plane === 'burst'
            ? 'ajustar profundidade de explosão do projeto'
            : 'ajustar profundidade do projeto'
      );
      depthSessionCapturedEntry = undoHistory.peek();
    }
    applyLiveDepthChange(target, depthCm);
  },
  onModeChange: (active) => {
    if (active) {
      stopHoldBarrage();
    } else {
      skyOverlay.refreshLayout();
      syncBuilderSkyToPlayhead(false);
      if (depthSessionTarget && depthSessionCapturedEntry) {
        if (readStoredDepthCm(depthSessionTarget) === depthSessionBaselineCm) {
          // Sessão net-zero (Cancelar/voltar ao valor inicial) → sem entrada.
          if (undoHistory.peek() === depthSessionCapturedEntry) {
            undoHistory.undo();
          }
        }
      }
      depthSessionTarget = null;
      depthSessionBaselineCm = undefined;
      depthSessionCapturedEntry = null;
    }
  },
});

function closeAllEditorPopovers(): void {
  topBar.closeAllPopovers();
  timeline.closePopovers();
  settingsModal.close();
  if (cueContextMenu.isOpen()) {
    cueContextMenu.close(false);
  }
}

function startVisualDepthDrag(target: DepthDragTarget): void {
  if (appMode !== 'builder') return;
  closeAllEditorPopovers();
  if (cameraController.isActive()) {
    cameraController.setActive(false);
  }
  depthSessionTarget = target;
  depthSessionBaselineCm = readStoredDepthCm(target);
  depthSessionCapturedEntry = null;
  launchDepthOverlay.start(target);
}

function syncSandboxCameraButtons(active: boolean, isCustom: boolean): void {
  if (sandboxCameraBtn) {
    sandboxCameraBtn.classList.toggle('active', active);
    sandboxCameraBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  if (sandboxCameraResetBtn) {
    sandboxCameraResetBtn.hidden = !isCustom;
  }
}

const cameraController = new CameraController3D(canvas, appEl, {
  getScenario: () => store.getProject().settings.scenario,
  isAllowed: () => appMode !== 'play-show',
  onLivePoseChange: (pose) => {
    sceneRenderer.applyCameraPose(pose);
    if (!cameraController.isActive()) {
      skyOverlay.refreshLayout();
    }
  },
  onCommitPose: (pose) => {
    const currentCamera = store.getProject().settings.camera;
    if (pose === null && currentCamera === undefined) return; // Commit redundante → no-op.
    captureGestureEdit(
      pose === null ? 'redefinir câmera 3D' : 'mover câmera 3D'
    );
    store.updateSettings({ camera: pose });
  },
  onModeChange: (active, isCustom) => {
    if (active) {
      if (launchDepthOverlay.isActive()) {
        launchDepthOverlay.cancelAndClose();
      }
      closeAllEditorPopovers();
    }
    topBar.syncCameraControls(active, isCustom);
    syncSandboxCameraButtons(active, isCustom);
    skyOverlay.setCameraModeActive(active);
    if (active) {
      stopHoldBarrage();
    } else {
      skyOverlay.refreshLayout();
    }
  },
});

sandboxCameraBtn?.addEventListener('click', () => {
  cameraController.toggle();
});

// Feature 023 (T011): Modo Teste session-only ascent toggles (FR-007) — nunca tocam o show.
const sandboxAscentPanel = new SandboxAscentPanel('#sandbox-controls', () => {
  // state is read per launch (triggerSandboxLaunch); no engine sync needed here.
});

sandboxCameraResetBtn?.addEventListener('click', () => {
  cameraController.resetToDefault();
});

const sandboxVisualPanel = new SandboxVisualPanel({
  toggleBtn: sandboxVisualBtn,
  panelEl: sandboxVisualPopover,
  onChange: (grade) => {
    if (appMode === 'sandbox') {
      sceneRenderer.setVisualColorAdjust(grade.rocket, grade.firework);
    }
  },
});

let sidebarDragPayload: { type: FireworkTypeId; color: ColorPaletteId } | null = null;

function getBuilderPlayheadSec(): number {
  return playback.getState() === 'stopped'
    ? store.getProject().view.playheadSec
    : playback.getCurrentTime();
}

function updateSidebarDragPreview(
  clientX: number,
  clientY: number,
  altKey: boolean
): void {
  timeline.updateExternalDrag(clientX, clientY, altKey);
  if (!sidebarDragPayload) {
    skyOverlay.hideDropPreview();
    return;
  }
  if (skyOverlay.isPointInOpenSky(clientX, clientY)) {
    const picked = skyOverlay.pickStageNormalized(clientX, clientY);
    if (!picked.valid) {
      skyOverlay.showOffStageDropPreview(clientX, clientY);
      return;
    }
    const project = store.getProject();
    const startTime = snapTime(
      getBuilderPlayheadSec(),
      project.view.snapEnabled,
      project.view.zoomPxPerSec,
      altKey
    );
    skyOverlay.showDropPreview(
      picked.nx,
      picked.ny,
      sidebarDragPayload.type,
      sidebarDragPayload.color,
      startTime,
      sidebarDragPayload.color === 'custom' ? activeCustomColorHex : undefined,
      clientX,
      clientY
    );
  } else {
    skyOverlay.hideDropPreview();
  }
}

const sidebar = new Sidebar({
  onSelectType: (id) => {
    activeType = id;
  },
  onSelectColor: (id, customColorHex) => {
    activeColor = id;
    if (customColorHex) activeCustomColorHex = customColorHex;
  },
  onToggleMute: () => {
    const muted = audio.toggleMute();
    if (muted !== store.getProject().settings.muted) {
      captureGestureEdit(muted ? 'ativar mudo' : 'desativar mudo');
      store.updateSettings({ muted });
    }
    topBar.setMuted(muted);
    return muted;
  },
  onToggleWater: (enabled) => {
    if (enabled !== store.getProject().settings.waterEnabled) {
      captureGestureEdit(
        enabled ? 'ativar reflexos na água' : 'desativar reflexos na água'
      );
    }
    sceneRenderer.setWaterEnabled(enabled);
    store.updateSettings({ waterEnabled: enabled });
  },
  isShortcutsDisabled: () =>
    appMode === 'play-show' ||
    cameraController.isActive() ||
    launchDepthOverlay.isActive() ||
    settingsModal.isOpen(),
  isDragEnabled: () =>
    appMode === 'builder' &&
    !cameraController.isActive() &&
    !launchDepthOverlay.isActive() &&
    !settingsModal.isOpen(),
  onDragStart: (type, color, clientX, clientY) => {
    sidebarDragPayload = { type, color };
    timeline.startExternalDrag(type, color);
    updateSidebarDragPreview(clientX, clientY, false);
  },
  onDragMove: (clientX, clientY, altKey) => {
    updateSidebarDragPreview(clientX, clientY, altKey);
  },
  onDragEnd: (clientX, clientY, altKey) => {
    const payload = sidebarDragPayload;
    sidebarDragPayload = null;
    skyOverlay.hideDropPreview();
    const droppedOnTimeline = timeline.finishExternalDrag(clientX, clientY, altKey);
    if (!droppedOnTimeline && payload && skyOverlay.isPointInOpenSky(clientX, clientY)) {
      const picked = skyOverlay.pickStageNormalized(clientX, clientY);
      if (!picked.valid) {
        toast.showToast(
          'Câmera apontada para fora do palco de fogos. Gire para o mar ou redefina a câmera.',
          'warning',
          4600,
          {
            label: 'Redefinir câmera',
            onClick: () => cameraController.resetToDefault(),
          }
        );
        return;
      }
      const project = store.getProject();
      const startTime = snapTime(
        getBuilderPlayheadSec(),
        project.view.snapEnabled,
        project.view.zoomPxPerSec,
        altKey
      );
      const dur = estimateTotalDuration(payload.type, picked.ny);
      // T020 / FR-005 (regra unificada): o drop da biblioteca pelo céu mira a
      // CAMADA ATIVA da aba — cria faixa se necessário, sem pular camadas.
      const alloc = store.findTrackForSkyDrop(
        startTime,
        dur,
        store.getActiveLayerId() ?? undefined
      );
      const captured = captureGestureEdit('adicionar elemento no céu');
      if (
        !store.addCue({
          trackId: alloc.trackId,
          type: payload.type,
          colorPalette: payload.color,
          customColorHex:
            payload.color === 'custom' ? activeCustomColorHex : undefined,
          startTime,
          x: picked.nx,
          y: picked.ny,
          cueDurationSec: dur,
        })
      ) {
        discardGestureCapture(captured);
      }
      // Sem toast de fallback: com a regra unificada (T020) o drop sempre mira
      // a camada ativa — se ela está oculta, o fogo permanece nela, e soltar
      // em camada oculta é permitido por escolha explícita da aba (spec
      // Assumptions; os marcadores no céu mantêm o selo "Camada oculta").
    }
  },
  onDragCancel: () => {
    sidebarDragPayload = null;
    skyOverlay.hideDropPreview();
    timeline.cancelExternalDrag();
  },
});

// ---------------------------------------------------------------------------
// Feature 014 / T012 — Audio stash panel mounted in the SAME sidebar container
// (contracts §2). While the active layer is `kind === 'audio'` the fireworks
// library hides (CSS class) and the stash panel takes over; drops land ONLY on
// the panel (FR-005). The kind derives from activeLayerId — no new state.
// ---------------------------------------------------------------------------
const audioStashPanel = new AudioStashPanel(
  document.getElementById('sidebar')!,
  {
    onFilesPicked: (files) => {
      void handleImportAudioFiles(files);
    },
    onDeleteAsset: (assetId) => {
      handleDeleteAudioAsset(assetId);
    },
    onAssetDragStart: (assetId, clientX, clientY) => {
      timeline.startExternalAudioDrag(assetId);
      timeline.updateExternalAudioDrag(clientX, clientY, false);
    },
    onAssetDragMove: (clientX, clientY, altKey) => {
      timeline.updateExternalAudioDrag(clientX, clientY, altKey);
    },
    onAssetDragEnd: (clientX, clientY, altKey) => {
      timeline.finishExternalAudioDrag(clientX, clientY, altKey);
    },
    onAssetDragCancel: () => {
      timeline.cancelExternalAudioDrag();
    },
  }
);

function syncAudioStashMode(project: ShowProject): void {
  const activeLayer = store.getLayerById(
    store.getActiveLayerId() ?? project.layers[0]?.id ?? ''
  );
  const audioMode = appMode === 'builder' && activeLayer?.kind === 'audio';
  document.getElementById('sidebar')!.classList.toggle('sidebar-audio-mode', audioMode);
  audioStashPanel.setActive(audioMode);
  if (audioMode) {
    // Feature 016 (T017/FR-003): derive the pending set from the LIVE blob
    // registry — an item is "sem conteúdo" when its blob is absent or empty
    // (data-model §1.1; normal state of a light `.fw` reopened without the
    // original files). Runs on every project change, so re-import by name and
    // undo clear/refresh the marking automatically.
    const blobs = store.getAudioBlobs();
    const pendingIds = new Set<string>();
    for (const asset of project.audioAssets ?? []) {
      const bytes = blobs.get(asset.blobId);
      if (!bytes || bytes.byteLength === 0) pendingIds.add(asset.id);
    }
    audioStashPanel.render(project, pendingIds);
  }
}

/**
 * Feature 019 (T008/R6): applies the project ascent-presentation settings to the engine.
 * The gates are read per launch/frame, so this is effective immediately on the next launches
 * in ANY mode (including sandbox/Test Mode — FR-006/FR-007), without restarting playback.
 */
function syncAscentPresentationToEngine(): void {
  const settings = store.getProject().settings;
  engine.setAscentPresentation({
    hideVisuals: settings.hideAscentVisuals === true,
    muteAudio: settings.muteLaunchAudio === true,
  });
}

function syncEngineAndSidebarFromProject(): void {
  const { settings, view } = store.getProject();
  sceneRenderer.setScenario(settings.scenario);
  sceneRenderer.setWaterEnabled(settings.waterEnabled);
  sidebar.setWaterEnabled(settings.waterEnabled);
  syncAscentPresentationToEngine();
  sidebar.setScenarioWaterOverride(
    getScenarioDefinition(settings.scenario).includesWaterSurface
  );
  cameraController.syncFromExternalPose(settings.camera);
  topBar.syncCameraControls(
    cameraController.isActive(),
    cameraController.isCustomPose()
  );
  syncSandboxCameraButtons(
    cameraController.isActive(),
    cameraController.isCustomPose()
  );
  audio.setMuted(settings.muted);
  audio.setMuteBurstAudio(settings.muteBurstAudio === true);
  audio.setVolume(settings.volumePct ?? 100); // Feature 021 / T009
  musicPlayer.setVolume(settings.volumePct ?? 100);
  sidebar.setMuted(settings.muted);
  topBar.setMuted(settings.muted);
  currentTimelineHeightPx = timeline.applyTimelineHeight(view.timelineHeightPx);
  syncDebugOverlayOffset();
  skyOverlay.refreshLayout();
}

/**
 * Feature 012 / T013: reapply the presentation state derived from settings
 * after an undo restores them (water surface, mute, camera pose). Scenario is
 * already resynced by the store subscriber; the free 3D camera is only pulled
 * from the restored project while it is not actively driving the view.
 */
function resyncSettingsSurfaceAfterUndo(): void {
  const { settings } = store.getProject();
  sceneRenderer.setWaterEnabled(settings.waterEnabled);
  sidebar.setWaterEnabled(settings.waterEnabled);
  syncAscentPresentationToEngine();
  audio.setMuted(settings.muted);
  audio.setMuteBurstAudio(settings.muteBurstAudio === true);
  audio.setVolume(settings.volumePct ?? 100); // Feature 021 / T009 (undo restaura o volume)
  musicPlayer.setVolume(settings.volumePct ?? 100);
  sidebar.setMuted(settings.muted);
  topBar.setMuted(settings.muted);
  if (!cameraController.isActive()) {
    cameraController.syncFromExternalPose(settings.camera);
    topBar.syncCameraControls(false, cameraController.isCustomPose());
    syncSandboxCameraButtons(false, cameraController.isCustomPose());
  }
}

function setAppMode(next: AppMode): void {
  appMode = next;
  simAccumulator = 0;
  previewOverrideCueId = null;
  if (next !== 'builder') {
    if (launchDepthOverlay.isActive()) {
      launchDepthOverlay.cancelAndClose();
    }
    closeAllEditorPopovers();
    // Feature 020 — heatmap is builder-only (FR-008); local state is preserved.
    heatmapOverlay.setVisible(false);
  }
  if (next === 'sandbox') {
    const grade = sandboxVisualPanel.getGrade();
    sceneRenderer.setVisualColorAdjust(grade.rocket, grade.firework);
  } else {
    sandboxVisualPanel.close();
    const s = store.getProject().settings;
    sceneRenderer.setVisualColorAdjust(
      s.rocketGrade ?? { brightnessPct: 35, contrastPct: 60, saturationPct: 40 },
      s.fireworkGrade ?? { brightnessPct: 120, contrastPct: 40, saturationPct: 120 }
    );
  }
  if (next === 'play-show') {
    cameraController.setActive(false);
  }
  // Music-sync: builder preview and play-show both cap the speed-of-sound travel
  // delay so distant bursts stay locked to the visual/musical timeline during
  // editing and presentation; only sandbox keeps the authentic acoustic lag.
  // Distance attenuation is unaffected either way.
  audio.setAcousticDelayCap(next === 'sandbox' ? null : ACOUSTIC_MAX_DELAY);
  engine.setDeterministicMode(next !== 'sandbox');
  // Feature 023 (T011/FR-007): sandbox ignores project/layer/cue ascent decisions —
  // always start visible+audible with session-only toggles; other modes keep the
  // feature-019 global sync.
  if (next === 'sandbox') {
    sandboxAscentPanel.resetToDefaults();
    engine.setAscentPresentation({ hideVisuals: false, muteAudio: false });
  } else {
    syncAscentPresentationToEngine();
  }
  appEl.classList.remove('mode-builder', 'mode-sandbox', 'mode-play-show');
  appEl.classList.add(`mode-${next}`);
  sidebar.setMode(next);
  syncAudioStashMode(store.getProject());
  stopHoldBarrage();
  if (next === 'builder') {
    // Feature 020 — restore the heatmap overlay when returning to the planner.
    if (heatmapState.enabled) {
      heatmapOverlay.setVisible(true);
      refreshHeatmap();
    }
    requestAnimationFrame(() => {
      topBar.syncMeasuredHeight();
      currentTimelineHeightPx = timeline.reclampTimelineHeight();
      syncDebugOverlayOffset();
      skyOverlay.refreshLayout();
      syncBuilderSkyToPlayhead(true);
    });
  } else {
    syncDebugOverlayOffset();
  }
  mcpBridge.notifyStatusChange();
}

function handlePlayPreviewToggle(): void {
  if (appMode !== 'builder') return;
  previewOverrideCueId = null;
  const st = playback.getState();
  if (st === 'playing') {
    playback.pause();
    simAccumulator = 0;
    store.updateView({ playheadSec: playback.getCurrentTime() });
    return;
  }
  if (st === 'paused') {
    musicPlayer.stopPreview(); // FR-018: guided playback cancels isolated audition.
  audio.unlock();
    simAccumulator = 0;
    const project = store.getProject();
    // Ensure deterministic engine matches current playhead before resuming
    engine.seekShowToTime(
      getPreviewVisibleCues(project),
      playback.getCurrentTime(),
      false,
      resolveCueDepthForProject,
      resolveAscentForProject
    );
    playback.resume(project);
    anchorPlaybackClockNow();
    return;
  }

  const project = store.getProject();
  // Elementos em geral: fogos OU músicas bastam para iniciar (feature 014).
  if (project.cues.length === 0 && (project.audioCues?.length ?? 0) === 0) {
    toast.showToast(
      'Adicione pelo menos um fogo ou uma música na timeline antes de pré-visualizar.',
      'warning'
    );
    return;
  }

  musicPlayer.stopPreview(); // FR-018: guided playback cancels isolated audition.
  audio.unlock();
  simAccumulator = 0;
  const startAt =
    project.view.playheadSec >= project.durationSec ? 0 : project.view.playheadSec;
  const visibleCues = getPreviewVisibleCues(project);
  // Pre-reconstruct cues that started strictly before startAt silently;
  // cues starting exactly at startAt will fire with audio via startPreview()
  const priorCues = visibleCues.filter((c) => c.startTime < startAt - 1e-6);
  if (priorCues.length > 0) {
    engine.seekShowToTime(priorCues, startAt, true, resolveCueDepthForProject, resolveAscentForProject);
  } else {
    engine.reset(Math.round(startAt / FIXED_SIM_DT) * FIXED_SIM_DT);
  }

  const started = playback.startPreview(project, startAt);
  if (started) {
    anchorPlaybackClockNow();
  }
  if (!started) {
    toast.showToast(
      'Todos os elementos (fogos e músicas) estão em camadas desativadas. Ative o ícone de olho de pelo menos uma camada.',
      'warning'
    );
    syncBuilderSkyToPlayhead(true);
  }
}

function handleStopPreview(): void {
  if (playback.getMode() !== 'preview') return;
  simAccumulator = 0;
  previewOverrideCueId = null;
  const origin = playback.stop();
  store.updateView({ playheadSec: origin });
  timeline.setPlayheadFast(origin);
  topBar.updateTimeReadout(origin);
  topBar.syncPlaybackState('stopped');
  skyOverlay.updatePlayhead(origin);
  syncBuilderSkyToPlayhead(true);
}

function startPlayShow(): void {
  const project = store.getProject();
  // Elementos em geral: fogos OU músicas bastam para apresentar (feature 014).
  if (project.cues.length === 0 && (project.audioCues?.length ?? 0) === 0) {
    toast.showToast(
      'Adicione pelo menos um fogo ou uma música na timeline antes de apresentar o show.',
      'warning'
    );
    return;
  }

  if (playback.isRunning()) {
    playback.stop();
  }

  // Validate active cues before hiding HUD
  const started = playback.startPlayShow(project);
  if (!started) {
    toast.showToast(
      'Todos os elementos (fogos e músicas) estão em camadas desativadas. Ative o ícone de olho de pelo menos uma camada.',
      'warning'
    );
    return;
  }

  preShowPlayheadSec = project.view.playheadSec;
  playback.stop();
  playback.setFireworkOffsetMs(0);
  engine.reset();
  musicPlayer.stopPreview(); // FR-018: guided playback cancels isolated audition.
  audio.unlock();
  toast.setEscConfirmationVisible(false);
  escGuard.activate();
  ensurePlayShowBar(); // Feature 021 / T006: transport bar revealed on entry.
  playShowBar?.syncOffset(0);
  setAppMode('play-show');

  if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
    void document.documentElement.requestFullscreen().catch(() => {
      // Fullscreen may be blocked in headless or restricted contexts; HUD-less mode still runs
    });
  }

  playback.startPlayShow(project);
  if (playback.getFireworkTimeSec() > 0) {
    rebuildPlayShowSky(project, playback.getFireworkTimeSec());
  }
  anchorPlaybackClockNow();
}

function exitPlayShow(): void {
  if (appMode !== 'play-show') return;
  escGuard.deactivate();
  toast.setEscConfirmationVisible(false);
  playback.stop();
  playback.setFireworkOffsetMs(0);
  engine.reset();
  disposePlayShowBar(); // Feature 021 / T006: bar is play-show-only.
  setAppMode('builder');

  if (document.fullscreenElement && document.exitFullscreen) {
    exitingFullscreenProgrammatically = true;
    void document
      .exitFullscreen()
      .catch(() => {})
      .finally(() => {
        window.setTimeout(() => {
          exitingFullscreenProgrammatically = false;
        }, 120);
      });
  }

  store.updateView({ playheadSec: preShowPlayheadSec });
  timeline.setPlayheadFast(preShowPlayheadSec);
  topBar.updateTimeReadout(preShowPlayheadSec);
  topBar.syncPlaybackState('stopped');
  skyOverlay.updatePlayhead(preShowPlayheadSec);
  skyOverlay.refreshLayout();
}

function handlePlayShowEscape(): void {
  if (appMode !== 'play-show') return;
  const action = escGuard.handleEscape(performance.now());
  if (action === 'confirm') {
    toast.setEscConfirmationVisible(true);
  } else if (action === 'exit') {
    exitPlayShow();
  }
}

// ---------------------------------------------------------------------------
// Feature 021 / T005 — Play Show transport commands (Space/←/→ + bar buttons).
// Seek rebuilds the sky deterministically via engine.seekShowToTime (silent,
// < 100 ms) and clamps to computeTotalShowDurationSec (R2). Pause/resume audio
// freeze lives in onStateChange (R3); finished-dark restart clears the sky.
// ---------------------------------------------------------------------------

/** Rebuilds the Play Show sky deterministically at the effective firework time. */
function rebuildPlayShowSky(project: ShowProject, cueTimeSec: number): void {
  if (cueTimeSec <= 0) {
    engine.reset(0);
    return;
  }
  engine.seekShowToTime(
    getVisibleShowCues(project),
    cueTimeSec,
    true,
    resolveCueDepthForProject,
    resolveAscentForProject
  );
}

let lastLiveSyncRebuildMs = 0;

/** Live firework-vs-music sync offset (-5000..+5000 ms) from the Play Show dock.
 * Music playback continues uninterrupted; only the firework timeline shifts. */
function handlePlayShowSyncOffset(offsetMs: number, commit: boolean): void {
  if (!import.meta.env.DEV || appMode !== 'play-show') return;
  const cueTime = playback.setFireworkOffsetMs(offsetMs);
  const now = performance.now();
  if (!commit && now - lastLiveSyncRebuildMs < 75) return;
  lastLiveSyncRebuildMs = now;
  simAccumulator = 0;
  rebuildPlayShowSky(store.getProject(), cueTime);
}

/** Toggle pause/resume; from finished-dark, Space/Play restarts at 0.0s (T008). */
function handlePlayShowTogglePause(): void {
  if (appMode !== 'play-show') return;
  const state = playback.getState();
  if (state === 'finished-dark') {
    playback.restartFromStart();
    anchorPlaybackClockNow();
    simAccumulator = 0;
    rebuildPlayShowSky(store.getProject(), playback.getFireworkTimeSec());
    audio.unlock();
    return;
  }
  if (state === 'paused') {
    playback.resume(store.getProject());
    anchorPlaybackClockNow();
    return;
  }
  playback.pause();
}

/** Seeks ±delta seconds clamped to [0, total]; rebuilds the sky silently. */
function handlePlayShowSeekBy(deltaSec: number): void {
  if (appMode !== 'play-show') return;
  const project = store.getProject();
  const totalSec = computeTotalShowDurationSec(project);
  const target = Math.max(0, Math.min(playback.getCurrentTime() + deltaSec, totalSec));
  playback.seekShow(target);
  anchorPlaybackClockNow();
  simAccumulator = 0;
  rebuildPlayShowSky(project, playback.getFireworkTimeSec());
}

/** Live preview de volume durante arrastos (dock do Play Show E dropdown da
 * TopBar): alcança os DOIS consumidores diretamente (Web Audio), SEM store —
 * nada de timeline.render / autosave / bridge MCP por pointermove (o drag roda
 * liso na taxa do evento). O commit final passa pelo store como sempre. */
function previewLiveVolume(pct: number): void {
  const settings = store.getProject().settings;
  // Q8 ao vivo: subir acima de 0 partindo de mutado dá preview desmutado.
  const unmutingPreview = settings.muted && pct > 0 && pct > (settings.volumePct ?? 100);
  audio.setVolume(pct);
  musicPlayer.setVolume(pct);
  audio.setMuted(settings.muted && !unmutingPreview);
  musicPlayer.setMuted(settings.muted && !unmutingPreview);
}

// ---------------------------------------------------------------------------
// Feature 021 / T007 — scrubbing na barra (Q7/R3): durante o arrasto o áudio
// silencia e o avanço automático pausa (playback.pause quando ativo); a cada
// movimento o céu é reconstruído via engine.seekShowToTime. No release o estado
// anterior é restaurado: resume() devolve pausedFromState e re-sincroniza os
// blocos de música na nova posição (stopAllBlocks se t passou do fim do áudio).
// ---------------------------------------------------------------------------
const playShowScrub = { active: false, wasPlaying: false };

function handlePlayShowScrubStart(): void {
  if (appMode !== 'play-show' || playShowScrub.active) return;
  const state = playback.getState();
  playShowScrub.wasPlaying =
    state === 'playing' || state === 'waiting-clear' || state === 'waiting-loop-delay';
  if (playShowScrub.wasPlaying) playback.pause(); // congela o avanço automático
  playShowScrub.active = true;
  audio.setMuted(true);
  musicPlayer.setMuted(true);
  playShowBar?.setScrubbing(true);
}

function handlePlayShowScrubMove(timeSec: number): void {
  if (!playShowScrub.active) return;
  const project = store.getProject();
  playback.seekShow(timeSec); // clamp + consumo silencioso de cues passados
  simAccumulator = 0;
  rebuildPlayShowSky(project, playback.getFireworkTimeSec());
  playShowBar?.syncTime(playback.getCurrentTime(), project);
}

function handlePlayShowScrubEnd(): void {
  if (!playShowScrub.active) return;
  playShowScrub.active = false;
  const projectMuted = store.getProject().settings.muted;
  audio.setMuted(projectMuted);
  musicPlayer.setMuted(projectMuted);
  playShowBar?.setScrubbing(false);
  if (playShowScrub.wasPlaying) {
    playback.resume(store.getProject()); // retoma a fase + re-sync de blocos
    anchorPlaybackClockNow();
  }
  simAccumulator = 0;
}

// ---------------------------------------------------------------------------
// Feature 021 / T011 — volume no Play Show (FR-005, Q8): setas ↑/↓ (passo 5)
// e arrasto da barra. Subir acima de 0 partindo de mutado DESMUTA na mesma
// alteração; já em 100% mutado, ↑ mantém o mudo; ↓/arrasto até 0 também
// mantém. O mudo nunca sobrescreve o nível salvo (volumePct).
// ---------------------------------------------------------------------------

function applyPlayShowVolume(nextPct: number, commit = true): void {
  const settings = store.getProject().settings;
  const prevPct = settings.volumePct ?? 100;
  const clamped = Math.min(100, Math.max(0, Math.round(nextPct)));
  if (!commit) {
    // Arrasto em curso: preview ao vivo direto nos consumidores de Web Audio
    // (sem store — timeline.render/autosave/bridge não rodam por pointermove).
    previewLiveVolume(clamped);
    return;
  }
  // Q8: nextPct > prevPct && nextPct > 0 partindo de mutado ⇒ unmute na
  // mesma alteração; ↑ já em 100% mutado, ↓/arrasto até 0 e demais casos
  // mantém o estado de mudo atual (o mudo nunca sobrescreve volumePct).
  const shouldUnmute = settings.muted && clamped > prevPct && clamped > 0;
  if (clamped === prevPct && !shouldUnmute) return;
  captureGestureEdit('ajustar volume');
  store.updateSettings(shouldUnmute ? { volumePct: clamped, muted: false } : { volumePct: clamped });
}

function handlePlayShowVolumeDelta(delta: number): void {
  if (appMode !== 'play-show') return;
  const prevPct = store.getProject().settings.volumePct ?? 100;
  applyPlayShowVolume(prevPct + delta); // teclado = commit imediato
}

function handlePlayShowToggleMute(): void {
  if (appMode !== 'play-show') return;
  const muted = !store.getProject().settings.muted;
  captureGestureEdit(muted ? 'ativar mudo' : 'desativar mudo');
  store.updateSettings({ muted });
}

function triggerBrowserDownload(buffer: ArrayBuffer, filename: string): void {
  // Feature 016 (FR-006): respect the received extension (.fw OR .fwc) instead
  // of forcing a `.fw` suffix; only append when the name has no known extension.
  const safeName = /\.(fw|fwc)$/i.test(filename)
    ? filename
    : `${filename}.fw`;
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function writeToFileHandle(
  handle: WritableFileHandleLike,
  buffer: ArrayBuffer
): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(new Blob([buffer], { type: 'application/octet-stream' }));
  await writable.close();
}

/**
 * Feature 016 (FR-016/SC-010): assets in the stash WITHOUT content (blob absent
 * or `byteLength === 0` — data-model §1.1 invariant, e.g. a light `.fw` reopened
 * without the original files). Names are derived from the live blob registry.
 */
function findAudioAssetsWithoutContent(): string[] {
  const project = store.getProject();
  const blobs = store.getAudioBlobs();
  const pending: string[] = [];
  for (const asset of project.audioAssets ?? []) {
    const bytes = blobs.get(asset.blobId);
    if (!bytes || bytes.byteLength === 0) pending.push(asset.name);
  }
  return pending;
}

/**
 * Feature 016 (FR-016): never write a silently-incomplete `.fwc`. Lists the
 * pending items and offers "Prosseguir mesmo assim" (writes with them marked as
 * pending) or cancel (reimport first). Resolves true when the user accepts.
 * `format` lets callers scope the guard: a light `.fw` legitimately omits the
 * audio bytes (FR-003), so it never triggers this warning.
 */
async function confirmIncompleteFwcSave(
  format?: SaveFormat
): Promise<boolean> {
  if (format === 'fw') return true; // FR-016 applies only to `.fwc`.
  const pending = findAudioAssetsWithoutContent();
  if (pending.length === 0) return true;
  const listed = pending.map((n) => `• ${n}`).join('\n');
  const choice = await toast.chooseAction(
    'Salvar .fwc incompleto',
    `Estas músicas não têm conteúdo embutido e serão gravadas como pendentes (o arquivo .fwc não as restaurará): ${listed} Reimporte os arquivos originais antes, ou prossiga mesmo assim.`,
    ['Prosseguir mesmo assim'],
    'Cancelar'
  );
  return choice === 'Prosseguir mesmo assim';
}

/**
 * Feature 016 (FR-001/FR-002): single encoding decision per save format —
 * `.fwc` embeds the live audio blobs; the light `.fw` never does. Used by both
 * "Salvar" and "Salvar como…" so semantics can never diverge between flows.
 */
function encodeProjectForFormat(
  project: ShowProject,
  format: SaveFormat
): ArrayBuffer {
  return format === 'fwc'
    ? encodeFwFile(project, store.getAudioBlobs())
    : encodeFwFile(project);
}

async function handleSaveFile(): Promise<void> {
  try {
    const project = store.getProject();
    // Feature 016 (FR-004): a never-saved project asks for the format BEFORE
    // writing; cancel (here or in later guards) aborts without mutating
    // `currentSaveFormat`, keeping the project "nunca salvo".
    let format: SaveFormat;
    if (currentSaveFormat === null) {
      const chosen = await chooseSaveFormat();
      if (!chosen) return;
      format = chosen;
    } else {
      format = currentSaveFormat;
    }
    // Feature 016 (FR-014/SC-007): saving a file that HAD embedded audio with
    // the light format would drop those songs from the file silently — confirm
    // BEFORE writing, in every save attempt (never silent audio loss).
    if (format === 'fw' && openedFileHadEmbeddedAudio) {
      const choice = await toast.chooseAction(
        'As músicas sairiam do arquivo',
        'Este show foi aberto de um arquivo com músicas embutidas. Salvar como projeto simples (.fw) grava o arquivo SEM o áudio: as músicas saem do arquivo (o show continua intacto; reimporte os arquivos originais para restaurá-las). Para preservar tudo, salve o pacote completo (.fwc).',
        ['Continuar', 'Salvar como .fwc'],
        'Cancelar'
      );
      if (choice === 'Salvar como .fwc') {
        await handleSaveFileAs('fwc');
        return;
      }
      // Cancelar / ESC aborta sem gravar nada (padrão US1 cenário 3).
      if (choice !== 'Continuar') return;
    }
    // FR-016: a complete package with pending items must warn BEFORE writing.
    if (!(await confirmIncompleteFwcSave(format))) return;
    // FR-001/FR-002: `.fwc` embeds audio bytes; the light `.fw` never does.
    const buffer = encodeProjectForFormat(project, format);
    if (currentFileHandle) {
      try {
        await writeToFileHandle(currentFileHandle, buffer);
        const savedName =
          currentFileHandle.name ?? buildSaveFilename(project.title, format);
        currentSaveFormat = format;
        if (format === 'fw') {
          // The file on disk no longer contains embedded audio after a confirmed light save.
          openedFileHadEmbeddedAudio = false;
        }
        await flushAndMarkSaved();
        toast.showToast(`Show salvo em ${savedName}`, 'success');
        return;
      } catch {
        // Fallback cleanly to download if handle permission was revoked
        currentFileHandle = null;
      }
    }

    const filename = buildSaveFilename(project.title, format);
    triggerBrowserDownload(buffer, filename);
    currentSaveFormat = format;
    if (format === 'fw') {
      openedFileHadEmbeddedAudio = false;
    }
    await flushAndMarkSaved();
    // FR-006: without a write handle the browser downloads a NEW copy instead
    // of overwriting on disk — say so discreetly.
    toast.showToast(
      `Nova cópia baixada: ${filename} (o arquivo original não foi sobrescrito)`,
      'success'
    );
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Não foi possível salvar o arquivo do show (.fw/.fwc).';
    toast.showToast(msg, 'error');
  }
}

async function handleSaveFileAs(preselectedFormat?: SaveFormat): Promise<void> {
  try {
    const project = store.getProject();
    // Feature 016 (T020/FR-007): "Salvar como…" SEMPRE pergunta formato +
    // destino em qualquer estado do projeto — o diálogo T007 é a fonte única
    // da verdade, pulado apenas quando `preselectedFormat` veio da confirmação
    // de descarte FR-014 (T016), que já escolheu ".fwc" de propósito.
    const format = preselectedFormat ?? (await chooseSaveFormat());
    if (!format) return; // Cancelar aborta sem gravar nem alterar o projeto.
    const ext = SAVE_FORMAT_EXTENSIONS[format];
    const suggestedName = buildSaveFilename(project.title, format);

    // Guards de conteúdo antes de gravar (mesma semântica do handleSaveFile).
    if (!(await confirmIncompleteFwcSave(format))) return;

    const winWithPicker = window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName?: string;
        types?: Array<{
          description: string;
          accept: Record<string, string[]>;
        }>;
      }) => Promise<WritableFileHandleLike>;
    };

    if (typeof winWithPicker.showSaveFilePicker === 'function') {
      try {
        const handle = await winWithPicker.showSaveFilePicker({
          suggestedName,
          // Contract §3.5: types RESTRITO apenas à extensão escolhida — impede
          // gravar conteúdo leve com `.fwc` ou vice-versa no seletor do SO.
          types: [
            {
              description: `Show Pirotécnico PyroLab (${ext})`,
              accept: { 'application/octet-stream': [ext] },
            },
          ],
        });
        // Se o usuário ainda assim alterar manualmente a extensão em
        // handle.name, revalida contra FR-014/FR-016 antes de gravar.
        const nameFormat = formatFromFileName(handle.name ?? suggestedName);
        if (nameFormat !== format) {
          if (!(await confirmIncompleteFwcSave(nameFormat))) return;
          // FR-014: o destino pode ser um arquivo com músicas embutidas — com
          // formato leve, confirmar antes de descartar (destino já escolhido,
          // então Continuar/Cancelar sem re-perguntar formato).
          if (nameFormat === 'fw' && openedFileHadEmbeddedAudio) {
            const choice = await toast.chooseAction(
              'As músicas sairiam do arquivo',
              'O destino escolhido tem extensão .fw e este show contém músicas: gravar como projeto simples remove o áudio do arquivo de destino (o show continua intacto). Para preservar tudo, cancele e escolha .fwc.',
              ['Continuar'],
              'Cancelar'
            );
            if (choice !== 'Continuar') return;
          }
        }
        const buffer = encodeProjectForFormat(project, nameFormat);
        await writeToFileHandle(handle, buffer);
        currentFileHandle = handle;
        // FR-008: commit `currentSaveFormat` ONLY after the save actually succeeds.
        currentSaveFormat = nameFormat;
        if (nameFormat === 'fw') {
          openedFileHadEmbeddedAudio = false;
        }
        await flushAndMarkSaved();
        toast.showToast(`Show salvo em ${handle.name ?? suggestedName}`, 'success');
        return;
      } catch (pickerErr) {
        if (
          pickerErr instanceof DOMException &&
          pickerErr.name === 'AbortError'
        ) {
          return;
        }
        // Fall through to inline filename prompt if picker is unavailable/blocked
      }
    }

    const chosen = await toast.promptText(
      `Salvar show como (${ext})`,
      `Informe o nome do novo arquivo ${ext} para salvar uma cópia deste show:`,
      suggestedName,
      'Salvar cópia',
      'Cancelar'
    );
    if (!chosen) return;
    const finalName = chosen.toLowerCase().endsWith(ext)
      ? chosen
      : `${chosen}${ext}`;
    const buffer = encodeProjectForFormat(project, format);
    currentFileHandle = null;
    triggerBrowserDownload(buffer, finalName);
    currentSaveFormat = format;
    if (format === 'fw') {
      openedFileHadEmbeddedAudio = false;
    }
    await flushAndMarkSaved();
    toast.showToast(`Show salvo em ${finalName}`, 'success');
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Não foi possível salvar o arquivo (.fw/.fwc).';
    toast.showToast(msg, 'error');
  }
}

interface OpenableFileHandle extends WritableFileHandleLike {
  getFile(): Promise<File>;
}

/**
 * Feature 016 (T014/FR-006): "Abrir existente…" com handle de escrita. O picker
 * roda DENTRO da user-activation do clique em `#tb-open-btn` (via callback
 * `onOpenFileRequest` do TopBar) — fora de `handleOpenFile(file)`, onde o
 * `<input type="file">` já consumiu a ativação. Cancelar (AbortError) é um
 * no-op; o caller só existe quando `showOpenFilePicker` está disponível.
 */
async function handleOpenFileWithPicker(): Promise<void> {
  const winWithPicker = window as unknown as {
    showOpenFilePicker?: (opts: {
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<OpenableFileHandle[]>;
  };
  if (typeof winWithPicker.showOpenFilePicker !== 'function') return;
  let handle: OpenableFileHandle;
  try {
    const handles = await winWithPicker.showOpenFilePicker({
      types: [
        {
          description: 'Show Pirotécnico PyroLab (.fw/.fwc)',
          accept: { 'application/octet-stream': ['.fw', '.fwc'] },
        },
      ],
    });
    const first = handles[0];
    if (!first) return;
    handle = first;
  } catch {
    // AbortError = usuário cancelou o picker; outras falhas do picker também
    // caem aqui silenciosamente — o fluxo legado (<input>/drag) segue disponível.
    return;
  }
  try {
    const file = await handle.getFile();
    // Regra 3 (FR-006): o handle de escrita + o formato do nome do arquivo
    // guiam os "Salvar" seguintes; o dirty-check acontece dentro de
    // handleOpenFile antes de aplicar o projeto carregado.
    await handleOpenFile(file, handle);
  } catch {
    toast.showToast(
      'Não foi possível ler o arquivo selecionado (.fw/.fwc).',
      'error'
    );
  }
}

/**
 * Feature 017 / T008 (research D5): shared full-open pipeline extracted from
 * `handleOpenFile` so the session-restore handler (T009) applies an already
 * decoded `{ project, audioBlobs }` with IDENTICAL semantics — engine reset,
 * audio cache cleanup, loadProject + autosave cancel, async audio decode +
 * timeline render, transient UI states, undo stack and sidebar sync.
 * Does NOT touch save-session memory (handle/format/embedded-audio) — those
 * belong to the file-opening flow only.
 */
function applyLoadedProject(loaded: ShowProject, audioBlobs: ReadonlyMap<string, Uint8Array>): void {
  if (playback.isRunning()) {
    playback.stop();
  }
  engine.reset();
  musicPlayer.dropCachedBuffer(); // Decoded buffers belong to the OLD project.
  lastCachedAudioBytesByAssetId.clear();
  store.loadProject(loaded, audioBlobs);
  // Feature 017 / T007: troca de show cancela pendência do autosave.
  cancelPendingAutosave();
  const assetsToDecode = loaded.audioAssets ?? [];
  if (assetsToDecode.length > 0) {
    for (const asset of assetsToDecode) {
      const bytes = audioBlobs.get(asset.blobId);
      if (bytes && bytes.byteLength > 0) {
        lastCachedAudioBytesByAssetId.set(asset.id, bytes);
      }
    }
    void (async () => {
      for (const asset of assetsToDecode) {
        const bytes = audioBlobs.get(asset.blobId);
        if (!bytes || bytes.byteLength === 0) continue;
        if (lastCachedAudioBytesByAssetId.get(asset.id) !== bytes) continue;
        const decoded = await musicPlayer.decode(bytes);
        if (lastCachedAudioBytesByAssetId.get(asset.id) !== bytes) continue;
        if ('buffer' in decoded) {
          musicPlayer.cacheBuffer(asset.id, decoded.buffer);
        }
      }
      if (appMode === 'builder') timeline.render(store.getProject());
    })();
  }
  clearTransientLayerUiStates();
  // T016 (FR-008): troca de show reinicia o histórico de undo. O mesmo
  // handler serve ao drag-and-drop de .fw (FileDropOverlay → handleOpenFile).
  undoHistory.clear();
  syncEngineAndSidebarFromProject();
}

/**
 * Feature 017 / T009: session-restore handler. Receives the ALREADY decoded
 * `{ project, audioBlobs }` from the boot check (no double decode of tens of
 * MB of audio) and applies the shared open pipeline. Clarification Q2=A: the
 * transient view state is reset to default and every layer is uncollapsed
 * BEFORE loading — authorial content stays intact (SC-004).
 */
function restoreLastSession(
  loaded: ShowProject,
  audioBlobs: ReadonlyMap<string, Uint8Array>
): void {
  loaded.view = createDefaultShowProject().view;
  for (const layer of loaded.layers) {
    layer.collapsed = false;
  }
  applyLoadedProject(loaded, audioBlobs);
  topBar.syncPlaybackState('stopped');
  toast.showToast(`Sessão anterior restaurada: "${loaded.title}".`, 'success');
}

async function handleOpenFile(
  file: File,
  writeHandle?: OpenableFileHandle | null
): Promise<void> {
  if (store.isDirty()) {
    const ok = await toast.confirmAction(
      'Descartar alterações não salvas?',
      'Você possui alterações não salvas no show atual. Deseja abrir o novo arquivo .fw/.fwc mesmo assim?',
      'Abrir arquivo',
      'Cancelar'
    );
    if (!ok) return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const { project: loaded, audioBlobs } = decodeFwFileWithBlobs(buffer);
    // Feature 016 (T014/data-model §3, regra 3): com handle do picker, o
    // handle de escrita + o formato derivado do NOME do arquivo abrem a sessão
    // ("Salvar" seguinte mantém o formato sem perguntar). Sem handle (input
    // file/drag-and-drop) o formato também vem do nome — só o handle fica nulo.
    currentFileHandle = writeHandle ?? null;
    currentSaveFormat = formatFromFileName(writeHandle?.name ?? file.name);
    openedFileHadEmbeddedAudio = false;
    for (const bytes of audioBlobs.values()) {
      if (bytes.byteLength > 0) {
        openedFileHadEmbeddedAudio = true;
        break;
      }
    }
    applyLoadedProject(loaded, audioBlobs);
    // Feedback pós-entrega 017: abrir um arquivo também passa a ser sessão
    // cacheada — gravação IMEDIATA (sem debounce) para que F5/fechamento logo
    // em seguida ofereça a restauração do show carregado.
    sessionAutosave.pendingSave = true;
    void runAutosaveWrite();
    writeStoredTimelineHeight(loaded.view.timelineHeightPx);
    topBar.syncPlaybackState('stopped');
    toast.showToast(`Show "${loaded.title}" carregado com sucesso.`, 'success');
  } catch (err) {
    const msg =
      err instanceof FwFileError
        ? err.message
        : 'Arquivo inválido: não foi possível abrir este arquivo .fw/.fwc.';
    toast.showToast(msg, 'error', 4800);
  }
}

async function handleNewShow(): Promise<void> {
  if (store.isDirty()) {
    const ok = await toast.confirmAction(
      'Iniciar novo show em branco?',
      'As alterações não salvas do show atual serão perdidas.',
      'Criar novo',
      'Cancelar'
    );
    if (!ok) return;
  }

  if (playback.isRunning()) {
    playback.stop();
  }
  currentFileHandle = null;
  // Feature 016 (data-model §3): a project switch resets the save-format memory.
  currentSaveFormat = null;
  openedFileHadEmbeddedAudio = false;
  engine.reset();
  const keptHeight = currentTimelineHeightPx;
  store.resetNew();
  // Feature 017 / T012 (FR-003/FR-006, edge case "Novo show em branco"): Novo
  // confirmado tem MESMO efeito de "Começar do zero" — limpa o cache da sessão
  // anterior e realinha o autosave (nenhum record residual até novas edições).
  cancelPendingAutosave();
  void clearSessionCache().catch(() => undefined);
  musicPlayer.dropCachedBuffer(); // Fresh project ⇒ empty decoded cache.
  lastCachedAudioBytesByAssetId.clear();
  // T016 (FR-008): novo show reinicia o histórico de undo.
  undoHistory.clear();
  store.updateView({ timelineHeightPx: keptHeight }, false);
  syncEngineAndSidebarFromProject();
  topBar.syncPlaybackState('stopped');
  toast.showToast('Novo show criado.', 'info', 2200);
}

/**
 * Feature 016 (T033 / FR-013 iv): Selective `musicPlayer` decoded-buffer cache
 * synchronization. Compares the bytes previously cached for each `assetId`
 * against the next project's blobs:
 * - removed asset  → `dropCachedBuffer(assetId)`
 * - changed bytes  → `dropCachedBuffer(assetId)` + async re-decode
 * - identical bytes → cached buffer preserved untouched (zero re-decode)
 */
const lastCachedAudioBytesByAssetId = new Map<string, Uint8Array>();

function audioBytesEqual(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function syncMusicPlayerCacheSelectively(nextProject: ShowProject): void {
  const blobs = store.getAudioBlobs();
  const nextAssets = nextProject.audioAssets ?? [];
  const nextAssetIds = new Set(nextAssets.map((a) => a.id));

  // 1. Drop buffers for removed assets.
  for (const prevAssetId of Array.from(lastCachedAudioBytesByAssetId.keys())) {
    if (!nextAssetIds.has(prevAssetId)) {
      musicPlayer.dropCachedBuffer(prevAssetId);
      lastCachedAudioBytesByAssetId.delete(prevAssetId);
    }
  }

  // 2. For present assets, drop & re-decode only those whose bytes changed.
  const toDecode: Array<{ assetId: string; bytes: Uint8Array }> = [];
  for (const asset of nextAssets) {
    const nextBytes = blobs.get(asset.blobId);
    const hasBytes = Boolean(nextBytes && nextBytes.byteLength > 0);
    const prevBytes = lastCachedAudioBytesByAssetId.get(asset.id);

    if (!hasBytes) {
      if (prevBytes !== undefined) {
        musicPlayer.dropCachedBuffer(asset.id);
        lastCachedAudioBytesByAssetId.delete(asset.id);
      }
      continue;
    }

    if (
      prevBytes !== undefined &&
      audioBytesEqual(prevBytes, nextBytes) &&
      musicPlayer.getCachedBuffer(asset.id) !== null
    ) {
      // Unchanged bytes and already cached: keep buffer untouched.
      continue;
    }

    musicPlayer.dropCachedBuffer(asset.id);
    lastCachedAudioBytesByAssetId.set(asset.id, nextBytes!);
    toDecode.push({ assetId: asset.id, bytes: nextBytes! });
  }

  if (toDecode.length > 0) {
    void (async () => {
      for (const item of toDecode) {
        // Guard against superseding project edits while decoding.
        if (lastCachedAudioBytesByAssetId.get(item.assetId) !== item.bytes) continue;
        const decoded = await musicPlayer.decode(item.bytes);
        if (lastCachedAudioBytesByAssetId.get(item.assetId) !== item.bytes) continue;
        if ('buffer' in decoded) {
          musicPlayer.cacheBuffer(item.assetId, decoded.buffer);
        }
      }
      if (appMode === 'builder') {
        const cur = store.getProject();
        timeline.render(cur);
        syncAudioStashMode(cur);
      }
    })();
  }
}

function handleUndoAiUpdate(): void {
  const snapshot = mcpBridge.popUndoSnapshot();
  if (!snapshot) return;
  if (playback.isRunning()) {
    playback.stop();
  }
  engine.reset();
  store.loadProject(snapshot.previousProject);
  // Feature 017 / T007: restore da ponte realinha o baseline do autosave.
  cancelPendingAutosave();
  // T016: o undo também é troca de estado — como `loadProject` não avança a
  // revisão, o cache já gravado com o estado da IA ficaria obsoleto; agenda a
  // regravação do projeto restaurado (mesmo padrão de `onApplyRemoteProject`).
  sessionAutosave.pendingSave = true;
  scheduleAutosaveWrite();
  syncMusicPlayerCacheSelectively(snapshot.previousProject);
  clearTransientLayerUiStates();
  // T016: o restore da ponte também é troca de estado — pilha local reinicia.
  undoHistory.clear();
  if (snapshot.previousDirty) {
    // Re-mark dirty subtly without losing edits
    store.updateView({ playheadSec: snapshot.previousProject.view.playheadSec }, true);
  }
  syncEngineAndSidebarFromProject();
  topBar.syncPlaybackState('stopped');
  mcpBridge.notifyManualEdit();
  toast.showToast('Alteração da IA desfeita.', 'info', 2600);
}

function handleMcpPreviewCommand(
  action: PreviewCommandAction,
  timeSec?: number
): PreviewCommandOutcome {
  if (appMode === 'play-show') {
    return {
      applied: false,
      reason: 'play-show-active',
      playheadSec: store.getProject().view.playheadSec,
      playbackState: playback.getState(),
    };
  }
  if (appMode !== 'builder') {
    return {
      applied: false,
      reason: 'not-in-builder-mode',
      playheadSec: store.getProject().view.playheadSec,
      playbackState: playback.getState(),
    };
  }

  const project = store.getProject();

  if (action === 'seek') {
    const target = Math.max(
      0,
      Math.min(project.durationSec, Number.isFinite(timeSec) ? timeSec! : 0)
    );
    previewOverrideCueId = null;
    simAccumulator = 0;
    store.updateView({ playheadSec: target });
    timeline.setPlayheadFast(target);
    topBar.updateTimeReadout(target);
    skyOverlay.updatePlayhead(target);
    if (playback.getMode() === 'preview') {
      playback.seekPreview(target, project);
      anchorPlaybackClockNow();
    }
    engine.seekShowToTime(
      getPreviewVisibleCues(project),
      target,
      false,
      resolveCueDepthForProject,
      resolveAscentForProject
    );
    return {
      applied: true,
      playheadSec: target,
      playbackState: playback.getState(),
    };
  }

  if (action === 'pause_preview') {
    if (playback.getState() === 'playing') {
      playback.pause();
    }
    return {
      applied: true,
      playheadSec: playback.getCurrentTime(),
      playbackState: playback.getState(),
    };
  }

  if (action === 'stop_preview') {
    handleStopPreview();
    return {
      applied: true,
      playheadSec: store.getProject().view.playheadSec,
      playbackState: playback.getState(),
    };
  }

  // play_preview — fogos OU músicas bastam para iniciar (feature 014).
  if (project.cues.length === 0 && (project.audioCues?.length ?? 0) === 0) {
    return {
      applied: false,
      reason: 'empty-show',
      playheadSec: project.view.playheadSec,
      playbackState: playback.getState(),
    };
  }

  const startAt =
    timeSec !== undefined && Number.isFinite(timeSec)
      ? Math.max(0, Math.min(project.durationSec, timeSec))
      : project.view.playheadSec;

  if (playback.isRunning()) {
    playback.stop();
  }
  simAccumulator = 0;
  previewOverrideCueId = null;
  store.updateView({ playheadSec: startAt });
  timeline.setPlayheadFast(startAt);
  topBar.updateTimeReadout(startAt);
  skyOverlay.updatePlayhead(startAt);

  const visibleCues = getPreviewVisibleCues(project);
  const priorCues = visibleCues.filter((c) => c.startTime < startAt - 1e-6);
  if (priorCues.length > 0) {
    engine.seekShowToTime(priorCues, startAt, true, resolveCueDepthForProject, resolveAscentForProject);
  } else {
    engine.reset(Math.round(startAt / FIXED_SIM_DT) * FIXED_SIM_DT);
  }

  musicPlayer.stopPreview(); // FR-018: guided playback cancels isolated audition.
  audio.unlock();
  const audioNeedsGesture = !audio.isUnlocked();
  const started = playback.startPreview(project, startAt);
  if (started) {
    anchorPlaybackClockNow();
  }
  if (!started) {
    return {
      applied: false,
      reason: 'no-visible-cues',
      playheadSec: startAt,
      playbackState: playback.getState(),
    };
  }
  if (audioNeedsGesture) {
    toast.showToast(
      'Prévia iniciada pela IA — clique na tela para liberar o áudio.',
      'info',
      4200
    );
  }
  return {
    applied: true,
    playheadSec: startAt,
    playbackState: playback.getState(),
    audioNeedsGesture,
  };
}

function buildAiInstallPrompt(pageHref: string): string {
  const guideUrl = new URL('mcp/install.md', pageHref).href;
  const bundleUrl = new URL('mcp/pyrolab-mcp.mjs', pageHref).href;
  return [
    `Instale e configure o servidor MCP do PyroLab seguindo exatamente as instruções em ${guideUrl}.`,
    `Pacote autossuficiente (zero npm install): ${bundleUrl}`,
    'Depois de configurar, valide a instalação chamando a ferramenta get_pyrolab_catalog e me avise quando estiver pronto para criarmos shows de fogos personalizados.',
  ].join('\n');
}

async function handleCopyAiInstallPrompt(): Promise<void> {
  const prompt = buildAiInstallPrompt(window.location.href);
  try {
    await navigator.clipboard.writeText(prompt);
    toast.showToast(
      'Prompt de instalação copiado! Cole no seu agente de IA local.',
      'success',
      3800
    );
  } catch {
    toast.showToast(
      'Não foi possível copiar automaticamente. Abra o link "Guia de instalação (.md)".',
      'warning',
      4200
    );
  }
}

const mcpBridge = new McpBridgeClient({
  getProject: () => store.getProject(),
  isDirty: () => store.isDirty(),
  getMode: () => appMode,
  getPlaybackState: () => playback.getState(),
  getPlayheadSec: () =>
    playback.isRunning() ? playback.getCurrentTime() : store.getProject().view.playheadSec,
  isAudioUnlocked: () => audio.isUnlocked(),
  onApplyRemoteProject: (nextProject, summaryLabel) => {
    if (playback.isRunning()) {
      playback.stop();
    }
    engine.reset();
    store.loadProject(nextProject);
    // Feature 017 (spec Assumption): mutações da Ponte MCP ao vivo contam
    // como autorais — cancela pendência antiga e agenda gravação do novo estado.
    cancelPendingAutosave();
    sessionAutosave.pendingSave = true;
    scheduleAutosaveWrite();
    syncMusicPlayerCacheSelectively(nextProject);
    clearTransientLayerUiStates();
    // T016 + data-model §3: apply remoto da ponte usa loadProject, logo a
    // pilha local de Ctrl+Z é reiniciada aqui (o "Desfazer" próprio da ponte
    // permanece via McpBridgeClient, FR-021).
    undoHistory.clear();
    syncEngineAndSidebarFromProject();
    topBar.syncPlaybackState('stopped');
    toast.showToast(`IA: ${summaryLabel}`, 'info', 6000, {
      label: 'Desfazer',
      onClick: handleUndoAiUpdate,
    });
  },
  getAudioBlobs: () => store.getAudioBlobs(),
  registerAudioBlob: (blobId, bytes, assetId) => {
    store.registerAudioBlob(blobId, bytes);
    const prevBytes = lastCachedAudioBytesByAssetId.get(assetId);
    if (
      prevBytes !== undefined &&
      audioBytesEqual(prevBytes, bytes) &&
      musicPlayer.getCachedBuffer(assetId) !== null
    ) {
      return;
    }
    musicPlayer.dropCachedBuffer(assetId);
    lastCachedAudioBytesByAssetId.set(assetId, bytes);
    void (async () => {
      if (lastCachedAudioBytesByAssetId.get(assetId) !== bytes) return;
      const decoded = await musicPlayer.decode(bytes);
      if (lastCachedAudioBytesByAssetId.get(assetId) !== bytes) return;
      if ('buffer' in decoded) {
        musicPlayer.cacheBuffer(assetId, decoded.buffer);
      }
      if (appMode === 'builder') {
        const cur = store.getProject();
        timeline.render(cur);
        syncAudioStashMode(cur);
      }
    })();
  },
  onAudioManifestReconciled: () => {
    if (appMode === 'builder') {
      const cur = store.getProject();
      timeline.render(cur);
      syncAudioStashMode(cur);
    }
  },
  onPreviewCommand: handleMcpPreviewCommand,
  onConnectionStateChange: (state, message) => {
    topBar.syncMcpState(state);
    if (message) {
      const variant =
        state === 'connected'
          ? 'success'
          : message.includes('inválido') || message.includes('não encontrado')
            ? 'warning'
            : 'info';
      toast.showToast(message, variant, 4200);
    }
  },
  onUndoStackChange: (count, latestLabel) => {
    topBar.syncMcpUndoState(count, latestLabel);
  },
});

const topBar = new TopBar({
  onTitleChange: (title) => {
    const prev = store.getProject().title;
    const captured = captureGestureEdit('renomear show');
    store.setTitle(title);
    if (captured && store.getProject().title === prev) {
      discardGestureCapture(true);
    }
  },
  onPlayPreviewToggle: handlePlayPreviewToggle,
  onStopPreview: handleStopPreview,
  onPlayShow: startPlayShow,
  onToggleLoop: (loopShow) => {
    if (loopShow === store.getProject().settings.loopShow) return;
    captureGestureEdit(loopShow ? 'ativar loop' : 'desativar loop');
    store.updateSettings({ loopShow });
  },
  onToggleMute: () => {
    const muted = audio.toggleMute();
    if (muted !== store.getProject().settings.muted) {
      captureGestureEdit(muted ? 'ativar mudo' : 'desativar mudo');
      store.updateSettings({ muted });
    }
    sidebar.setMuted(muted);
    return muted;
  },
  // Feature 021 / T010 (Q6/R6): arrasto do dropdown = preview ao vivo durante
  // o movimento (só os consumidores de áudio, SEM store) + UMA entrada de undo
  // no commit final (captureGestureEdit colapsa o gesto) + dirty automático.
  onVolumeChange: (pct, commit) => {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));
    if (!commit) {
      previewLiveVolume(clamped);
      return;
    }
    const prev = store.getProject().settings.volumePct ?? 100;
    if (clamped === prev) return;
    captureGestureEdit('ajustar volume');
    store.updateSettings({ volumePct: clamped });
  },
  onSelectScenario: (scenario) => {
    if (scenario === store.getProject().settings.scenario) return;
    captureGestureEdit('trocar cenário');
    store.updateSettings({ scenario });
    const nextSettings = store.getProject().settings;
    sceneRenderer.setScenario(nextSettings.scenario);
    sidebar.setScenarioWaterOverride(
      getScenarioDefinition(nextSettings.scenario).includesWaterSurface
    );
    cameraController.syncFromExternalPose(nextSettings.camera);
  },
  onToggleCameraMode: (active) => {
    cameraController.setActive(active);
  },
  onResetCamera: () => {
    cameraController.resetToDefault();
  },
  // Feature 020 — burst heatmap (builder only; ephemeral UI state, no undo/.fw).
  // The top-bar button opens/closes the panel; enabling happens via the panel's
  // Ativar/Desativar row (TopBar already mirrors its own button state).
  onHeatmapEnabledChange: (active) => {
    heatmapState.enabled = active;
    if (active) {
      heatmapOverlay.setView(heatmapState.view);
      heatmapOverlay.setVisible(true);
      refreshHeatmap();
    } else {
      heatmapOverlay.setVisible(false);
    }
  },
  onHeatmapViewChange: (view) => {
    heatmapState.view = view;
    heatmapOverlay.setView(view);
    refreshHeatmap();
  },
  onHeatmapScopeChange: (includeHiddenLayers) => {
    heatmapState.includeHiddenLayers = includeHiddenLayers;
    refreshHeatmap();
  },
  onHeatmapSensitivityChange: (pct) => {
    heatmapState.sensitivityPct = pct;
    heatmapOverlay.setSensitivity(pct);
    refreshHeatmap();
  },
  onHeatmapAreaChange: (pct) => {
    heatmapState.areaPct = pct;
    refreshHeatmap();
  },
  onEnterSandbox: () => {
    if (playback.isRunning()) {
      handleStopPreview();
    }
    engine.reset();
    hasLaunchedSandboxOnce = false;
    launchHint?.classList.remove('hidden');
    setAppMode('sandbox');
  },
  onReturnToBuilder: () => {
    engine.reset();
    setAppMode('builder');
    skyOverlay.refreshLayout();
  },
  onNewShow: () => {
    void handleNewShow();
  },
  onOpenFile: (file) => {
    void handleOpenFile(file);
  },
  // Feature 016 (T014): "Abrir existente…" — o picker (quando disponível) roda
  // na user-activation do clique. Sem showOpenFilePicker (ex.: Firefox) o
  // callback fica ABSENTE de propósito e o TopBar mantém o fallback
  // <input type="file"> + drag-and-drop.
  onOpenFileRequest:
    typeof (window as unknown as { showOpenFilePicker?: unknown })
      .showOpenFilePicker === 'function'
      ? () => {
          void handleOpenFileWithPicker();
        }
      : undefined,
  onSaveFile: () => {
    void handleSaveFile();
  },
  onSaveFileAs: () => {
    void handleSaveFileAs();
  },
  onOpenSettings: () => {
    if (appMode !== 'builder') return;
    if (cameraController.isActive()) {
      cameraController.setActive(false);
    }
    if (launchDepthOverlay.isActive()) {
      launchDepthOverlay.cancelAndClose();
    }
    timeline.closePopovers();
    settingsModal.open(store.getProject());
  },
  onMcpConnect: (port, pairingCode) => {
    void mcpBridge.connect(port, pairingCode);
  },
  onMcpDisconnect: () => {
    mcpBridge.disconnect(false);
  },
  onMcpUndoAiUpdate: handleUndoAiUpdate,
  onCopyAiInstallPrompt: () => {
    void handleCopyAiInstallPrompt();
  },
});

// Restore user's preferred timeline dock height without marking show dirty
const savedHeight = readStoredTimelineHeight();
if (savedHeight !== null) {
  store.updateView({ timelineHeightPx: savedHeight }, false);
}

// Sync initial state & reactive store rendering
activeType = sidebar.getSelectedType();
activeColor = sidebar.getSelectedColor();

store.subscribe((project, isDirty, changes) => {
  // Feature 022 / US1 — segmented reaction matrix (contracts/ui-perf-contracts.md §1):
  // purely visual emissions take fast paths instead of full panel rebuilds.
  const pureView =
    !changes.authorial &&
    !changes.structure &&
    !changes.settings &&
    !changes.audio;
  // Feature 022 convergence (T032): settings/audio-driven side effects run
  // only when the emit can carry them — pure view emits skip them entirely.
  if (!pureView || changes.settings) {
    sceneRenderer.setScenario(project.settings.scenario);
    // Feature 019 (T008): settings changes via store/bridge reach the engine immediately.
    syncAscentPresentationToEngine();
    sidebar.setScenarioWaterOverride(
      getScenarioDefinition(project.settings.scenario).includesWaterSurface
    );
    topBar.syncProject(project, isDirty);
    // Feature 014 — music mute mirrors the global setting (R5/FR-015).
    musicPlayer.setMuted(project.settings.muted);
    audio.setMuteBurstAudio(project.settings.muteBurstAudio === true);
    // Feature 021 / T009 — volume do projeto alcança os dois consumidores.
    audio.setVolume(project.settings.volumePct ?? 100);
    musicPlayer.setVolume(project.settings.volumePct ?? 100);
    topBar.setVolume(project.settings.volumePct ?? 100);
    topBar.syncCameraControls(
      cameraController.isActive(),
      cameraController.isCustomPose()
    );
    syncSandboxCameraButtons(
      cameraController.isActive(),
      cameraController.isCustomPose()
    );
  }
  // Feature 013 — prune removed layers from previewHiddenLayerIds and enforce
  // invariant: selectedLayerId !== null => selectedLayerId === activeLayerId.
  // (T032: gated on structure/activeLayer — pure selection/playhead emits skip it.)
  if (!pureView || changes.structure || changes.activeLayer) {
    const layerIdSet = new Set(project.layers.map((l) => l.id));
    for (const id of previewHiddenLayerIds) {
      if (!layerIdSet.has(id)) previewHiddenLayerIds.delete(id);
    }
    if (
      selectedLayerId !== null &&
      selectedLayerId !== store.getActiveLayerId()
    ) {
      selectedLayerId = null;
    }
  }
  // T032: the stash panel follows the active layer kind (view) plus any
  // authorial/structure/audio emit.
  if (!pureView || changes.activeLayer) {
    syncAudioStashMode(project);
  }

  if (pureView) {
    if (changes.timelineHeight) {
      // Dock height alone: CSS variable + ResizeObserver handle the stage; nothing to rebuild.
      return;
    }
    const needsClipRebuild = changes.zoomOrSnap || changes.activeLayer;
    if (needsClipRebuild) {
      timeline.render(project);
    } else if (changes.selection) {
      timeline.updateSelectionFast(project);
    }
    // T034 / FR-001: decoupled — the playhead cursor/readout refresh runs on
    // ANY playhead change (even batched with selection), while skyOverlay only
    // takes the full render path for non-playhead-only updates.
    if (changes.playhead) {
      timeline.setPlayheadFast(project.view.playheadSec);
      topBar.updateTimeReadout(project.view.playheadSec);
    }
    const playheadOnly =
      changes.playhead &&
      !changes.selection &&
      !changes.activeLayer &&
      !changes.zoomOrSnap;
    if (playheadOnly) {
      skyOverlay.updatePlayhead(project.view.playheadSec);
    } else {
      skyOverlay.render(project);
    }
    if (changes.selection && heatmapState.enabled) {
      // Heatmap scope follows the selection (cueIds priority).
      refreshHeatmap();
    }
    // T028 / FR-002: the engine seek only matters when the playhead moved —
    // pure selection/zoomOrSnap/activeLayer emits skip it entirely.
    if (
      changes.playhead &&
      appMode === 'builder' &&
      playback.getState() !== 'playing'
    ) {
      syncBuilderSkyToPlayhead(false);
    }
    return;
  }

  timeline.render(project);
  layerTabs.setPreviewHiddenLayerIds(previewHiddenLayerIds);
  layerTabs.applySelection(selectedLayerId);
  layerTabs.render(project);
  skyOverlay.render(project);
  settingsModal.syncProject(project);
  sceneRenderer.setLightStackGain((project.settings.lightStackPct ?? 75) / 100);
  if (appMode !== 'sandbox') {
    sceneRenderer.setVisualColorAdjust(
      project.settings.rocketGrade ?? { brightnessPct: 35, contrastPct: 60, saturationPct: 40 },
      project.settings.fireworkGrade ?? { brightnessPct: 120, contrastPct: 40, saturationPct: 120 }
    );
  }
  if (launchDepthOverlay.isActive()) {
    launchDepthOverlay.refresh();
  }
  // Feature 020 — recompute the burst heatmap on authorship/selection changes.
  refreshHeatmap();
  mcpBridge.notifyManualEdit();
  if (appMode === 'builder' && playback.getState() !== 'playing') {
    syncBuilderSkyToPlayhead(false);
  }
});

// =========================================================================
// Feature 017 — Autosave de sessão (scheduler invisível + flush)
// =========================================================================
// Gate autoral por `authorialRevision` (research D3): emits puramente visuais
// (updateView markDirty=false, toggleLayerCollapsed) nunca avançam a revisão,
// logo nunca agendam gravação — mesmo com dirty === true. `markSaved()` é
// imune: só uma escrita bem-sucedida limpa `pendingSave`.
const sessionAutosave = createSessionAutosaveState(store.getAuthorialRevision());
let autosaveDebounceTimer: number | null = null;
let inFlightAutosaveWrite: Promise<void> | null = null;
// Feedback pós-entrega 017 (leading-edge): F5 dentro da janela de debounce
// perdia o trabalho — a primeira alteração autoral após 2s de inatividade
// grava IMEDIATAMENTE; edições contínuas seguem com o debounce trailing de
// ~1s (SC-005: encode+IDB nunca roda a cada frame de arrasto).
const AUTOSAVE_LEADING_IDLE_MS = 2000;
let lastAutosaveWriteAt = 0;

function isQuotaExceededError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.code === 22)
  );
}

/**
 * Feature 022 / US4 (T018): dedicated autosave Web Worker client.
 * The .fw v11 encode + IndexedDB write run off the main thread; the main
 * thread only tracks WHICH blob ids were confirmed sent (immutable keys —
 * replacement creates a new blobId) so each request carries a small delta.
 * Falls back transparently to `setTimeout(0)` when `Worker` is unavailable.
 */
import type {
  AutosaveWorkerRequest,
  AutosaveWorkerResponse,
} from './show/autosaveWorker';

let autosaveWorker: Worker | null = null;
let autosaveWorkerBroken = false;
const pendingWorkerWrites = new Map<
  number,
  (response: AutosaveWorkerResponse) => void
>();
let nextAutosaveRequestId = 1;
/** Blob ids confirmed written by the worker cache (delta baseline). */
const sentAudioBlobIds = new Set<string>();

function getAutosaveWorker(): Worker | null {
  if (autosaveWorkerBroken) return null;
  if (autosaveWorker) return autosaveWorker;
  try {
    autosaveWorker = new Worker(
      new URL('./show/autosaveWorker.ts', import.meta.url),
      { type: 'module' }
    );
    autosaveWorker.onmessage = (event: MessageEvent<AutosaveWorkerResponse>) => {
      const response = event.data;
      if (response?.type !== 'write-result') return;
      const resolve = pendingWorkerWrites.get(response.requestId);
      if (!resolve) return;
      pendingWorkerWrites.delete(response.requestId);
      resolve(response);
    };
    autosaveWorker.onerror = () => {
      // Infra indisponível: degrada para o caminho síncrono agendado.
      autosaveWorkerBroken = true;
      // T030 / FR-007: settle TODAS as escritas em voo com um resultado de
      // erro — caso contrário `flushAndMarkSaved()` ficaria aguardando uma
      // promessa que nunca resolve. A mensagem roteia o catch para o
      // fallback transparente (isWorkerUnavailableError).
      const pending = [...pendingWorkerWrites.entries()];
      pendingWorkerWrites.clear();
      for (const [requestId, resolve] of pending) {
        resolve({
          type: 'write-result',
          requestId,
          revisionAtStart: 0,
          ok: false,
          isQuotaError: false,
          errorMessage: 'worker indisponível',
        });
      }
      autosaveWorker?.terminate();
      autosaveWorker = null;
    };
    return autosaveWorker;
  } catch {
    autosaveWorkerBroken = true;
    return null;
  }
}

/** Gravação via worker: resolve na resposta `write-result` correspondente. */
function runAutosaveWriteViaWorker(
  revisionAtStart: number
): Promise<{
  response: AutosaveWorkerResponse;
  /** Blob ids EFETIVAMENTE enviados nesta requisição (delta baseline). */
  sentBlobIds: string[];
  /** IDs deletados CONFIRMADOS pelo worker nesta escrita (para prune). */
  deleteAudioIds: string[];
}> {
  const worker = getAutosaveWorker();
  if (!worker) {
    return Promise.reject(new Error('worker indisponível'));
  }
  const project = store.getProject();
  const blobs = store.getAudioBlobs();
  const upsertAudioBlobs: Array<[string, Uint8Array]> = [];
  for (const [blobId, bytes] of blobs) {
    if (!sentAudioBlobIds.has(blobId)) upsertAudioBlobs.push([blobId, bytes]);
  }
  const deleteAudioIds = [...sentAudioBlobIds].filter((id) => !blobs.has(id));
  // T031 / FR-007: captura os keys enviados AGORA — blobs importados durante
  // a escrita em voo não estão neste request e NÃO podem avançar o baseline.
  const sentBlobIds = upsertAudioBlobs.map(([blobId]) => blobId);
  const requestId = nextAutosaveRequestId++;
  const request: AutosaveWorkerRequest = {
    type: 'write',
    requestId,
    revisionAtStart,
    schemaVersion: CACHE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    project,
    upsertAudioBlobs,
    deleteAudioIds,
  };
  return new Promise<{
    response: AutosaveWorkerResponse;
    sentBlobIds: string[];
    deleteAudioIds: string[];
  }>((resolve) => {
    pendingWorkerWrites.set(requestId, (response) =>
      resolve({ response, sentBlobIds, deleteAudioIds })
    );
    worker.postMessage(request);
  });
}

/** Encoda o payload .fw v11 COM bytes reais de áudio e grava o record único. */
function runAutosaveWrite(): Promise<void> {
  const revisionAtStart = store.getAuthorialRevision();
  const write = (async () => {
    try {
      // T015: snapshot da revisão ANTES do encode — se a revisão avançar
      // durante a escrita em voo, `pendingSave` permanece true e o debounce
      // já agendado pela política regrava o estado mais recente (SC-001).
      const { response, sentBlobIds, deleteAudioIds } =
        await runAutosaveWriteViaWorker(revisionAtStart);
      if (!response.ok) {
        throw Object.assign(new Error(response.errorMessage ?? 'escrita falhou'), {
          __quota: response.isQuotaError,
        });
      }
      // Confirmado: baseline do delta avança APENAS com os keys enviados
      // nesta requisição (T031) — nunca com blobs importados no meio.
      for (const blobId of sentBlobIds) sentAudioBlobIds.add(blobId);
      // T035 / FR-007: prune dos deletes CONFIRMADOS pelo worker — ids
      // removidos não podem reaparecer como delete na próxima escrita.
      for (const blobId of deleteAudioIds) sentAudioBlobIds.delete(blobId);
      if (store.getAuthorialRevision() === revisionAtStart) {
        markWritten(sessionAutosave);
      }
      // Escrita bem-sucedida ⇒ o cache está atualizado AGORA: reseta a
      // inatividade do leading-edge mesmo se uma revisão nova chegou no meio.
      lastAutosaveWriteAt = Date.now();
    } catch (err) {
      const quota =
        response_isQuota(err) ||
        (err instanceof DOMException &&
          (err.name === 'QuotaExceededError' || err.code === 22));
      if (quota) {
        // FR-008: mantém o record anterior intacto; aviso único por sessão.
        if (markQuotaWarned(sessionAutosave)) {
          toast.showToast(
            'Sem espaço local para guardar a sessão automaticamente — use "Salvar" (.fw/.fwc) para preservar tudo.',
            'warning',
            6000
          );
        }
      } else if (isWorkerUnavailableError(err)) {
        // Fallback transparente: encode+IDB agendado fora do handler de clique.
        runAutosaveWriteFallback(revisionAtStart);
      } else {
        // Infra do IndexedDB indisponível (ex.: modo anônimo): degradação
        // graciosa — edição segue funcionando, log discreto sem UI.
        console.warn('[pyrolab] autosave de sessão indisponível:', err);
      }
    }
  })();
  inFlightAutosaveWrite = write;
  void write.finally(() => {
    if (inFlightAutosaveWrite === write) inFlightAutosaveWrite = null;
  });
  return write;
}

function response_isQuota(err: unknown): boolean {
  return Boolean(
    err && typeof err === 'object' && (err as { __quota?: boolean }).__quota === true
  );
}

function isWorkerUnavailableError(err: unknown): boolean {
  return err instanceof Error && err.message === 'worker indisponível';
}

/** Caminho de fallback sem Worker: nunca roda dentro do handler síncrono. */
function runAutosaveWriteFallback(revisionAtStart: number): void {
  window.setTimeout(() => {
    const write = (async () => {
      try {
        const fw = encodeFwFile(store.getProject(), store.getAudioBlobs());
        await writeSessionCache({
          schemaVersion: CACHE_SCHEMA_VERSION,
          savedAt: new Date().toISOString(),
          fw,
        });
        if (store.getAuthorialRevision() === revisionAtStart) {
          markWritten(sessionAutosave);
        }
        lastAutosaveWriteAt = Date.now();
      } catch (err) {
        if (isQuotaExceededError(err)) {
          if (markQuotaWarned(sessionAutosave)) {
            toast.showToast(
              'Sem espaço local para guardar a sessão automaticamente — use "Salvar" (.fw/.fwc) para preservar tudo.',
              'warning',
              6000
            );
          }
        } else {
          console.warn('[pyrolab] autosave de sessão indisponível:', err);
        }
      }
    })();
    inFlightAutosaveWrite = write;
    void write.finally(() => {
      if (inFlightAutosaveWrite === write) inFlightAutosaveWrite = null;
    });
  }, 0);
}

function scheduleAutosaveWrite(): void {
  if (autosaveDebounceTimer !== null) window.clearTimeout(autosaveDebounceTimer);
  if (Date.now() - lastAutosaveWriteAt >= AUTOSAVE_LEADING_IDLE_MS) {
    // Primeira alteração autoral após inatividade: grava já (janela de perda
    // do debounce coberta para F5/fechamento imediato).
    void runAutosaveWrite();
    return;
  }
  autosaveDebounceTimer = window.setTimeout(() => {
    autosaveDebounceTimer = null;
    if (!sessionAutosave.pendingSave) return;
    void runAutosaveWrite();
  }, 1000);
}

/** Flush em melhor esforço ao escondido/fechar (sem garantia de transação grande). */
function bestEffortAutosaveFlush(): void {
  if (sessionAutosave.pendingSave) void runAutosaveWrite();
}

/**
 * Feature 017 / T007 (research D3): todo salvamento manual aguarda a escrita
 * em voo e faz flush do `pendingSave` ANTES de `store.markSaved()` — evita a
 * race com o debounce (edição feita < 1s antes do Ctrl+S nunca se perde).
 */
async function flushAndMarkSaved(): Promise<void> {
  if (autosaveDebounceTimer !== null) {
    window.clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
  }
  if (sessionAutosave.pendingSave) {
    await runAutosaveWrite();
  } else if (inFlightAutosaveWrite) {
    await inFlightAutosaveWrite.catch(() => undefined);
  }
  store.markSaved();
}

/**
 * Feature 017 / T007 (research D3/D5): `resetNew()` e `loadProject()` cancelam
 * qualquer gravação pendente e realinham a baseline com a revisão atual do
 * store — troca de projeto nunca agenda autosave da sessão antiga.
 */
function cancelPendingAutosave(): void {
  if (autosaveDebounceTimer !== null) {
    window.clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
  }
  // Feature 022 / T018: troca de projeto ⇒ libera os blobs do show anterior
  // no cache incremental do worker e realinha o baseline do delta.
  sentAudioBlobIds.clear();
  try {
    getAutosaveWorker()?.postMessage({ type: 'reset-audio-cache' });
  } catch {
    /* worker quebrado: fallback cuida do resto */
  }
  realignAfterProjectReplace(sessionAutosave, store.getAuthorialRevision());
}

store.subscribe(() => {
  if (observeRevision(sessionAutosave, store.getAuthorialRevision())) {
    scheduleAutosaveWrite();
  }
});

window.addEventListener('pagehide', bestEffortAutosaveFlush);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') bestEffortAutosaveFlush();
});

// Discreet ?debug=1 telemetry overlay (hidden during Play Show)
let debugEl: HTMLDivElement | null = null;
let debugAccum = 0;
if (showDebug) {
  debugEl = document.createElement('div');
  debugEl.id = 'debug-overlay';
  debugEl.style.cssText =
    'position:fixed;bottom:276px;right:12px;z-index:20;pointer-events:none;' +
    'font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;' +
    'color:rgba(242,243,245,0.9);background:rgba(10,12,17,0.68);' +
    'backdrop-filter:blur(18px) saturate(145%);border:1px solid rgba(255,255,255,0.12);' +
    'border-radius:9px;padding:6px 9px;';
  appEl.appendChild(debugEl);
}

// Initial render
topBar.syncProject(store.getProject(), store.isDirty());
topBar.syncMcpState(mcpBridge.getState());
topBar.syncMcpUndoState(0, null);
timeline.render(store.getProject());
layerTabs.render(store.getProject());
skyOverlay.render(store.getProject());
syncEngineAndSidebarFromProject();
setAppMode('builder');
topBar.syncMeasuredHeight();

// =========================================================================
// Feature 017 / T011 — boot restore check (FR-004/FR-006/FR-007)
// =========================================================================
// Bloqueia interação com um guard transparente enquanto lê o cache e faz o
// decode ÚNICO do payload; só então oferece a escolha bloqueante. Cache
// inválido/corrompido ou erro de infra ⇒ abre em estado padrão silenciosamente.
{
  const bootGuard = document.createElement('div');
  bootGuard.id = 'session-boot-guard';
  bootGuard.style.cssText = 'position:fixed;inset:0;z-index:9999;background:transparent;';
  document.body.appendChild(bootGuard);
  const releaseBootGuard = (): void => bootGuard.remove();
  void (async () => {
    try {
      const record = await readSessionCache();
      if (!isValidCacheRecord(record)) {
        // schemaVersion desconhecido ⇒ invalidação (FR-007).
        if (record !== null) void clearSessionCache().catch(() => undefined);
        releaseBootGuard();
        return;
      }
      let decoded: { project: ShowProject; audioBlobs: ReadonlyMap<string, Uint8Array> } | null = null;
      try {
        decoded = decodeFwFileWithBlobs(record.fw);
      } catch {
        // Payload corrompido ⇒ apagar record e abrir padrão, sem erro visível.
        void clearSessionCache().catch(() => undefined);
        releaseBootGuard();
        return;
      }
      if (!shouldOfferRestore(record, decoded.project)) {
        releaseBootGuard();
        return;
      }
      sessionAutosave.offerPending = true;
      // O guard transparente DEVE sair antes do diálogo: com z-index 9999 ele
      // cobre a tela e intercepta os cliques nos botões da oferta (feedback
      // pós-entrega 017). A própria chooseBlocking já é bloqueante.
      releaseBootGuard();
      const choice = await toast.chooseBlocking(
        'Sessão anterior encontrada',
        'Deseja restaurar a última sessão ou começar do zero?',
        'Restaurar última sessão',
        'Começar do zero'
      );
      sessionAutosave.offerPending = false;
      if (choice === 'primary') {
        restoreLastSession(decoded.project, decoded.audioBlobs);
      } else {
        // "Começar do zero": descarta o cache e mantém o projeto default.
        void clearSessionCache().catch(() => undefined);
      }
    } catch {
      // Erro de infra do IndexedDB: degradação graciosa, estado padrão direto.
      releaseBootGuard();
    }
  })();
}

// If opened via AI pairing link (?mcpPort=...&mcpToken=...), prefill and open popover
// without auto-connecting (user must explicitly click "Conectar" per FR-014)
if (initialMcpParams) {
  topBar.prefillAndOpenMcpPopover(initialMcpParams.port, initialMcpParams.token);
}

// =========================================================================
// Sandbox (Modo Teste) Free Click-to-Launch & Hold Barrage (identical to MVP)
// =========================================================================
function spawnClickRipple(x: number, y: number): void {
  const ripple = document.createElement('div');
  ripple.className = 'click-ripple';
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  document.body.appendChild(ripple);
  window.setTimeout(() => ripple.remove(), 460);
}

function triggerSandboxLaunch(clientX: number, clientY: number): void {
  if (appMode !== 'sandbox') return;
  musicPlayer.stopPreview(); // FR-018: guided playback cancels isolated audition.
  audio.unlock();
  if (!hasLaunchedSandboxOnce) {
    hasLaunchedSandboxOnce = true;
    launchHint?.classList.add('hidden');
  }
  spawnClickRipple(clientX, clientY);
  const forcedSpectrumIndex =
    activeColor === 'random' ? sandboxRandomColorDeck.nextIndex() : undefined;
  const projectSettings = store.getProject().settings;
  const projectDepth = resolveProjectLaunchDepth(projectSettings);
  // Feature 015 (T027/FR-015): Modo Teste respeita a profundidade de explosão
  // EFETIVA do projeto. Automatic mode leaves burstDepthCm undefined so the
  // engine keeps the legacy behavior (burst on the launch plane with jitter);
  // free launches always run at 100% scale (no explosionScalePct here).
  const projectBurst = resolveProjectBurstDepth(projectSettings);
  const sandboxAscent = sandboxAscentPanel.getState();
  engine.launchAtScreenPoint(clientX, clientY, activeType, activeColor, {
    seed: generateRandomSeed(),
    customColorHex: activeColor === 'custom' ? activeCustomColorHex : undefined,
    forcedSpectrumIndex,
    launchDepthCm: projectDepth.effectiveCm,
    usesClassicScreenBase: projectDepth.usesClassicScreenBase,
    burstDepthCm:
      projectBurst.mode === 'fixed' ? projectBurst.effectiveCm : undefined,
    // Feature 023 (T011/FR-007): session toggles only — project settings and
    // layer/cue overrides are ignored in sandbox by construction.
    hideVisuals: sandboxAscent.hideVisuals,
    muteAudio: sandboxAscent.muteAudio,
  });
}

canvas.addEventListener('pointerdown', (e) => {
  if (appMode !== 'sandbox' || cameraController.isActive() || e.button !== 0) return;
  pointerDown = true;
  lastX = e.clientX;
  lastY = e.clientY;
  triggerSandboxLaunch(lastX, lastY);

  if (holdTimer !== null) {
    window.clearInterval(holdTimer);
  }
  holdTimer = window.setInterval(() => {
    if (!pointerDown || appMode !== 'sandbox') return;
    const jx = lastX + (Math.random() * 2 - 1) * 28;
    const jy = lastY + (Math.random() * 2 - 1) * 22;
    triggerSandboxLaunch(jx, jy);
  }, 240);
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointerDown || appMode !== 'sandbox') return;
  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener('pointerup', stopHoldBarrage);
window.addEventListener('pointercancel', stopHoldBarrage);
window.addEventListener('blur', stopHoldBarrage);

// =========================================================================
// Global Keyboard Shortcuts & Play Show Double-ESC Protection
// =========================================================================
document.addEventListener('fullscreenchange', () => {
  if (
    appMode === 'play-show' &&
    !document.fullscreenElement &&
    !exitingFullscreenProgrammatically
  ) {
    handlePlayShowEscape();
  }
});

/**
 * Batch selection operations for Delete/Backspace and Ctrl+D (feature 012 /
 * T012, FR-023): both act on the WHOLE selection as a single undo entry.
 * When the selection reaches beyond the active layer tab, the toast names the
 * affected layers + count and offers a quick "Desfazer" action that reverts
 * exactly this operation — but only while it is still on top of the undo stack.
 */
function runBatchSelectionOperation(
  e: KeyboardEvent,
  mode: 'delete' | 'duplicate'
): void {
  const project = store.getProject();
  const selectedIds = project.view.selectedCueIds;
  if (selectedIds.length === 0) return; // sem seleção → no-op discreto
  e.preventDefault();

  const idSet = new Set(selectedIds);
  const selectedCues = project.cues.filter((c) => idSet.has(c.id));
  if (selectedCues.length === 0) return; // seleção obsoleta → no-op

  // Camadas afetadas em ordem canônica (cue.trackId → track.layerId).
  const trackById = new Map(project.tracks.map((t) => [t.id, t]));
  const touchedLayerIds = new Set<string>();
  for (const cue of selectedCues) {
    const layerId = trackById.get(cue.trackId)?.layerId;
    if (layerId !== undefined) touchedLayerIds.add(layerId);
  }
  const affectedLayers = project.layers.filter((l) =>
    touchedLayerIds.has(l.id)
  );
  const affectedNames = affectedLayers
    .map((l) => l.name)
    .filter((name): name is string => Boolean(name));
  const activeLayerId = store.getActiveLayerId();
  const outsideActiveTab = affectedLayers.some(
    (layer) => layer.id !== activeLayerId
  );

  const n = selectedCues.length;
  const plural = n === 1 ? '' : 's';
  const verb = mode === 'delete' ? 'excluir' : 'duplicar';
  const preposition = mode === 'delete' ? 'de' : 'em';
  // Sufixo de camada curto para o label de undo (data-model §3).
  const layerSuffix =
    affectedNames.length === 1
      ? ` ${preposition} "${affectedNames[0]}"`
      : affectedNames.length > 1
        ? ` ${preposition} ${affectedNames.length} camadas`
        : '';

  // UMA entrada de undo por operação em lote (FR-023): captura pré-mutação.
  const label = `${verb} ${n} elemento${plural}${layerSuffix}`;
  undoHistory.capture(project, label);
  const captured = undoHistory.peek();

  const affectedCount =
    mode === 'delete'
      ? store.removeCues(selectedIds)
      : store.duplicateCues(selectedIds).length;
  if (affectedCount === 0) {
    // Nada mutou → descarta a captura órfã.
    undoHistory.undo();
    return;
  }

  // Dentro da aba ativa o feedback visual já basta; fora dela o toast da
  // FR-023 informa camada(s) afetada(s) + contagem e oferece "Desfazer".
  if (!outsideActiveTab || affectedNames.length === 0) return;

  const countPlural = affectedCount === 1 ? '' : 's';
  const pastParticiple = mode === 'delete' ? 'excluído' : 'duplicado';
  const nameList =
    affectedNames.length === 1
      ? `"${affectedNames[0]}"`
      : affectedNames.length === 2
        ? `"${affectedNames[0]}" e "${affectedNames[1]}"`
        : `"${affectedNames[0]}" e mais ${affectedNames.length - 1}`;
  toast.showToast(
    `${affectedCount} elemento${countPlural} ${pastParticiple}${countPlural} ${preposition} ${nameList}.`,
    'info',
    5200,
    {
      label: 'Desfazer',
      onClick: () => {
        // Só reverte se esta operação ainda estiver no topo da pilha de undo.
        if (!captured || undoHistory.peek() !== captured) return;
        undoHistory.undoAndPushRedo(store.getProject());
        store.applyStructuralPatch(buildUndoRestorePatch(captured));
        toast.showToast(`Desfeito: ${captured.label}`, 'info', 2600);
      },
    }
  );
}

window.addEventListener('keydown', (e) => {
  // Play Show mode locks out all editor shortcuts; only double-ESC exits.
  // Feature 021 / T005: Space toggles pause and ←/→ seek ±10s (clamped);
  // ESC remains untouched — double-ESC is still the only exit.
  if (appMode === 'play-show') {
    if (e.key === 'Escape') {
      e.preventDefault();
      handlePlayShowEscape();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ') {
      e.preventDefault();
      handlePlayShowTogglePause();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handlePlayShowSeekBy(-10);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      handlePlayShowSeekBy(10);
      return;
    }
    // Feature 021 / T011: ↑/↓ ajustam o volume em passos de 5 (regras Q8).
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handlePlayShowVolumeDelta(5);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      handlePlayShowVolumeDelta(-5);
      return;
    }
    return;
  }

  // Ctrl+S / Ctrl+Shift+S saves .fw in builder mode
  if (appMode === 'builder' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (document.activeElement instanceof HTMLInputElement) {
      document.activeElement.blur();
    }
    if (e.shiftKey) {
      void handleSaveFileAs();
    } else {
      void handleSaveFile();
    }
    return;
  }

  if (appMode === 'builder' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    void handleNewShow();
    return;
  }

  if (
    isEditableFocused(e.target) ||
    launchDepthOverlay.isActive() ||
    settingsModal.isOpen()
  ) {
    return;
  }

  if (appMode === 'builder') {
    if (e.key === ' ') {
      e.preventDefault();
      handlePlayPreviewToggle();
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      // FR-023: exclui TODA a seleção como uma única ação de undo.
      runBatchSelectionOperation(e, 'delete');
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      // FR-023: duplica TODA a seleção como uma única ação de undo.
      runBatchSelectionOperation(e, 'duplicate');
      return;
    }

    if (e.key === 'Escape') {
      if (cameraController.isActive()) return;
      store.updateView({ selectedCueIds: [] });
      setLayerSelection(null);
      return;
    }

    // Feature 012 / T022 — navegação de camadas (Alt+1..9 global).
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) {
      const project = store.getProject();
      const index = Number(e.code.charAt(5)) - 1;
      const layer = project.layers[index];
      if (layer) {
        e.preventDefault();
        store.updateView({ activeLayerId: layer.id, selectedCueIds: [] });
        setLayerSelection(layer.id);
      } else {
        toast.showToast(
          `Sem camada ${index + 1} — o show tem ${project.layers.length} camada${
            project.layers.length === 1 ? '' : 's'
          }.`,
          'info',
          2400
        );
      }
      return;
    }

    // PageUp/PageDown com escopo de foco (barra de abas ou timeline) +
    // listener OPORTUNISTA para Ctrl+PageUp/Down (Chrome nem faz dispatch,
    // Firefox intercepta — nunca depender; R10). Com a câmera 3D ativa ela
    // tem precedência exclusiva sobre estas teclas (CameraController3D).
    const isPageKey = e.code === 'PageUp' || e.code === 'PageDown';
    if (isPageKey && !cameraController.isActive()) {
      const targetEl = e.target instanceof Element ? e.target : null;
      const inTabsBar = !!targetEl?.closest('#layer-tabs-bar');
      const inTimeline = !!targetEl?.closest('#timeline-dock');
      const opportunistic = e.ctrlKey || e.metaKey;
      if (opportunistic || inTabsBar || inTimeline) {
        e.preventDefault();
        const delta = e.code === 'PageUp' ? -1 : 1;
        const project = store.getProject();
        const activeId = store.getActiveLayerId();
        const idx = project.layers.findIndex((l) => l.id === activeId);
        const next =
          project.layers[
            Math.min(Math.max(idx + delta, 0), project.layers.length - 1)
          ];
        if (next && next.id !== activeId) {
          store.updateView({ activeLayerId: next.id, selectedCueIds: [] });
          setLayerSelection(next.id);
          if (inTabsBar) layerTabs.focusActiveTab();
        }
        return;
      }
    }

    // Clipboard + global undo (feature 012 / T011). Positioned AFTER the
    // isEditableFocused early-return so typing keeps native Ctrl+C/V/Z/D.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      const selectedIds = store.getProject().view.selectedCueIds;
      const activeLayerId = store.getActiveLayerId();
      const layerName = activeLayerId
        ? (store.getLayerById(activeLayerId)?.name ?? 'camada')
        : 'camada';

      // Feature 013 (FR-008/FR-009): priority = elements > selected layer > nothing (info toast).
      if (selectedIds.length === 0) {
        e.preventDefault();
        if (selectedLayerId === null) {
          toast.showToast(
            'Nenhum elemento ou camada selecionado para copiar.',
            'info',
            2600
          );
          return;
        }
        const layer = store.getLayerById(selectedLayerId);
        if (!layer) {
          setLayerSelection(null);
          toast.showToast(
            'Nenhum elemento ou camada selecionado para copiar.',
            'info',
            2600
          );
          return;
        }
        const tracks = store.getTracksInLayer(layer.id);
        const trackIdSet = new Set(tracks.map((t) => t.id));
        const layerCues = store
          .getProject()
          .cues.filter((c) => trackIdSet.has(c.trackId));
        const text = serializeLayerToClipboard(layer, tracks, layerCues);
        void navigator.clipboard.writeText(text).then(
          () => {
            toast.showToast(`Camada "${layer.name}" copiada.`, 'success');
          },
          () => {
            toast.showToast(
              'Não foi possível copiar: conceda acesso à área de transferência.',
              'error',
              4200
            );
          }
        );
        return;
      }

      e.preventDefault();
      const idSet = new Set(selectedIds);
      const selectedCues = store
        .getProject()
        .cues.filter((c) => idSet.has(c.id));
      const text = serializeCuesToClipboard(selectedCues);
      void navigator.clipboard.writeText(text).then(
        () => {
          toast.showToast(
            `${selectedCues.length} elemento${
              selectedCues.length === 1 ? '' : 's'
            } copiado${selectedCues.length === 1 ? '' : 's'} de "${layerName}".`,
            'success'
          );
        },
        () => {
          toast.showToast(
            'Não foi possível copiar: conceda acesso à área de transferência.',
            'error',
            4200
          );
        }
      );
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      // readText() DEVE ser chamado sincronamente dentro do gesto de teclado
      // (transient activation); o parse/colagem acontecem no microtask.
      e.preventDefault();
      let readPromise: Promise<string>;
      try {
        readPromise = navigator.clipboard.readText();
      } catch {
        toast.showToast(
          'Não foi possível ler a área de transferência: conceda permissão ao PyroLab.',
          'error',
          4200
        );
        return;
      }
      void readPromise.then(
        (text) => {
          // Matriz de falhas (contrato clipboard-envelope-v1): clipboard
          // vazio/não-texto → toast discreto "nada para colar", sem mutação.
          if (typeof text !== 'string' || text.trim() === '') {
            toast.showToast('Nada para colar.', 'info', 2200);
            return;
          }
          // Conteúdo externo/inválido → rejeição ATÔMICA: o show E a seleção
          // anterior permanecem intactos; apenas um aviso discreto.
          const parsed = parseClipboardText(text);
          if (!parsed.ok) {
            toast.showToast(parsed.message, 'warning');
            return;
          }
          if (parsed.envelope.format === 'audio-cues') {
            // Colagem de blocos de áudio (feature 014/T016): exige camada de
            // áudio ativa e asset por nome no stash (FR-011/FR-012) — o store
            // decide atomicamente; recusas viram toast discreto.
            const pastedAudio = parsed.envelope.cues.length;
            undoHistory.capture(
              store.getProject(),
              `colar ${pastedAudio} bloco${pastedAudio === 1 ? '' : 's'} de áudio`
            );
            const result = store.pasteAudioCuesEnvelope(parsed.envelope);
            if (!result.ok) {
              undoHistory.undo(); // Colagem atômica não mutou nada.
              toast.showToast(
                result.message ?? 'Não foi possível colar os blocos de áudio.',
                'warning'
              );
              return;
            }
            toast.showToast(
              `${result.pastedCount} bloco${
                result.pastedCount === 1 ? '' : 's'
              } de áudio colado${result.pastedCount === 1 ? '' : 's'}.`,
              'success'
            );
            return;
          }
          if (parsed.envelope.format !== 'layer' && parsed.envelope.format !== 'cues') {
            // Formatos desconhecidos não chegam aqui (parser recusa), mas o
            // narrowing explícito mantém a union coberta.
            toast.showToast('Formato de colagem não suportado.', 'warning');
            return;
          }
          if (parsed.envelope.format === 'layer') {
            // Colagem de camada inteira (FR-019/T028): nova camada após a
            // ativa, ids regenerados, tempos ABSOLUTOS preservados (Q2 — o
            // playhead não desloca nada) e UMA entrada de undo. A cópia vira
            // a aba ativa e recebe toast diferenciado (FR-006).
            const sourceName = parsed.envelope.layer.name;
            undoHistory.capture(
              store.getProject(),
              `colar camada "${sourceName}"`
            );
            const result = store.pasteLayerEnvelope(parsed.envelope);
            if (!result.ok) {
              // Colagem atômica não mutou nada → descarta a captura órfã.
              undoHistory.undo();
              toast.showToast(
                result.message ?? 'Não foi possível colar a camada.',
                'warning'
              );
              return;
            }
            if (result.layerId) {
              setLayerSelection(result.layerId);
            }
            toast.showToast(
              `Camada "${result.layerName}" criada com ${
                result.pastedCount
              } elemento${result.pastedCount === 1 ? '' : 's'}.`,
              'success'
            );
            return;
          }
          const pastedCount = parsed.envelope.cues.length;
          if (pastedCount === 0) {
            toast.showToast('A cópia não contém elementos válidos.', 'warning');
            return;
          }
          const activeLayerId = store.getActiveLayerId();
          const layerName = activeLayerId
            ? (store.getLayerById(activeLayerId)?.name ?? 'camada')
            : 'camada';
          // UMA entrada de undo por colagem (FR-023): captura pré-mutação.
          undoHistory.capture(
            store.getProject(),
            `colar ${pastedCount} elemento${
              pastedCount === 1 ? '' : 's'
            } em "${layerName}"`
          );
          const result = store.pasteCuesEnvelope(parsed.envelope);
          if (!result.ok) {
            // Colagem atômica não mutou nada → descarta a captura órfã.
            undoHistory.undo();
            toast.showToast(
              result.message ?? 'Não foi possível colar os elementos.',
              'warning'
            );
            return;
          }
          const targetLayerName = result.layerId
            ? (store.getLayerById(result.layerId)?.name ?? layerName)
            : layerName;
          toast.showToast(
            `${result.pastedCount} elemento${
              result.pastedCount === 1 ? '' : 's'
            } colado${result.pastedCount === 1 ? '' : 's'} em ${
              result.trackCount
            } faixa${result.trackCount === 1 ? '' : 's'} de "${targetLayerName}".`,
            'success'
          );
        },
        (err: unknown) => {
          // Permissão negada (NotAllowedError/SecurityError — R3): toast
          // orientando conceder acesso à área de transferência; nenhuma
          // mutação no show. Demais erros recebem mensagem genérica.
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError' || name === 'SecurityError') {
            toast.showToast(
              'Não foi possível ler a área de transferência: conceda permissão ao PyroLab (ícone junto à barra de endereço) e tente novamente.',
              'error',
              5200
            );
          } else {
            toast.showToast(
              'A área de transferência está indisponível neste contexto — use um link http(s) ou o app instalado.',
              'error',
              5200
            );
          }
        }
      );
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      // Undo global (FR-007..FR-009): toast nomeia a ação desfeita; histórico
      // vazio é no-op silencioso; a view (incl. aba ativa) nunca rebobina —
      // applyStructuralPatch preserva o estado de visão (T015).
      const entry = undoHistory.undoAndPushRedo(store.getProject());
      if (!entry) return; // histórico vazio → no-op discreto, sem erro
      e.preventDefault();
      store.applyStructuralPatch(buildUndoRestorePatch(entry));
      // T013: settings restaurados (água/mudo/câmera) precisam reaplicar a
      // superfície de apresentação — o subscriber só resincroniza cenário/UI.
      resyncSettingsSurfaceAfterUndo();
      toast.showToast(`Desfeito: ${entry.label}`, 'info', 2600);
      return;
    }

    if (
      (e.ctrlKey || e.metaKey) &&
      ((e.key.toLowerCase() === 'y' && !e.shiftKey) ||
        (e.key.toLowerCase() === 'z' && e.shiftKey))
    ) {
      const entry = undoHistory.redoAndPushUndo(store.getProject());
      if (!entry) return; // pilha de redo vazia → no-op discreto
      e.preventDefault();
      store.applyStructuralPatch(buildUndoRestorePatch(entry));
      resyncSettingsSurfaceAfterUndo();
      toast.showToast(`Refeito: ${entry.label}`, 'info', 2600);
      return;
    }
  }
});

window.addEventListener('resize', () => {
  // Feature 022 / US5 (T024): measure the stage region, not the window — in
  // builder mode the canvas only covers the free space between panels.
  const stageRect = stageViewport.getBoundingClientRect();
  sceneRenderer.resize(
    stageRect.width > 0 ? stageRect.width : window.innerWidth,
    stageRect.height > 0 ? stageRect.height : window.innerHeight
  );
  topBar.syncMeasuredHeight();
  currentTimelineHeightPx = timeline.reclampTimelineHeight();
  syncDebugOverlayOffset();
  skyOverlay.refreshLayout();
});

// Feature 022 / US5 (T024): ResizeObserver on #stage-viewport keeps the WebGL
// canvas and sky markers in sync when the timeline dock is dragged, the
// sidebar collapses/expands, the app mode switches or the window resizes.
const stageViewport = document.getElementById('stage-viewport') as HTMLElement;
let lastStageWidth = -1;
let lastStageHeight = -1;
const stageResizeObserver = new ResizeObserver((entries) => {
  const rect = entries[0]?.contentRect;
  if (!rect) return;
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w === lastStageWidth && h === lastStageHeight) return;
  lastStageWidth = w;
  lastStageHeight = h;
  if (w <= 0 || h <= 0) return;
  sceneRenderer.resize(w, h);
  skyOverlay.render(store.getProject());
});
stageResizeObserver.observe(stageViewport);

window.addEventListener('beforeunload', () => {
  mcpBridge.disconnect(true);
  sceneRenderer.dispose();
  audio.dispose();
});

// =========================================================================
// Main Animation Loop
// =========================================================================

function animate(now: number): void {
  requestAnimationFrame(animate);
  const rawDt = (now - lastTime) / 1000;
  const dt = Math.min(rawDt, 0.05);
  lastTime = now;

  if (appMode === 'play-show' && escGuard.tick(now)) {
    toast.setEscConfirmationVisible(false);
  }

  if (appMode === 'sandbox') {
    engine.update(dt);
  } else if (appMode === 'play-show') {
    // Feature 021 / T005 (FR-001/SC-001): pause congela a SIMULAÇÃO no MESMO
    // instante do transporte — nenhum passo de engine roda enquanto o estado
    // é 'paused' (o playback já ignora steps pausados; aqui congelamos as
    // faíscas/rastros/fumaça).
    if (playback.getState() === 'paused') {
      playShowBar?.syncState('paused');
      cameraController.update(dt);
      sceneRenderer.updateScenario(dt, engine.getStats().emaDtMs);
      sceneRenderer.render();
      return;
    }
    // Master clock: the timeline derives from the REAL monotonic clock (same
    // domain as the audio hardware clock), so frame drops never desync visual
    // from music. The fixed-step accumulator only catches the SIMULATION up —
    // capped at 0.5s of real dt (tab-suspend guard) and a 40-step catch-up
    // budget, so a slow frame drains the backlog instead of accumulating drift.
    playback.syncToWallTime(now);
    simAccumulator += Math.min(rawDt, 0.5);
    let stepped = false;
    let guard = 0;
    while (simAccumulator >= FIXED_SIM_DT && guard < 40) {
      simAccumulator -= FIXED_SIM_DT;
      engine.stepSimulation(FIXED_SIM_DT, false);
      if (playback.isRunning()) {
        playback.step(FIXED_SIM_DT, () => engine.isIdle());
      }
      stepped = true;
      guard++;
    }
    if (stepped) {
      engine.commitToRenderer();
    }
    // Feature 021 / T006: keep the transport bar's timecode + progress in sync.
    playShowBar?.syncTime(playback.getCurrentTime(), store.getProject());
    playShowBar?.syncState(playback.getState());
    const barSettings = store.getProject().settings;
    playShowBar?.syncVolume(barSettings.volumePct, barSettings.muted);
    if (import.meta.env.DEV) {
      playShowBar?.syncOffset(playback.getFireworkOffsetMs());
    }
  } else {
    // Builder mode: advance simulation ONLY while Play Preview is actively playing.
    // When paused or stopped (editing), engine & uTime stay completely frozen!
    if (playback.getState() === 'playing') {
      playback.syncToWallTime(now);
      simAccumulator += Math.min(rawDt, 0.5);
      let stepped = false;
      let guard = 0;
      inBuilderFixedStepLoop = true;
      builderUiDirty = false;
      try {
        while (simAccumulator >= FIXED_SIM_DT && guard < 40) {
          simAccumulator -= FIXED_SIM_DT;
          engine.stepSimulation(FIXED_SIM_DT, false);
          playback.step(FIXED_SIM_DT, () => engine.isIdle());
          stepped = true;
          if (playback.getState() !== 'playing') {
            break;
          }
          guard++;
        }
      } finally {
        inBuilderFixedStepLoop = false;
      }
      if (stepped) {
        engine.commitToRenderer();
      }
      if (builderUiDirty && playback.getState() === 'playing') {
        builderUiDirty = false;
        syncBuilderPlaybackUi(playback.getCurrentTime(), true);
      } else {
        builderUiDirty = false;
      }
    }
  }

  cameraController.update(dt);
  sceneRenderer.updateScenario(dt, engine.getStats().emaDtMs);
  sceneRenderer.render();

  if (debugEl && appMode !== 'play-show') {
    debugAccum += dt;
    if (debugAccum >= 0.2) {
      debugAccum = 0;
      const st = engine.getStats();
      debugEl.textContent =
        `${st.mode} | ${st.emaDtMs.toFixed(1)}ms | lod:${st.lodScale.toFixed(2)} | ` +
        `rk:${st.rockets} sp:${st.sparks} gpu:${st.gpuSparks} rib:${st.ribbons} stl:${st.stateless} sm:${st.smoke}`;
    }
  }
}

requestAnimationFrame(animate);
