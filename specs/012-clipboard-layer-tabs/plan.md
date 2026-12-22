# Implementation Plan: Clipboard JSON entre janelas + abas de camadas (multi-seleção e undo global)

**Branch**: `012-clipboard-layer-tabs` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

## Summary

Duas melhorias integradas do editor de timeline do Planejador, mais dois impactos transversais:

1. **Clipboard (copiar/colar)**: multi-seleção na timeline (clique, Shift+clique e arrasto do mouse em-marques), `Ctrl+C`/`Ctrl+V` com envelope JSON versionado em `text/plain` na área de transferência do SO (funciona entre janelas e apps externos), extensão de todas as operações existentes à seleção inteira (excluir `Delete`, duplicar `Ctrl+D`, movimento rígido de blocos) e undo global por snapshots estruturais (`Ctrl+Z`, ~50 níveis, orçamento de memória, estado de visão fora do histórico).
2. **Abas de camadas**: exatamente uma camada visível na timeline por vez, com barra própria no canto inferior direito da área do Planejador; overflow com scroll horizontal + auto-scroll da aba ativa; reordenação de camadas arrastando abas (FR-026); atalhos de navegação sequencial; `Ctrl+C` sem seleção copia a camada inteira da aba ativa e colar cria uma **nova** camada com clone fiel dos tempos absolutos (Q2).
3. **Transversais**: remoção completa do teto `MAX_CUES = 2000` (FR-025 — guard arbitrário do MVP que hoje até impede salvar/decodificar shows acima dele) e bump do `.fw` para **v7** (`activeLayerId` + seleção múltipla no view state, leitura retrocompatível de v1–v6). Nova ferramenta MCP `duplicate_layer` (FR-022), chamada única e atômica; encaixe headless do MCP permanece "primeira camada visível" (FR-020).

Abordagem técnica: toda a lógica nova fica em módulos puros de `src/show/` (sem DOM, 100% testáveis em Vitest): novos `UndoHistory.ts` e `ShowClipboard.ts`, extensão do `ShowStore.ts` (`moveLayer`, `duplicateLayer`, operações em lote) e do `FwFormat.ts` (v7). UI em `src/ui/`: novo `LayerTabsBar.ts`, refactor do `TimelineView.ts` (multi-seleção, marquee, arraste rígido, ciência de aba ativa) e wiring de atalhos em `src/main.ts` com guards para campos de texto. Decisões fundamentadas em [research.md](./research.md); entidades em [data-model.md](./data-model.md); contratos em `contracts/`; validação em [quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) — frontend via Vite 6 (target es2022, `tsconfig.json`) e servidor MCP via Node.js ESM (`tsconfig.mcp.json`); Node local em `~/.local/node/bin`.

**Primary Dependencies**: three.js, postprocessing (pmndrs), @modelcontextprotocol/sdk, zod, Vitest. **Nenhuma dependência externa nova**: clipboard usa a Async Clipboard API nativa (`navigator.clipboard.writeText`/`readText`), snapshots usam `structuredClone`, e o reordenamento de abas usa HTML5 drag-and-drop nativo.

**Storage**: binário proprietário `.fw` (contêiner little-endian `PYFW` + CRC-32 IEEE) — versão sobe de v6 para **v7** com leitura retrocompatível integral de v1–v6; área de transferência do SO (`text/plain`) como transporte do envelope JSON entre janelas/apps.

**Testing**: Vitest — testes unitários puros em `tests/unit/*.test.ts` (28 arquivos hoje, incluindo store `.fw`, coreografia e ferramentas MCP). Novas suítes: `undo-history.test.ts` e `show-clipboard.test.ts`; extensões em `show-store`, `fw-format`, `firework-catalog` e testes de tools MCP.

**Target Platform**: navegadores desktop (Chrome e Firefox no Linux, Wayland/X11), 100% client-side; servidor MCP local opcional (stdio + HTTP loopback `127.0.0.1`).

**Project Type**: aplicação web single-project (SPA client-side) + companion Node.js local (MCP) compartilhando a camada pura de domínio `src/show/`.

**Performance Goals**: edição fluida com dezenas de camadas × ~40 faixas cada (tabs reduzem o scroll em ~10×; sem virtualização nesta iteração); copiar/colar de milhares de cues com feedback perceptível (< 500 ms para ~10k cues); restauração de undo < 200 ms; loops de render da engine permanecem zero-GC (edição não toca o hot path).

**Constraints**: 100% offline/local-first — clipboard é a única interface com o SO, lida sob demanda com gesto/permissão do navegador; zero assets externos; `.fw` v7 mantém compatibilidade integral com v1–v6; corpo HTTP máximo de 2 MB da ponte local `127.0.0.1` permanece (sync ao vivo de shows gigantes degrada de forma anunciada; salvar/abrir arquivo não é limitado); campos de texto mantêm atalhos nativos do SO (guards para `input`/`textarea`/`contenteditable` em Ctrl+C/V/Z).

