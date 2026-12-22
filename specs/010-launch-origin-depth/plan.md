# Implementation Plan: Ponto de Disparo Fixo e Profundidade em Cenários 3D

**Branch**: `010-launch-origin-depth` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)  
**Input**: Feature specification from `/specs/010-launch-origin-depth/spec.md`

## Summary

Substituir o disparo acoplado à borda inferior da janela ("aos pés do espectador") por uma **linha de disparo real ancorada à superfície 3D** dos cenários (areia/mar em **Praia à Noite**, mantendo o padrão clássico intacto em **Fundo Preto**), governada por uma cascata hierárquica em 3 níveis (**Camada → Projeto → Padrão automático do cenário**) em **centímetros na escala 1:10** (`250`–`5000 cm`, onde `1 cm = 10 cm` no mundo 3D: `660 cm` clássico em `black`, `1500 cm` padrão sobre o mar em `night-beach`).

A solução introduz:
1. Um módulo puro compartilhado `src/show/LaunchDepth.ts` (zero DOM / zero Three.js) com resolução em cascata, conversão `cm ↔ worldZ`, elevação de superfície por cenário e compensação visual suave cinematográfica (`pow(dist / 66, 0.72)`).
2. Alinhamento completo do motor físico (`SceneRenderer`, `FireworkEngine`, `RocketSystem`, `SparkPool`, `PhysicsSystem`, `LightManager`, `FireworkAudio`) sem alocações no loop, preservando a cinemática dos 17 fogos em qualquer profundidade e mantendo a largura horizontal (`4%`–`96%`) alinhada ao frustum da câmera padrão.
3. Um menu dropdown clássico **`Arquivo ▾`** na barra superior (`Novo`, `Abrir existente`, `Salvar`, `Salvar como`, `Configurações`), modal de **Configurações do Projeto**, controle equivalente por **Camada** na timeline e um modo visual interativo de **barra tracejada (`- - - - - - - -`)** arrastável com o mouse sobre a superfície 3D — recolhendo temporariamente toda a HUD tanto no modo de arraste da barra tracejada quanto no **Modo Câmera 3D**.
4. Persistência binária **`.fw` v6** 100% retrocompatível com v1–v5 e paridade completa nas ferramentas MCP (`get_pyrolab_catalog`, `create_show`, `update_show_settings`, `manage_layer`, `compose_choreography`, `inspect_show`, ponte ao vivo).

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + ES2022  
**Primary Dependencies**: Vite 6, Three.js (WebGL2), `postprocessing` v6 (HDR HalfFloat + Mipmap Bloom + AgX), Web Audio API, `@modelcontextprotocol/sdk`, `zod`  
**Storage**: Formato binário proprietário `.fw` v6 (little-endian `PYFW` + CRC-32 + `FWEN`), com leitura retrocompatível v1–v5  
**Testing**: Vitest (testes unitários de domínio puro, `.fw` v1–v6 e integração MCP) + validação manual/visual via Vite dev server  
**Target Platform**: Navegadores modernos desktop Linux/Windows/macOS (WebGL2, 100% offline/client-side) + Node.js LTS local para servidor MCP opcional  
**Project Type**: Aplicação web 3D interativa single-page + servidor MCP local Node.js compartilhando camada pura `src/show/*`  
**Performance Goals**: Manter 60 FPS estáveis no Planejador, Modo Teste, Modo Câmera 3D, arraste ao vivo da barra tracejada e Play Show; scrub determinístico `< 100 ms`; zero alocações no heap dentro dos loops de partículas  
**Constraints**: Zero assets externos (100% procedural/offline); manter `renderer.toneMapping = THREE.NoToneMapping`; preservar 100% dos shows antigos em `.fw` v1–v5 e aparência idêntica em Fundo Preto; não contaminar bundle web com `src/mcp` nem bundle MCP com DOM/Three.js  
**Scale/Scope**: 17 tipos de fogos, múltiplos planos de profundidade simultâneos (até `MAX_LAYERS_BINARY` camadas e `2000` cues), faixa de profundidade `250`–`5000 cm` (25 m–500 m em escala 1:10)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

