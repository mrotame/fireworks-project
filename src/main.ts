import './style.css';
import { FireworkAudio } from './audio/FireworkAudio';
import { FireworkEngine } from './engine/FireworkEngine';
import { SceneRenderer } from './engine/SceneRenderer';
import { DoubleEscGuard } from './show/DoubleEscGuard';
import { resolveCueTiming } from './show/FireworkTiming';
import {
  FwFileError,
  buildFwFilename,
  decodeFwFile,
  encodeFwFile,
} from './show/FwFormat';
import { ShowPlayback } from './show/ShowPlayback';
import { ShowStore } from './show/ShowStore';
import { SHOW_LIMITS } from './show/ShowTypes';
import { AppMode, ColorPaletteId, FireworkTypeId } from './types';
import { Sidebar } from './ui/Sidebar';
import { SkyStageOverlay } from './ui/SkyStageOverlay';
import { TimelineView } from './ui/TimelineView';
import { ToastOverlay } from './ui/ToastOverlay';
import { TopBar } from './ui/TopBar';

const TIMELINE_HEIGHT_STORAGE_KEY = 'pyrolab.timelineHeightPx';

const params = new URLSearchParams(window.location.search);
const forceCpu = params.get('cpu') === '1';
const showDebug = params.get('debug') === '1';

const appEl = document.getElementById('app')!;
const canvas = document.getElementById('fireworks-canvas') as HTMLCanvasElement;
const launchHint = document.getElementById('launch-hint');

const audio = new FireworkAudio();
const sceneRenderer = new SceneRenderer(canvas, { forceCpu });
const engine = new FireworkEngine(sceneRenderer, audio, { forceCpu });
const store = new ShowStore();
const toast = new ToastOverlay();
const escGuard = new DoubleEscGuard();

let appMode: AppMode = 'builder';
let activeType: FireworkTypeId = 'chrysanthemum';
let activeColor: ColorPaletteId = 'authentic';
let hasLaunchedSandboxOnce = false;
let preShowPlayheadSec = 0;
let exitingFullscreenProgrammatically = false;
let pointerDown = false;
let lastX = 0;
let lastY = 0;
let holdTimer: number | null = null;
let currentTimelineHeightPx: number = SHOW_LIMITS.DEFAULT_TIMELINE_HEIGHT_PX;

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
    const timing = resolveCueTiming(cue);
    engine.launchAtNormalizedPoint(cue.x, cue.y, cue.type, cue.colorPalette, {
      ascentSec: timing.hasAscent ? timing.ascentSec : undefined,
      particleTimeScale: timing.particleTimeScale,
    });
  },
  onTimeUpdate: (timeSec) => {
    if (appMode === 'builder') {
      timeline.setPlayheadFast(timeSec);
      topBar.updateTimeReadout(timeSec);
      skyOverlay.updatePlayhead(timeSec);
    }
  },
  onStateChange: (state) => {
    if (appMode === 'builder') {
      topBar.syncPlaybackState(state);
    }
  },
  onPreviewEnded: (resetPlayheadSec) => {
    store.updateView({ playheadSec: resetPlayheadSec });
    timeline.setPlayheadFast(resetPlayheadSec);
    topBar.updateTimeReadout(resetPlayheadSec);
    topBar.syncPlaybackState('stopped');
    skyOverlay.updatePlayhead(resetPlayheadSec);
  },
});

