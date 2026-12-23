# Contract: Seleção de Camada e Cópia (`Ctrl+C`) — UI

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23
**Alcance**: comportamento observável da barra de camadas (`LayerTabsBar`), do orquestrador (`main.ts`) e do atalho global. Refina a 012; nada aqui muda o contrato do clipboard envelope v1 nem o `.fw` v7.

---

## 1. Modelo de seleção (normativo)

- **Máximo uma camada selecionada** por vez; `null` quando nenhuma.
- **Exclusividade mútua com a seleção de elementos** (clarify Q1): clicar em um item de camada limpa `selectedCueIds`; selecionar um elemento limpa `selectedLayerId`. As duas seleções nunca coexistem — o `Ctrl+C` nunca fica ambíguo.
- **Invariante**: camada selecionada ⇒ é a camada ativa (`store.getActiveLayerId()`). Qualquer estado que viole o invariante é limpo silenciosamente no próximo emit do store (exclusão da camada, troca de ativa por caminho não-selecionante, undo).
- A seleção é **estado de UI**: fora do histórico de undo, fora do `.fw` (v7 permanece), fora das superfícies MCP/bridge.

## 2. Gestos que SELECIONAM a camada de destino

| Gesto | Call-site existente | Observação |
|---|---|---|
| Clique no tab | `LayerTabsBar.ts:99-105` → `onSelectLayer` | já ativa; passa também a selecionar **e limpa a seleção de elementos** (exclusividade mútua — clarify Q1, FR-006) |
| `‹` / `›` (nav) | `stepActive` → `onSelectLayer` (`LayerTabsBar.ts:302`) | mesmo callback do clique |
| `Ctrl+PageUp` / `Ctrl+PageDown` | keydown global (`main.ts` ~2104-2127) | já navega; passa também a selecionar |
| `Alt+1..9` | keydown global (`main.ts` ~2081-2098) | idem |
| Botão "+" | `onAddLayer` (`main.ts:681-690`) | seleciona a camada criada (`created.layer.id`) |
| Colagem de cópia de camada OK | handler Ctrl+V (`main.ts:2233` → `result.layerId`) | seleciona a nova camada (ela já vira ativa) |
| Clique direito no tab | `LayerTabsBar.ts:114-120` | NOVO: antes de `openMenu`, invoca `onSelectLayer(layerId)` — alinha à analogia Windows (botão direito em pasta não selecionada a seleciona) |

## 3. Gestos que DesSELECIONAM

| Gesto / evento | Mecanismo |
|---|---|
| Pointerdown fora de `#layer-tabs-bar` E fora do menu contextual | listener `document` existente (`LayerTabsBar.ts:212-216`) ganha o dismiss; decisão de limpar fica no `main.ts` via callback `onLayerSelectionDismiss()` |
| Seleção de elemento (bloco) não vazia — timeline ou sky overlay | callbacks `onSelectCue`/`onSelectCues` (`main.ts:385-390`, `725-727`) limpam a seleção de camada; precedência da FR-009 |
| `Esc` (fora de camera mode) | handler global (`main.ts:2071-2075`) limpa `selectedCueIds` (012) **e** a seleção de camada |
| Camada selecionada deixa de existir / deixa de ser ativa | invariante do §1, validada a cada emit no `subscribe` do `main.ts` (~1788-1809), antes de `layerTabs.render` |

**Nota de implementação aceita (research R3)**: listeners da barra e do `main.ts` no mesmo nó `document` — com menu aberto, `Esc` fecha o menu e também limpa a seleção; durante drag de reordenação, `Esc` cancela o drag e também limpa a seleção. O rename input keeps seu `stopPropagation` próprio (Esc só cancela o rename).

## 4. Prioridade do `Ctrl+C` (normativo — substitui o gatilho da 012 FR-018)

```text
Ctrl/Cmd+C fora de campo editável focado:
1. selectedCueIds.length > 0        → copia ELEMENTOS selecionados (serializeCuesToClipboard;
                                       toast 012 "${n} elemento(s) copiado(s) de "X"." — INALTERADO)
2. selectedLayerId !== null         → copia a CAMADA inteira (serializeLayerToClipboard com tracks+cues
                                       da camada; toast 012 `Camada "X" copiada.` / erro de permissão
                                       4200ms — INALTERADO). Camada selecionada == ativa (§1).
3. selectedLayerId === null         → NÃO grava clipboard; toast informativo não bloqueante
                                       (variant 'info', ~2600ms) dizendo que não há conteúdo
                                       selecionado para copiar.
```

- O conteúdo serializado e o comportamento do `Ctrl+V` permanecem exatamente os da 012 (FR-010): envelope de camada v1, nova camada independente após a ativa no paste, ids regenerados, tempos absolutos preservados.
- Diferença vs 012: antes, o caso 3 caía no caso 2 (copiava a **ativa** sem seleção explícita). Agora o caso 2 exige `selectedLayerId !== null`.

## 5. Estado visual do tab (normativo — hooks estáveis para gates)

- Tab ativo: classe `.active` + `aria-selected="true"` (semântica tablist da 012 preservada).
- Tab selecionado: classe `.selected` **adicional** e atributo `data-layer-selected="true"`; destaque visual persistente claramente distinguível do não selecionado ("borda mais discreta" quando não selecionado — FR-006/US2).
- O destaque de seleção é independente do esmaecimento de camada oculta (`.layer-hidden-tab` + badge olho-off da 012 continuam válidos e cumulativos).
- Marcações decorativas da miniatura (contêiner `.ltb-thumb` e filhos) carregam `aria-hidden="true"`; o `title` do tab permanece o texto da 012 (nome — duplo clique renomeia · botão direito abre o menu).

## 6. O que NÃO muda (fronteiras explícitas)

- `Delete`/`Backspace` e `Ctrl+D` continuam agindo apenas sobre a seleção de **elementos** (012 FR-023) — camada selecionada não é alvo de exclusão/duplicação por teclado.
- Seleção múltipla de camadas: fora de escopo (spec §Assumptions).
- Menu contextual da barra (renomear/mostrar-ocultar/duplicar/excluir), rename por duplo clique, DnD de reordenação com indicador de inserção, scroll horizontal + auto-scroll da ativa (012 FR-024/FR-026): intactos; a seleção acompanha a **identidade** da camada arrastada (id estável), não a posição.
- MCP/bridge: nenhuma tool nova; `duplicate_layer` e paste via MCP permanecem os da 012 — a seleção explícita vale apenas para o atalho da UI web.
