# Spec Técnica de Implementação — Smoked Glass Pro v2 & Correções de UI/UX (`PyroLab`)

Este documento especifica a calibração visual definitiva do tema **Smoked Glass Pro (v2)** — corrigindo a aparência excessivamente escura da HUD e o "borrão preto" na paleta de cores — e a correção de **5 bugs funcionais** identificados na revisão do repositório atual.

---

## 0. Invariantes Obrigatórios

1. **Zero alterações em engine/áudio/MCP:** Não modificar `src/engine/`, `src/audio/`, `src/mcp/` ou regras de simulação.
2. **Preservação estrutural:** Manter intactos `--sidebar-width`, `--topbar-height`, `--timeline-height`, `--track-label-width`, posicionamento `fixed` dos painéis e regras de visibilidade de `#app.mode-builder`, `#app.mode-sandbox` e `#app.mode-play-show`.
3. **Preservação de IDs e classes:** Manter todos os `id` e `class` existentes no DOM.
4. **Zero dependências externas:** Sem fontes CDN ou bibliotecas adicionais.

---

## 1. Arquivos Envolvidos

| Arquivo | Escopo |
| :--- | :--- |
| `src/style.css` | Calibração real do vidro fumê (`:root`), correção da `.color-palette`, remoção de empilhamento opaco em `.tl-body`, remoção de borda no `.fw-btn:hover` e padronização de cores residuais. |
| `src/main.ts` | Atualização do estilo inline de `#debug-overlay` (`?debug=1`) e repasse do parâmetro opcional `peakRatio` em `onResizeCueDuration`. |
| `src/ui/Sidebar.ts` | **Bug B:** Garantir seleção de `'custom'` ao clicar no `<input type="color">` da barra lateral. |
| `src/ui/TimelineView.ts` | **Bugs A, C, D, E:** Corrigir seletor `.tl-mini-swatch[data-color]`, impedir drop/arraste em camada recolhida, preservar `initialPeakRatio` no resize e reverter `#tl-cue-start` quando houver colisão. |
| `src/show/ShowStore.ts` | **Bug D:** Aceitar `peakRatio?: number` em `resizeCueDuration` para preservar a proporção original de subida/partículas durante arrastes contínuos. |

---

## 2. Parte 1 — Calibração Real do Smoked Glass Pro (v2)

### 2.1 Causa Raiz do Problema Atual
- `--surface-glass: rgba(20, 20, 23, 0.72)` sobre `#000000` resulta visualmente em `#0e0e11` (quase preto sólido).
- Dentro de `.timeline-dock`, `.tl-body` empilha `--surface-lanes: rgba(12, 12, 14, 0.68)` sobre o vidro do painel, elevando a opacidade efetiva para ~91%.
- `.color-palette` usa `--surface-recessed: rgba(0, 0, 0, 0.28)` sobre um painel já escuro, criando um bloco preto opaco ("borrão preto").
- `--border-subtle: rgba(255, 255, 255, 0.09)` e o reflexo interno (`0.08`) são fracos demais para caracterizar borda de vidro fosco.

### 2.2 Substituição Integral do Bloco `:root` em `src/style.css`

Substituir o bloco `:root` atual pelo bloco calibrado abaixo (mantendo as dimensões estruturais ao final intactas):