const timeline = new TimelineView({
  onSelectCue: (cueId) => {
    store.updateView({ selectedCueId: cueId });
  },
  onDropNewCue: (type, colorPalette, target, startTime, cueDurationSec) => {
    const trackId = store.findTrackInLayerForDrop(target, startTime, cueDurationSec);
    store.addCue({
      trackId,
      type,
      colorPalette,
      startTime,
      cueDurationSec,
    });
  },
  onMoveCue: (cueId, trackId, startTime) => {
    store.moveCueNonOverlapping(cueId, trackId, startTime);
  },
  onChangeCuePeak: (cueId, nextAscentSec) => {
    store.updateCuePeak(cueId, nextAscentSec);
  },
  onResizeCueDuration: (cueId, nextTotalSec) => {
    store.resizeCueDuration(cueId, nextTotalSec);
  },
  onChangeCueColor: (cueId, colorPalette) => {
    store.updateCue(cueId, { colorPalette });
  },
  onDuplicateCue: (cueId, cueDurationSec) => {
    store.duplicateCue(cueId, cueDurationSec);
  },
  onDeleteCue: (cueId) => {
    store.removeCue(cueId);
  },
  onScrubPlayhead: (timeSec) => {
    store.updateView({ playheadSec: timeSec });
    skyOverlay.updatePlayhead(timeSec);
    if (playback.getMode() === 'preview') {
      playback.seekPreview(timeSec);
    }
  },
  onChangeZoom: (zoomPxPerSec) => {
    store.updateView({ zoomPxPerSec });
  },
  onToggleSnap: (snapEnabled) => {
    store.updateView({ snapEnabled });
  },
  onAddLayer: () => {
    store.addLayer();
  },
  onRenameLayer: (layerId, name) => {
    store.renameLayer(layerId, name);
  },
  onToggleLayerCollapsed: (layerId) => {
    store.toggleLayerCollapsed(layerId);
  },
  onToggleLayerVisible: (layerId) => {
    store.toggleLayerVisible(layerId);
  },
  onRemoveLayer: (layerId) => {
    const layer = store.getLayerById(layerId);
    if (!layer) return;
    const cueCount = store.getLayerCueCount(layerId);
    if (cueCount === 0) {
      store.removeLayer(layerId, false);
      return;
    }
    const trackCount = store.getTracksInLayer(layerId).length;
    void toast
      .confirmAction(
        `Excluir camada "${layer.name}"?`,
        `Esta camada possui ${trackCount} faixa${trackCount === 1 ? '' : 's'} e ${cueCount} fogo${cueCount === 1 ? '' : 's'} posicionado${cueCount === 1 ? '' : 's'}. Deseja excluir a camada e todos os seus elementos?`,
        'Excluir camada',
        'Cancelar'
      )
      .then((ok) => {
        if (ok) store.removeLayer(layerId, true);
      });
  },
  onAddTrack: (layerId) => {
    store.addTrack(layerId);
  },
  onRenameTrack: (trackId, name) => {
    store.renameTrack(trackId, name);
  },
  onRemoveTrack: (trackId) => {
    const track = store.getTrackById(trackId);
    if (!track) return;
    const cueCount = store.getTrackCueCount(trackId);
    if (cueCount === 0) {
      store.removeTrack(trackId, false);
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
        if (ok) store.removeTrack(trackId, true);
      });
  },
  onChangeDuration: (durationSec) => {
    store.setDuration(durationSec);
  },
  onResizeTimelineHeight: (heightPx, commit) => {
    currentTimelineHeightPx = heightPx;
    syncDebugOverlayOffset();
    if (commit) {
      store.updateView({ timelineHeightPx: heightPx });
      writeStoredTimelineHeight(heightPx);
      skyOverlay.refreshLayout();
    }
  },
});

const skyOverlay = new SkyStageOverlay({
  onSelectCue: (cueId) => {
    store.updateView({ selectedCueId: cueId });
  },
  onMoveCueTarget: (cueId, nx, ny) => {
    store.updateCue(cueId, { x: nx, y: ny });
  },
});

const sidebar = new Sidebar({
  onSelectType: (id) => {
    activeType = id;
  },
  onSelectColor: (id) => {
    activeColor = id;
  },
  onToggleMute: () => {
    const muted = audio.toggleMute();
    store.updateSettings({ muted });
    return muted;
  },
  onToggleWater: (enabled) => {
    sceneRenderer.setWaterEnabled(enabled);
    store.updateSettings({ waterEnabled: enabled });
  },
  isShortcutsDisabled: () => appMode === 'play-show',
  isDragEnabled: () => appMode === 'builder',
  onDragStart: (type, color, clientX, clientY) => {
    timeline.startExternalDrag(type, color);
    timeline.updateExternalDrag(clientX, clientY, false);
  },
  onDragMove: (clientX, clientY, altKey) => {
    timeline.updateExternalDrag(clientX, clientY, altKey);
  },
  onDragEnd: (clientX, clientY, altKey) => {
    timeline.finishExternalDrag(clientX, clientY, altKey);
  },
  onDragCancel: () => {
    timeline.cancelExternalDrag();
  },
});

