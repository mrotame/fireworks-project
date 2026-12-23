// Feature 012 / T018 — Layer tabs bar (FR-012, FR-013, FR-024, FR-026, R7).
// Standalone horizontal bar in the bottom-right corner of the Planner area,
// floating above the timeline dock: one tab per layer in canonical order
// (ShowProject.layers is BOTH data and visual order — R8), fixed ‹ › and +
// buttons (flex-shrink: 0), horizontal overflow scroll with FULL labels,
// auto-scroll of the active tab, hidden-layer dimming + eye-off badge,
// double-click inline rename, right-click menu (rename / show-hide /
// duplicate / delete) and HTML5 drag-and-drop reordering with a 2px vertical
// insertion indicator (Esc or drop outside the bar cancels). All mutations go
// through callbacks wired in main.ts (undo capture lives there — FR-008/R2);
// this module owns DOM only.
import { SHOW_LIMITS, ShowProject } from '../show/ShowTypes';
import {
  buildLayerThumbMarks,
  layerThumbFingerprint,
} from '../show/LayerThumbnails';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EYE_OFF_BADGE_SVG = `<svg class="ltb-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

export interface LayerTabsBarCallbacks {
  /** Click on a tab (or ‹ ›) activates the layer — pure view state, no undo. */
  onSelectLayer(layerId: string): void;
  /** "+" button: creates a new layer AND makes it active (R7). */
  onAddLayer(): void;
  onRenameLayer(layerId: string, name: string): void;
  onToggleLayerVisible(layerId: string): void;
  onDuplicateLayer(layerId: string): void;
  onRemoveLayer(layerId: string): void;
  /** Drop of a dragged tab: final-index semantics, same as store.moveLayer. */
  onReorderLayer(layerId: string, toIndex: number): void;
}

interface TabDragState {
  layerId: string;
  fromIndex: number;
  slot: number;
  cancelled: boolean;
}

export class LayerTabsBar {
  private readonly callbacks: LayerTabsBarCallbacks;
  private readonly barEl: HTMLDivElement;
  private readonly scrollEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly indicatorEl: HTMLDivElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;

  private currentProject: ShowProject | null = null;
  private lastSignature = '';
  private renamingLayerId: string | null = null;
  private menuEl: HTMLDivElement | null = null;
  private drag: TabDragState | null = null;
  /** Feature 013 / T004 — per-layer thumbnail diff key (data-model.md Entidade 3). */
  private thumbKeys = new Map<string, string>();

  constructor(root: HTMLElement, callbacks: LayerTabsBarCallbacks) {
    this.callbacks = callbacks;

    this.barEl = document.createElement('div');
    this.barEl.id = 'layer-tabs-bar';
    this.barEl.className = 'ltb-bar';
    this.barEl.setAttribute('role', 'tablist');
    this.barEl.setAttribute('aria-label', 'Camadas do show');
    this.barEl.innerHTML = `
      <button class="ltb-nav" type="button" data-ltb-nav="prev" title="Camada anterior (PageUp)" aria-label="Camada anterior">‹</button>
      <div class="ltb-scroll">
        <div class="ltb-tabs"></div>
        <div class="ltb-drop-indicator" aria-hidden="true"></div>
      </div>
      <button class="ltb-nav" type="button" data-ltb-nav="next" title="Próxima camada (PageDown)" aria-label="Próxima camada">›</button>
      <button class="ltb-add" type="button" title="Nova camada" aria-label="Adicionar camada">+</button>
    `;
    this.scrollEl = this.barEl.querySelector<HTMLDivElement>('.ltb-scroll')!;
    this.tabsEl = this.barEl.querySelector<HTMLDivElement>('.ltb-tabs')!;
    this.indicatorEl = this.barEl.querySelector<HTMLDivElement>('.ltb-drop-indicator')!;
    this.prevBtn = this.barEl.querySelector<HTMLButtonElement>('[data-ltb-nav="prev"]')!;
    this.nextBtn = this.barEl.querySelector<HTMLButtonElement>('[data-ltb-nav="next"]')!;
    root.appendChild(this.barEl);

    this.bindEvents();
  }

  // =========================================================================
  // Events
  // =========================================================================

  private bindEvents(): void {
    this.prevBtn.addEventListener('click', () => this.stepActive(-1));
    this.nextBtn.addEventListener('click', () => this.stepActive(1));
    this.barEl
      .querySelector<HTMLButtonElement>('.ltb-add')!
      .addEventListener('click', () => this.callbacks.onAddLayer());

    // Tab interactions via delegation (tabs are rebuilt on every render).
    this.tabsEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('input')) return; // rename input clicks stay local
      const tab = target.closest<HTMLElement>('.ltb-tab');
      if (!tab) return;
      this.callbacks.onSelectLayer(tab.dataset.layerId!);
    });
    this.tabsEl.addEventListener('dblclick', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('input')) return;
      const tab = target.closest<HTMLElement>('.ltb-tab');
      if (!tab) return;
      e.preventDefault();
      this.startInlineRename(tab.dataset.layerId!);
    });
    this.tabsEl.addEventListener('contextmenu', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('.ltb-tab');
      if (!tab) return;
      e.preventDefault();
      e.stopPropagation();
      this.openMenu(tab.dataset.layerId!, e.clientX, e.clientY);
    });

    // HTML5 drag-and-drop reordering (FR-026 / R7).
    this.tabsEl.addEventListener('dragstart', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('.ltb-tab');
      if (!tab || !this.currentProject) return;
      const layerId = tab.dataset.layerId!;
      const fromIndex = this.currentProject.layers.findIndex((l) => l.id === layerId);
      if (fromIndex < 0) return;
      this.drag = { layerId, fromIndex, slot: fromIndex, cancelled: false };
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', layerId);
        e.dataTransfer.effectAllowed = 'move';
      }
      // Defer the class so the drag snapshot keeps the normal look.
      window.setTimeout(() => tab.classList.add('dragging'), 0);
    });
    this.tabsEl.addEventListener('dragend', () => this.endDrag());

    this.scrollEl.addEventListener('dragover', (e) => {
      if (!this.drag) return; // only our own tabs
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.drag.slot = this.computeSlot(e.clientX);
      this.positionIndicator(this.drag.slot);
    });
    this.scrollEl.addEventListener('drop', (e) => {
      if (!this.drag || this.drag.cancelled) {
        this.endDrag();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const slot = this.computeSlot(e.clientX);
      // Convert the "before tab N" slot into final-index semantics and skip
      // same-position drops (the store would reject them anyway).
      const from = this.drag.fromIndex;
      const to = slot > from ? slot - 1 : slot;
      const layerId = this.drag.layerId;
      this.endDrag();
      if (to !== from) this.callbacks.onReorderLayer(layerId, to);
    });

    // Esc cancels an in-flight reorder ("Esc cancela sem efeitos", R7). The
    // native drag is also cancelled by the browser; the flag makes the drop a
    // guaranteed no-op even if a browser still fires it.
    document.addEventListener('keydown', (e) => {
      if (this.menuEl) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeMenu();
        }
        return;
      }
      if (this.drag && e.key === 'Escape') {
        this.drag.cancelled = true;
      }
    });

    // Wheel over the bar scrolls horizontally ( deltaY → scrollLeft ), keeping
    // FULL labels visible instead of shrinking them (FR-024 / Q5).
    this.scrollEl.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (this.scrollEl.scrollWidth <= this.scrollEl.clientWidth + 1) return;
        e.preventDefault();
        this.scrollEl.scrollLeft += e.deltaY;
      },
      { passive: false }
    );

    // Pointer-drag scrolling on the bar background (between/around tabs).
    let scrollDrag: { startX: number; startScroll: number } | null = null;
    this.scrollEl.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.ltb-tab') || target.tagName === 'INPUT') return;
      scrollDrag = { startX: e.clientX, startScroll: this.scrollEl.scrollLeft };
      this.scrollEl.setPointerCapture(e.pointerId);
    });
    this.scrollEl.addEventListener('pointermove', (e) => {
      if (!scrollDrag) return;
      this.scrollEl.scrollLeft = scrollDrag.startScroll - (e.clientX - scrollDrag.startX);
    });
    const endScrollDrag = (): void => {
      scrollDrag = null;
    };
    this.scrollEl.addEventListener('pointerup', endScrollDrag);
    this.scrollEl.addEventListener('pointercancel', endScrollDrag);

    // Close the context menu on any outside pointerdown.
    document.addEventListener('pointerdown', (e) => {
      if (this.menuEl && !this.menuEl.contains(e.target as Node)) {
        this.closeMenu();
      }
    });
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  public render(project: ShowProject): void {
    this.currentProject = project;
    // Rebuild only when the structural signature changes; a render triggered
    // while an inline rename is in flight must NOT clobber the input. The
    // thumbnail pass (FR-003) runs INDEPENDENTLY of that early return: cue
    // edits do not change the tab signature, so every store emit funnels here
    // and the per-layer diff key keeps unchanged thumbnails a DOM no-op.
    const activeId = this.resolveActiveLayerId(project);
    const signature = JSON.stringify([
      project.layers.map((l) => [l.id, l.name, l.visible ? 1 : 0]),
      activeId ?? null,
    ]);
    if (signature !== this.lastSignature || this.renamingLayerId !== null) {
      this.lastSignature = signature;
      this.buildTabs(project, activeId);
      this.updateThumbs(project, true);
      return;
    }
    this.updateThumbs(project, false);
  }

  /**
   * Feature 013 / T004 — thumbnail pass (contracts/layer-thumbnails.md §3).
   * Rewrites `.ltb-thumb` only when the layer diff key changed (`project.
   * durationSec` + fingerprint of the marks — clarify Q2: a global duration
   * change re-scales every thumbnail) or when the tabs were just rebuilt.
   * Playhead-only emits at 60fps cost pure arithmetic + a DOM no-op.
   */
  private updateThumbs(project: ShowProject, forceAll: boolean): void {
    const axisDuration = Math.max(1e-6, project.durationSec);
    const axisKey = `${project.durationSec}|`;
    const seen = new Set<string>();
    for (const layer of project.layers) {
      seen.add(layer.id);
      const tab = this.tabsEl.querySelector<HTMLElement>(
        `.ltb-tab[data-layer-id="${CSS.escape(layer.id)}"]`
      );
      const thumb = tab?.querySelector<HTMLElement>('.ltb-thumb');
      if (!thumb) continue;
      const marks = buildLayerThumbMarks(project, layer.id);
      const key = axisKey + layerThumbFingerprint(marks);
      if (!forceAll && this.thumbKeys.get(layer.id) === key) continue;
      this.thumbKeys.set(layer.id, key);
      let html = '';
      for (const mark of marks) {
        const left = (mark.startSec / axisDuration) * 100;
        const width = (mark.durationSec / axisDuration) * 100;
        html += `<i style="left:${left.toFixed(3)}%;width:${width.toFixed(
          3
        )}%;background:${mark.colorHex}"></i>`;
      }
      thumb.innerHTML = html;
    }
    // Prune diff keys of layers that no longer exist.
    for (const layerId of this.thumbKeys.keys()) {
      if (!seen.has(layerId)) this.thumbKeys.delete(layerId);
    }
  }

  private resolveActiveLayerId(project: ShowProject): string | null {
    const requested = project.view.activeLayerId;
    if (requested && project.layers.some((l) => l.id === requested)) {
      return requested;
    }
    return project.layers[0]?.id ?? null;
  }

  private buildTabs(project: ShowProject, activeId: string | null): void {
    this.tabsEl.innerHTML = project.layers
      .map((layer) => {
        const isActive = layer.id === activeId;
        const hidden = !layer.visible;
        const classes = [
          'ltb-tab',
          isActive ? 'active' : '',
          hidden ? 'layer-hidden-tab' : '',
        ]
          .filter(Boolean)
          .join(' ');
        // Roving tabindex (T022 / FR-014): only the active tab is a Tab stop,
        // so PageUp/PageDown focus-scoped navigation has an anchor inside the
        // bar without turning every layer into a keyboard trap.
        // Feature 013 / T004: compact two-line card — head (name + eye-off
        // badge) over the decorative thumbnail strip (.ltb-thumb, aria-hidden;
        // marks are painted by updateThumbs). Tablist ARIA semantics still
        // reflect the ACTIVE layer (FR-005); selection is a separate concern.
        return `<div class="${classes}" role="tab" draggable="true" tabindex="${isActive ? '0' : '-1'}" data-layer-id="${escapeHtml(
          layer.id
        )}" aria-selected="${isActive ? 'true' : 'false'}" title="${escapeHtml(
          layer.name
        )} — duplo clique renomeia · botão direito abre o menu">
          <div class="ltb-tab-head">
            <span class="ltb-tab-name">${escapeHtml(layer.name)}</span>
            ${hidden ? EYE_OFF_BADGE_SVG : ''}
          </div>
          <div class="ltb-thumb" aria-hidden="true"></div>
        </div>`;
      })
      .join('');

    // Auto-scroll the active tab into view whenever it changes by ANY means
    // (click, shortcut, creation, paste — FR-024 / Q5). Exactly R7's call:
    // instant `inline: 'nearest'` (smooth animations are unreliable right
    // after the innerHTML rebuild and are not required by the contract).
    const activeTab = this.tabsEl.querySelector<HTMLElement>('.ltb-tab.active');
    if (activeTab) {
      activeTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
  }

  /**
   * T022 / FR-014: keeps keyboard focus inside the bar after the tabs are
   * rebuilt by a PageUp/PageDown navigation (the rebuilt node is detached,
   * which would drop the focus scope and stop the next keypress from
   * navigating again).
   */
  public focusActiveTab(): void {
    const active = this.tabsEl.querySelector<HTMLElement>('.ltb-tab.active');
    active?.focus({ preventScroll: true });
  }

  private stepActive(delta: number): void {
    const project = this.currentProject;
    if (!project || project.layers.length === 0) return;
    const activeId = this.resolveActiveLayerId(project);
    const index = project.layers.findIndex((l) => l.id === activeId);
    const nextIndex = Math.min(
      Math.max(index + delta, 0),
      project.layers.length - 1
    );
    const next = project.layers[nextIndex];
    if (next && next.id !== activeId) this.callbacks.onSelectLayer(next.id);
  }

  // =========================================================================
  // Inline rename (double click)
  // =========================================================================

  private startInlineRename(layerId: string): void {
    const project = this.currentProject;
    const layer = project?.layers.find((l) => l.id === layerId);
    if (!layer) return;
    this.cancelInlineRename();

    const tab = this.tabsEl.querySelector<HTMLElement>(
      `.ltb-tab[data-layer-id="${CSS.escape(layerId)}"]`
    );
    const nameEl = tab?.querySelector<HTMLElement>('.ltb-tab-name');
    if (!tab || !nameEl) return;

    const input = document.createElement('input');
    input.className = 'ltb-rename-input';
    input.type = 'text';
    input.value = layer.name;
    input.maxLength = SHOW_LIMITS.MAX_LAYER_NAME_LEN;
    input.setAttribute('aria-label', `Renomear camada ${layer.name}`);
    tab.draggable = false; // no DnD while editing
    nameEl.replaceWith(input);
    this.renamingLayerId = layerId;
    input.focus();
    input.select();

    let finished = false;
    const finish = (commit: boolean): void => {
      if (finished) return;
      finished = true;
      const nextName = input.value;
      this.renamingLayerId = null;
      // Force a rebuild so the input is replaced by the label even when the
      // commit was a no-op (same name) and no store event fires.
      this.lastSignature = '';
      if (this.currentProject) this.render(this.currentProject);
      if (commit) this.callbacks.onRenameLayer(layerId, nextName);
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // never leak Enter/Esc to global shortcuts
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  private cancelInlineRename(): void {
    if (this.renamingLayerId === null) return;
    this.renamingLayerId = null;
    this.lastSignature = '';
    if (this.currentProject) this.render(this.currentProject);
  }

  // =========================================================================
  // Context menu (right click): rename / show-hide / duplicate / delete
  // =========================================================================

  private openMenu(layerId: string, clientX: number, clientY: number): void {
    this.closeMenu();
    const project = this.currentProject;
    const layer = project?.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const canDelete = project!.layers.length > SHOW_LIMITS.MIN_LAYERS;

    const menu = document.createElement('div');
    menu.className = 'ltb-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" role="menuitem" data-act="rename">Renomear…</button>
      <button type="button" role="menuitem" data-act="visibility">${
        layer.visible ? 'Ocultar camada' : 'Mostrar camada'
      }</button>
      <button type="button" role="menuitem" data-act="duplicate">Duplicar camada</button>
      <button type="button" role="menuitem" data-act="delete" class="ltb-danger" ${
        canDelete ? '' : 'disabled title="O show precisa manter pelo menos 1 camada"'
      }>Excluir camada</button>
    `;
    // Measure before positioning so the menu stays inside the viewport.
    menu.style.visibility = 'hidden';
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(clientX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(clientY, window.innerHeight - rect.height - 8))}px`;
    menu.style.visibility = '';

    menu.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]');
      if (!item || item.hasAttribute('disabled')) return;
      const act = item.dataset.act!;
      this.closeMenu();
      if (act === 'rename') this.startInlineRename(layerId);
      else if (act === 'visibility') this.callbacks.onToggleLayerVisible(layerId);
      else if (act === 'duplicate') this.callbacks.onDuplicateLayer(layerId);
      else if (act === 'delete') this.callbacks.onRemoveLayer(layerId);
    });
    menu.addEventListener('contextmenu', (e) => e.preventDefault());

    this.menuEl = menu;
  }

  private closeMenu(): void {
    if (!this.menuEl) return;
    this.menuEl.remove();
    this.menuEl = null;
  }

  // =========================================================================
  // Drag reorder indicator (2px vertical line — FR-026 / R7)
  // =========================================================================

  private computeSlot(clientX: number): number {
    const tabs = Array.from(
      this.tabsEl.querySelectorAll<HTMLElement>('.ltb-tab')
    );
    for (let i = 0; i < tabs.length; i += 1) {
      const rect = tabs[i].getBoundingClientRect();
      if (clientX < rect.left + rect.width / 2) return i;
    }
    return tabs.length;
  }

  private positionIndicator(slot: number): void {
    const tabs = Array.from(
      this.tabsEl.querySelectorAll<HTMLElement>('.ltb-tab')
    );
    let x: number;
    if (slot < tabs.length) {
      x = tabs[slot].offsetLeft - 3;
    } else if (tabs.length > 0) {
      const last = tabs[tabs.length - 1];
      x = last.offsetLeft + last.offsetWidth + 1;
    } else {
      x = 0;
    }
    this.indicatorEl.style.left = `${x}px`;
    this.indicatorEl.classList.add('visible');
  }

  private endDrag(): void {
    if (this.drag) {
      const tab = this.tabsEl.querySelector<HTMLElement>(
        `.ltb-tab[data-layer-id="${CSS.escape(this.drag.layerId)}"]`
      );
      tab?.classList.remove('dragging');
    }
    this.drag = null;
    this.indicatorEl.classList.remove('visible');
  }
}