O arquivo `.specify/memory/constitution.md` encontra-se no template inicial sem princípios customizados; portanto aplicam-se os invariantes arquiteturais obrigatórios de `AGENTS.md`:

| Gate / Invariante | Pré-Design | Pós-Design (Phase 1) | Evidência no Design |
| :--- | :---: | :---: | :--- |
| **Isolamento da camada pura `src/show/*`** (zero DOM, zero Three.js) | PASS | PASS | `src/show/LaunchDepth.ts`, `ShowTypes.ts`, `ScenarioCatalog.ts`, `ShowStore.ts`, `FwFormat.ts`, `FireworkCatalog.ts` e `ShowDiagnostics.ts` permanecem 100% puros e testáveis em Vitest/Node |
| **Zero assets externos / 100% offline** | PASS | PASS | Barra tracejada `- - - - - - - -`, dropdown `Arquivo ▾`, modal de Configurações e popover de camada são 100% SVG/CSS/DOM nativos |
| **Zero-GC nos pools SoA & pipeline HDR+AgX WebGL2** | PASS | PASS | Escala compensada suave usa `Float32Array` pré-alocado em `SparkPool.spatialScale` + campos escalares de escopo; `renderer.toneMapping` permanece `NoToneMapping` |
| **Retrocompatibilidade `.fw` e paridade em Fundo Preto** | PASS | PASS | `.fw` v6 preserva leitura integral de v1–v5 via bitflags opcionais (`0x20` settings, `0x04` layer); Fundo Preto automático (`660 cm`) usa `spatialScale = 1.0` e `usesClassicScreenBase = true` |
| **Integridade dos dois builds (Web + MCP)** | PASS | PASS | `npm test`, `npm run build`, `npm run typecheck:mcp` e `npm run build:mcp` validados sem vazamento entre camadas |

Nenhuma violação de constituição ou invariante arquitetural identificada.

## Project Structure

### Documentation (this feature)

