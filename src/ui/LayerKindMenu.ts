// Feature 014 / T008 — Shared layer-kind dropdown (FR-001).
// Single implementation reused by BOTH creation triggers (LayerTabsBar ".ltb-add"
// and TimelineView "+ Camada") so the two paths can never diverge: a small
// popup with "Camada de Fogos" / "Camada de Áudio", viewport-clamped, closed by
// Esc or an outside click without effect. Styling reuses the ".ltb-menu" class.
import { LayerKind } from '../show/ShowTypes';

export interface LayerKindMenuOptions {
  /** Viewport anchor: menu opens below this point. */
  clientX: number;
  clientY: number;
  /** True = right-align the menu to clientX (button-anchored triggers). */
  alignRight?: boolean;
  onChoose(kind: LayerKind): void;
}

let activeMenu: HTMLDivElement | null = null;
let cleanup: (() => void) | null = null;

export function isLayerKindMenuOpen(): boolean {
  return activeMenu !== null;
}

export function closeLayerKindMenu(): void {
  if (!activeMenu) return;
  activeMenu.remove();
  activeMenu = null;
  cleanup?.();
  cleanup = null;
}

/** Opens the two-option layer-kind dropdown at the given viewport point. */
export function openLayerKindMenu(options: LayerKindMenuOptions): void {
  closeLayerKindMenu();

  const menu = document.createElement('div');
  menu.className = 'ltb-menu ltb-kind-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <button type="button" role="menuitem" data-kind="fireworks">Camada de Fogos</button>
    <button type="button" role="menuitem" data-kind="audio">Camada de Áudio</button>
  `;
  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  const desiredLeft = options.alignRight ? options.clientX - rect.width : options.clientX;
  menu.style.left = `${Math.max(8, Math.min(desiredLeft, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(options.clientY + 4, window.innerHeight - rect.height - 8))}px`;
  menu.style.visibility = '';

  const onMenuClick = (e: MouseEvent): void => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('button[data-kind]');
    if (!item) return;
    const kind = item.dataset.kind === 'audio' ? 'audio' : 'fireworks';
    closeLayerKindMenu();
    options.onChoose(kind);
  };
  const onPointerDown = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (target && menu.contains(target)) return;
    closeLayerKindMenu();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeLayerKindMenu();
    }
  };

  menu.addEventListener('click', onMenuClick);
  menu.addEventListener('contextmenu', (e) => e.preventDefault());
  // Defer registration so the opening click/pointerdown does not instantly close.
  window.setTimeout(() => {
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
  }, 0);

  cleanup = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };

  activeMenu = menu;
}