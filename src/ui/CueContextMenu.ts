import { COLOR_OPTIONS, FIREWORK_PRESETS } from '../engine/presets';
import { resolveCueTrajectory } from '../show/RocketTrajectory';
import { DEFAULT_CUSTOM_COLOR_HEX, generateRandomSeed, sanitizeSeed } from '../show/SeededRandom';
import { SHOW_LIMITS, ShowCue, AudioCue } from '../show/ShowTypes';
import { ColorPaletteId, FireworkTypeId } from '../types';

export interface CueContextMenuCallbacks {
  /** Returns false when the type switch cannot fit the available track gap */
  onChangeType(cueId: string, nextType: FireworkTypeId): boolean;
  onChangeSeed(cueId: string, nextSeed: number): void;
  onChangeColor(cueId: string, palette: ColorPaletteId, customColorHex?: string): void;
  onChangeLaunchX?(cueId: string, launchX: number | null): void;
  onChangeLaunchAngle?(cueId: string, launchAngleDeg: number | null): void;
  onChangeSway?(cueId: string, swayIntensity: number | null): void;
  /** Feature 023 (T013): cue ascent-visual override; null ⇒ herdar. */
  onChangeCueAscentVisuals?(cueId: string, value: boolean | null): void;
  /** Feature 023 (T013): cue ascent-audio override; null ⇒ herdar. */
  onChangeCueMuteLaunchAudio?(cueId: string, value: boolean | null): void;
  onDuplicate(cueId: string): void;
  onDelete(cueId: string): void;
  getCue(cueId: string): ShowCue | null;
  onClose(): void;
}

