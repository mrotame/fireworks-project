import {
  DEFAULT_FIREWORK_VISUAL_GRADE,
  DEFAULT_ROCKET_VISUAL_GRADE,
  type VisualGradeValues,
} from '../engine/SceneRenderer';

export type { VisualGradeValues };

export interface SandboxVisualGrade {
  rocket: VisualGradeValues;
  firework: VisualGradeValues;
}

const STORAGE_KEY = 'pyrolab.sandboxVisualGrade';

export function createDefaultVisualGrade(): SandboxVisualGrade {
  return {
    rocket: { ...DEFAULT_ROCKET_VISUAL_GRADE },
    firework: { ...DEFAULT_FIREWORK_VISUAL_GRADE },
  };
}

function clampPct(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(200, Math.round(num)));
}

function readStoredGrade(): SandboxVisualGrade {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultVisualGrade();
    const parsed = JSON.parse(raw) as Partial<SandboxVisualGrade> | null;
    if (!parsed || typeof parsed !== 'object') return createDefaultVisualGrade();
    return {
      rocket: {
        brightnessPct: clampPct(
          parsed.rocket?.brightnessPct,
          DEFAULT_ROCKET_VISUAL_GRADE.brightnessPct
        ),
        contrastPct: clampPct(
          parsed.rocket?.contrastPct,
          DEFAULT_ROCKET_VISUAL_GRADE.contrastPct
        ),
        saturationPct: clampPct(
          parsed.rocket?.saturationPct,
          DEFAULT_ROCKET_VISUAL_GRADE.saturationPct
        ),
      },
      firework: {
        brightnessPct: clampPct(
          parsed.firework?.brightnessPct,
          DEFAULT_FIREWORK_VISUAL_GRADE.brightnessPct
        ),
        contrastPct: clampPct(
          parsed.firework?.contrastPct,
          DEFAULT_FIREWORK_VISUAL_GRADE.contrastPct
        ),
        saturationPct: clampPct(
          parsed.firework?.saturationPct,
          DEFAULT_FIREWORK_VISUAL_GRADE.saturationPct
        ),
      },
    };
  } catch {
    return createDefaultVisualGrade();
  }
}

function writeStoredGrade(grade: SandboxVisualGrade): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(grade));
  } catch {
    // Ignore storage quota / privacy restrictions
  }
}

export interface SandboxVisualPanelOptions {
  toggleBtn: HTMLButtonElement | null;
  panelEl: HTMLElement | null;
  onChange: (grade: SandboxVisualGrade) => void;
}

interface SliderRefs {
  input: HTMLInputElement;
  readout: HTMLSpanElement;
  group: 'rocket' | 'firework';
  field: keyof VisualGradeValues;
}

