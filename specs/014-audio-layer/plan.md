# Implementation Plan: Camada de Áudio — Música no Show

**Branch**: `014-audio-layer` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

**Nota de base**: branch cortada de `main`; `main` já contém a feature 013 mesclada (painel vertical `Camadas` com botão `+` em `src/ui/LayerTabsBar.ts`). Não há empilhamento pendente — o dropdown de tipo de camada (FR-001) acopla-se diretamente ao controle `.ltb-add` já existente.

## Summary

A feature introduz um segundo tipo de camada — **camada de áudio** — que permite importar músicas (stash compartilhado do projeto), posicionar blocos de áudio nas faixas da timeline com aparar (trim) por alças, ouvi-los isoladamente durante a edição e reproduzi-los em sincronia total com o show (Play Preview / Play Show, incluindo Loop e polifonia entre faixas), com persistência integral em `.fw` (novo v8, retrocompatível com v1–v7) e paridade estrutural nas ferramentas MCP existentes (Q7).

Abordagem técnica: modelo de domínio puro estendido em `src/show/` (`ShowLayer.kind`, stash `AudioAsset`, `AudioCue` paralelo a `ShowCue`, extensão do `ShowPlayback` para duração efetiva e gate de loop por áudio, validação/dedupe de importação), motor de reprodução Web Audio novo em `src/audio/MusicPlayer.ts`, UI em `src/ui/` (dropdown de tipo no botão `+`, painel-stash substituindo a biblioteca quando camada de áudio está ativa, alças de trim na timeline, audição pelo menu contextual) e formatação binária `.fw` v8 com seção de áudio appended. Toda lógica testável fica em `src/show/` coberta por Vitest; DOM fica confinado a `src/ui/`, `src/audio/` e `src/main.ts`.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Vite 6; UI em DOM vanilla (`src/ui/*.ts`)

**Primary Dependencies**: nenhuma nova — Web Audio API nativa (`AudioContext`, `decodeAudioData`, `AudioBufferSourceNode`) para decodificação/reprodução; reuso de `ShowStore`, `UndoHistory`, `ShowClipboard`, `ToastOverlay` e do mecanismo de `unlock()`/mute de `src/audio/FireworkAudio.ts`

**Storage**: `.fw` binário — novo **v8** (`FORMAT_VERSION_V8 = 8` em `src/show/FwFormat.ts`) com tabelas appended de assets de áudio (bytes embutidos) e blocos de áudio; leitura v1–v7 inalterada; stash é estado do projeto (memória + `.fw`), sem storage externo

**Testing**: Vitest (`npm test`); novos `tests/unit/audio-stash.test.ts`, `tests/unit/audio-playback.test.ts` (ou extensão de `show-playback.test.ts`), extensões de `fw-format.test.ts`, `show-store.test.ts`, `show-clipboard.test.ts`, `mcp-server-tools.test.ts`; `npm run build` obrigatório; `typecheck:mcp` + `build:mcp` porque `src/show/` é compartilhado com o servidor MCP; gate visual via dev server + sessão de browser nomeada

**Target Platform**: navegador desktop (Chrome/Firefox Linux) — Planejador 100% client-side; servidor MCP Node local intocado além da paridade de dados

**Performance Goals**: desvio de início de reprodução ≤ 0,1 s vs. tempo marcado (SC-004); polifonia sem dropout audível (Q8); snapshots de undo baratos para binários (compartilhamento por referência — bytes imutáveis por id); importação não bloqueia a UI para arquivos tipicamente grandes

**Constraints**: filosofia zero assets externos → conteúdo binário embutido no `.fw` (consequência aceita na spec); retrocompatibilidade integral `.fw` v1–v7; Modo Teste sem reprodução de áudio; conteúdo nunca cruza entre tipos de camada (FR-012); nenhuma tool MCP nova de áudio na v1 (Q7); strings de UI em pt-BR; estilo minimalista/discreto