function syncEngineAndSidebarFromProject(): void {
  const { settings, view } = store.getProject();
  sceneRenderer.setWaterEnabled(settings.waterEnabled);
  sidebar.setWaterEnabled(settings.waterEnabled);
  audio.setMuted(settings.muted);
  sidebar.setMuted(settings.muted);
  currentTimelineHeightPx = timeline.applyTimelineHeight(view.timelineHeightPx);
  syncDebugOverlayOffset();
}

function setAppMode(next: AppMode): void {
  appMode = next;
  appEl.classList.remove('mode-builder', 'mode-sandbox', 'mode-play-show');
  appEl.classList.add(`mode-${next}`);
  sidebar.setMode(next);
  stopHoldBarrage();
  if (next === 'builder') {
    requestAnimationFrame(() => {
      topBar.syncMeasuredHeight();
      currentTimelineHeightPx = timeline.reclampTimelineHeight();
      syncDebugOverlayOffset();
      skyOverlay.refreshLayout();
    });
  } else {
    syncDebugOverlayOffset();
  }
}

function handlePlayPreviewToggle(): void {
  if (appMode !== 'builder') return;
  const st = playback.getState();
  if (st === 'playing') {
    playback.pause();
    return;
  }
  if (st === 'paused') {
    audio.unlock();
    playback.resume(store.getProject());
    return;
  }

  const project = store.getProject();
  if (project.cues.length === 0) {
    toast.showToast(
      'Adicione pelo menos um fogo na timeline antes de pré-visualizar.',
      'warning'
    );
    return;
  }

  audio.unlock();
  const started = playback.startPreview(project, project.view.playheadSec);
  if (!started) {
    toast.showToast(
      'Todos os fogos estão em camadas desativadas. Ative o ícone de olho de pelo menos uma camada.',
      'warning'
    );
  }
}

function handleStopPreview(): void {
  if (playback.getMode() !== 'preview') return;
  const origin = playback.stop();
  engine.reset();
  store.updateView({ playheadSec: origin });
  timeline.setPlayheadFast(origin);
  topBar.updateTimeReadout(origin);
  topBar.syncPlaybackState('stopped');
  skyOverlay.updatePlayhead(origin);
}

function startPlayShow(): void {
  const project = store.getProject();
  if (project.cues.length === 0) {
    toast.showToast(
      'Adicione pelo menos um fogo na timeline antes de apresentar o show.',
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
      'Todos os fogos estão em camadas desativadas. Ative o ícone de olho de pelo menos uma camada.',
      'warning'
    );
    return;
  }

  preShowPlayheadSec = project.view.playheadSec;
  playback.stop();
  engine.reset();
  audio.unlock();
  toast.setEscConfirmationVisible(false);
  escGuard.activate();
  setAppMode('play-show');

  if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
    void document.documentElement.requestFullscreen().catch(() => {
      // Fullscreen may be blocked in headless or restricted contexts; HUD-less mode still runs
    });
  }

  playback.startPlayShow(project);
}

