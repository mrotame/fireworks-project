import './style.css';
import { FireworkAudio } from './audio/FireworkAudio';
import { FireworkEngine } from './engine/FireworkEngine';
import { SceneRenderer } from './engine/SceneRenderer';
import { Sidebar } from './ui/Sidebar';
import { ColorPaletteId, FireworkTypeId } from './types';

const canvas = document.getElementById('fireworks-canvas') as HTMLCanvasElement;
const launchHint = document.getElementById('launch-hint');

const audio = new FireworkAudio();
const sceneRenderer = new SceneRenderer(canvas);
const engine = new FireworkEngine(sceneRenderer, audio);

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
});

// Sync initial state
activeType = sidebar.getSelectedType();
activeColor = sidebar.getSelectedColor();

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
    // Slight organic spread when holding for a barrage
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

// Responsive viewport resize
window.addEventListener('resize', () => {
  sceneRenderer.resize(window.innerWidth, window.innerHeight);
});

// Main high-precision simulation loop
let lastFrameTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastFrameTime) * 0.001, 0.05);
  lastFrameTime = now;

  engine.update(dt);
  sceneRenderer.render();
}

requestAnimationFrame(animate);
