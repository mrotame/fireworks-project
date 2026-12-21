# Research: Vidro Fumê v2 e Correção de Bugs de UI

Nenhum `NEEDS CLARIFICATION` restante. Decisões:

## R1 — Tokens de vidro como gradiente
- **Decision**: `--surface-glass` e `--surface-glass-heavy` passam a ser `linear-gradient(...)` semitransparentes; todo consumidor usa `background:` (não `background-color:`). Blur com `brightness(1.12)`/`saturate(185%)`.
- **Rationale**: o valor atual (`rgba(20,20,23,.72)`) sobre `#000` resulta em ~`#0e0e11`. O gradiente claro com alfa ~0,55 deixa o brilho do céu passar. Valores vêm do documento do revisor.
- **Alternatives**: manter cor sólida e só aumentar alfa (rejeitado: não resolve o “preto”); mudar o fundo do céu (proibido, fora de escopo).
- **Ação**: `grep` por `var(--surface-glass` para converter todo `background-color:` restante.

## R2 — Remover empilhamento opaco na timeline
- **Decision**: `--surface-lanes` cai para `rgba(0,0,0,.22)` e `--surface-lanes-alt` para `.03`.
- **Rationale**: `.tl-body` sobre o painel elevava a opacidade efetiva a ~91%.

## R3 — Paleta de cores (`.color-palette`)
- **Decision**: fundo `rgba(255,255,255,.045)` + borda `--border-subtle` + reflexo interno.
- **Rationale**: `--surface-recessed` escuro sobre painel escuro gerava o “borrão preto”.

## R4 — Bug A (cor livre no inspetor)
- **Decision**: restringir listener a `.tl-mini-swatch[data-color]`; o `<input type=color>` chama `onChangeCueColor(id,'custom',value)` no `click` (com `stopPropagation`) e no `input`.
- **Rationale**: o `<label>` sem `data-color` disparava `onChangeCueColor(id, undefined)`. Clarificação: seleção imediata no clique (FR-007).

## R5 — Bug B (cor livre na sidebar)
- **Decision**: `picker` `click` → `stopPropagation()` + `this.selectColor('custom')`.

## R6 — Bug C (camada recolhida)
- **Decision**: `resolveTargetTrackFromY` retorna `null` se `row.layer.collapsed`; `handleClipDragMove` usa `?? movingCue.trackId`, mantendo o `time` do ponteiro.
- **Rationale**: clarificação Q1=A (faixa fica, horário acompanha).

## R7 — Bug D (proporção do pico)
- **Decision**: `stretchDrag.initialPeakRatio` capturado no `pointerdown`; `onResizeCueDuration(id, total, peakRatio?)` → `ShowStore.resizeCueDuration(..., peakRatio?)`, `ratio` clampado a `[0.05, 0.95]`.
- **Rationale**: recomputar `k` do valor já arredondado perde a proporção ao bater em `MIN_ASCENT_SEC`. Parâmetro opcional mantém chamadores existentes (MCP, inspetor).
- **Alternatives**: guardar estado dentro do store (rejeitado: mistura estado de UI na camada pura).

## R8 — Bug E (início colidente + toast)
- **Decision**: após `onMoveCue`, reler o cue; reescrever o input com `startTime.toFixed(2)`; se o valor efetivo diferir do solicitado (clampado em 0), chamar novo callback opcional `onCueStartRejected?.()`, e `main.ts` mostra toast via `ToastOverlay.showToast`.
- **Rationale**: clarificação Q3=B. `TimelineView` não conhece o toast; o callback mantém o desacoplamento já usado no arquivo.
- **Alternatives**: `onMoveCue` retornar `boolean` (rejeitado: altera contrato usado em arraste e no menu contextual).

## R9 — Cores residuais e debug overlay
- **Decision**: `#ffae38`/`#ffbe55` → `var(--accent-amber)`; `debugEl.style.cssText` conforme documento do revisor (mantendo `bottom` acima da timeline); remover `border-color` do `.fw-btn:hover`.