```css
:root {
  /* Smoked Glass Pro v2 — Calibração Real sobre #000000 */
  --bg-sky: #000000;
  --surface-glass: linear-gradient(
    165deg,
    rgba(56, 60, 70, 0.52) 0%,
    rgba(28, 30, 36, 0.58) 100%
  );
  --surface-glass-heavy: linear-gradient(
    165deg,
    rgba(48, 52, 60, 0.78) 0%,
    rgba(24, 26, 32, 0.84) 100%
  );
  --surface-lanes: rgba(0, 0, 0, 0.22);
  --surface-lanes-alt: rgba(255, 255, 255, 0.03);
  --surface-panel: rgba(32, 34, 42, 0.64);
  --surface-elevated: rgba(255, 255, 255, 0.055);
  --surface-layer: rgba(255, 255, 255, 0.065);
  --surface-control: rgba(255, 255, 255, 0.08);
  --surface-control-hover: rgba(255, 255, 255, 0.14);
  --surface-control-active: rgba(255, 255, 255, 0.18);
  --surface-input: rgba(0, 0, 0, 0.34);
  --surface-recessed: rgba(0, 0, 0, 0.32);

  /* Bordas Hairline e Rim Light de Vidro */
  --border-subtle: rgba(255, 255, 255, 0.15);
  --border-strong: rgba(255, 255, 255, 0.26);
  --border-divider: rgba(255, 255, 255, 0.08);

  /* Tipografia */
  --text-primary: #f2f3f5;
  --text-secondary: #b0b5c2;
  --text-muted: #7c8291;

  /* Acentos Contidos */
  --accent-amber: #e5a93c;
  --accent-blue: #6b9ef8;
  --accent-green: #4ade80;
  --accent-red: #f87171;

  /* Material & Elevação */
  --glass-blur: blur(22px) saturate(185%) brightness(1.12);
  --glass-blur-heavy: blur(26px) saturate(190%) brightness(1.10);
  --shadow-panel:
    0 14px 38px rgba(0, 0, 0, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.20),
    inset 0 0 24px rgba(255, 255, 255, 0.03);
  --shadow-popover:
    0 18px 46px rgba(0, 0, 0, 0.72),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);

  /* Escala Única de Raios (3 degraus) */
  --radius-panel: 12px;
  --radius-control: 7px;
  --radius-sm: 5px;

  /* Dimensões Estruturais (INALTERADAS) */
  --sidebar-width: 276px;
  --topbar-height: 50px;
  --timeline-height: 256px;
  --track-label-width: 208px;
  --hud-gap: 10px;
}
```

> **Atenção:** Todos os seletores que usam `var(--surface-glass)` ou `var(--surface-glass-heavy)` devem usar a propriedade abreviada `background:` (não `background-color:`), pois ambos os tokens agora contêm `linear-gradient(...)`.

### 2.3 Correções Visuais Pontuais em `src/style.css` e `src/main.ts`

1. **Barra de Seleção de Cores (`.color-palette` em `src/style.css`):**
   Substituir `background: var(--surface-recessed); border: 1px solid var(--border-divider);` por uma superfície translúcida clara e nítida para eliminar o bloco preto:
   ```css
   .color-palette {
     display: grid;
     grid-template-columns: repeat(6, 1fr);
     gap: 7px 6px;
     padding: 9px 8px 7px;
     border-radius: var(--radius-control);
     background: rgba(255, 255, 255, 0.045);
     border: 1px solid var(--border-subtle);
     box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
   }
   ```
2. **Itens da Lista de Fogos (`.fw-btn:hover` em `src/style.css`):**
   Remover `border-color: var(--border-strong);` do `.fw-btn:hover`, mantendo apenas `background: var(--surface-control);` para preservar o estilo plano sem caixas aninhadas.
3. **Cores residuais antigas em `src/style.css`:**
   - Em `.brand-dot`: atualizar `#ffae38` para `var(--accent-amber)`.
   - Em `.tl-insp-badge`, `.tl-insp-ico`, `.tl-clip-icon`, `.fw-drag-ghost-icon`, `.tl-drop-ghost`: substituir fallbacks `#ffbe55` por `var(--accent-amber)`.
4. **Overlay `?debug=1` em `src/main.ts`:**
   Atualizar a string `debugEl.style.cssText` para alinhar ao tema neutro translúcido:
   ```typescript
   debugEl.style.cssText =
     'position:fixed;bottom:276px;right:12px;z-index:20;pointer-events:none;' +
     'font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;' +
     'color:rgba(242,243,245,0.9);background:rgba(28,30,36,0.78);' +
     'backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,0.15);' +
     'border-radius:7px;padding:6px 8px;';
   ```

---

## 3. Parte 2 — Correção dos 5 Bugs Funcionais (A–E)

