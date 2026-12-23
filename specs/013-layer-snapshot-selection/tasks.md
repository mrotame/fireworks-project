# Tasks: Painel Vertical de Camadas com Miniatura Visual, Controles estilo Photoshop e Seleção Explícita

**Input**: Design documents from `/specs/013-layer-snapshot-selection/`
**Prerequisites**: `plan.md`, `spec.md`, `data-model.md`, `contracts/layer-thumbnails.md`, `contracts/layer-selection-copy.md`

**Organization**: Tarefas organizadas por User Story (US1 = Painel vertical + miniaturas, US2 = Seleção explícita + `Ctrl+C`, US3 = Controles estilo Photoshop/Illustrator), cada uma testável de forma independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência pendente)
- **[Story]**: User story correspondente (`[US1]`, `[US2]`, `[US3]`)
- Todos os caminhos são relativos à raiz do repositório (`/home/otame/dev/fireworks-project`)

---

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Confirmar branch `013-layer-snapshot-selection` ativa e baseline limpo (`npm test && npm run build`)
- [X] T002 [P] Verificar estrutura atual do dock inferior em `index.html`, `src/ui/TimelineView.ts`, `src/ui/LayerTabsBar.ts` e bloco `.ltb-*` em `src/style.css`

---

## Phase 2: Foundational (Módulo puro de miniaturas)

**Purpose**: Construir a base pura testável em Vitest que alimenta os cartões de US1.

- [X] T003 [P] Criar módulo puro `src/show/LayerThumbnails.ts` com `LayerThumbMark`, `buildLayerThumbMarks(project, layerId)` e `layerThumbFingerprint(marks)` conforme `contracts/layer-thumbnails.md` e `data-model.md` (`LayerThumbMark.startSec`, `LayerThumbMark.durationSec`, `LayerThumbMark.colorHex`)
- [X] T004 [P] Criar testes unitários em `tests/unit/layer-thumbnails.test.ts` cobrindo clamps `[0, durationSec]`, cor efetiva (`resolveCueColorHex`, incluindo `random` → `#ffffff`), agrupamento `trackId → layerId`, ordenação por `startSec`, camada vazia e determinismo/sensibilidade do fingerprint
- [X] T005 Rodar `npm test` e confirmar aprovação de `tests/unit/layer-thumbnails.test.ts`

**Checkpoint**: Módulo puro de miniaturas pronto e testado.

---

## Phase 3: User Story 1 - Painel vertical de camadas com miniatura visual (Priority: P1) 🎯 MVP

**Goal**: Substituir a barra horizontal de abas por um painel vertical `Camadas` acoplado à direita da timeline, com cabeçalho `Camadas` + botão `+` e cartões em 2 linhas (nome + groove-miniatura largo com barras proporcionais ao eixo global).

**Independent Test**: Com 5+ camadas distintas, verificar painel vertical à direita da timeline com `+` no topo, cartões exibindo nome + groove-miniatura coerente, atualização imediata ao editar/desfazer/colar, reescala ao mudar `durationSec`, estado vazio discreto e scroll vertical com auto-scroll.

- [X] T006 [US1] Ajustar layout do dock inferior em `index.html` e/ou `src/ui/TimelineView.ts` para acoplar `#layer-tabs-bar` como coluna vertical à direita da grade temporal, separada por divisor vertical
- [X] T007 [US1] Refatorar `src/ui/LayerTabsBar.ts` para painel vertical com cabeçalho `"Camadas"` + botão `+`, lista rolável verticalmente (`overflow-y: auto`), auto-scroll até a camada ativa e cartões em 2 linhas (topo: nome; inferior: `.ltb-thumb` largo com `aria-hidden="true"`)
- [X] T008 [US1] Implementar passe de miniaturas em `src/ui/LayerTabsBar.ts` rodando independentemente do early-return estrutural, com diff pela chave `project.durationSec + '|' + layerThumbFingerprint(marks)` e preservação do `<input>` de rename em andamento
- [X] T009 [US1] Adaptar drag-and-drop de reordenação em `src/ui/LayerTabsBar.ts` do eixo horizontal (`X`) para o eixo vertical (`Y`) com indicador horizontal de inserção entre cartões
- [X] T010 [P] [US1] Atualizar estilos em `src/style.css` (bloco `.ltb-*` e dock inferior) para a coluna vertical direita, cartões smoked-glass em 2 linhas (estilo compacto "Abertura"), groove escuro `.ltb-thumb` ocupando toda a largura do cartão, barras arredondadas `<i>` com `min-width: 2px`, estado vazio discreto e indicador horizontal de DnD

