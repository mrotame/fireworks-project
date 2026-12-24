# Implementation Plan: Profundidade de Explosão Independente e Escala Manual da Explosão

**Branch**: `015-burst-depth-explosion-scale` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

**Nota de base (atualizada 2026-12-24)**: a branch `015-burst-depth-explosion-scale` será cortada de `main` quando a feature for iniciada (instrução verbatim do cabeçalho da spec — preservar). A feature anterior `014-audio-layer` já foi MESCLADA em `main` (verificada por ancestria de branch): `main` grava `.fw` v8 (`FwFormat.ts` L627) e os controles de camada já existem (chip `.tl-layer-depth-btn` + popover `.layer-depth-popover` em `src/ui/TimelineView.ts`) — o controle de profundidade de explosão por camada anexa-se a eles. **Numeração `.fw` RESOLVIDA**: v9 é o próximo número natural, sem gap v8; não há mais risco de coordenação de versão (resta apenas a verificação de baseline em T001). Detalhado em `contracts/fw-format-v9.md`.

## Summary

A feature separa o **plano de detonação** do **plano de partida** dos fogos: o autor passa a poder configurar uma **profundidade de explosão** (em `cm`, escala 1:10, mesma faixa 250–100.000 da profundidade de partida da feature 010) no escopo do **projeto** e como **override por camada**, com cascata Camada → Projeto → Padrão automático (= plano de partida efetivo, preservando 100% do comportamento atual). O foguete voa em 3D entre os dois planos, interpolando a profundidade Z **dentro do tempo de subida já definido** (clarify Q3 — durações de timeline inalteradas).

Além disso, cada fogo ganha um **fator de escala de explosão** próprio (padrão 100%, faixa segura 25%–400%), ajustado por um novo **ícone de escala (`↗↙`)** na região superior direita do alvo selecionado no céu: clicar e segurar exibe um **círculo-guia** (~90% da extensão real das partículas com padding interno) e o arraste radial (mais longe = maior) ajusta o tamanho ao vivo; o fator compõe **multiplicativamente** com a compensação visual automática por profundidade e afeta **apenas** a detonação e suas consequências visuais — nunca a subida, o rastro, o clarão de boca nem o áudio (clarify Q4).

Abordagem técnica: novo módulo puro `src/show/BurstDepth.ts` (resolução da cascata de explosão, reutilizando limites/sanitização de `LaunchDepth.ts`) + campos opcionais em `ShowSettings`/`ShowLayer`/`ShowCue` + extensão do `RocketSystem`/`FireworkEngine` para voar entre dois planos Z e aplicar o fator de escala só no caminho de detonação + novo `src/show/BurstExtent.ts` (tabela pura de extensão estimada por tipo, usada apenas pelo círculo-guia) + UI em `src/ui/` (seção no `SettingsModal`, chip/popover de explosão por camada na `TimelineView`, generalização do `LaunchDepthOverlay` para o plano de explosão, alça de escala + círculo-guia no `SkyStageOverlay`) + `.fw` **v9** appended/flag-gated retrocompatível com v1–v8 + paridade MCP estendendo as tools existentes (contagem permanece 18). Toda lógica testável fica em `src/show/` coberta por Vitest; DOM confinado a `src/ui/`, `src/engine/` e `src/main.ts`.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Vite 6; UI em DOM vanilla (`src/ui/*.ts`); engine Three.js/WebGL2

**Primary Dependencies**: nenhuma nova — reuso integral de `LaunchDepth.ts` (limites, `sanitizeLaunchDepthCm`, `launchDepthCmToWorldZ`, `computeDepthVisualScale`), `RocketTrajectory.ts`, `SeededRandom.ts` (Mulberry32 isolado por foguete), `ShowStore`/`UndoHistory`/`ShowClipboard`, pools SoA zero-GC existentes (`SparkPool`, `SmokePool`, `FlashPool`, `LightManager`, `ParticleLightAggregator`) e projeção 3D de `SceneRenderer` (`normalizedStageToWorld`, `screenToStageNormalized`, `projectSurfacePointToScreen`, `screenToLaunchDepthCm`)

**Storage**: `.fw` binário — novo **v9** (`FORMAT_VERSION_V9 = 9` em `src/show/FwFormat.ts`) com novos bits de flag inline (`FLAG_CUSTOM_BURST_DEPTH 0x40` settings, `LAYER_FLAG_CUSTOM_BURST_DEPTH 0x10` camada, `CUE_FLAG_EXPLOSION_SCALE 0x40` cue) seguindo a receita estabelecida (v4/v6); leitura v1–v8 inalterada

