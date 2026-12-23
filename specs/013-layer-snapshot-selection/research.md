# Phase 0 Research: Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

Todas as decisões abaixo foram tomadas com leitura direta do código da 012 (âncoras verificadas nesta data). Nenhum ponto da Technical Context exigiu NEEDS CLARIFICATION.

---

## R1 — Onde mora o estado "camada selecionada"

**Decision**: estado UI-local no orquestrador (`src/main.ts`): uma variável `selectedLayerId: string | null` com helper `setLayerSelection(id | null)` que também chama `layerTabs.applySelection(id)`. O `LayerTabsBar` guarda o último valor aplicado (para no-op quando não muda) e pinta a classe `.selected` nos tabs. **Nada entra em `ShowStore`, `TimelineViewState`, `ShowTypes` ou `.fw`.**

**Rationale**:
- A spec (FR-012) exige estado transitório: fora do `.fw` (formato permanece v7, byte-idêntico), fora do undo (`UndoSnapshot` exclui view por contrato) e fora do MCP. Um estado que literalmente não existe no domínio satisfaz FR-012/FR-013 **por construção**, sem depender de exclusões na serialização.
- `src/show/` é domínio puro compartilhado com o servidor MCP (`tsconfig.mcp.json` inclui `src/show`; `src/mcp/ShowSession.ts` opera sobre `ShowStore`). Estado de interação de UI não pertence aí (lição arquitetural da 012: módulo de UI "owns DOM only", mutações convergem no store via callbacks do `main.ts` — cabeçalho de `LayerTabsBar.ts:9-11`).
- Todos os gestos que selecionam/desselecionam já passam pelo `main.ts` (keydown global ~2014+, callbacks da barra ~677-722, callbacks de seleção de elementos ~385-390 e ~725-727, handler Esc ~2071-2075, Ctrl+C ~2131). O orquestrador é o único ponto que vê todos eles.

**Alternatives considered**:
- *Campo `selectedLayerId` em `TimelineViewState`*: o `FwFormat` v7 codifica campos explícitos (não haveria vazamento para o `.fw`), mas o view state é inspecionado/replicado pelas superfícies MCP/bridge e polui um tipo de domínio com estado de interação. Rejeitado.
- *Estado interno do `LayerTabsBar`*: a barra não conhece atalhos globais, paste nem o handler Esc; espalhar a semântica por dois módulos criaria duas verdades. Rejeitado (a barra fica com renderização/pintura, não com a decisão).

## R2 — Gestos que selecionam, regras de limpeza e auto-cura por invariante

**Decision**: seleção é definida **apenas** pelos gestos da FR-011: clique no tab, `‹`/`›` (`stepActive` → mesmo callback `onSelectLayer`, `LayerTabsBar.ts:302`), `Ctrl+PageUp/PageDown`, `Alt+1..9`, botão "+" (`created.layer.id`, `main.ts:689`), colagem de cópia de camada bem-sucedida (`result.layerId`, `main.ts:2233`) e clique direito no tab (novo: chamar `onSelectLayer` antes de `openMenu`). **Exclusividade mútua (clarify Q1, 2026-12-23)**: todo gesto que seleciona camada também limpa `selectedCueIds` — as duas seleções nunca coexistem. Limpeza explícita em: `Esc` (handler ~2071), seleção de elemento não vazia (callbacks `onSelectCue`/`onSelectCues` da timeline **e** do sky overlay) e pointerdown fora da barra/menu.

Camada extra de robustez — **validação por invariante a cada emit do store** (no callback `store.subscribe`, antes de `layerTabs.render(project)`, ~1803): se `selectedLayerId !== store.getActiveLayerId()` ou o id não existe em `project.layers`, limpar silenciosamente. Isso dá auto-cura para todos os caminhos que mudam a camada ativa sem gesto selecionante (duplicar camada via menu → cópia vira ativa; "Ir para camada" do banner do inspetor, `main.ts:393-395`; exclusão da camada selecionada; undo que remove a camada) sem precisar de limpeza manual em cada call-site.

**Rationale**: a spec garante o invariante "selecionada ⇒ ativa" (Key Entities). Validar no ponto único de renderização cobre também caminhos programáticos/undo que listas de gestos não cobririam (edge cases da spec: excluir camada selecionada, undo).

**Alternatives considered**: limpeza explícita em cada mutação (duplicar/remover/undo/goToLayer) — frágil e duplicada; mantida apenas onde a spec exige feedback/comportamento visível (Esc, seleção de elemento, clique fora).

## R3 — Dismiss por "clicou em outro lugar"