```text
specs/010-launch-origin-depth/
├── spec.md                              # Especificação funcional clarificada (FR-001..FR-017)
├── plan.md                              # Este plano técnico (/speckit-plan)
├── research.md                          # Pesquisa Phase 0 (escala 1:10, cinemática, HUD, .fw v6)
├── data-model.md                        # Entidades, cascata de resolução e layout binário .fw v6
├── quickstart.md                        # Guia executável de validação ponta a ponta
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da especificação (16/16)
├── contracts/
│   ├── launch-depth-domain.md           # Contrato puro src/show/LaunchDepth.ts + ShowStore + FwFormat
│   ├── ui-and-renderer.md               # Contrato de UI, barra tracejada, HUD collapse e Engine 3D
│   └── mcp-tools.md                     # Contrato de paridade MCP (catálogo, settings, layers, inspect)
└── tasks.md                             # Gerado posteriormente por /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── main.ts                              # Orquestração: menu Arquivo (Salvar / Salvar como / Config), LaunchDepthOverlay, exclusividade com CameraController3D, passagem de profundidade por camada à engine e SkyStageOverlay
├── types.ts                             # Extensão opcional de FireworkAudioEvents.onLaunch(..., dist3D?) e re-exportações de LaunchDepth
├── style.css                            # Dropdown Arquivo ▾, SettingsModal, chip/popover de profundidade por camada, barra tracejada, recolhimento total de HUD em #app.depth-drag-active e #app.camera-mode-active
├── show/
│   ├── LaunchDepth.ts                   # [NOVO] Constantes 1:10 (250..5000 cm), cascata Camada→Projeto→Cenário, cm↔worldZ, surfaceY, computeDepthVisualScale
│   ├── ScenarioCatalog.ts               # Adiciona defaultLaunchDepthCm e hasTerrainSurface a ScenarioDefinition
│   ├── ShowTypes.ts                     # Adiciona launchDepthCm opcional em ShowSettings e ShowLayer + re-exports de LaunchDepth
│   ├── ShowStore.ts                     # updateSettings({ launchDepthCm }), setLayerLaunchDepth(), helpers de resolução efetiva e cloneShowProject
│   ├── FwFormat.ts                      # Evolução .fw v6 (FLAG_CUSTOM_LAUNCH_DEPTH 0x20 e LAYER_FLAG_CUSTOM_LAUNCH_DEPTH 0x04) + retrocompatibilidade v1–v5
│   ├── FireworkCatalog.ts               # Expõe limits.launchDepthCm, landmarks e defaultLaunchDepthCm no catálogo MCP
│   └── ShowDiagnostics.ts               # Expõe launchDepth resolvido no projeto e em cada camada em inspectShow()
├── engine/
│   ├── SceneRenderer.ts                 # stageNormalizedXOnSurface(), projectSurfacePointToScreen(), screenToLaunchDepthCm(), planeZ dinâmico em screenToStageNormalized/screenToSandboxTarget
│   ├── FireworkEngine.ts                # CueLaunchOptions com launchDepthCm/usesClassicScreenBase, escala visual compensada suave em bursts/smoke/flash/lights/stateless/gpu, assinatura determinística por profundidade
│   ├── pools/
│   │   └── SparkPool.ts                 # Float32Array spatialScale pré-alocado + escopo spawnSpatialScale/spawnOriginX/Y/Z zero-GC
│   └── systems/
│       ├── RocketSystem.ts              # Subida ancorada à superfície real, escala visual de subida e clarão sutil de morteiro na superfície + dist3D real para áudio
│       ├── PhysicsSystem.ts             # Propagação de spatialScale em rastros e estágios secundários (Crossette, Crackling, TimeRain, MultiBreak)
│       └── LightManager.ts              # Emissão de luz de foguete relativa à altura real de lançamento (surfaceY em vez de -2.0 fixo)
├── audio/
│   └── FireworkAudio.ts                 # onLaunch() respeitando dist3D real (atraso suave, absorção de agudos e atenuação)
├── ui/
│   ├── TopBar.ts                        # Menu dropdown clássico "Arquivo ▾" (Novo, Abrir existente, Salvar, Salvar como, Configurações)
│   ├── SettingsModal.ts                 # [NOVO] Modal de Configurações do Projeto (profundidade em cm 1:10, botão barra tracejada, Usar padrão)
│   ├── LaunchDepthOverlay.ts            # [NOVO] Modo visual tela cheia da barra tracejada (- - - - - - - -) arrastável com mouse/roda/setas + barra flutuante compacta
│   ├── TimelineView.ts                  # Chip de profundidade no cabeçalho de cada camada + popover (cm, barra tracejada, Herdar do projeto)
│   ├── SkyStageOverlay.ts               # Projeção de marcadores/alças na profundidade efetiva da camada + linha-guia tracejada discreta no Planejador (0 guias no Play Show)
│   └── CameraController3D.ts            # Ajustes de integração para recolhimento total de HUD e exclusividade com LaunchDepthOverlay
└── mcp/
    ├── ShowSession.ts                   # Suporte a launchDepthCm em createShow, updateSettings, manageLayer (create + set_launch_depth) e composeChoreography (layerLaunchDepthCm)
    └── createMcpServer.ts               # Schemas Zod e documentação das tools (get_pyrolab_catalog, create_show, update_show_settings, manage_layer, compose_choreography, inspect_show, save_fw_show v6)

tests/
└── unit/
    ├── launch-depth.test.ts             # [NOVO] Testes unitários da escala 1:10, cascata, surfaceY e computeDepthVisualScale
    ├── show-store.test.ts               # Casos de profundidade no projeto, override por camada, herança e movimento de cues entre camadas
    ├── fw-format.test.ts                # Round-trip .fw v6 (projeto + camadas), limites inválidos e retrocompatibilidade v1–v5
    ├── firework-catalog.test.ts         # Exposição de limits.launchDepthCm, defaults por cenário e landmarks no catálogo
    ├── show-diagnostics.test.ts         # Exposição de launchDepth resolvido no projeto e em cada camada em inspectShow()
    ├── audio-acoustics.test.ts          # Coerência de distância em onLaunch() / onBurst()
    ├── deterministic-scrub.test.ts      # Reconstrução determinística ao mudar profundidade do projeto ou de camada
    ├── mcp-server-tools.test.ts         # Paridade MCP: catálogo, create_show, update_show_settings, manage_layer set_launch_depth, compose_choreography, inspect_show, save/open v6
    └── live-bridge.test.ts              # Sincronização bidirecional .fw v6 na ponte ao vivo
```