**Testing**: Vitest (`npm test`); novos `tests/unit/burst-depth.test.ts` (cascata, sanitização, limites de escala) e `tests/unit/burst-extent.test.ts` (tabela de extensão) + extensões de `fw-format.test.ts` (roundtrip v9 + matriz legada), `show-store.test.ts`, `show-clipboard.test.ts`, `mcp-server-tools.test.ts`, `deterministic-scrub.test.ts`; `npm run build` obrigatório; `typecheck:mcp` + `build:mcp` (contagem de tools MCP permanece 18 — asserção de `tests/unit/mcp-standalone.test.ts` não muda); smoke stdio via `scripts/mcp-stdio-smoke.py`; gate visual (alça de escala, círculo-guia, modo de arraste) via dev server + sessão de browser nomeada

**Target Platform**: navegador desktop (Chrome/Firefox Linux) — Planejador 100% client-side; servidor MCP Node local intocado além da paridade de dados

**Performance Goals**: reconstrução por scrub < 100 ms preservada (FR-016 — assinatura de cues estendida, sem custo simulacional extra); zero-GC nos caminhos de spawn/detonação (o fator de escala é multiplicador escalar, nunca alocação); feedback visual imediato ao editar profundidades (SC-001 < 5 s até preview atualizado) e ao arrastar escala (SC-003 < 3 s por fogo); sem degradação de framerate com múltiplos planos de explosão (SC-007)

**Constraints**: retrocompatibilidade integral `.fw` v1–v8 (shows sem configuração nova devem ser visualmente idênticos — SC-005/FR-003); tempo de subida imune à distância Z adicional (Q3); áudio imune ao fator de escala (Q4); subida/rastro/clarão de boca idênticos antes/depois de mudar escala (SC-004); `Mine` ignora profundidade de explosão e Multi-Break detona todos os estágios no mesmo plano (FR-010); camadas de áudio ignoram ambos os ajustes; strings de UI em pt-BR; estilo minimalista/discreto; nenhuma tool MCP nova (contagem 18 preservada)