**Checkpoint**: Painel vertical + miniaturas em tempo real funcionando ponta a ponta.

---

## Phase 4: User Story 2 - Seleção explícita de camada no `Ctrl+C` (Priority: P1)

**Goal**: Garantir que `Ctrl+C` de camada inteira só dispare quando a camada estiver explicitamente selecionada (analogia pasta do Windows), com exclusividade mútua em relação a `selectedCueIds` e invariante `selecionada ⇒ ativa`.

**Independent Test**: Clicar na camada → destaque + `Ctrl+C` copia camada inteira; clicar fora/`Esc`/elemento → desseleciona (mantém ativa) e `Ctrl+C` não copia camada (toast informativo quando nada selecionado).

- [X] T011 [US2] Adicionar estado UI transitório `selectedLayerId: string | null` (citando `data-model.md` `selectedLayerId`) em `src/main.ts`, com `setLayerSelection()`, validação da invariante `selectedLayerId === store.getActiveLayerId()` no `subscribe` antes de `layerTabs.render` e limpeza ao abrir/criar show
- [X] T012 [US2] Conectar gestos selecionantes em `src/main.ts` e `src/ui/LayerTabsBar.ts`: clique no cartão (limpa `selectedCueIds`), `Ctrl+PageUp/PageDown`, `Alt+1..9`, botão `+`, colagem de camada OK (`result.layerId`) e clique direito no cartão antes de abrir o menu
- [X] T013 [US2] Conectar gestos de desseleção em `src/main.ts` e `src/ui/LayerTabsBar.ts`: `pointerdown` fora de `#layer-tabs-bar`/menu/diálogo de confirmação → `onLayerSelectionDismiss()`, seleção de elemento não vazia (timeline e céu) e `Esc`
- [X] T014 [US2] Reestruturar handler de `Ctrl+C` em `src/main.ts` conforme `contracts/layer-selection-copy.md` §5: (1) `selectedCueIds.length > 0` copia elementos, (2) `selectedLayerId !== null` copia camada inteira, (3) `null` não grava clipboard e exibe toast informativo discreto (`variant: 'info'`, `~2600ms`)
- [X] T015 [P] [US2] Aplicar estado visual `.selected` e `data-layer-selected="true"` em `src/ui/LayerTabsBar.ts` e destaque de borda/glow em `src/style.css` claramente distinguível do estado não selecionado

**Checkpoint**: Seleção explícita e prioridade do `Ctrl+C` funcionando sem regressão na cópia/colagem da 012.

---

## Phase 5: User Story 3 - Controles rápidos estilo Photoshop/Illustrator por camada (Priority: P1)

**Goal**: Adicionar os 4 botões rápidos no topo de cada cartão — **Ocultar (olhinho)** só do preview, **Desativar (power)** do preview e do show, **Deletar (lixeira vermelha)** com confirmação explícita e **Opções (`⋮`)** — sem quebrar rename/drag.

**Independent Test**: Olhinho remove do preview mas mantém disparo no `play-show`; power remove do preview e do `play-show` (persiste no `.fw` v7); lixeira vermelha exige confirmação, desabilitada com 1 camada e suporta `Ctrl+Z`; `⋮` abre o menu completo.