**Structure Decision**: Mantém exatamente a arquitetura modular existente do PyroLab (`src/show` puro compartilhado, `src/engine` WebGL2/SoA, `src/audio` procedural, `src/ui` minimalista em português, `src/mcp` servidor local Node.js), adicionando apenas 3 arquivos focados (`src/show/LaunchDepth.ts`, `src/ui/SettingsModal.ts`, `src/ui/LaunchDepthOverlay.ts`) e estendendo os módulos existentes sem introduzir dependências externas.

## Architectural Design & Key Flows

### 1. Resolução de Profundidade e Superfície (`src/show/LaunchDepth.ts`)
- **Conversão 1:10**: `worldZ = 66 - depthCm * 0.1` (`250..5000 cm` → `worldZ ∈ [-434, +41]`).
- **Cascata**: `layer.launchDepthCm` → `project.settings.launchDepthCm` → `getScenarioDefinition(scenario).defaultLaunchDepthCm` (`660` para `black`, `1500` para `night-beach`).
- **Superfície**: `getScenarioSurfaceY('night-beach', x, z)` usa `getNightBeachSurfaceY(x, z)` (exata no mar `-2.0` e na inclinação orgânica da areia/dunas); em `'black'` retorna `WATER_Y`.
- **Compensação visual suave**: `computeDepthVisualScale(depthCm) = clamp(pow((depthCm * 0.1) / 66, 0.72), 0.50, 4.35)` — identidade exata `1.0` em `660 cm`, mantendo explosões grandiosas até `5000 cm`.

### 2. Física, Projeção 3D e Renderização (`SceneRenderer`, `FireworkEngine`, `SparkPool`, `RocketSystem`, `PhysicsSystem`)
- **Alinhamento horizontal à tela**: `SceneRenderer.stageNormalizedXOnSurface(nx, planeZ)` projeta a coluna `ndcX = nx * 2 - 1` da `stageRefCamera` sobre `z = planeZ` na altura real da superfície (com 2 passos de refinamento para acompanhar a inclinação lateral da areia), garantindo que `4%`–`96%` ocupem toda a largura visível da cena padrão em qualquer profundidade.
- **Subida e detonação**:
  - `usesClassicScreenBase === true` (`black` no padrão automático `660 cm`): preserva 100% o caminho legado (`getStageBottomWorldY(targetZ)` e `spatialScale = 1.0`).
  - Caso contrário (`night-beach` ou profundidade personalizada): `startPos` nasce exatamente na superfície real `(startX, surfaceY, startZ)` (com pequeno clarão de morteiro na água/areia) e `minBurstY = surfaceY + max(10, 10 * visualScale)` impede detonações sob a água/solo. `Mine` irrompe em `surfaceY + 0.55`.