**Scale/Scope**: 2 novos campos escalares por projeto/camada + 1 por cue; tabela pura de 17 entradas (extensão estimada por tipo); ~6 arquivos de UI tocados; sem novas dependências nem assets

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` é um template não preenchido (placeholders intactos) — **nenhum princípio de constituição é materializável**. A verificação é feita contra os gates de convenção do repositório (AGENTS.md + skill `pyrolab-spec-workflow`):

| Gate | Status |
|---|---|
| Lógica testável em `src/show/` puro, coberta por Vitest | ✅ cascata de explosão (`BurstDepth.ts`), limites/sanitização de escala, tabela de extensão (`BurstExtent.ts`), encode/decode v9 e envelope de clipboard são puros; DOM confinado a `src/ui/`, `src/engine/`, `main.ts` |
| Zero erros de TypeScript + bundle íntegro (`npm run build`) | ✅ obrigatório após cada tarefa |
| Superfícies compartilhadas com MCP não quebram (`typecheck:mcp`, `build:mcp`) | ✅ `src/show/` alterado exige regeneração do bundle; contagem de tools MCP permanece 18 (extensões de schema, nenhuma tool nova) |
| `.fw` retrocompatível (v1–v8 leem sem mudança) | ✅ v9 apenas bits de flag inline condicionais + gate `hasV9Fields`; matriz legada do `fw-format.test.ts` permanece verde sem edições |
| Determinismo (Mulberry32 isolado, scrub < 100 ms, zero-GC) | ✅ variação por seed preservada só no modo automático (FR-004); assinatura de cues estendida com profundidade/escala efetivas; multiplicadores escalares não alocam |
| Idioma: UI/docs pt-BR, código/identificadores em inglês | ✅ textos de Configurações, popovers, pills e mensagens MCP em pt-BR |
| Estilo minimalista/discreto (céu preto é o foco) | ✅ ícone `↗↙` discreto seguindo a cor do marcador; círculo-guia translúcido; nenhum elemento de edição em Play Show (FR-012) |

**Pós-Phase 1 (re-check)**: os artefatos gerados (research.md R1–R12, data-model.md, contracts/, quickstart.md) respeitam todos os gates acima — nenhuma violação introduzida pelo design. Complexity Tracking permanece vazio.

## Project Structure

### Documentation (this feature)

```text
specs/015-burst-depth-explosion-scale/
├── plan.md              # Este arquivo
├── spec.md              # Especificação (clarifications Q1–Q5 integradas)
├── research.md          # Phase 0 — decisões R1–R12
├── data-model.md        # Phase 1 — entidades, validações, transições
├── quickstart.md        # Phase 1 — cenários de validação ponta a ponta
├── contracts/           # Phase 1 — contratos normativos
│   ├── fw-format-v9.md
│   ├── mcp-burst-parity.md
│   └── ui-burst-depth-scale.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/                                   # Camada pura (Vitest)
│   ├── BurstDepth.ts                       # NOVO — cascata Camada→Projeto→Plano de partida; resolvers
│   │                                       #   resolveProject/Layer/CueBurstDepth; EXPLOSION_SCALE limits
│   ├── BurstExtent.ts                      # NOVO — estimateBurstExtentM(type) + ratio do círculo-guia (0,9)
│   ├── ShowTypes.ts                        # burstDepthCm? em ShowSettings/ShowLayer; explosionScalePct? em ShowCue
│   ├── FireworkEngine types (via engine)   # CueLaunchOptions estendidos (burstDepthCm, explosionScalePct)
│   ├── FwFormat.ts                         # .fw v9 — bits 0x40/0x10/0x40 + gate hasV9Fields
│   ├── ShowStore.ts                        # mutators: updateSettings(burstDepthCm), setLayerBurstDepth,
│   │                                       #   updateCue(explosionScalePct); duplicate/paste preservam escala
│   ├── ShowClipboard.ts                    # envelope 'cues' carrega explosionScalePct (validação atômica)
│   ├── ShowDiagnostics.ts                  # inspectShow: burstDepth efetivo (projeto/camada) + escala por cue
│   └── ShowPlayback.ts                     # (verificar) gates de reprodução não mudam — sem novo kind de elemento
├── engine/
│   ├── FireworkEngine.ts                   # CueLaunchOptions + burstDepthCm/explosionScalePct; dois planos Z;
│   │                                       #   handleDetonate aplica fator só na detonação; buildCuesSignature estendida
│   └── systems/RocketSystem.ts             # RocketTrajectoryOptions.launchPlaneZ; rocket guarda burstVisualScale;
│                                           #   onDetonate estendido (arg opcional); Mine força plano de partida
├── ui/
│   ├── SettingsModal.ts                    # seção "Profundidade de explosão" (cm, Usar padrão, arraste no palco)
│   ├── TimelineView.ts                     # chip + popover de explosão por camada na barra da camada ativa
│   ├── LaunchDepthOverlay.ts               # generalizado: alvo de arraste com plano 'surface' | 'burst'
│   ├── SkyStageOverlay.ts                  # projeção no plano de explosão; alça .sky-scale-handle (↗↙);
│   │                                       #   círculo-guia .sky-scale-guide + pill de % ao vivo; drag kind 'scale'
│   └── TimelineView.ts (inspetor)          # leitura/restauro do fator de escala do fogo em foco
├── main.ts                                 # wiring: resolvers de explosão, sessão de undo dos dois arrastes,
│                                           #   sandbox com profundidade de explosão efetiva do projeto, drop no céu
└── mcp/
    ├── createMcpServer.ts                  # schemas: burstDepthCm (settings/camada/create), explosionScalePct
    │                                       #   (add/update_cues), action set_burst_depth, catálogo (limites)
    └── ShowSession.ts                      # validações de domínio + guards de camada de áudio

tests/unit/
├── burst-depth.test.ts                     # NOVO — cascata, limites de escala
├── burst-extent.test.ts                    # NOVO — tabela de extensão estimada (T015/T016)
├── fw-format.test.ts                       # v9 roundtrip + matriz legada inalterada
├── show-store.test.ts                      # mutators, herança cross-camada (FR-018), duplicação/cola preservam escala
├── show-clipboard.test.ts                  # envelope com explosionScalePct
├── mcp-server-tools.test.ts                # schemas, guards, effective values
└── deterministic-scrub.test.ts             # assinatura estendida; reconstrução idêntica com dois planos
```

**Structure Decision**: estrutura única existente (frontend web + MCP Node compartilhando `src/show/`). Nenhum novo pacote/diretório de topo: a feature estende os módulos já estabelecidos (`src/show/` para domínio puro, `src/engine/` para física/render, `src/ui/` para DOM, `src/mcp/` para paridade), exatamente como as features 010 (profundidade de partida) e 014 (camada de áudio).

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

Vazio — nenhum gate violado.