export class SandboxVisualPanel {
  private readonly toggleBtn: HTMLButtonElement | null;
  private readonly panelEl: HTMLElement | null;
  private readonly onChange: (grade: SandboxVisualGrade) => void;
  private readonly sliders: SliderRefs[] = [];
  private grade: SandboxVisualGrade;
  private isOpen = false;

  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (!this.isOpen) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (this.panelEl?.contains(target) || this.toggleBtn?.contains(target)) {
      return;
    }
    this.close();
  };

  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.close();
    }
  };

  constructor(options: SandboxVisualPanelOptions) {
    this.toggleBtn = options.toggleBtn;
    this.panelEl = options.panelEl;
    this.onChange = options.onChange;
    this.grade = readStoredGrade();

    this.render();
    this.toggleBtn?.addEventListener('click', () => this.toggle());
    document.addEventListener('pointerdown', this.onDocPointerDown);
    document.addEventListener('keydown', this.onDocKeyDown, true);
  }

  public getGrade(): SandboxVisualGrade {
    return {
      rocket: { ...this.grade.rocket },
      firework: { ...this.grade.firework },
    };
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public open(): void {
    if (!this.panelEl) return;
    this.isOpen = true;
    this.panelEl.hidden = false;
    this.toggleBtn?.classList.add('active');
    this.toggleBtn?.setAttribute('aria-expanded', 'true');
  }

  public close(): void {
    if (!this.panelEl) return;
    this.isOpen = false;
    this.panelEl.hidden = true;
    this.toggleBtn?.classList.remove('active');
    this.toggleBtn?.setAttribute('aria-expanded', 'false');
  }

  public resetGroup(group: 'rocket' | 'firework'): void {
    this.grade[group] =
      group === 'rocket'
        ? { ...DEFAULT_ROCKET_VISUAL_GRADE }
        : { ...DEFAULT_FIREWORK_VISUAL_GRADE };
    this.syncInputs();
    writeStoredGrade(this.grade);
    this.onChange(this.getGrade());
  }

  private render(): void {
    if (!this.panelEl) return;
    this.panelEl.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'sandbox-visual-header';

    const title = document.createElement('span');
    title.className = 'sandbox-visual-title';
    title.textContent = 'Ajustes de Imagem';

    header.append(title);
    this.panelEl.appendChild(header);

    this.panelEl.appendChild(
      this.buildGroupSection('rocket', 'Foguetes', 'Subida e rastro')
    );
    this.panelEl.appendChild(
      this.buildGroupSection('firework', 'Fogos', 'Explosão e efeitos')
    );

    this.syncInputs();
  }

  private buildGroupSection(
    group: 'rocket' | 'firework',
    heading: string,
    hint: string
  ): HTMLElement {
    const defaults =
      group === 'rocket'
        ? DEFAULT_ROCKET_VISUAL_GRADE
        : DEFAULT_FIREWORK_VISUAL_GRADE;

    const section = document.createElement('div');
    section.className = 'sandbox-visual-group';

    const head = document.createElement('div');
    head.className = 'sandbox-visual-group-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'sandbox-visual-group-title';
    const labelEl = document.createElement('strong');
    labelEl.textContent = heading;
    const hintEl = document.createElement('span');
    hintEl.textContent = hint;
    titleWrap.append(labelEl, hintEl);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'sandbox-visual-reset-btn';
    resetBtn.textContent = 'Restaurar padrão';
    resetBtn.title = `Restaurar ${heading.toLowerCase()} para o padrão (${defaults.brightnessPct}% / ${defaults.contrastPct}% / ${defaults.saturationPct}%)`;
    resetBtn.setAttribute('aria-label', `Restaurar padrão dos ${heading.toLowerCase()}`);
    resetBtn.addEventListener('click', () => this.resetGroup(group));

    head.append(titleWrap, resetBtn);
    section.appendChild(head);

    const fields: Array<{ key: keyof VisualGradeValues; label: string }> = [
      { key: 'brightnessPct', label: 'Brilho' },
      { key: 'contrastPct', label: 'Contraste' },
      { key: 'saturationPct', label: 'Saturação' },
    ];

    for (const f of fields) {
      const defaultVal = defaults[f.key];
      const row = document.createElement('div');
      row.className = 'sandbox-visual-row';

      const top = document.createElement('div');
      top.className = 'sandbox-visual-row-top';

      const lbl = document.createElement('label');
      const id = `sbv-${group}-${f.key}`;
      lbl.htmlFor = id;
      lbl.textContent = f.label;
      lbl.title = `Duplo clique para restaurar padrão (${defaultVal}%)`;

      const readout = document.createElement('span');
      readout.className = 'sandbox-visual-readout';

      top.append(lbl, readout);

      const input = document.createElement('input');
      input.id = id;
      input.type = 'range';
      input.min = '0';
      input.max = '200';
      input.step = '1';
      input.className = 'sandbox-visual-slider';
      input.setAttribute('aria-label', `${f.label} dos ${heading.toLowerCase()}`);

      const applyVal = (nextPct: number): void => {
        const clamped = clampPct(nextPct, defaultVal);
        this.grade[group][f.key] = clamped;
        input.value = String(clamped);
        readout.textContent = `${clamped}%`;
        writeStoredGrade(this.grade);
        this.onChange(this.getGrade());
      };

      input.addEventListener('input', () => {
        applyVal(Number(input.value));
      });

      lbl.addEventListener('dblclick', () => {
        applyVal(defaultVal);
      });

      row.append(top, input);
      section.appendChild(row);
      this.sliders.push({ input, readout, group, field: f.key });
    }

    return section;
  }

  private syncInputs(): void {
    for (const s of this.sliders) {
      const val = this.grade[s.group][s.field];
      s.input.value = String(val);
      s.readout.textContent = `${val}%`;
    }
  }
}