- **Escala zero-GC nos 17 fogos**: `SparkPool` armazena `spatialScale: Float32Array` por partícula; durante `handleDetonate`, `sparks.beginBurstScale(cx, cy, cz, visualScale)` transforma automaticamente offset inicial `(p - c) * s`, velocidade `v * s`, `quadDrag / s`, `gravScale * s`, `turbulence * s` e tamanho `pow(s, 0.85)`, enquanto `PhysicsSystem` propaga `sp.spatialScale[i]` para rastros e estágios secundários (`Crossette`, `Crackling`, `TimeRain`, `MultiBreak`). `FlashPool`, `SmokePool`, `LightManager` (falloff `÷ pow(s, 1.55)`), `stateless` e `gpuSparks` aplicam a mesma escala.
- **Determinismo no scrub**: `FireworkEngine.seekShowToTime` e `previewSingleCue` recebem um resolvedor `(cue) => ResolvedLayerLaunchDepth` e incluem `scenario + effectiveCm + usesClassicScreenBase` em `buildCuesSignature` para garantir reconstrução determinística imediata ao alterar profundidade de projeto ou camada.

### 3. Fluxos de UI e Recolhimento Total da HUD (`TopBar`, `SettingsModal`, `TimelineView`, `LaunchDepthOverlay`, `SkyStageOverlay`, `CameraController3D`)
- **Menu clássico `Arquivo ▾`**: concentra `Novo`, `Abrir existente…`, `Salvar`, `Salvar como…` e `Configurações…`. Mantém `currentFileHandle: FileSystemFileHandle | null` em `main.ts` quando o navegador suporta `showSaveFilePicker`, com fallback via modal de nome de arquivo + download `.fw` para `Salvar como…`.
- **Configurações do Projeto + Popover da Camada**: ambos oferecem entrada numérica em `cm` (`250`–`5000`), botão de retorno ao padrão / herança e botão **"Posicionar no palco (barra tracejada)"**.
- **Modo visual da barra tracejada (`LaunchDepthOverlay`)**: ativa `#app.depth-drag-active` ocultando toda a HUD (timeline, barra lateral, barra superior e marcadores de fogo), projeta a barra tracejada `- - - - - - - -` em 24 segmentos sobre a superfície real 3D, mapeia o arraste do mouse em tempo real para `depthCm` (com suporte a roda do mouse e setas ↑/↓), exibe barra flutuante compacta (`cm`, `Usar padrão`/`Herdar`, `Cancelar`/`Esc`, `Concluir`/`Enter`) e restaura a HUD exatamente como estava ao sair.
- **Modo Câmera 3D (`CameraController3D`)**: `#app.camera-mode-active` passa a ocultar toda a HUD no Planejador e no Modo Teste mantendo apenas `#camera-hud-pill`, e é mutuamente exclusivo com `LaunchDepthOverlay`.
- **Guia discreta no Planejador (`SkyStageOverlay`)**: quando um fogo está selecionado no modo normal do Planejador, desenha a linha tracejada sutil apoiada na superfície real da profundidade efetiva da camada daquele fogo junto à curva de subida e alça `Base X%`. No **Play Show**, 0 guias ou barras aparecem.

### 4. Persistência `.fw` v6 & Paridade MCP
- `FwFormat.ts` grava versão `6` com `FLAG_CUSTOM_LAUNCH_DEPTH (0x20)` e `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH (0x04)`, mantendo leitura integral de v1–v5.
- `FireworkCatalog.ts`, `ShowDiagnostics.ts`, `ShowSession.ts` e `createMcpServer.ts` expõem `launchDepthCm` (escala 1:10) e resolução em cascata em todas as ferramentas relevantes (`get_pyrolab_catalog`, `create_show`, `update_show_settings`, `manage_layer`, `compose_choreography` via `layerLaunchDepthCm` aplicado em `ShowSession.ts`, `inspect_show`, `open_fw_show`/`save_fw_show`) e na ponte ao vivo.

## Complexity Tracking

> Nenhuma violação de constituição/invariante arquitetural; tabela mantida vazia conforme diretriz do template.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| *(Nenhuma)* | — | — |
