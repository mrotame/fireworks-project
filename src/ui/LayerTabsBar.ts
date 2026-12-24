// Feature 013 — Vertical Layers Panel docked on the right side of the timeline.
// Replaces the horizontal tabs pill with a Photoshop/Illustrator-style vertical
// panel: header ("Camadas" + count + "+"), vertically scrollable list of
// compact 2-row cards (top: name + status badge + 4 quick-action icons; bottom:
// wide dark groove thumbnail mirroring the global show axis), vertical
// drag-and-drop reorder, inline double-click rename, context menu ("⋮" or
// right-click), explicit layer selection (Windows-folder Ctrl+C model), and
// clean separation between Preview-hidden (eye icon, UI-local) and Disabled
// (power icon, ShowLayer.visible persisted in .fw v7).
import { LayerKind, SHOW_LIMITS, ShowProject } from '../show/ShowTypes';
import { openLayerKindMenu } from './LayerKindMenu';
import {
  buildLayerThumbRows,
  layerThumbRowsFingerprint,
} from '../show/LayerThumbnails';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
const POWER_ON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>`;
const POWER_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/><line x1="3" y1="3" x2="21" y2="21"/></svg>`;
const TRASH_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;
const DOTS_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>`;

export interface LayerTabsBarCallbacks {
  /** Click/right-click on a layer card activates AND explicitly selects it. */
  onSelectLayer(layerId: string): void;
  /** Pointerdown outside the panel/menu/confirm dialog clears explicit selection. */
  onLayerSelectionDismiss(): void;
  /** "+" button: opens the layer-kind dropdown (FR-001); choice creates AND activates/selects. */
  onAddLayer(kind: LayerKind): void;
  onRenameLayer(layerId: string, name: string): void;
  /** Eye icon: toggles preview-only visibility (play-show is unaffected). */
  onTogglePreviewHidden(layerId: string): void;
  /** Power icon: toggles ShowLayer.visible (preview AND play-show, .fw v7). */
  onToggleLayerVisible(layerId: string): void;
  onDuplicateLayer(layerId: string): void;
  /** Opens the per-layer settings dialog (launch depth & burst depth). */
  onOpenLayerSettings(layerId: string): void;
  /** Red trash icon / menu Delete: always routed through confirmation in main.ts. */
  onRemoveLayer(layerId: string): void;
  /** Drop of a dragged card: final-index semantics, same as store.moveLayer. */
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
  private readonly barEl: HTMLElement;
  private readonly countEl: HTMLSpanElement;
  private readonly scrollEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly indicatorEl: HTMLDivElement;

  private currentProject: ShowProject | null = null;
  private lastSignature = '';
  private renamingLayerId: string | null = null;
  private menuEl: HTMLDivElement | null = null;
  private drag: TabDragState | null = null;
  /** Per-layer thumbnail diff key (`durationSec|fingerprint`). */
  private thumbKeys = new Map<string, string>();
  /** Mirrored UI-only states owned by main.ts. */
  private selectedLayerId: string | null = null;
  private previewHiddenIds: ReadonlySet<string> = new Set();

  constructor(root: HTMLElement, callbacks: LayerTabsBarCallbacks) {
    this.callbacks = callbacks;

    this.barEl = document.createElement('aside');
    this.barEl.id = 'layer-tabs-bar';
    this.barEl.className = 'ltb-panel';
    this.barEl.setAttribute('aria-label', 'Camadas do show');
    this.barEl.innerHTML = `
      <div class="ltb-header">
        <div class="ltb-header-title">
          <span>Camadas</span>
          <span class="ltb-count" id="ltb-count">0</span>
        </div>
        <button class="ltb-add" type="button" title="Nova camada (fogos ou áudio)" aria-label="Adicionar camada">+</button>
      </div>
      <div class="ltb-scroll">
        <div class="ltb-tabs" role="tablist" aria-orientation="vertical" aria-label="Lista de camadas"></div>
        <div class="ltb-drop-indicator" aria-hidden="true"></div>
      </div>
    `;
    this.countEl = this.barEl.querySelector<HTMLSpanElement>('#ltb-count')!;
    this.scrollEl = this.barEl.querySelector<HTMLDivElement>('.ltb-scroll')!;
    this.tabsEl = this.barEl.querySelector<HTMLDivElement>('.ltb-tabs')!;
    this.indicatorEl = this.barEl.querySelector<HTMLDivElement>('.ltb-drop-indicator')!;
    root.appendChild(this.barEl);

    this.bindEvents();
  }

  // =========================================================================
  // Events
  // =========================================================================

  private bindEvents(): void {
    this.barEl
      .querySelector<HTMLButtonElement>('.ltb-add')!
      .addEventListener('click', (e) => {
        e.stopPropagation();
        // FR-001: the "+" no longer creates directly — it opens the shared
        // two-option dropdown; Esc/outside click close it without effect.
        const rect = (
          e.currentTarget as HTMLButtonElement
        ).getBoundingClientRect();
        openLayerKindMenu({
          clientX: rect.right,
          clientY: rect.bottom,
          alignRight: true,
          onChoose: (kind) => this.callbacks.onAddLayer(kind),
        });
      });

    // Card interactions via delegation (cards rebuild when structural signature changes).
    this.tabsEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('input')) return;

      const actionBtn = target.closest<HTMLButtonElement>('button[data-action]');
      const tab = target.closest<HTMLElement>('.ltb-tab');
      if (!tab) return;
      const layerId = tab.dataset.layerId!;

      if (actionBtn) {
        e.stopPropagation();
        const act = actionBtn.dataset.action;
        if (act === 'toggle-preview-hidden') {
          this.callbacks.onTogglePreviewHidden(layerId);
        } else if (act === 'toggle-visible') {
          this.callbacks.onToggleLayerVisible(layerId);
        } else if (act === 'delete-layer') {
          if (!actionBtn.disabled) this.callbacks.onRemoveLayer(layerId);
        } else if (act === 'layer-menu') {
          const rect = actionBtn.getBoundingClientRect();
          this.openMenu(layerId, rect.right, rect.bottom + 4, true);
        }
        return;
      }

      this.callbacks.onSelectLayer(layerId);
    });

    this.tabsEl.addEventListener('dblclick', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('input') || target.closest('button[data-action]')) return;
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
      const layerId = tab.dataset.layerId!;
      // Windows-folder model: right-clicking selects the layer before opening menu.
      this.callbacks.onSelectLayer(layerId);
      this.openMenu(layerId, e.clientX, e.clientY, false);
    });

    // HTML5 vertical drag-and-drop reordering.
    this.tabsEl.addEventListener('dragstart', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('button[data-action]') || target.closest('input')) {
        e.preventDefault();
        return;
      }
      const tab = target.closest<HTMLElement>('.ltb-tab');
      if (!tab || !this.currentProject) return;
      const layerId = tab.dataset.layerId!;
      const fromIndex = this.currentProject.layers.findIndex((l) => l.id === layerId);
      if (fromIndex < 0) return;
      this.drag = { layerId, fromIndex, slot: fromIndex, cancelled: false };
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', layerId);
        e.dataTransfer.effectAllowed = 'move';
      }
      window.setTimeout(() => tab.classList.add('dragging'), 0);
    });
    this.tabsEl.addEventListener('dragend', () => this.endDrag());

    this.scrollEl.addEventListener('dragover', (e) => {
      if (!this.drag) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.drag.slot = this.computeSlot(e.clientY);
      this.positionIndicator(this.drag.slot);
    });
    this.scrollEl.addEventListener('drop', (e) => {
      if (!this.drag || this.drag.cancelled) {
        this.endDrag();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const slot = this.computeSlot(e.clientY);
      const from = this.drag.fromIndex;
      const to = slot > from ? slot - 1 : slot;
      const layerId = this.drag.layerId;
      this.endDrag();
      if (to !== from) this.callbacks.onReorderLayer(layerId, to);
    });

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

    // Close context menu and dismiss explicit layer selection on outside pointerdown.
    document.addEventListener('pointerdown', (e) => {
      const target = e.target as Node | null;
      const inMenu = !!(this.menuEl && target && this.menuEl.contains(target));
      if (this.menuEl && !inMenu) {
        this.closeMenu();
      }
      if (!target) return;
      const el = target instanceof Element ? target : target.parentElement;
      const inPanel = this.barEl.contains(target);
      const inConfirm = !!el?.closest('.confirm-card, .confirm-backdrop');
      if (!inPanel && !inMenu && !inConfirm) {
        this.callbacks.onLayerSelectionDismiss();
      }
    });
  }

  // =========================================================================
  // Rendering & external UI state
  // =========================================================================

  public applySelection(selectedLayerId: string | null): void {
    this.selectedLayerId = selectedLayerId;
    const tabs = this.tabsEl.querySelectorAll<HTMLElement>('.ltb-tab');
    for (const tab of tabs) {
      const isSelected = tab.dataset.layerId === selectedLayerId;
      tab.classList.toggle('selected', isSelected);
      if (isSelected) {
        tab.setAttribute('data-layer-selected', 'true');
      } else {
        tab.removeAttribute('data-layer-selected');
      }
    }
  }

  public setPreviewHiddenLayerIds(ids: ReadonlySet<string>): void {
    this.previewHiddenIds = ids;
  }

  public render(project: ShowProject): void {
    this.currentProject = project;
    this.countEl.textContent = String(project.layers.length);
    const activeId = this.resolveActiveLayerId(project);
    const signature = JSON.stringify([
      project.layers.map((l) => [
        l.id,
        l.name,
        l.visible ? 1 : 0,
        this.previewHiddenIds.has(l.id) ? 1 : 0,
      ]),
      activeId ?? null,
    ]);
    if (signature !== this.lastSignature && this.renamingLayerId === null) {
      this.lastSignature = signature;
      this.buildTabs(project, activeId);
      this.applySelection(this.selectedLayerId);
      this.updateThumbs(project, true);
      return;
    }
    this.applySelection(this.selectedLayerId);
    this.updateThumbs(project, false);
  }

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
      const rows = buildLayerThumbRows(project, layer.id);
      const key = axisKey + layerThumbRowsFingerprint(rows);
      if (!forceAll && this.thumbKeys.get(layer.id) === key) continue;
      this.thumbKeys.set(layer.id, key);
      const hasAnyMark = rows.some((r) => r.length > 0);
      if (!hasAnyMark) {
        thumb.innerHTML = '';
        continue;
      }
      let html = '';
      for (const row of rows) {
        html += '<div class="ltb-thumb-row">';
        for (const mark of row) {
          const left = (mark.startSec / axisDuration) * 100;
          const width = (mark.durationSec / axisDuration) * 100;
          html += `<i style="left:${left.toFixed(3)}%;width:${width.toFixed(
            3
          )}%;background:${mark.colorHex}"></i>`;
        }
        html += '</div>';
      }
      thumb.innerHTML = html;
    }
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
    const canDelete = project.layers.length > SHOW_LIMITS.MIN_LAYERS;

    this.tabsEl.innerHTML = project.layers
      .map((layer) => {
        const isActive = layer.id === activeId;
        const isSelected = layer.id === this.selectedLayerId;
        const isDisabled = !layer.visible;
        const isPreviewHidden = this.previewHiddenIds.has(layer.id);
        const classes = [
          'ltb-tab',
          isActive ? 'active' : '',
          isSelected ? 'selected' : '',
          isDisabled ? 'layer-hidden-tab' : '',
          !isDisabled && isPreviewHidden ? 'layer-preview-hidden' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const isAudio = layer.kind === 'audio';
        const kindBadge = isAudio
          ? '<span class="ltb-badge ltb-badge-audio" title="Camada de áudio">♪</span>'
          : '';
        const badge = isDisabled
          ? '<span class="ltb-badge ltb-badge-disabled">desativada</span>'
          : isPreviewHidden
            ? '<span class="ltb-badge ltb-badge-hidden">oculta</span>'
            : '';

        return `<div class="${classes}" role="tab" draggable="true" tabindex="${
          isActive ? '0' : '-1'
        }" data-layer-id="${escapeHtml(layer.id)}" data-layer-kind="${
          isAudio ? 'audio' : 'fireworks'
        }" ${
          isSelected ? 'data-layer-selected="true"' : ''
        } aria-selected="${isActive ? 'true' : 'false'}" title="${escapeHtml(
          layer.name
        )} — duplo clique renomeia · botão direito abre o menu">
          <div class="ltb-tab-head">
            <div class="ltb-tab-title">
              ${kindBadge}
              <span class="ltb-tab-name">${escapeHtml(layer.name)}</span>
              ${badge}
            </div>
            <div class="ltb-actions">
              <button type="button" class="ltb-ico-btn${
                isPreviewHidden ? ' is-eye-off' : ''
              }" data-action="toggle-preview-hidden" title="${
          isPreviewHidden
            ? 'Mostrar no preview (continua no show)'
            : 'Ocultar apenas do preview (mantém no show)'
        }" aria-label="${
          isPreviewHidden ? 'Mostrar no preview' : 'Ocultar no preview'
        }" aria-pressed="${isPreviewHidden ? 'true' : 'false'}">${
          isPreviewHidden ? EYE_OFF_SVG : EYE_OPEN_SVG
        }</button>
              <button type="button" class="ltb-ico-btn${
                isDisabled ? ' is-power-off' : ''
              }" data-action="toggle-visible" title="${
          isDisabled
            ? 'Ativar camada no preview e no show'
            : 'Desativar camada (remove do preview e do show)'
        }" aria-label="${
          isDisabled ? 'Ativar camada' : 'Desativar camada'
        }" aria-pressed="${isDisabled ? 'true' : 'false'}">${
          isDisabled ? POWER_OFF_SVG : POWER_ON_SVG
        }</button>
              <button type="button" class="ltb-ico-btn ltb-ico-danger" data-action="delete-layer" title="${
          canDelete
            ? 'Excluir camada (com confirmação)'
            : 'O show precisa manter pelo menos 1 camada'
        }" aria-label="Excluir camada" ${canDelete ? '' : 'disabled'}>${TRASH_SVG}</button>
              <button type="button" class="ltb-ico-btn" data-action="layer-menu" title="Opções da camada" aria-label="Opções da camada">${DOTS_SVG}</button>
            </div>
          </div>
          <div class="ltb-thumb" aria-hidden="true"></div>
        </div>`;
      })
      .join('');

    const activeTab = this.tabsEl.querySelector<HTMLElement>('.ltb-tab.active');
    if (activeTab) {
      activeTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
  }

  public focusActiveTab(): void {
    const active = this.tabsEl.querySelector<HTMLElement>('.ltb-tab.active');
    active?.focus({ preventScroll: true });
  }

  // =========================================================================
  // Inline rename (double click or menu)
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
    tab.draggable = false;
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
      this.lastSignature = '';
      if (this.currentProject) this.render(this.currentProject);
      if (commit) this.callbacks.onRenameLayer(layerId, nextName);
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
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
  // Context menu ("⋮" button or right-click)
  // =========================================================================

  private openMenu(
    layerId: string,
    clientX: number,
    clientY: number,
    alignRight: boolean
  ): void {
    this.closeMenu();
    const project = this.currentProject;
    const layer = project?.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const canDelete = project!.layers.length > SHOW_LIMITS.MIN_LAYERS;
    const isPreviewHidden = this.previewHiddenIds.has(layer.id);
    const isAudio = layer.kind === 'audio';

    const menu = document.createElement('div');
    menu.className = 'ltb-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" role="menuitem" data-act="rename">Renomear…</button>
      ${
        isAudio
          ? ''
          : '<button type="button" role="menuitem" data-act="settings">Configurações da camada…</button>'
      }
      <button type="button" role="menuitem" data-act="preview-hide">${
        isPreviewHidden ? 'Mostrar no preview' : 'Ocultar no preview'
      }</button>
      <button type="button" role="menuitem" data-act="visibility">${
        layer.visible ? 'Desativar camada (preview + show)' : 'Ativar camada'
      }</button>
      <button type="button" role="menuitem" data-act="duplicate">Duplicar camada</button>
      <button type="button" role="menuitem" data-act="delete" class="ltb-danger" ${
        canDelete ? '' : 'disabled title="O show precisa manter pelo menos 1 camada"'
      }>Excluir camada…</button>
    `;
    menu.style.visibility = 'hidden';
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const desiredLeft = alignRight ? clientX - rect.width : clientX;
    menu.style.left = `${Math.max(8, Math.min(desiredLeft, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(clientY, window.innerHeight - rect.height - 8))}px`;
    menu.style.visibility = '';

    menu.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]');
      if (!item || item.hasAttribute('disabled')) return;
      const act = item.dataset.act!;
      this.closeMenu();
      if (act === 'rename') this.startInlineRename(layerId);
      else if (act === 'settings') this.callbacks.onOpenLayerSettings(layerId);
      else if (act === 'preview-hide') this.callbacks.onTogglePreviewHidden(layerId);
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
  // Vertical drag reorder indicator (2px horizontal line)
  // =========================================================================

  private computeSlot(clientY: number): number {
    const tabs = Array.from(this.tabsEl.querySelectorAll<HTMLElement>('.ltb-tab'));
    for (let i = 0; i < tabs.length; i += 1) {
      const rect = tabs[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return tabs.length;
  }

  private positionIndicator(slot: number): void {
    const tabs = Array.from(this.tabsEl.querySelectorAll<HTMLElement>('.ltb-tab'));
    let y: number;
    if (slot < tabs.length) {
      y = tabs[slot].offsetTop - 4;
    } else if (tabs.length > 0) {
      const last = tabs[tabs.length - 1];
      y = last.offsetTop + last.offsetHeight + 2;
    } else {
      y = 0;
    }
    this.indicatorEl.style.top = `${y}px`;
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