function exitPlayShow(): void {
  if (appMode !== 'play-show') return;
  escGuard.deactivate();
  toast.setEscConfirmationVisible(false);
  playback.stop();
  engine.reset();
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

function handleSaveFile(): void {
  try {
    const project = store.getProject();
    const buffer = encodeFwFile(project);
    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const filename = buildFwFilename(project.title);

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    store.markSaved();
    toast.showToast(`Show salvo em ${filename}`, 'success');
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Não foi possível salvar o arquivo .fw.';
    toast.showToast(msg, 'error');
  }
}

async function handleOpenFile(file: File): Promise<void> {
  if (store.isDirty()) {
    const ok = await toast.confirmAction(
      'Descartar alterações não salvas?',
      'Você possui alterações não salvas no show atual. Deseja abrir o novo arquivo .fw mesmo assim?',
      'Abrir arquivo',
      'Cancelar'
    );
    if (!ok) return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const loaded = decodeFwFile(buffer);
    if (playback.isRunning()) {
      playback.stop();
    }
    engine.reset();
    store.loadProject(loaded);
    syncEngineAndSidebarFromProject();
    writeStoredTimelineHeight(loaded.view.timelineHeightPx);
    topBar.syncPlaybackState('stopped');
    toast.showToast(`Show "${loaded.title}" carregado com sucesso.`, 'success');
  } catch (err) {
    const msg =
      err instanceof FwFileError
        ? err.message
        : 'Arquivo inválido: não foi possível abrir este arquivo .fw.';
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
  engine.reset();
  const keptHeight = currentTimelineHeightPx;
  store.resetNew();
  store.updateView({ timelineHeightPx: keptHeight }, false);
  syncEngineAndSidebarFromProject();
  topBar.syncPlaybackState('stopped');
  toast.showToast('Novo show criado.', 'info', 2200);
}

const topBar = new TopBar({
  onTitleChange: (title) => store.setTitle(title),
  onPlayPreviewToggle: handlePlayPreviewToggle,
  onStopPreview: handleStopPreview,
  onPlayShow: startPlayShow,
  onToggleLoop: (loopShow) => store.updateSettings({ loopShow }),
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
  onSaveFile: handleSaveFile,
});

// Restore user's preferred timeline dock height without marking show dirty
const savedHeight = readStoredTimelineHeight();
if (savedHeight !== null) {
  store.updateView({ timelineHeightPx: savedHeight }, false);
}

// Sync initial state & reactive store rendering
activeType = sidebar.getSelectedType();
activeColor = sidebar.getSelectedColor();

store.subscribe((project, isDirty) => {
  topBar.syncProject(project, isDirty);
  timeline.render(project);
  skyOverlay.render(project);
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
    'color:rgba(242,244,248,0.88);background:rgba(24,24,31,0.9);' +
    'border:1px solid #323242;border-radius:6px;padding:6px 8px;';
  appEl.appendChild(debugEl);
}

// Initial render
topBar.syncProject(store.getProject(), store.isDirty());
timeline.render(store.getProject());
skyOverlay.render(store.getProject());
syncEngineAndSidebarFromProject();
setAppMode('builder');
topBar.syncMeasuredHeight();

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
  audio.unlock();
  if (!hasLaunchedSandboxOnce) {
    hasLaunchedSandboxOnce = true;
    launchHint?.classList.add('hidden');
  }
  spawnClickRipple(clientX, clientY);
  engine.launchAtScreenPoint(clientX, clientY, activeType, activeColor);
}

canvas.addEventListener('pointerdown', (e) => {
  if (appMode !== 'sandbox' || e.button !== 0) return;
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

window.addEventListener('keydown', (e) => {
  // Play Show mode locks out all editor shortcuts; only double-ESC exits
  if (appMode === 'play-show') {
    if (e.key === 'Escape') {
      e.preventDefault();
      handlePlayShowEscape();
    }
    return;
  }

  // Ctrl+S / Cmd+S saves .fw in builder mode
  if (appMode === 'builder' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (document.activeElement instanceof HTMLInputElement) {
      document.activeElement.blur();
    }
    handleSaveFile();
    return;
  }

  if (isEditableFocused(e.target)) return;

  if (appMode === 'builder') {
    if (e.key === ' ') {
      e.preventDefault();
      handlePlayPreviewToggle();
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      const selected = store.getSelectedCue();
      if (selected) {
        e.preventDefault();
        store.removeCue(selected.id);
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      const selected = store.getSelectedCue();
      if (selected) {
        e.preventDefault();
        store.duplicateCue(selected.id, resolveCueTiming(selected).totalDurationSec);
      }
      return;
    }

    if (e.key === 'Escape') {
      store.updateView({ selectedCueId: null });
      return;
    }
  }
});

window.addEventListener('resize', () => {
  sceneRenderer.resize(window.innerWidth, window.innerHeight);
  topBar.syncMeasuredHeight();
  currentTimelineHeightPx = timeline.reclampTimelineHeight();
  syncDebugOverlayOffset();
  skyOverlay.refreshLayout();
});

window.addEventListener('beforeunload', () => {
  sceneRenderer.dispose();
  audio.dispose();
});

// =========================================================================
// Main Animation Loop
// =========================================================================
let lastTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  if (appMode === 'play-show' && escGuard.tick(now)) {
    toast.setEscConfirmationVisible(false);
  }

  if (playback.isRunning()) {
    playback.step(dt, () => engine.isIdle());
  }

  engine.update(dt);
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