### 3.1 Bug A — Seletor de cor livre no Inspetor corrompe `cue.colorPalette` (`src/ui/TimelineView.ts`)
- **Causa:** No método `renderInspector()`, `customSwatchHtml` cria um `<label class="tl-mini-swatch tl-mini-swatch-custom ...">` sem `data-color`. O listener abaixo consulta `.tl-mini-swatch` sem filtrar `[data-color]`, disparando `onChangeCueColor(cue.id, undefined as ColorPaletteId)` quando o clique no `<input type="color">` borbulha para o `<label>`.
- **Correção em `src/ui/TimelineView.ts` (`renderInspector`):**
  1. Alterar a query dos botões de paleta para exigir `[data-color]`:
     ```typescript
     this.inspectorEl
       .querySelectorAll<HTMLButtonElement>('.tl-mini-swatch[data-color]')
       .forEach((btn) => {
         btn.addEventListener('click', () => {
           const nextColor = btn.dataset.color as ColorPaletteId;
           if (nextColor) {
             this.callbacks.onChangeCueColor(cue.id, nextColor);
           }
         });
       });
     ```
  2. No `customInput`, garantir seleção imediata ao clicar/abrir o seletor mesmo se a cor escolhida for idêntica à atual:
     ```typescript
     customInput?.addEventListener('click', (e) => {
       e.stopPropagation();
       this.callbacks.onChangeCueColor(cue.id, 'custom', customInput.value);
     });
     ```

### 3.2 Bug B — Botão de cor livre na Sidebar não seleciona `'custom'` ao clicar (`src/ui/Sidebar.ts`)
- **Causa:** No método `renderColorPalette()`, o `<input type="color" class="color-picker-input">` cobre 100% de `customBtn` (`inset: 0`) e chama `e.stopPropagation()` no `click`, impedindo `customBtn` de chamar `this.selectColor('custom')` quando o usuário abre o seletor e fecha sem alterar o valor.
- **Correção em `src/ui/Sidebar.ts` (`renderColorPalette`):**
  Atualizar o listener `click` de `picker`:
  ```typescript
  picker.addEventListener('click', (e) => {
    e.stopPropagation();
    this.selectColor('custom');
  });
  ```

### 3.3 Bug C — Arrastar clipe sobre camada recolhida move o fogo para trilha oculta (`src/ui/TimelineView.ts`)
- **Causa:** Em `resolveTargetTrackFromY(clientY)`, quando `row.kind === 'layer'`, o código busca a primeira trilha da camada mesmo se `row.layer.collapsed === true`, permitindo mover um clipe para dentro de uma camada fechada.
- **Correção em `src/ui/TimelineView.ts` (`resolveTargetTrackFromY`):**
  ```typescript
  private resolveTargetTrackFromY(clientY: number): string | null {
    if (!this.currentProject) return null;
    const row = this.hitTestRow(clientY);
    if (!row) return this.currentProject.tracks[0]?.id ?? null;
    if (row.kind === 'track') return row.track.id;
    if (row.layer.collapsed) return null;
    const firstInLayer = this.currentProject.tracks.find(
      (t) => t.layerId === row.layer.id
    );
    return firstInLayer?.id ?? this.currentProject.tracks[0]?.id ?? null;
  }
  ```
  E em `handleClipDragMove(clientX, clientY, altKey)`: se `resolveTargetTrackFromY(clientY)` retornar `null` (camada recolhida), manter a trilha atual do clipe sendo arrastado:
  ```typescript
  const movingCue = this.currentProject.cues.find((c) => c.id === this.clipDrag?.cueId);
  const trackId = this.resolveTargetTrackFromY(clientY) ?? movingCue?.trackId ?? null;
  if (!trackId) return;
  ```