**Decision**: extender o listener de `pointerdown` já existente no `document` dentro do `LayerTabsBar` (`LayerTabsBar.ts:212-216`, hoje usado para fechar o menu): se o target não está dentro de `#layer-tabs-bar` **nem** dentro do menu contextual (anexado ao `document.body`, linha 394), invocar novo callback `onLayerSelectionDismiss()`. A decisão de limpar o estado continua no `main.ts`.

**Rationale**: um único listener cobre "qualquer outro ponto da interface" (FR-007a): timeline vazia, céu/palco, top bar, sidebar. Cliques dentro da barra (rename input, scroll por drag, nav) não disparam — mas nav e "+" selecionam por gesto próprio (FR-011), então o resultado é consistente.

**Nota técnica verificada**: os listeners de teclado do menu/drag da barra e o handler global do `main.ts` vivem no **mesmo nó** (`document`); `stopPropagation` não bloqueia listeners do mesmo nó. Consequência aceita: com o menu aberto, `Esc` fecha o menu **e** limpa a seleção (consistente com US2 cenário 6); `Esc` durante drag de reordenação cancela o drag e também limpa seleção (o edge case da spec protege o *reorder*, não a seleção). O rename input usa `stopPropagation` no próprio elemento (~347), então `Esc` ali só cancela o rename — preservado.

## R4 — Gatilho do Ctrl+C (mudança comportamental central)

**Decision**: reestruturar o handler de Ctrl+C (`main.ts:2131-2191`) mantendo a prioridade da FR-009:
1. `selectedCueIds` não vazio → copia elementos (código 012 intacto).
2. Sem elementos e `selectedLayerId` válido (sempre == ativa pelo invariante R2) → copia a camada inteira reutilizando **integralmente** o caminho 012 (`serializeLayerToClipboard(layer, tracks, layerCues)` + toast `Camada "X" copiada.` / erro de permissão 4200ms). FR-010: conteúdo e Ctrl+V inalterados.
3. Sem nada → **não** grava clipboard; toast informativo discreto (variant `'info'`, duração curta ~2600ms) indicando que não há conteúdo selecionado. Wording exato é detalhe de implementação; o contrato fixa comportamento.

**Rationale**: a mudança pedida pelo usuário é exatamente o gate (2): "não serviria quando nenhum elemento estivesse selecionado, mas sim quando a camada estivesse selecionada". O caminho de cópia em si não muda (FR-010 preserva FR-018/FR-019 da 012).

**Alternatives considered**: silenciar o caso 3 como no Windows Explorer — rejeitado pela premissa documentada da spec (histórico recente de cópias torna o silêncio ambíguo; a filosofia da 012 evita "cópia silenciosa equivocada", FR-003 da 012).

## R5 — Geometria da miniatura: módulo puro novo em `src/show/`

**Decision**: novo módulo puro `src/show/LayerThumbnails.ts` (testável em Vitest, convenção do repo: lógica testável em `src/show/`):
- `buildLayerThumbMarks(project, layerId): LayerThumbMark[]` com `LayerThumbMark = { startSec, durationSec, colorHex }`, ordenado por `startSec`.
- **Eixo de tempo global**: fração = `seg / project.settings.durationSec` (FR-002: mesma correspondência horizontal da timeline; duração do show ∈ [5, 3600]s via `SHOW_LIMITS`). Clamps em [0, durationSec].
- **Duração do mark**: `resolveCueTiming(cue).totalDurationSec` (`FireworkTiming.ts:79-123`) — aritmética pura (subida + afterglow, com custom clamped), **sem** gerar waveform.
- **Cor**: `resolveCueColorHex(type, colorPalette, customColorHex)` (`FireworkTiming.ts:249-278`) — hex sólido efetivo. Quirk documentado: paleta `random` resolve para `#ffffff`.
- Agrupamento cue→camada via mapa `trackId → layerId` construído uma vez por chamada (mesmaJoin dos clips da timeline).
- `layerThumbFingerprint(marks): string` — digest determinístico e barato (quantização de 2 casas) para diff.

**Rationale**: `getCueTimingProfile` gera array de waveform (`barCount` até 128) — caro demais por cue por emit; `resolveCueSwatchCss` pode devolver gradiente/cônico (impróprio para marks e para diff). `resolveCueTiming` + `resolveCueColorHex` são as mesmas resoluções usadas pela timeline/inspetor, garantindo coerência visual.

**Alternatives considered**: reutilizar o zoom da timeline (`view.zoomPxPerSec`, 16..240) — a largura da miniatura é fixa e o zoom varia por sessão; frações do eixo global são comparáveis entre camadas e estáveis. Rejeitado.

## R6 — Pipeline de atualização: diff por fingerprint dentro do `render()` da barra

