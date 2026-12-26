export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick(): void;
}

export class ToastOverlay {
  private readonly toastContainer: HTMLElement;
  private readonly escPill: HTMLElement;

  constructor() {
    this.toastContainer = document.getElementById('toast-container')!;
    this.escPill = document.getElementById('esc-confirm-pill')!;
  }

  public showToast(
    message: string,
    variant: ToastVariant = 'info',
    durationMs = 3400,
    action?: ToastAction
  ): void {
    const el = document.createElement('div');
    el.className = `toast toast-${variant}`;

    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    el.appendChild(text);

    let removed = false;
    const dismiss = (): void => {
      if (removed) return;
      removed = true;
      el.classList.remove('visible');
      window.setTimeout(() => el.remove(), 260);
    };

    if (action) {
      el.classList.add('toast-has-action');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        action.onClick();
        dismiss();
      });
      el.appendChild(btn);
    }

    this.toastContainer.appendChild(el);

    requestAnimationFrame(() => el.classList.add('visible'));

    window.setTimeout(dismiss, durationMs);
  }

  public setEscConfirmationVisible(visible: boolean): void {
    this.escPill.hidden = !visible;
    this.escPill.classList.toggle('visible', visible);
  }

  public confirmAction(
    title: string,
    description: string,
    confirmLabel = 'Continuar',
    cancelLabel = 'Cancelar'
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'confirm-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');

      const card = document.createElement('div');
      card.className = 'confirm-card';

      const heading = document.createElement('h2');
      heading.className = 'confirm-title';
      heading.textContent = title;

      const body = document.createElement('p');
      body.className = 'confirm-desc';
      body.textContent = description;

      const actions = document.createElement('div');
      actions.className = 'confirm-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'tb-btn';
      cancelBtn.textContent = cancelLabel;

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'tb-btn tb-btn-danger';
      okBtn.textContent = confirmLabel;

      const cleanup = (result: boolean): void => {
        window.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        resolve(result);
      };

      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cleanup(false);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          cleanup(true);
        }
      };

      cancelBtn.addEventListener('click', () => cleanup(false));
      okBtn.addEventListener('click', () => cleanup(true));
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cleanup(false);
      });

      actions.append(cancelBtn, okBtn);
      card.append(heading, body, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      window.addEventListener('keydown', onKeyDown, true);
      okBtn.focus();
    });
  }

  /**
   * Feature 014 / FR-017: multi-option choice prompt (e.g. Substituir /
   * Adicionar cópia). Resolves the chosen option label, or null on cancel
   * (Esc / click outside / Cancel button) — cancelling is always a no-op.
   */
  public chooseAction(
    title: string,
    description: string,
    options: string[],
    cancelLabel = 'Cancelar'
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'confirm-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');

      const card = document.createElement('div');
      card.className = 'confirm-card';

      const heading = document.createElement('h2');
      heading.className = 'confirm-title';
      heading.textContent = title;

      const body = document.createElement('p');
      body.className = 'confirm-desc';
      body.textContent = description;

      const actions = document.createElement('div');
      actions.className = 'confirm-actions';

      const cleanup = (result: string | null): void => {
        window.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        resolve(result);
      };

      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cleanup(null);
        }
      };

      for (const option of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tb-btn tb-btn-primary';
        btn.textContent = option;
        btn.addEventListener('click', () => cleanup(option));
        actions.appendChild(btn);
      }

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'tb-btn';
      cancelBtn.textContent = cancelLabel;
      cancelBtn.addEventListener('click', () => cleanup(null));
      actions.appendChild(cancelBtn);

      card.append(heading, body, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      window.addEventListener('keydown', onKeyDown, true);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cleanup(null);
      });
      actions.querySelector<HTMLButtonElement>('button')?.focus();
    });
  }

  /**
   * Feature 017 / T010 (contracts/restore-offer-ui.md): BLOCKING two-choice
   * prompt for the boot restore offer. Unlike `confirmAction`: no Escape
   * close, no backdrop click, no Enter auto-confirm — resolution happens ONLY
   * via explicit button clicks. Primary button uses `tb-btn-primary` (never
   * the danger style). Resolves 'primary' | 'secondary'.
   */
  public chooseBlocking(
    title: string,
    description: string,
    primaryLabel: string,
    secondaryLabel: string
  ): Promise<'primary' | 'secondary'> {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'confirm-backdrop';
      backdrop.setAttribute('role', 'alertdialog');
      backdrop.setAttribute('aria-modal', 'true');

      const card = document.createElement('div');
      card.className = 'confirm-card';

      const heading = document.createElement('h2');
      heading.className = 'confirm-title';
      heading.textContent = title;

      const body = document.createElement('p');
      body.className = 'confirm-desc';
      body.textContent = description;

      const actions = document.createElement('div');
      actions.className = 'confirm-actions';

      const cleanup = (result: 'primary' | 'secondary'): void => {
        window.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        resolve(result);
      };

      // Swallow every key: ESC/Enter must never close or auto-confirm.
      const onKeyDown = (e: KeyboardEvent): void => {
        e.preventDefault();
        e.stopPropagation();
      };

      const primaryBtn = document.createElement('button');
      primaryBtn.type = 'button';
      primaryBtn.className = 'tb-btn tb-btn-primary';
      primaryBtn.textContent = primaryLabel;
      primaryBtn.addEventListener('click', () => cleanup('primary'));

      const secondaryBtn = document.createElement('button');
      secondaryBtn.type = 'button';
      secondaryBtn.className = 'tb-btn';
      secondaryBtn.textContent = secondaryLabel;
      secondaryBtn.addEventListener('click', () => cleanup('secondary'));

      // No backdrop click handler on purpose: outside clicks must NOT close.

      actions.append(primaryBtn, secondaryBtn);
      card.append(heading, body, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      window.addEventListener('keydown', onKeyDown, true);
      primaryBtn.focus();
    });
  }

  public promptText(
    title: string,
    description: string,
    initialValue: string,
    confirmLabel = 'Salvar',
    cancelLabel = 'Cancelar'
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'confirm-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');

      const card = document.createElement('div');
      card.className = 'confirm-card';

      const heading = document.createElement('h2');
      heading.className = 'confirm-title';
      heading.textContent = title;

      const body = document.createElement('p');
      body.className = 'confirm-desc';
      body.textContent = description;

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'prompt-text-input';
      input.value = initialValue;
      input.maxLength = 140;

      const actions = document.createElement('div');
      actions.className = 'confirm-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'tb-btn';
      cancelBtn.textContent = cancelLabel;

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'tb-btn tb-btn-primary';
      okBtn.textContent = confirmLabel;

      const cleanup = (result: string | null): void => {
        window.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        resolve(result);
      };

      const submit = (): void => {
        const val = input.value.trim();
        if (val.length === 0) return;
        cleanup(val);
      };

      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cleanup(null);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          submit();
        }
      };

      cancelBtn.addEventListener('click', () => cleanup(null));
      okBtn.addEventListener('click', submit);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cleanup(null);
      });

      actions.append(cancelBtn, okBtn);
      card.append(heading, body, input, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      window.addEventListener('keydown', onKeyDown, true);
      input.focus();
      input.select();
    });
  }
}
