import './style.css';
import { FireworkAudio } from './audio/FireworkAudio';
import { FireworkEngine } from './engine/FireworkEngine';
import { SceneRenderer } from './engine/SceneRenderer';
import { Sidebar } from './ui/Sidebar';
import { ColorPaletteId, FireworkTypeId } from './types';

const params = new URLSearchParams(window.location.search);
const forceCpu = params.get('cpu') === '1';
const showDebug = params.get('debug') === '1';

const canvas = document.getElementById('fireworks-canvas') as HTMLCanvasElement;
const launchHint = document.getElementById('launch-hint');

const audio = new FireworkAudio();
const sceneRenderer = new SceneRenderer(canvas, { forceCpu });
const engine = new FireworkEngine(sceneRenderer, audio, { forceCpu });

let activeType: FireworkTypeId = 'chrysanthemum';
let activeColor: ColorPaletteId = 'authentic';
let hasLaunchedOnce = false;

const sidebar = new Sidebar({
  onSelectType: (id) => {
    activeType = id;
  },
  onSelectColor: (id) => {
    activeColor = id;
  },
  onToggleMute: () => audio.toggleMute(),
  onToggleWater: (enabled) => sceneRenderer.setWaterEnabled(enabled),
});

// Sync initial state
activeType = sidebar.getSelectedType();
activeColor = sidebar.getSelectedColor();

// Discreet ?debug=1 telemetry overlay (no DOM created otherwise)
let debugEl: HTMLDivElement | null = null;
let debugAccum = 0;
if (showDebug) {
  debugEl = document.createElement('div');
  debugEl.id = 'debug-overlay';
  debugEl.style.cssText =
    'position:fixed;bottom:12px;right:12px;z-index:20;pointer-events:none;' +
    'font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;' +
    'color:rgba(255,255,255,0.78);background:rgba(0,0,0,0.55);' +
    'border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:6px 8px;';
  document.body.appendChild(debugEl);
}

function spawnClickRipple(x: number, y: number): void {
  const ripple = document.createElement('div');
  ripple.className = 'click-ripple';
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  document.body.appendChild(ripple);
  window.setTimeout(() => ripple.remove(), 460);
}

function triggerLaunch(clientX: number, clientY: number): void {
  audio.unlock();
  if (!hasLaunchedOnce) {
    hasLaunchedOnce = true;
    launchHint?.classList.add('hidden');
  }
  spawnClickRipple(clientX, clientY);
  engine.launchAtScreenPoint(clientX, clientY, activeType, activeColor);
}

// Click to launch + hold-drag for rhythmic sky barrages
let pointerDown = false;
let lastX = 0;
let lastY = 0;
let holdTimer: number | null = null;

function stopHoldBarrage(): void {
  pointerDown = false;
  if (holdTimer !== null) {
    window.clearInterval(holdTimer);
    holdTimer = null;
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  pointerDown = true;
  lastX = e.clientX;
  lastY = e.clientY;
  triggerLaunch(lastX, lastY);

  if (holdTimer !== null) {
    window.clearInterval(holdTimer);
  }
  holdTimer = window.setInterval(() => {
    if (!pointerDown) return;
    const jx = lastX + (Math.random() * 2 - 1) * 28;
    const jy = lastY + (Math.random() * 2 - 1) * 22;
    triggerLaunch(jx, jy);
  }, 240);
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointerDown) return;
  lastX = e.clientX;
  lastY = e.clientY;
});

window.addEventListener('pointerup', stopHoldBarrage);
window.addEventListener('pointercancel', stopHoldBarrage);
window.addEventListener('blur', stopHoldBarrage);

window.addEventListener('resize', () => {
  sceneRenderer.resize(window.innerWidth, window.innerHeight);
});

window.addEventListener('beforeunload', () => {
  sceneRenderer.dispose();
  audio.dispose();
});

let lastFrameTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastFrameTime) * 0.001, 0.05);
  lastFrameTime = now;

  engine.update(dt);
  sceneRenderer.render();

  if (debugEl) {
    debugAccum += dt;
    if (debugAccum >= 0.25) {
      debugAccum = 0;
      const st = engine.getStats();
      const fps = st.emaDtMs > 0 ? Math.round(1000 / st.emaDtMs) : 0;
      debugEl.textContent =
        `${st.mode} | ${fps} fps (${st.emaDtMs.toFixed(1)} ms) | LOD ${st.lodScale.toFixed(2)}\n` +
        `cpu:${st.sparks} gpu:${st.gpuSparks} rib:${st.ribbons} stl:${st.stateless} smk:${st.smoke}`;
      debugEl.style.whiteSpace = 'pre';
    }
  }
}

requestAnimationFrame(animate);