**Scale/Scope**: dezenas de camadas com até ~40 faixas cada (centenas de faixas; o uso real navega por abas); shows de milhares a dezenas de milhares de cues após a remoção do teto (`cueCount` é `uint32` no `.fw`; camadas/faixas seguem limitadas a 65535 pelo formato binário).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` contém apenas o template não preenchido (nenhum princípio ou gate mandatório ratificado no projeto). **O check passa trivialmente tanto antes da Phase 0 quanto no re-check pós-Phase 1** — nenhuma violação a justificar; Complexity Tracking não aplicável.

Convenções de engenharia do `AGENTS.md` (não constitucionais, mas vinculantes para a implementação) já respeitados pelo desenho: lógica de domínio pura em `src/show/` sem DOM nem Three.js; TypeScript estrito; documentação e UI em pt-BR; validação final com `PATH="$HOME/.local/node/bin:$PATH" npm test` + `npm run build` (+ `typecheck:mcp`/`build:mcp` quando `src/mcp` for tocado).

**Re-check pós-design (Phase 1)**: aprovado — os artefatos gerados não introduzem dependências novas, mantêm a separação domínio puro/UI e respeitam a retrocompatibilidade do `.fw`.

## Project Structure

### Documentation (this feature)

```text
specs/012-clipboard-layer-tabs/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
│   ├── clipboard-envelope-v1.md
│   ├── fw-format-v7.md
│   ├── mcp-duplicate-layer.md
│   └── keyboard-shortcuts.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/                                  # Domínio puro (sem DOM; compartilhado com MCP; 100% Vitest)
│   ├── ShowTypes.ts                       # MODIFY: TimelineViewState.selectedCueIds[] + activeLayerId?; remover SHOW_LIMITS.MAX_CUES
│   ├── ShowStore.ts                       # MODIFY: moveLayer, duplicateLayer, removeCues/duplicateCues/moveCues (lote), paste na camada ativa
│   ├── UndoHistory.ts                     # NEW: snapshots estruturais, piso 50 + orçamento de memória, restore preservando view atual
│   ├── ShowClipboard.ts                   # NEW: envelope JSON v1 (formatos "cues" e "layer"), clone com regeneração de ids
│   ├── FwFormat.ts                        # MODIFY: encode/decode v7 (view state) + remoção dos asserts MAX_CUES (encode/decode)
│   └── FireworkCatalog.ts                 # MODIFY: remover maxCues dos limites expostos em get_pyrolab_catalog()
├── ui/
│   ├── TimelineView.ts                    # MODIFY: multi-seleção (Shift+clique + marquee + destaque primário), arraste rígido, cabeçalho da camada ativa, inspetor com resumo N>1 e banner "Ir para camada"
│   ├── LayerTabsBar.ts                    # NEW: abas por camada, scroll horizontal + auto-scroll, duplo clique p/ renomear, menu contextual, reordenação DnD nativa com indicador vertical/Esc, botões ‹ › e "+"
│   └── ToastOverlay.ts                    # MODIFY (se necessário): mensagens explícitas de clipboard, undo com label, ação "Desfazer" e permissão
├── mcp/
│   ├── ShowSession.ts                     # MODIFY: duplicateLayer na sessão + remoção dos erros MAX_CUES_EXCEEDED
│   └── createMcpServer.ts                 # MODIFY: tool 18 (duplicate_layer)
└── main.ts                                # MODIFY: wiring Ctrl+C/V/Z/D, Delete em lote, Alt+1..9, PageUp/Down focado, ligação clipboard↔timeline↔store
src/style.css                              # MODIFY: estilos da barra de abas, marquee e blocos multi-selecionados

tests/unit/
├── show-store.test.ts                     # EXTEND: moveLayer/duplicateLayer/lote/>2000 cues sem guard/paste na camada ativa
├── fw-format.test.ts                      # EXTEND: roundtrip v7 (activeLayerId + selectedCueIds) + cues > 2000
├── firework-catalog.test.ts               # MODIFY: asserting maxCues removal from catalog limits (linha ~71)
├── undo-history.test.ts                   # NEW: captura/undo, piso+evicção, preservação da view, reset em load/resetNew
├── show-clipboard.test.ts                 # NEW: envelope v1 (ambos formatos), payload inválido, regeneração de ids
└── mcp tool tests                         # EXTEND: duplicate_layer (sucesso + LAYER_NOT_FOUND) e catálogo sem maxCues
```

**Structure Decision**: layout single-project já existente no repositório. A feature respeita a fronteira estabelecida: toda lógica testável permanece em `src/show/` (pura, compartilhada com o MCP — nenhuma importação de DOM/Three.js), e manipulação de DOM fica confinada a `src/ui/` e `src/main.ts`. A barra de abas é um módulo UI irmão (`LayerTabsBar.ts`) composto pelo orquestrador `main.ts`, seguindo o padrão em que `TimelineView` recebe callbacks do orquestrador (linhas 58–64 de `TimelineView.ts`). Nenhum diretório novo na raiz.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

Nenhuma violação constitucional (constituição é template não preenchido). Decisões de design com trade-off consciente estão documentadas em [research.md](./research.md): snapshots estruturais em vez de command pattern (R1/R2), piso de 50 ações de undo acima do orçamento de memória (R2), e PageUp/PageDown com escopo de foco como alternativa equivalente ao Ctrl+PageUp/Down reservado pelo navegador (R10).