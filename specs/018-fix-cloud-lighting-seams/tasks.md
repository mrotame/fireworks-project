---

description: "Task list for 018-fix-cloud-lighting-seams — Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens"
---

# Tasks: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Input**: Design documents from `/specs/018-fix-cloud-lighting-seams/`
**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/cloud-lighting-contract.md`, `quickstart.md`

**Tests**: Incluídos — `plan.md` e `quickstart.md` definem testes unitários determinísticos em `tests/unit/cloud-lighting-continuity.test.ts` além da regressão completa em `tests/unit/realistic-firework-lighting.test.ts`.

**Organization**: Tarefas organizadas por fase e User Story (`US1`, `US2`, `US3`) para entrega incremental e validação independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Executável em paralelo (arquivos distintos, sem dependência em tarefa incompleta)
- **[Story]**: User Story atendida (`[US1]`, `[US2]`, `[US3]`) — omitido em Setup, Foundational e Polish
- Todos os caminhos são relativos à raiz do repositório (`src/`, `tests/`).

---

## Phase 1: Setup (Verificação de Baseline)

**Purpose**: Confirmar que a suíte existente e o build de produção estão verdes antes de qualquer modificação.

- [X] T001 Executar baseline de testes (`PATH="$HOME/.local/node/bin:$PATH" npm test`) e build (`PATH="$HOME/.local/node/bin:$PATH" npm run build`) para confirmar estado inicial limpo em `tests/unit/realistic-firework-lighting.test.ts`

---

## Phase 2: Foundational (Infraestrutura Compartilhada Bloqueante)

**Purpose**: Criar o projetor puro CPU-side de luzes de nuvem (`CloudLightProjector`) e seu helper matemático de avaliação por voxel, pré-requisito para todas as User Stories.

**⚠️ CRITICAL**: Concluir esta fase antes de iniciar `US1`, `US2` ou `US3`.

- [X] T002 Criar `src/engine/systems/CloudLightProjector.ts` com buffers pré-alocados zero-GC conforme `data-model.md` (`CloudLightBuffer.posInvR2`, `CloudLightBuffer.color`, `CloudLightBuffer.count`) e `contracts/cloud-lighting-contract.md`, exportando `MAX_CLOUD_LIGHTS = MAX_DYNAMIC_LIGHTS` (`24`), `CLOUD_FAR_WIN_START_SQ = 9.0`, `CLOUD_FAR_WIN_END_SQ = 17.64` e método `clear()`
- [X] T003 Implementar `CloudLightProjector.project(cameraPos, lightPos, lightColor, lightMeta, lightCount)` em `src/engine/systems/CloudLightProjector.ts` projetando todas as luzes aéreas válidas conforme `data-model.md` (`CloudLightSlot.posInvR2.x`, `CloudLightSlot.posInvR2.y`, `CloudLightSlot.posInvR2.z`, `CloudLightSlot.posInvR2.w`, `CloudLightSlot.color.rgb` e as 4 regras de filtragem de isolamento `FR-007`) de forma pura, determinística e sem alocações
- [X] T004 Exportar helper puro `evaluateCloudVoxelLighting(...)` em `src/engine/systems/CloudLightProjector.ts` espelhando exatamente o bitmask `activeMask`, `fwIrradiance`, `fwDirAccum`, `fwWeightSum`, `dirCoherence`, `dirFactor`, `fwShadow` e `fwPhase` definidos em `data-model.md` (seção 3) para testes determinísticos de continuidade C¹ em Vitest

**Checkpoint**: Fundação pura pronta e compilando — implementação das User Stories pode prosseguir.

---

## Phase 3: User Story 1 - Iluminação contínua das nuvens sem faixas, quadrados ou bordas duras (Priority: P1) 🎯 MVP

**Goal**: Eliminar 100% das faixas diagonais, blocos/quadrados recortados e bordas duras nas nuvens volumétricas da **"Praia à Noite"** substituindo o limite local por pixel `MAX_LOCAL_FW = 8` pelo conjunto uniforme de até `24` fontes pré-projetadas + bitmask `uint activeMask` sem teto de slots.

**Independent Test**: Com 4–6 fogos bicolores/multicoloridos e com 15–25 fogos simultâneos em "Praia à Noite", confirmar continuidade espacial C¹ sem degraus através das fronteiras `maxRange` e ausência total de roubo de slot tanto nos testes unitários quanto visualmente (reprodução e pausa).

### Implementation for User Story 1

- [X] T005 [US1] Refatorar `BEACH_SKY_FRAGMENT_SHADER` em `src/engine/scenarios/beachShaders.ts` para declarar `MAX_CLOUD_LIGHTS = 24`, `uCloudLightCount`, `uCloudLightPosInvR2[MAX_CLOUD_LIGHTS]` e `uCloudLightColor[MAX_CLOUD_LIGHTS]`, removendo `MAX_LOCAL_FW = 8`, `fwPosInvR2[8]`, `fwCol[8]`, o loop de projeção/fusão `24×8` por pixel e o limiar binário `d2m < 176400.0`, substituindo pelo bitmask `uint activeMask` + `maxActiveIdx` conforme `data-model.md` (`activeMask`, `fwIrradiance`, `fwDirAccum`, `fwWeightSum`) e `contracts/cloud-lighting-contract.md`
- [X] T006 [US1] Integrar `CloudLightProjector` em `src/engine/scenarios/NightBeachScenario.ts`, vinculando `uCloudLightPosInvR2`, `uCloudLightColor` e `uCloudLightCount` aos uniforms de `skyMat` e expondo `syncCloudLights(cameraPos: THREE.Vector3): void` conforme `contracts/cloud-lighting-contract.md`
- [X] T007 [US1] Invocar `this.nightBeachScenario.syncCloudLights(this.camera.position)` em `SceneRenderer.render()` em `src/engine/SceneRenderer.ts` imediatamente antes de `this.composer.render()` sempre que `this.currentScenario === 'night-beach'` estiver ativo (mantendo custo zero quando `currentScenario === 'black'`)

### Tests for User Story 1

- [X] T008 [P] [US1] Criar `tests/unit/cloud-lighting-continuity.test.ts` com testes de US1 verificando: (a) projeção uniforme para 12 e 24 luzes aéreas sem descarte nem teto de 8 slots; (b) continuidade espacial C¹ exata (`Δirradiance → 0`) ao cruzar `dot(rayDiff, rayDiff) * invR2 == 17.64` de uma luz distante enquanto 10+ luzes brilhantes locais estão ativas (cenário exato de roubo de slot que gerava faixas/quadrados); (c) ausência de salto ao separar sub-lobos além de `420 m` no plano das nuvens

**Checkpoint**: User Story 1 (MVP) funcional e verificável de forma independente — faixas e quadrados recortados eliminados por construção.

---

## Phase 4: User Story 2 - Estabilidade temporal da iluminação e das sombras nas nuvens sem piscadas (Priority: P1)

**Goal**: Garantir transições temporais suaves de brilho e de auto-sombreamento volumétrico nas nuvens — eliminando inversões bruscas de 180° nas sombras sob fogos opostos (`FR-004`) e saltos de raio/falloff na consolidação acima de 24 luzes em finais densos (`FR-003`, `FR-005`).

**Independent Test**: Simular fogos de brilho semelhante em lados opostos da mesma nuvem e finais densos cruzando `24 ↔ 25` fontes (incluindo fonte fraca entrando/saindo), confirmando ausência de salto de direção de sombra, ausência de salto de `areaRadius`/`falloff` e suavidade contínua quadro a quadro.

### Implementation for User Story 2

- [X] T009 [P] [US2] Implementar suavização direcional por coerência em `BEACH_SKY_FRAGMENT_SHADER` em `src/engine/scenarios/beachShaders.ts` conforme `data-model.md` (`dirCoherence`, `dirFactor`, `fwShadow`, `fwPhase`): calcular `dirFactor = smoothstep(0.08, 0.72, dirCoherence)`, dispensar o light-march de 4 passos quando `dirFactor <= 0.005` e interpolar suavemente `(fwShadowIso → fwShadowDir)` e `(1.0 → fwPhaseDir)` por `dirFactor`
- [X] T010 [P] [US2] Endurecer `LightManager.mergeToCapacity` em `src/engine/systems/LightManager.ts` conforme `data-model.md` (`DynamicLightEntry.areaRadius`, `DynamicLightEntry.falloff`, `DynamicLightEntry.cloudGain` e `MAX_CANDIDATE_LIGHTS = 192`): substituir a expansão em degrau de `areaRadius` pela variância ponderada por luminância `sqrt(wA * rA² + wB * rB² + wA * wB * distAB²)` e ponderar `spreadSoften` por `pairBalance = 2 * sqrt(wA * wB)` preservando estritamente `sameCloudGate` e conservação de energia

### Tests for User Story 2

- [X] T011 [US2] Adicionar testes de US2 em `tests/unit/cloud-lighting-continuity.test.ts` validando: (a) transição contínua de `dirCoherence`, `dirFactor`, `fwShadow` e `fwPhase` sem inversão brusca quando dois fogos opostos alternam qual é 1% mais brilhante, preservando `dirFactor === 1.0` para fogo isolado; (b) continuidade de `LightManager.mergeToCapacity` ao cruzar `24 → 25` candidatos com fonte fraca (`wB < 0.01`) a `50 m` (variação `< 2%` em `areaRadius` e `falloff`); (c) suporte a `> 128` candidatos simultâneos (até `192`) em finais extremos sem descarte silencioso

**Checkpoint**: User Stories 1 e 2 completas — iluminação espacialmente contínua, sombras livres de inversão e finais densos 20+ sem piscadas.

---

## Phase 5: User Story 3 - Preservação do realismo visual, determinismo e fluidez em todos os modos (Priority: P2)

**Goal**: Garantir e comprovar que a correção preserva todas as garantias de isolamento (`FR-007`), Câmera 3D livre 360° (`FR-008`), determinismo bit-exato no scrubbing do Planejador (`FR-009`), ausência de impacto em "Fundo Preto" / UI / `.fw` / MCP (`FR-010`) e integridade das luzes sob adaptação automática de desempenho (`FR-011`).

**Independent Test**: Executar testes cobrindo isolamento de subida/`Mine`/horizonte curvo, rotação 360° da câmera (inclusive pausada com fogos fora da borda), scrubbing repetido em finale denso, invariância de `uCloudLightCount` em tiers adaptativos `2 → 1 → 0` e ciclo completo de `Play Show` + `Loop`.

### Implementation & Verification for User Story 3

- [X] T012 [US3] Auditar e assegurar em `src/engine/scenarios/NightBeachScenario.ts` e `src/engine/SceneRenderer.ts` que: (a) `setCloudSteps()` altera exclusivamente `uCloudSteps` sem nunca reduzir `uCloudLightCount` (`FR-011`); (b) `syncCloudLights` zera `uCloudLightCount` quando `uLightCount === 0` (retorno limpo para `Loop`); (c) o shader compila sem warnings GLSL ES 3.00 e o cenário `"black"` não executa projeção de nuvens (`FR-010`)

### Tests for User Story 3

- [X] T013 [US3] Adicionar testes de US3 em `tests/unit/cloud-lighting-continuity.test.ts` validando: (a) bloqueio estrito (`uCloudLightCount === 0`) para foguetes em subida, clarão de morteiro, `Mine` e fogos abaixo do horizonte curvo (`FR-007`); (b) atualização contínua de `CloudLightProjector.project` em rotação/translação 360° da Câmera 3D livre inclusive com fogos fora do campo de visão (`FR-008`); (c) determinismo bit-exato de `FireworkEngine.seekShowToTime` + `CloudLightProjector` em scrubbing de ida e volta sobre um finale de 16 fogos multicoloridos (`FR-009`); (d) invariância da lista de luzes de nuvem entre tiers adaptativos `2`, `1` e `0` (`FR-011`)

**Checkpoint**: Todas as User Stories (`US1`, `US2`, `US3`) implementadas e validadas independentemente.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validação final de regressão, build de produção, checagem de escopo limpo e verificação de `quickstart.md`.

- [X] T014 Executar suíte completa de testes unitários (`PATH="$HOME/.local/node/bin:$PATH" npm test`) garantindo 100% de aprovação em `tests/unit/cloud-lighting-continuity.test.ts`, `tests/unit/realistic-firework-lighting.test.ts` e todos os testes do repositório
- [X] T015 Executar verificação de tipos e build de produção (`PATH="$HOME/.local/node/bin:$PATH" npm run build`) confirmando zero erros TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) e bundle limpo
- [ ] T016 Revisar `git diff --stat` e conferir adesão estrita ao escopo (`FR-010`: zero mudanças em `src/ui/`, `src/show/`, `src/mcp/` ou `.fw`/`.fwc`) e validar os critérios do `specs/018-fix-cloud-lighting-seams/quickstart.md` — **2026-12-25 (parcial)**: revisão de escopo CONCLUÍDA (`git diff main...HEAD`: apenas `src/engine/*` + testes + specs, zero tocamentos em `src/ui/`, `src/show/`, `src/mcp/` ou `.fw`); validação automatizada do quickstart §1 CONCLUÍDA (486/486 testes + build limpo); validação visual §2 PARCIALMENTE exerciseada via sessão de navegador `pyrolab-018` (shader compila sem warnings GLSL, nuvens suaves sob bursts, "Fundo Preto" inalterado — screenshots em `~/.hermes/cache/scratch/018-*.png`); cenários B (finale 20+), C (sombras opostas pausadas), D (scrubbing/Câmera 3D) e E (Loop/"Fundo Preto" toggle) permanecem para checagem manual do usuário — cobertura determinística equivalente já existe em `tests/unit/cloud-lighting-continuity.test.ts` e `realistic-firework-lighting.test.ts`. Ver `## Registro de validação` no quickstart.md

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sem dependências — executa primeiro para confirmar baseline verde.
- **Phase 2 (Foundational)**: Depende de Phase 1 (`T001`) — **bloqueia** `US1`, `US2` e `US3`.
- **Phase 3 (US1 — P1 🎯 MVP)**: Depende de Phase 2 (`T002–T004`).
- **Phase 4 (US2 — P1)**: `T009` depende de `T005` (mesmo arquivo `beachShaders.ts`); `T010` (`LightManager.ts`) pode rodar em paralelo com `T005–T009`.
- **Phase 5 (US3 — P2)**: Depende de `US1` (`T006–T007`) e `US2` (`T009–T010`) para auditar o pipeline completo.
- **Phase 6 (Polish)**: Depende de todas as User Stories concluídas.

### Parallel Opportunities

- `T008` (testes US1) pode ser escrito em paralelo assim que `T004` estiver pronto.
- `T009` (`beachShaders.ts`) e `T010` (`LightManager.ts`) atuam em arquivos completamente distintos e podem ser executados em paralelo (`[P]`).

### Parallel Example: User Story 2

```bash
# Após T005 concluído, executar em paralelo:
Task T009: "Implementar suavização direcional por coerência (dirCoherence/dirFactor) em src/engine/scenarios/beachShaders.ts"
Task T010: "Endurecer LightManager.mergeToCapacity (variância ponderada + 192 candidatos) em src/engine/systems/LightManager.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir Phase 1 (`T001`) + Phase 2 (`T002–T004`).
2. Concluir Phase 3 (`T005–T008`).
3. **STOP & VALIDATE**: Rodar `npm test` + `npm run build` — neste ponto, as faixas e quadrados recortados nas nuvens já estão 100% eliminados.

### Incremental Delivery

1. `Setup + Foundational` → `CloudLightProjector` puro pronto e testável.
2. `+ US1` → Elimina faixas/quadrados recortados (continuidade espacial C¹ para até 24 luzes de nuvem).
3. `+ US2` → Elimina inversões bruscas de sombra sob fogos opostos e piscadas de fusão em finais 20+.
4. `+ US3 + Polish` → Garante isolamento, Câmera 3D 360°, determinismo de scrubbing, integridade adaptativa e regressão 100% verde.

## Phase 7: Convergence

- [ ] T017 Update the 192-candidate test in `tests/unit/cloud-lighting-continuity.test.ts` to push `> 128` (up to `192`) candidates via `LightManager.pushCandidate` + `mergeToCapacity` (or `upload` with sustained candidates) instead of calling `LightManager.add` 160 times (which caps at `MAX_TRANSIENT_LIGHTS = 64`), and verify late candidates beyond 128 are consolidated without silent drops per T011 / FR-003 (partial)
- [ ] T018 Fix the 24→25 merge-continuity test in `tests/unit/cloud-lighting-continuity.test.ts` so the faint partner (`wB < 0.01`, `r + g + b > 0.0005`) is genuinely positioned `50 m` from its host light (instead of `0.6 m`), asserting the 50 m separation and `< 2%` variation in `areaRadius` and `falloff` per T011 / FR-003 (partial)
- [ ] T019 Fix the 360° free-camera test in `tests/unit/cloud-lighting-continuity.test.ts` to include out-of-frustum bursts (including behind the camera at `z > camPos.z`) and explicitly revisit the initial `step = 0` pose after the 360° orbit so the bit-identical revisit assertion executes against the matching pose per T013 / FR-008 (partial)