export class CueContextMenu {
  private menuEl: HTMLDivElement | null = null;
  private cueId: string | null = null;
  private readonly callbacks: CueContextMenuCallbacks;
  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (this.menuEl && !this.menuEl.contains(e.target as Node)) this.close();
  };
  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  constructor(callbacks: CueContextMenuCallbacks) {
    this.callbacks = callbacks;
  }

  public isOpen(): boolean {
    return this.menuEl !== null;
  }

  public getOpenCueId(): string | null {
    return this.cueId;
  }

  public open(cueId: string, clientX: number, clientY: number): void {
    this.close(false);
    const cue = this.callbacks.getCue(cueId);
    if (!cue) return;
    this.cueId = cueId;

    const menu = document.createElement('div');
    menu.className = 'cue-context-menu';
    menu.setAttribute('role', 'menu');
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());

    const typeOptions = FIREWORK_PRESETS.map(
      (p) =>
        `<option value="${p.id}" ${p.id === cue.type ? 'selected' : ''}>${p.name}</option>`
    ).join('');

    const swatches = COLOR_OPTIONS.filter((o) => o.id !== 'custom')
      .map(
        (o) =>
          `<button type="button" class="ccm-swatch ${o.id === 'random' ? 'ccm-swatch-random' : ''} ${o.id === cue.colorPalette ? 'active' : ''}" data-color="${o.id}" style="--swatch:${o.swatchCss}" title="${o.label}" aria-label="${o.label}">${o.id === 'random' ? '?' : ''}</button>`
      )
      .join('');
    const customHex = cue.customColorHex ?? DEFAULT_CUSTOM_COLOR_HEX;

    menu.innerHTML = `
      <div class="ccm-row">
        <label class="ccm-label" for="ccm-type">Tipo</label>
        <select id="ccm-type" class="ccm-select">${typeOptions}</select>
      </div>
      <div class="ccm-row ccm-seed-row">
        <label class="ccm-label" for="ccm-seed-num">Seed</label>
        <input id="ccm-seed-range" class="ccm-range" type="range" min="${SHOW_LIMITS.MIN_SEED}" max="${SHOW_LIMITS.MAX_SEED}" step="1" value="${cue.seed}" aria-label="Seed (barra deslizante)" />
        <input id="ccm-seed-num" class="ccm-num" type="number" min="${SHOW_LIMITS.MIN_SEED}" max="${SHOW_LIMITS.MAX_SEED}" step="1" value="${cue.seed}" />
        <button id="ccm-seed-rand" class="ccm-icon-btn" type="button" title="Sortear nova seed" aria-label="Sortear nova seed">&#x21BB;</button>
      </div>
      <div class="ccm-traj-section" id="ccm-traj-section">
        <div class="ccm-row ccm-traj-row" id="ccm-launch-row">
          <label class="ccm-label" for="ccm-launch-num">Base</label>
          <input id="ccm-launch-range" class="ccm-range" type="range" min="4" max="96" step="1" aria-label="Ponto de partida na base (%)" />
          <input id="ccm-launch-num" class="ccm-num ccm-num-sm" type="number" min="4" max="96" step="1" />
          <button id="ccm-launch-auto" class="ccm-auto-btn" type="button" title="Restaurar ponto de partida para automático (seed)">Auto</button>
        </div>
        <div class="ccm-row ccm-traj-row" id="ccm-angle-row">
          <label class="ccm-label" for="ccm-angle-num">Ângulo</label>
          <input id="ccm-angle-range" class="ccm-range" type="range" min="-60" max="60" step="1" aria-label="Ângulo de disparo (graus)" />
          <input id="ccm-angle-num" class="ccm-num ccm-num-sm" type="number" min="-60" max="60" step="1" />
          <button id="ccm-angle-auto" class="ccm-auto-btn" type="button" title="Restaurar ângulo para automático (seed)">Auto</button>
        </div>
        <div class="ccm-row ccm-traj-row" id="ccm-sway-row">
          <label class="ccm-label" for="ccm-sway-num">Balanço</label>
          <input id="ccm-sway-range" class="ccm-range" type="range" min="0" max="100" step="1" aria-label="Balanço lateral (0% reto até 100%)" />
          <input id="ccm-sway-num" class="ccm-num ccm-num-sm" type="number" min="0" max="100" step="1" />
          <button id="ccm-sway-auto" class="ccm-auto-btn" type="button" title="Restaurar balanço lateral para automático (seed)">Auto</button>
        </div>
        <div class="ccm-traj-mine-note" id="ccm-mine-note" hidden>
          Mina de solo — sem fase de subida nem balanço lateral
        </div>
        <div class="ccm-row ccm-traj-row" id="ccm-ascent-visual-row">
          <label class="ccm-label" for="ccm-ascent-visuals">Subida</label>
          <select id="ccm-ascent-visuals" class="ccm-select" aria-label="Esconder subida (visual)">
            <option value="inherit">Visual: herdar</option>
            <option value="true">Visual: ocultar</option>
            <option value="false">Visual: exibir</option>
          </select>
          <select id="ccm-ascent-audio" class="ccm-select" aria-label="Silenciar subida (áudio)">
            <option value="inherit">Áudio: herdar</option>
            <option value="true">Áudio: silenciar</option>
            <option value="false">Áudio: ativo</option>
          </select>
        </div>
      </div>
      <div class="ccm-row ccm-color-row">
        <span class="ccm-label">Cor</span>
        <div class="ccm-swatches">${swatches}
          <label class="ccm-swatch ccm-swatch-custom ${cue.colorPalette === 'custom' ? 'active' : ''}" style="--swatch:${customHex}" title="Cor livre">
            <input id="ccm-custom" class="color-picker-input" type="color" value="${customHex}" aria-label="Cor livre" />
          </label>
        </div>
      </div>
      <div class="ccm-actions">
        <button id="ccm-dup" class="tl-btn" type="button">Duplicar</button>
        <button id="ccm-del" class="tl-btn tl-btn-danger" type="button">Excluir</button>
      </div>
    `;

    document.body.appendChild(menu);
    this.menuEl = menu;
    this.position(clientX, clientY);

    const q = <T extends HTMLElement>(sel: string): T => menu.querySelector<T>(sel)!;
    const typeSel = q<HTMLSelectElement>('#ccm-type');
    const range = q<HTMLInputElement>('#ccm-seed-range');
    const num = q<HTMLInputElement>('#ccm-seed-num');

    const ascentVisualRow = q<HTMLDivElement>('#ccm-ascent-visual-row');
    const ascentVisualSel = q<HTMLSelectElement>('#ccm-ascent-visuals');
    const ascentAudioSel = q<HTMLSelectElement>('#ccm-ascent-audio');

    const launchRow = q<HTMLDivElement>('#ccm-launch-row');
    const angleRow = q<HTMLDivElement>('#ccm-angle-row');
    const swayRow = q<HTMLDivElement>('#ccm-sway-row');
    const mineNote = q<HTMLDivElement>('#ccm-mine-note');

    const launchRange = q<HTMLInputElement>('#ccm-launch-range');
    const launchNum = q<HTMLInputElement>('#ccm-launch-num');
    const launchAuto = q<HTMLButtonElement>('#ccm-launch-auto');

    const angleRange = q<HTMLInputElement>('#ccm-angle-range');
    const angleNum = q<HTMLInputElement>('#ccm-angle-num');
    const angleAuto = q<HTMLButtonElement>('#ccm-angle-auto');

    const swayRange = q<HTMLInputElement>('#ccm-sway-range');
    const swayNum = q<HTMLInputElement>('#ccm-sway-num');
    const swayAuto = q<HTMLButtonElement>('#ccm-sway-auto');

    const syncTrajectoryFields = (): void => {
      const current = this.callbacks.getCue(cueId);
      if (!current) return;
      const traj = resolveCueTrajectory(current);

      launchRow.hidden = !traj.hasAscent;
      angleRow.hidden = !traj.hasAscent;
      swayRow.hidden = !traj.hasAscent;
      mineNote.hidden = traj.hasAscent;
      // Feature 023 (T013): ascent presentation rows only when there IS an ascent.
      ascentVisualRow.hidden = !traj.hasAscent;
      if (traj.hasAscent) {
        const toSel = (v: boolean | undefined): string =>
          v === undefined ? 'inherit' : v ? 'true' : 'false';
        ascentVisualSel.value = toSel(current.hideAscentVisuals);
        ascentAudioSel.value = toSel(current.muteLaunchAudio);
      }

      if (!traj.hasAscent) return;

      const lxPct = String(Math.round(traj.launchX * 100));
      launchRange.value = lxPct;
      launchNum.value = lxPct;
      launchRow.classList.toggle('is-fixed', traj.launchXMode === 'fixed');
      launchAuto.disabled = traj.launchXMode === 'auto';
      launchAuto.textContent = traj.launchXMode === 'fixed' ? 'Auto' : 'Seed';

      const angDeg = String(Math.round(traj.launchAngleDeg));
      angleRange.value = angDeg;
      angleNum.value = angDeg;
      angleRow.classList.toggle('is-fixed', traj.launchAngleMode === 'fixed');
      angleAuto.disabled = traj.launchAngleMode === 'auto';
      angleAuto.textContent = traj.launchAngleMode === 'fixed' ? 'Auto' : 'Seed';

      const swPct = String(Math.round(traj.swayIntensity * 100));
      swayRange.value = swPct;
      swayNum.value = swPct;
      swayRow.classList.toggle('is-fixed', traj.swayMode === 'fixed');
      swayAuto.disabled = traj.swayMode === 'auto';
      swayAuto.textContent = traj.swayMode === 'fixed' ? 'Auto' : 'Seed';
    };

    syncTrajectoryFields();

    // Feature 023 (T013): tri-state ascent overrides on the cue.
    const commitAscent = (
      sel: HTMLSelectElement,
      cb?: (cueId: string, value: boolean | null) => void
    ): void => {
      const raw = sel.value;
      cb?.(cueId, raw === 'inherit' ? null : raw === 'true');
    };
    ascentVisualSel.addEventListener('change', () =>
      commitAscent(ascentVisualSel, this.callbacks.onChangeCueAscentVisuals)
    );
    ascentAudioSel.addEventListener('change', () =>
      commitAscent(ascentAudioSel, this.callbacks.onChangeCueMuteLaunchAudio)
    );

    const commitSeed = (raw: unknown): void => {
      const seed = sanitizeSeed(raw, cue.seed);
      range.value = String(seed);
      num.value = String(seed);
      this.callbacks.onChangeSeed(cueId, seed);
      syncTrajectoryFields();
    };

    typeSel.addEventListener('change', () => {
      const ok = this.callbacks.onChangeType(cueId, typeSel.value as FireworkTypeId);
      if (!ok) {
        const current = this.callbacks.getCue(cueId);
        if (current) typeSel.value = current.type;
      }
      syncTrajectoryFields();
    });
    range.addEventListener('input', () => commitSeed(range.value));
    num.addEventListener('change', () => commitSeed(num.value));
    q<HTMLButtonElement>('#ccm-seed-rand').addEventListener('click', () =>
      commitSeed(generateRandomSeed(Number(num.value)))
    );

    const commitLaunchX = (raw: unknown): void => {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        syncTrajectoryFields();
        return;
      }
      this.callbacks.onChangeLaunchX?.(cueId, n / 100);
      syncTrajectoryFields();
    };
    launchRange.addEventListener('input', () => commitLaunchX(launchRange.value));
    launchNum.addEventListener('change', () => commitLaunchX(launchNum.value));
    launchAuto.addEventListener('click', () => {
      this.callbacks.onChangeLaunchX?.(cueId, null);
      syncTrajectoryFields();
    });

    const commitAngle = (raw: unknown): void => {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        syncTrajectoryFields();
        return;
      }
      this.callbacks.onChangeLaunchAngle?.(cueId, n);
      syncTrajectoryFields();
    };
    angleRange.addEventListener('input', () => commitAngle(angleRange.value));
    angleNum.addEventListener('change', () => commitAngle(angleNum.value));
    angleAuto.addEventListener('click', () => {
      this.callbacks.onChangeLaunchAngle?.(cueId, null);
      syncTrajectoryFields();
    });

    const commitSway = (raw: unknown): void => {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        syncTrajectoryFields();
        return;
      }
      this.callbacks.onChangeSway?.(cueId, n / 100);
      syncTrajectoryFields();
    };
    swayRange.addEventListener('input', () => commitSway(swayRange.value));
    swayNum.addEventListener('change', () => commitSway(swayNum.value));
    swayAuto.addEventListener('click', () => {
      this.callbacks.onChangeSway?.(cueId, null);
      syncTrajectoryFields();
    });

    menu.querySelectorAll<HTMLButtonElement>('.ccm-swatch[data-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onChangeColor(cueId, btn.dataset.color as ColorPaletteId);
        menu.querySelectorAll('.ccm-swatch').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    const custom = q<HTMLInputElement>('#ccm-custom');
    custom.addEventListener('input', () => {
      this.callbacks.onChangeColor(cueId, 'custom', custom.value);
      menu.querySelectorAll('.ccm-swatch').forEach((s) => s.classList.remove('active'));
      custom.parentElement?.classList.add('active');
      custom.parentElement?.style.setProperty('--swatch', custom.value);
    });

    q<HTMLButtonElement>('#ccm-dup').addEventListener('click', () => {
      this.callbacks.onDuplicate(cueId);
      this.close();
    });
    q<HTMLButtonElement>('#ccm-del').addEventListener('click', () => {
      this.callbacks.onDelete(cueId);
      this.close();
    });

    window.setTimeout(() => {
      document.addEventListener('pointerdown', this.onDocPointerDown, true);
      document.addEventListener('keydown', this.onDocKeyDown, true);
    }, 0);
  }

  private position(clientX: number, clientY: number): void {
    const menu = this.menuEl;
    if (!menu) return;
    const margin = 8;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const x = Math.max(margin, Math.min(clientX, window.innerWidth - w - margin));
    const y = Math.max(margin, Math.min(clientY, window.innerHeight - h - margin));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
  }

  public close(notify = true): void {
    document.removeEventListener('pointerdown', this.onDocPointerDown, true);
    document.removeEventListener('keydown', this.onDocKeyDown, true);
    const wasOpen = this.menuEl !== null;
    this.menuEl?.remove();
    this.menuEl = null;
    if (wasOpen && notify) this.callbacks.onClose();
  }
}