**Decision**: reestruturar `LayerTabsBar.render(project)` (`LayerTabsBar.ts:223-235`): o early-return da assinatura estrutural (tabs id/name/visible + ativa) **não pode** pular o passe de miniaturas. Novo fluxo: (1) passe único O(cues) agrupa cues por camada e computa marks + fingerprint por camada; (2) só reescreve o contêiner `.ltb-thumb` de camadas cuja chave mudou — `project.settings.durationSec` + fingerprint (**clarify Q2, 2026-12-23**: mudar a duração total do show reescala todas as miniaturas mesmo sem alteração de conteúdo) — ou que acabaram de ser reconstruídas; (3) early-return estrutural permanece apenas para o rebuild dos tabs em si.

**Rationale**: FR-003 exige refleto imediato de **qualquer** edição por **qualquer** meio (drag, coreografia, ponte MCP/bridge, abrir `.fw`, undo) — todos convergem em `store.emit()` → `subscribe` → `layerTabs.render`. Ao mesmo tempo, emits só de playhead (60fps durante scrub) não podem pagar rebuild DOM: o diff por fingerprint faz o passe custar aritmética pura + no-op DOM quando nada mudou.

**Alternatives considered**: incluir digest de cues na assinatura estrutural — obrigaria reconstruir todos os tabs (innerHTML) a cada edit de cue, destrindo rename em andamento e desperdiçando DOM; rejeitado. Canvas por tab — mais caro (DPR, resize, repaint completo) que spans com `%` para centenas de marks; rejeitado.

## R7 — Formato do item de camada ("visualmente igual às faixas")

**Decision**: cada tab vira um **cartão compacto em duas linhas**: linha 1 = nome (+ badge olho-off existente); linha 2 = `.ltb-thumb`, um contêiner fixo pequeno (~96-110px de largura × ~10-12px de altura, métricas iniciais ajustáveis via gates visuais) onde cada mark é um `<i>` posicionado com `left/width` em `%` (largura mínima visível via `max(X%, 2px)`). A barra mantém linguagem dark glass; cards podem arredondar menos que o pill atual — ajuste fino é iteração de `style.css` com screenshot, não contrato.

**Rationale**: "quadradinho que serve como um snapshot visual da timeline" (input do usuário) + "camadas visualmente iguais às faixas": uma faixa é uma linha horizontal de blocos proporcionais no tempo; o cartão nome+faixa-miniatura reproduz essa leitura num tab. Duas linhas preservam FR-024 (rótulos completos, nunca encolher/ellipsis) — inline após o nome, marks longos brigariam com nomes grandes e o scroll horizontal existiria para isso.

**A11y**: `role=tab`/`aria-selected` continuam refletindo a camada **ativa** (semântica tablist da 012 preservada, FR-005); seleção é transmitida por classe `.selected` + atributo `data-layer-selected="true"` no tab (hook estável para gates visuais/testes manuais), nunca por ARIA inventado. Marks são decorativos: contêiner `aria-hidden="true"`; o `title` do tab continua descrevendo nome + ações.

## R8 — Superfícies intocadas (verificadas no código)

**Decision**: zero mudanças em `src/mcp/`, `FwFormat.ts`, `ShowTypes.ts`, `UndoHistory.ts`, `ShowClipboard.ts`, `ToastOverlay.ts` (reutilizado com variants existentes `'info'|'success'|'warning'|'error'`).

**Verificações que sustentam**:
- `FwFormat` v7 codifica o view campo a campo (`activeLayerId ?? ''` + `selectedCueIds`) — como a seleção nem existe no domínio, o byte do `.fw` não muda.
- `ShowSession.ts` só usa `updateView({playheadSec})`; `McpBridgeClient` não toca `.view`; `inspect_show` lê o projeto da sessão — seleção invisível por construção (FR-013).
- `pasteLayerEnvelope` seta `view.activeLayerId = newLayer.id` internamente (`ShowStore.ts:2207`) → o invariante R2 limpa seleção antiga no emit síncrono; o handler do `main.ts` define a nova seleção depois (ordem correta garantida porque `emit()` é síncrono).
- O módulo puro novo em `src/show/` passa pelo `typecheck:mcp` (tsconfig inclui `src/show`) e **não** entra no bundle MCP (não é importado por `src/mcp/`) — validar com `build:mcp` + grep no bundle.

**Rationale**: cumpre FR-013 e a premissa "Impacto MCP/.fw" da spec sem decisão adicional; registra-se aqui para o `/speckit-tasks` não perder a verificação.

---

## Decisões de design adiadas conscientemente (para implementação/gates, não bloqueiam o plano)

- Métricas px exatas do thumb (largura/altura/radius) e cor do groove vazio — iteração visual com screenshots.
- Wording final do toast "nada selecionado" (contrato fixa comportamento: informativo, não bloqueante, sem escrita no clipboard).
- Estrutura interna do fingerprint (string quantizada vs. hash numérico) — o contrato fixa determinismo e sensibilidade a start/duration/cor.
