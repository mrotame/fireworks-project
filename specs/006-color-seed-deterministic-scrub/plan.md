# Implementation Plan: Cores Variadas com Seletor Livre, Pausa e Retrocesso Determinísticos e Menu Contextual de Seed na Timeline

**Branch**: `006-color-seed-deterministic-scrub` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/006-color-seed-deterministic-scrub/spec.md`

## Summary

Entregar quatro capacidades integradas no PyroLab mantendo a arquitetura 100% client-side, o pipeline HDR+AgX e a compatibilidade com `.fw` e MCP:
1. **Cores variadas e Color Picker livre**: preservar **Autêntica** como padrão tradicional por tipo, adicionar o modo **Aleatório** (bolinha branca com `?` vermelho, sorteando em roda cromática de 12 matizes para todos os 17 tipos de fogos com anti-repetição no modo Teste e sem diluição dourada indevida no LUT térmico) e adicionar **Color Picker** (`custom` + `customColorHex`) nos modos Teste e Planejamento (sidebar, inspetor e menu contextual).
2. **Simulação 100% determinística guiada por Seed (`1`–`999999`)**: cada *cue* recebe uma *seed* aleatória e executa com PRNG **Mulberry32** isolado por foguete e por estrela-mãe (`SparkPool.rngState`), passo fixo (`1/60s`), `lodScale = 1.0` e `elapsedTime` sincronizado ao tempo da timeline.
3. **Pausa real e sincronização permanente com o cursor (scrubbing `< 100ms`)**: no modo Planejamento (`builder`) e `play-show`, rotear a simulação determinística pelo `SparkPool` CPU flat SoA (`55.000` partículas, zero alocações e reset `< 0.05ms` sem upload de 38 MB do Transform Feedback GPU), congelando totalmente a cena e o `uTime` ao pausar e reconstruindo instantaneamente qualquer instante ao mover o cursor (pausado ou parado em edição) ou editar um bloco.
4. **Menu contextual (botão direito) + `.fw` v3**: criar `CueContextMenu` compacto completo (troca dos 17 tipos respeitando não-sobreposição e subida de *Mine*, barra deslizante de *seed* com atualização instantânea na tela + campo manual + sortear, paleta + *color picker*, duplicar e excluir) com gravação imediata sem mover o cursor (prévia isolada quando o cursor estiver fora do bloco) e persistência em `.fw` v3 retrocompatível com v1/v2 e MCP.

## Technical Context

**Language/Version**: TypeScript 5.8 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + GLSL ES 3.00 / 1.00  
**Primary Dependencies**: Three.js `0.175`, `postprocessing` `6.39` (HDR `HalfFloatType` + Bloom + AgX), Vite `6.2`, `@modelcontextprotocol/sdk` + `zod` (camada MCP Node/ESM isolada), Web Audio API procedural  
**Storage**: Formato binário proprietário `.fw` v3 (little-endian `PYFW` + CRC-32 IEEE 802.3 + `FWEN`, 100% retrocompatível com leitura v1 e v2) + `localStorage` para preferência de altura da timeline  
**Testing**: Vitest `5.1` (`npm test` em `tests/unit/*.test.ts`), `npm run build`, `npm run typecheck:mcp`, `npm run build:mcp`  
**Target Platform**: Navegadores modernos WebGL2 (Chrome/Firefox em Linux/macOS/Windows) 100% client-side + CLI Node.js 20+ opcional para MCP local  
**Project Type**: Aplicação web SPA 3D interativa client-side + servidor MCP local opcional compartilhando camada pura `src/show/`  
**Performance Goals**: Reconstrução de scrub/seed `< 100ms` para até 20 fogos simultâneos (`SC-004`), 60 fps estáveis em reprodução contínua, zero alocações heap nos hot loops de `PhysicsSystem`/`SparkPool`/`writeGpuBuffers`  
**Constraints**: App web 100% client-side offline; WebGL2 obrigatório; `renderer.toneMapping = THREE.NoToneMapping` (tone mapping exclusivo no `EffectComposer`); zero regressão em arquivos `.fw` v1/v2 e nos 17 tipos de fogos; textos de UI em `pt-BR`  
**Scale/Scope**: Até `2000` *cues* por show, duração `5s–3600s`, 17 tipos de fogos, 11 modos de cor (`authentic`, `random`, 7 químicos, `multicolor`, `custom`), `55.000` faíscas simultâneas no pool determinístico CPU

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

> Nota: `.specify/memory/constitution.md` encontra-se no modelo padrão ainda não ratificado; portanto, os gates abaixo incorporam integralmente os **invariantes arquiteturais obrigatórios** definidos em `AGENTS.md` para o repositório PyroLab.

| Gate | Status (Pre-Design) | Status (Post-Design) | Verificação |
| :--- | :---: | :---: | :--- |
| **G1. WebGL2 + Pipeline HDR/AgX intacto** (`NoToneMapping` no renderer, `renderOrder`, `depthWrite/depthTest: false`, `DoubleSide`) | PASS | PASS | Nenhuma alteração em `SceneRenderer` que quebre HDR/AgX ou ordem de camadas; apenas controle explícito de `uTime` congelado e uso do `SparkPool` CPU já suportado em modo determinístico. |
| **G2. Pools flat SoA zero-GC no hot loop** | PASS | PASS | `SparkPool` adiciona apenas 1 `Uint32Array(capacity)` (`rngState`) mantido sincronizado no `remove()` swap-remove O(1); zero objetos/closures alocados dentro de `updateSparks` ou `writeGpuBuffers`. |
| **G3. Camada pura `src/show/*` sem DOM nem Three.js** | PASS | PASS | Novo módulo `src/show/SeededRandom.ts`, extensões em `ShowTypes.ts`, `FireworkCatalog.ts`, `FireworkTiming.ts`, `ShowStore.ts` e `FwFormat.ts` permanecem 100% puros (compatíveis com Vitest e bundle Node.js do MCP). |
| **G4. App web 100% client-side e retrocompatível `.fw`** | PASS | PASS | `.fw` v3 mantém decodificadores v1 e v2 com atribuição determinística de *seed* (`deriveLegacyCueSeed`); zero dependência de rede/backend. |
| **G5. Consistência de idioma (`pt-BR` na UI / inglês no código) e UI minimalista** | PASS | PASS | Menu contextual compacto e *color picker* seguem a paleta dark neutra (`#111111+`) e textos em `pt-BR` sem cobrir o céu. |

## Project Structure

### Documentation (this feature)

```text
specs/006-color-seed-deterministic-scrub/
├── plan.md                                  # Este documento
├── research.md                              # Decisões técnicas Phase 0 (R1–R6)
├── data-model.md                            # Entidades, roda cromática, máquinas de estado
├── quickstart.md                            # Roteiro executável de validação end-to-end
├── contracts/
│   ├── fw-v3-binary-format.md               # Especificação byte-a-byte .fw v3 + v1/v2
│   └── deterministic-engine-and-ui.md       # Contratos SeededRandom, Engine, Store, UI e MCP
├── checklists/
│   └── requirements.md                      # Checklist de qualidade da spec (16/16)
└── tasks.md                                 # Gerado na próxima fase (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── types.ts                                 # ColorPaletteId (+ 'random' | 'custom')
├── style.css                                # Swatch Aleatório (? vermelho), Color Picker, CueContextMenu
├── main.ts                                  # Passo fixo determinístico, pausa congelada, scrub permanente, prévia isolada de seed, wiring Color Picker & CueContextMenu
├── show/
│   ├── SeededRandom.ts                      # [NOVO] Mulberry32, sanitizeSeed, deriveLegacyCueSeed, hex/RGB helpers, RandomColorDeck
│   ├── ShowTypes.ts                         # ShowCue (+ seed, customColorHex), COLOR_PALETTE_ORDER (+ random, custom), SHOW_LIMITS (+ MIN_SEED, MAX_SEED)
│   ├── FireworkCatalog.ts                   # COLOR_OPTIONS (+ Aleatório ? vermelho, + Cor livre), limites de seed no catálogo MCP
│   ├── FireworkTiming.ts                    # resolveCueColorHex / resolveCueSwatchCss com suporte a customColorHex e random
│   ├── ShowStore.ts                         # Auto-seed, customColorHex, troca de tipo com guarda de sobreposição/Mine, duplicar com nova seed
│   ├── ShowPlayback.ts                      # Suporte a sincronização exata de tempo com acumulador fixo e seek consistente
│   └── FwFormat.ts                          # Encoder/Decoder .fw v3 (+ seed uint32 + CUE_FLAG_CUSTOM_COLOR RGB) + compatibilidade v1/v2
├── engine/
│   ├── presets.ts                           # FULL_SPECTRUM_COLORS (12 matizes), RNG escopado (withSeededRng), resolveShellColors com random/custom/authentic
│   ├── FireworkEngine.ts                    # Modo determinístico CPU-pool (lod=1.0), seed por cue, stepSimulation/commitToRenderer, seekShowToTime, previewSingleCue
│   ├── pools/
│   │   ├── SparkPool.ts                     # + rngState: Uint32Array, PALETTE_ORDER atualizado (+ random, custom), spawn determinístico
│   │   └── SmokePool.ts                     # spawn determinístico via RNG ativo (sem Math.random direto)
│   ├── systems/
│   │   ├── RocketSystem.ts                  # Rocket (+ rngState, customColorHex, seed, silent), update sem Math.random global
│   │   └── PhysicsSystem.ts                 # Trail shedding e gatilhos secundários usando rngState por partícula
│   └── bursts/
│       ├── index.ts                         # BurstParams (+ customColorHex, rng)
│       ├── classic.ts                       # Willow/Brocade/Kamuro respeitando random/custom sem anular cor no LUT térmico
│       ├── structural.ts                    # Palm/Pistil/Strobe com espectro completo em random e fidelidade em custom
│       ├── leaves.ts                        # Falling Leaves com espectro completo em random e fidelidade em custom
│       ├── patterns.ts                      # Ring/Heart/Saturn determinísticos (tiltSign via rng) e cores fiéis em random/custom
│       ├── secondary.ts                     # Crossette/Crackling/MultiBreak/TimeRain determinísticos + cores fiéis em random/custom
│       └── ground.ts                        # Mine determinístico (theta via rng) e cores fiéis
├── ui/
│   ├── Sidebar.ts                           # Swatch Aleatório (? vermelho) + Color Picker em Teste e Planejamento + propagação de customColorHex no drag
│   ├── TimelineView.ts                      # Evento contextmenu nos blocos, Color Picker + badges de cor no inspetor e nos blocos
│   ├── SkyStageOverlay.ts                   # Marcadores refletindo customColorHex e random
│   └── CueContextMenu.ts                    # [NOVO] Dropdown compacto (17 tipos, slider + input + sortear seed ao vivo, paleta + picker, duplicar, excluir)
└── mcp/
    ├── ShowSession.ts                       # Aceita seed e customColorHex opcionais em add_cues / update_cues
    └── createMcpServer.ts                   # Schemas Zod atualizados com seed, customColorHex, random e custom

tests/unit/
├── seeded-random-and-colors.test.ts         # [NOVO] PRNG, espectro 12 cores nos 17 tipos, anti-repetição, normalizeCustomFireworkRgb
├── deterministic-scrub.test.ts              # [NOVO] Reprodutibilidade bit-a-bit por seed, independência entre cues, pausa/retrocesso, latência <100ms
├── fw-format.test.ts                        # [ESTENDIDO] Round-trip .fw v3 (seed + customColorHex + random) e leitura legada v1/v2
├── show-store.test.ts                       # [ESTENDIDO] Auto-seed, updateCue(type) com não-sobreposição/Mine, customColorHex, duplicateCue com nova seed
├── bursts-realism.test.ts                   # [ESTENDIDO] Garantia de cor em Willow/Kamuro/Brocade/Palm/TimeRain em random/custom preservando authentic
└── mcp-server-tools.test.ts                 # [ESTENDIDO] Compatibilidade de catálogo (11 cores) e seed/customColorHex via MCP
```

**Structure Decision**: Manter a estrutura single-project já consolidada do PyroLab (`src/show/` puro compartilhado entre frontend e `src/mcp/`, `src/engine/` 3D/física, `src/ui/` componentes DOM sem framework e `tests/unit/` em Vitest), adicionando apenas dois módulos focados (`src/show/SeededRandom.ts` e `src/ui/CueContextMenu.ts`) para manter baixa complexidade e separação limpa de responsabilidades.

## Complexity Tracking

| Decisão / Tradeoff | Por que é necessária | Alternativa mais simples rejeitada porque |
| :--- | :--- | :--- |
| Bypass de `GpuSparkSystem` (Transform Feedback 200k) no modo determinístico (`builder` / `play-show`), usando `SparkPool(55000)` CPU | Resetar o buffer GPU-TF custa ~38 MB de upload e rodar 180 passes TF de 200k vértices trava o scrubbing em >200–500ms | Manter GPU-TF no scrubbing inviabilizaria arrastar o cursor e a barra deslizante de *seed* em `< 100ms` (`SC-004`) |
| `rngState: Uint32Array` por partícula no `SparkPool` e por foguete no `RocketSystem` | Garante determinismo independente por *cue* (editar ou ocultar um fogo nunca altera as faíscas ou quebras secundárias de outro fogo) | Um único PRNG global faria a aparência do fogo B mudar sempre que o fogo A fosse editado, ocultado ou saísse da janela ativa de scrub |
| Incremento de `.fw` para versão `3` (mantendo leitores `v1` e `v2`) | Persiste `seed` (`uint32`) e RGB personalizado (`3 bytes`) com validação estrita de integridade CRC-32 | Sobrecarga implícita na versão `2` dificultaria validação estrita de flags/payloads e fugiria do padrão de versionamento já estabelecido (v1 → v2) |