export interface AudioCueContextMenuCallbacks {
  getAudioCue(cueId: string): AudioCue | null;
  getAssetName(assetId: string): string;
  isPreviewing(cueId: string): boolean;
  onTogglePreview(cueId: string): void;
  onDuplicate(cueId: string): void;
  onDelete(cueId: string): void;
  onClose(): void;
}

/**
 * Context menu for audio timeline blocks (FR-018 / Q11 / R12): isolated
 * audition ("Ouvir" / "Parar"), duplicate and delete.
 */
export class AudioCueContextMenu {
  private menuEl: HTMLDivElement | null = null;
  private readonly callbacks: AudioCueContextMenuCallbacks;
  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (this.menuEl && !this.menuEl.contains(e.target as Node)) this.close();
  };
  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  constructor(callbacks: AudioCueContextMenuCallbacks) {
    this.callbacks = callbacks;
  }

  public isOpen(): boolean {
    return this.menuEl !== null;
  }

  public open(cueId: string, clientX: number, clientY: number): void {
    this.close(false);
    const cue = this.callbacks.getAudioCue(cueId);
    if (!cue) return;

    const name = this.callbacks.getAssetName(cue.assetId);
    const usedSec = Math.max(0, cue.trimEndSec - cue.trimStartSec);
    const playing = this.callbacks.isPreviewing(cueId);

    const menu = document.createElement('div');
    menu.className = 'cue-context-menu audio-cue-context-menu';
    menu.setAttribute('role', 'menu');
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());

    const safeName = name
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    menu.innerHTML = `
      <div class="ccm-row ccm-audio-header">
        <strong class="ccm-audio-name" title="${safeName}">${safeName}</strong>
        <span class="ccm-audio-dur">${usedSec.toFixed(1)}s</span>
      </div>
      <div class="ccm-actions">
        <button id="accm-play" class="tl-btn tl-btn-accent" type="button">${playing ? 'Parar' : 'Ouvir'}</button>
        <button id="accm-dup" class="tl-btn" type="button">Duplicar</button>
        <button id="accm-del" class="tl-btn tl-btn-danger" type="button">Excluir</button>
      </div>
    `;

    document.body.appendChild(menu);
    this.menuEl = menu;
    const margin = 8;
    const x = Math.max(margin, Math.min(clientX, window.innerWidth - menu.offsetWidth - margin));
    const y = Math.max(margin, Math.min(clientY, window.innerHeight - menu.offsetHeight - margin));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    menu.querySelector<HTMLButtonElement>('#accm-play')!.addEventListener('click', () => {
      this.callbacks.onTogglePreview(cueId);
      this.close();
    });
    menu.querySelector<HTMLButtonElement>('#accm-dup')!.addEventListener('click', () => {
      this.callbacks.onDuplicate(cueId);
      this.close();
    });
    menu.querySelector<HTMLButtonElement>('#accm-del')!.addEventListener('click', () => {
      this.callbacks.onDelete(cueId);
      this.close();
    });

    window.setTimeout(() => {
      document.addEventListener('pointerdown', this.onDocPointerDown, true);
      document.addEventListener('keydown', this.onDocKeyDown, true);
    }, 0);
  }

  public close(notify = true): void {
    document.removeEventListener('pointerdown', this.onDocPointerDown, true);
    document.removeEventListener('keydown', this.onDocKeyDown, true);
    const wasOpen = this.menuEl !== null;
    this.menuEl?.remove();
    this.menuEl = null;
    if (wasOpen && notify) this.callbacks.onClose();
  }
}