- [X] T016 [US3] Adicionar estado UI transitório `previewHiddenLayerIds: Set<string>` (citando `data-model.md` `previewHiddenLayerIds`) em `src/main.ts`, com `togglePreviewHidden(layerId)`, poda de ids removidos no `subscribe` e limpeza ao abrir/criar show
- [X] T017 [US3] Filtrar camadas presentes em `previewHiddenLayerIds` **apenas** na renderização de preview do Planejador e Modo Teste (`builder`/`sandbox`) em `src/main.ts`, garantindo explicitamente que `play-show` **ignore** `previewHiddenLayerIds` e respeite apenas `ShowLayer.visible`
- [X] T018 [US3] Renderizar os 4 botões de ação no topo de cada cartão em `src/ui/LayerTabsBar.ts` com `stopPropagation()` e `data-action`: `toggle-preview-hidden` (olhinho), `toggle-visible` (power), `delete-layer` (lixeira vermelha, `disabled` quando `layers.length <= 1`) e `layer-menu` (`⋮`, ancorando o mesmo menu contextual do clique direito com item Ocultar/Mostrar no preview e Desativar/Ativar no show)
- [X] T019 [US3] Implementar diálogo/confirmação smoked-glass explícita para exclusão de camada (acionada pela lixeira vermelha e pelo item Excluir do menu `⋮`), exibindo o nome da camada, botões Cancelar/Excluir e executando `removeLayer` (com undo) apenas após confirmação
- [X] T020 [P] [US3] Adicionar estilos em `src/style.css` para a barra de ícones do cartão, `.layer-preview-hidden` (esmaecimento leve + olho cortado âmbar + badge `"oculta"`), `.layer-hidden-tab` (esmaecimento mais forte + power desligado + badge `"desativada"`, prevalecendo se ambos ativos), lixeira vermelha discreta→vívida no hover e modal de confirmação smoked-glass

**Checkpoint**: Todos os 4 controles estilo Photoshop/Illustrator operacionais e estados visuais claramente distintos.

---

## Phase 6: Polish & Cross-Cutting Verification

- [X] T021 Executar `npm test && npm run build && npm run typecheck:mcp && npm run build:mcp` e corrigir eventuais erros de tipo/teste
- [X] T022 Validar no bundle MCP gerado que `LayerThumbnails` não foi incluído desnecessariamente e que `.fw` v7 e `inspect_show` permanecem intactos
- [ ] T023 Executar validação manual/visual cobrindo os 3 fluxos (painel vertical + miniatura/duration rescale, seleção/`Ctrl+C`, olhinho vs. power em `play-show` + confirmação de lixeira + `⋮`) e confirmar zero regressões nos fluxos da 012

---

## Dependencies & Execution Order

- **Phase 1 (Setup)** → **Phase 2 (Foundational)** → **Phase 3 (US1)**
- **Phase 4 (US2)** depende de `LayerTabsBar` refatorado (T007)
- **Phase 5 (US3)** depende da estrutura em 2 linhas de `LayerTabsBar` (T007) e pode rodar em paralelo com parte de US2 após T007
- **Phase 6 (Polish)** depende de US1, US2 e US3 concluídas

## Parallel Opportunities

- `T003` e `T004` em paralelo (módulo puro + testes)
- `T010`, `T015` e `T020` (estilos em `src/style.css` separados por bloco/classe) após definição das classes DOM
- Após `T007`, a lógica de `previewHiddenLayerIds` (`T016`/`T017`) e a lógica de `selectedLayerId` (`T011`/`T014`) podem avançar de forma coordenada

## MVP Scope

- **MVP mínimo**: Phase 1 + Phase 2 + Phase 3 (US1) já entrega o painel vertical com miniaturas em tempo real.
- **Entrega completa da spec**: US1 + US2 + US3 + Phase 6.