### 3.4 Bug D — Perda de proporção do pico ao comprimir/esticar clipe (`src/ui/TimelineView.ts`, `src/show/ShowStore.ts`, `src/main.ts`)
- **Causa:** Durante o arraste contínuo de `.tl-resize-right`, `ShowStore.resizeCueDuration` recalcula a razão `k` sobre o valor já arredondado do passo anterior. Ao comprimir até o mínimo (`0.6s`, onde `ascentSec` bate no piso `MIN_ASCENT_SEC`) e esticar novamente, a proporção original entre subida e partículas é perdida.
- **Correção:**
  1. **`src/ui/TimelineView.ts`:**
     - Em `stretchDrag`, adicionar `initialPeakRatio?: number`:
       ```typescript
       private stretchDrag: {
         cueId: string;
         startTime: number;
         initialPeakRatio?: number;
       } | null = null;
       ```
     - Atualizar `TimelineViewCallbacks.onResizeCueDuration`:
       ```typescript
       onResizeCueDuration(cueId: string, nextTotalSec: number, peakRatio?: number): void;
       ```
     - No `pointerdown` de `resizeRight`:
       ```typescript
       this.stretchDrag = {
         cueId: cue.id,
         startTime: cue.startTime,
         initialPeakRatio: resolved.hasAscent
           ? resolved.ascentSec / Math.max(0.1, resolved.totalDurationSec)
           : undefined,
       };
       ```
     - Em `handleStretchDragMove`:
       ```typescript
       this.callbacks.onResizeCueDuration(
         this.stretchDrag.cueId,
         desiredTotal,
         this.stretchDrag.initialPeakRatio
       );
       ```
  2. **`src/show/ShowStore.ts` (`resizeCueDuration`):**
     Adicionar parâmetro opcional `peakRatio?: number`:
     ```typescript
     public resizeCueDuration(
       cueId: string,
       nextTotalSec: number,
       peakRatio?: number
     ): ShowCue | null {
       // ...
       if (resolved.hasAscent) {
         const ratio =
           peakRatio !== undefined && Number.isFinite(peakRatio)
             ? clamp(peakRatio, 0.05, 0.95)
             : resolved.ascentSec / Math.max(0.1, resolved.totalDurationSec);
         const maxAscent = Math.max(MIN_ASCENT_SEC, round2(targetTotal - MIN_AFTERGLOW_SEC));
         nextAscent = round2(clamp(targetTotal * ratio, MIN_ASCENT_SEC, maxAscent));
         nextAfterglow = Math.max(MIN_AFTERGLOW_SEC, round2(targetTotal - nextAscent));
       }
       // ...
     }
     ```
  3. **`src/main.ts`:**
     Repassar o terceiro argumento no callback `onResizeCueDuration`:
     ```typescript
     onResizeCueDuration: (cueId, nextTotalSec, peakRatio) => {
       store.resizeCueDuration(cueId, nextTotalSec, peakRatio);
     },
     ```

### 3.5 Bug E — Input `#tl-cue-start` mantém valor inválido após colisão (`src/ui/TimelineView.ts`)
- **Causa:** Quando o usuário digita um `startTime` que colide com outro clipe, `moveCueNonOverlapping` rejeita o movimento, mas o `<input>` continua mostrando o número digitado.
- **Correção em `src/ui/TimelineView.ts` (`renderInspector`):**
  ```typescript
  startInput.addEventListener('change', () => {
    const next = Number(startInput.value);
    if (Number.isFinite(next)) {
      this.callbacks.onMoveCue(cue.id, cue.trackId, Math.max(0, next));
    }
    const latest = this.currentProject?.cues.find((c) => c.id === cue.id);
    if (latest) {
      startInput.value = latest.startTime.toFixed(2);
    }
  });
  ```

---

## 4. Critérios de Validação

1. **Build e Tipagem:** `npm run build` (`tsc && vite build`) deve finalizar sem erros em `strict: true`.
2. **Testes Unitários:** `npm test` deve passar 100% (incluindo `tests/unit/show-store.test.ts` após ajuste de `resizeCueDuration`).
3. **Verificação Visual e Funcional (`npm run dev`):**
   - Painéis (`TopBar`, `Sidebar`, `TimelineDock`) exibem vidro fumê translúcido real com brilho especular na borda superior e difusão colorida das explosões atrás deles.
   - `.color-palette` apresenta superfície translúcida nítida sem aspecto de bloco preto.
   - Clicar no seletor de cor livre tanto na `Sidebar` quanto no inspetor da `TimelineView` seleciona `'custom'` sem corromper `colorPalette`.
   - Comprimir um clipe até `0.6s` e esticar de volta mantém a proporção original do pico.
   - Arrastar um clipe sobre uma camada recolhida não o move para dentro da camada oculta.
   - Digitar um horário colidente em `#tl-cue-start` reverte o campo para o `startTime` válido atual.