**Scale/Scope**: stash com dezenas de músicas (limite do navegador, sem limite artificial na v1); blocos de áudio por faixa com ocupação exclusiva idêntica à dos fogos; `.fw` cresce proporcionalmente ao tamanho das músicas

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` é um template não preenchido (placeholders intactos) — **nenhum princípio de constituição é materializável**. A verificação é feita contra os gates de convenção do repositório (AGENTS.md + skill `pyrolab-spec-workflow`):

| Gate | Status |
|---|---|
| Lógica testável em `src/show/` puro, coberta por Vitest | ✅ kind do layer, stash/dedupe, trim clamping, plano de reprodução por tempo e encode/decode v8 são puros; UI/DOM confinado a `src/ui/`, `src/audio/`, `main.ts` |
| Zero erros de TypeScript + bundle íntegro (`npm run build`) | ✅ obrigatório após cada tarefa |
| Superfícies compartilhadas com MCP não quebram (`typecheck:mcp`, `build:mcp`) | ✅ `src/show/` alterado exige regeneração do bundle; contagem de tools MCP permanece 18 (nenhuma tool nova — Q7) |
| `.fw` retrocompatível (v1–v7 leem sem mudança) | ✅ v8 apenas appended; shows sem áudio permanecem indistinguíveis (US4/SC-003) |
| Idioma: UI/docs pt-BR, código/identificadores em inglês | ✅ textos de stash, prompts Substituir/cópia e avisos em pt-BR |
| Estilo minimalista/discreto (céu preto é o foco) | ✅ painel-stash de fundo preto discreto, dropdown e alças no estilo existente |

**Pós-Phase 1 (re-check)**: os artefatos gerados (research.md, data-model.md, contracts/, quickstart.md) respeitam todos os gates acima — nenhuma violação introduzida pelo design. Complexity Tracking permanece vazio.

## Project Structure

### Documentation (this feature)

```text
specs/014-audio-layer/
├── plan.md              # Este arquivo
├── spec.md              # Especificação (clarifications Q1–Q11 integradas)
├── research.md          # Phase 0 — decisões R1–R10
├── data-model.md        # Phase 1 — entidades, validações, transições
├── quickstart.md        # Phase 1 — cenários de validação ponta a ponta
├── contracts/           # Phase 1 — contratos normativos
│   ├── fw-format-v8.md
│   ├── audio-ui-interactions.md
│   └── mcp-audio-parity.md
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/                                  # domínio puro (Vitest)
│   ├── ShowTypes.ts                      # EXT: ShowLayer.kind, AudioAsset, AudioCue,
│   │                                     #      ShowProject.audioAssets/audioCues, limites
│   ├── ShowStore.ts                      # EXT: addLayer(tipo), mutators de stash/blocos de
│   │                                     #      áudio, cascata de deleção (FR-014), clamp de trim
│   ├── FwFormat.ts                       # EXT: FORMAT_VERSION_V8 + tabelas de áudio (appended)
│   ├── ShowPlayback.ts                   # EXT: blocos de áudio no step(), duração efetiva (Q4),
│   │                                     #      gate waiting-clear por áudio, callbacks de início/fim
│   ├── ShowClipboard.ts                  # EXT: envelope 'audio-cues' + variante de camada de áudio
│   ├── UndoHistory.ts                    # EXT: snapshot inclui áudio com compartilhamento de bytes
│   └── AudioStash.ts                     # NOVO: validação de formato, identidade por nome,
│                                         #      prompt Substituir/cópia N ("cópia N"), clamp de trim
├── audio/
│   ├── FireworkAudio.ts                  # INTACTO (reuso de unlock/mute como precedente)
│   └── MusicPlayer.ts                    # NOVO: AudioContext compartilhado, decode no import,
│                                         #      play/pause/seek determinístico, polifonia, audição
├── ui/
│   ├── LayerTabsBar.ts                   # EXT: .ltb-add abre dropdown de tipo (FR-001)
│   ├── Sidebar.ts                        # EXT: troca para painel-stash quando camada de áudio ativa
│   ├── AudioStashPanel.ts                # NOVO: lista do stash, drop zone, botão explorador,
│   │                                     #      texto de orientação, deletar item (FR-014)
│   ├── TimelineView.ts                   # EXT: blocos de áudio, alças de trim (sem esticar),
│   │                                     #      waveform por picos do asset, menu contextual Ouvir
│   └── ToastOverlay.ts                   # REUSO: avisos de recusa/prompts discretos
├── mcp/
│   ├── createMcpServer.ts                # EXT: manage_layer(create) com tipo; inspeção reporta áudio
│   └── ShowSession.ts                    # EXT: paridade estrutural (duplicar/excluir/reordenar)
└── main.ts                               # EXT: orquestração — dropdown, troca de painel, wiring
                                          #      MusicPlayer ↔ ShowPlayback ↔ store

tests/unit/
├── audio-stash.test.ts                   # NOVO: validação, dedupe/cópia, cascata, clamp
├── audio-playback.test.ts                # NOVO: plano de reprodução, duração efetiva, loop+áudio
├── fw-format.test.ts                     # EXT: round-trip v8 + leitura v1–v7 intacta
├── show-store.test.ts                    # EXT: kind imutável, mutators de áudio, FR-012
├── show-clipboard.test.ts                # EXT: envelope 'audio-cues' (metadados apenas, Q5)
└── mcp-server-tools.test.ts              # EXT: paridade estrutural + recusa de conteúdo
```

**Structure Decision**: projeto único existente (Vite client-side + servidor MCP Node). Nenhum diretório novo na raiz; a feature expande o padrão já estabelecido — domínio puro em `src/show/` (testado), motor de áudio em `src/audio/` (DOM/Web Audio), componentes em `src/ui/`, orquestração em `src/main.ts`. Dois módulos novos (`src/show/AudioStash.ts`, `src/audio/MusicPlayer.ts`) e um novo componente UI (`src/ui/AudioStashPanel.ts`); o restante são extensões dos arquivos listados.

## Complexity Tracking

> Preencher APENAS se o Constitution Check tiver violações a justificar — nenhuma; tabela vazia.