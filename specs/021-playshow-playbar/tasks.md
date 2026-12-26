# Tasks: Controles de Reprodução do Show em Tela Cheia (Play Bar)

**Input**: Design documents from `specs/021-playshow-playbar/`

**Prerequisites**: plan.md, spec.md (US1–US3), research.md (R1–R8), data-model.md, contracts/playshow-playbar.md, contracts/fw-format-v11.md, quickstart.md

**Convenções do repositório (obrigatórias em todas as tasks)**:
- Commit por task (ou grupo lógico apertado): `T0NN: <resumo pt-BR>`; marcar `[X]` no mesmo lote.
- Gate por task: `npm test` (arquivos afetados) + `npm run build`; tasks que tocam `src/show/` ou `src/mcp/` rodam também `npm run typecheck:mcp` + `npm run build:mcp` ANTES do teste (assertiva de contagem do bundle estático — permanece 20 tools).
- Lógica pura em `src/show/` com Vitest; fiação DOM (`src/ui/`, `src/main.ts`) validada por gate de navegador (dev server + sessão nomeada + eventos reais).
- Texto de UI em pt-BR; estilo minimalista/discreto.
- NUNCA editar a curva pura `computeDelay` em `src/audio/FireworkAudio.ts` (matriz pinada em `tests/unit/audio-acoustics.test.ts`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: paralelizável (arquivos diferentes, sem dependência de task incompleta)
- **[Story]**: US1/US2/US3 mapeiam às user stories da spec

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Repositório existente e funcional — nenhuma inicialização necessária. Tasks de fundação na Phase 2.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Transporte do playback, campo de settings, codec e ganho de volume — base de TODAS as stories.

**⚠️ CRITICAL**: Nenhuma story começa antes desta phase estar completa.

- [X] T001 Adicionar `ShowSettings.volumePct` (inteiro 0..100, `undefined` ⇒ 100 conforme data-model.md §1 `ShowSettings.volumePct`) a `src/show/ShowTypes.ts`, `UpdateSettingsPatch` + propagação em `cloneShowProject` e strict-equality no `updateSettings` em `src/show/ShowStore.ts` (mesmo padrão dos campos 019), com testes RED→GREEN em `tests/unit/show-store.test.ts` (snapshot de escalares capturados ANTES do mutator)
- [X] T002 Implementar `.fw` v11 conforme contracts/fw-format-v11.md em `src/show/FwFormat.ts`: `FORMAT_VERSION_V11 = 11`, apêndice `uint8 volumePct` gravado APÓS o byte de presentation flags do v10 e antes do `assertData(remaining === 0)`, gate `hasV11Fields` no decode com clamp defensivo > 100; no mesmo lote atualizar as 14 asserções `toBe(10)` → `toBe(11)` em `tests/unit/fw-format.test.ts` (grep prévio) + round-trip v11 + legado v1–v10 verde SEM edições
- [X] T003 [P] Adicionar `setVolume(pct: number)` escalando o alvo do master existente (`FireworkAudio.ts` `0.85 * clamp(pct,0,100)/100`; `MusicPlayer.ts` `1.0 * ...`) sem tocar `computeDelay`, atenuação por distância ou reverb; mudo permanece gate ortogonal (`muted ? 0 : alvo`)
- [X] T004 [P] Estender `src/show/ShowPlayback.ts` (RED primeiro em `tests/unit/show-playback.test.ts`): (a) guards de `pause()`/`resume()` mode-aware para `play-show` (R1) com `pausedFromState` efêmero (`'playing' | 'waiting-clear' | 'waiting-loop-delay'`) para retomar exatamente a fase congelada; (b) novo `seekShow(timeSec)` com clamp `[0, computeTotalShowDurationSec]` e suporte a reinício de `0.0s` quando Play/`Space` é acionado em `finished-dark`; (c) função pura `computeTotalShowDurationSec(project)` = max(durationSec, fim dos blocos de áudio visíveis via `audioCueEndSec`, cauda visual `startTime + max(totalDurationSec + 2.0, ascentSec + 7.2)` por fogo visível via `resolveCueTiming` — fórmula canônica de `FireworkEngine.ts:1008`, R2), nunca negativa (`>= 0`); `LOOP_CLEAR_DELAY_SEC` NÃO entra

**Checkpoint**: Fundação pronta — `npm test` + `npm run build` verdes; stories podem começar.

---

## Phase 3: User Story 1 - Pausar, avançar e voltar durante a apresentação (Priority: P1) 🎯 MVP

**Goal**: Pause/resume via espaço e botão da barra inferior; ±10 s via teclado/botões com clamp — tudo congelando simulação + áudio no mesmo instante.

**Independent Test**: Play Show de 30 s; espaço congela/retoma no exato instante (SC-001); setas saltam ±10 s com clamp entre 0 e a duração total (quickstart S1/S2).

### Implementation for User Story 1

- [X] T005 [US1] Fiação do pause no loop RAF em `src/main.ts` (bloco `appMode === 'play-show'`, ~L3749): pular `engine.stepSimulation` quando `playback.getState() === 'paused'`; ao pausar, silenciar áudio (ganho 0 + `musicPlayer.stopAllBlocks()`); ao retomar, re-sincronizar blocos ativos via playback e restaurar ganho (R3); estender o handler de keydown play-show (`src/main.ts:3356-3363`, ESC intocado) com `Space` (toggle pause) e `ArrowLeft`/`ArrowRight` (∓10 s clampado por `computeTotalShowDurationSec`)
- [X] T006 [US1] Criar `src/ui/PlayShowBar.ts` (convenção de overlays: callbacks no construtor, invisível fora de `mode-play-show`) com esqueleto da barra flutuante inferior + zona de revelação (`data-model.md §4` `PlayShowBar.visible`: ponteiro ≤ 96 px da borda ⇒ visível ≤ ~300 ms; ocultar após 1200 ms sem ponteiro; nasce visível se o ponteiro já estiver na zona) e estilos em `src/style.css` (FORA da lista `#app.mode-play-show ... display:none`, `style.css:156-170`); botões de transporte (pausar/reproduzir, −10 s, +10 s) ligados aos comandos do T005; instanciar e fiar em `src/main.ts` (setAppMode start/exit)

**Checkpoint**: US1 funcional e testável isoladamente (espaço/setas/botões; barra revela/esconde).

---

## Phase 4: User Story 2 - Barra de reprodução estilo vídeo com scrubbing (Priority: P2)

**Goal**: Linha de progresso do começo ao fim com texto "M:SS / M:SS", clique = seek e arrasto contínuo = scrubbing com silêncio.

**Independent Test**: show de 60 s no tempo 10 s; clicar ~75% ⇒ salta para ~45 s em < 1 s (SC-002); arrastar ⇒ céu acompanha o cursor, áudio silenciado, avanço pausado; soltar restaura estado anterior (quickstart S3/S4).

### Implementation for User Story 2

- [X] T007 [US2] Linha de progresso + tempo em texto na `src/ui/PlayShowBar.ts` (duração = `computeTotalShowDurationSec`, posição contínua via `onTimeUpdate`, guarda `totalSec > 0 ? clamp(t / totalSec, 0, 1) : 0` para show vazio); clique ⇒ `seekShow(instante proporcional)`; arrasto contínuo com `setPointerCapture` (`data-model.md §4` `PlayShowBar.scrubbing`): modo scrub em `src/main.ts` — silenciar áudio, pausar avanço automático, `engine.seekShowToTime(getVisibleShowCues(project), t)` a cada movimento, restaurar estado de reprodução anterior + ganho no release e, quando o estado anterior for `'playing'`, re-sincronizar blocos de música via `activeAudioPlanAt` na nova posição (mantendo `stopAllBlocks()` se `t` passar do fim do áudio) (R3/Q7; edge cases de clamp no início/fim da spec)
- [X] T008 [US2] Edge cases de transporte na fiação `src/main.ts` + `src/show/ShowPlayback.ts`: pausar durante `waiting-clear`/`waiting-loop-delay` congela a espera do loop e `resume()` restaura `pausedFromState` retomando a contagem de onde parou; `finished-dark` sem loop permanece tela cheia no céu escuro pausado no fim (Q10/FR-009) e clicar Play / pressionar `Space` em `finished-dark` reinicia de `0.0s`; barra nunca se revela sozinha em fim/loop; duplo ESC intocado

**Checkpoint**: US2 funcional — scrubbing clique + arrasto com restauração correta de estado.

---

## Phase 5: User Story 3 - Controle de volume na apresentação e no planejador (Priority: P2)

**Goal**: Volume 0–100% + mudo como configuração do projeto persistida (`.fw` v11 + autosave), com controles no Play Show e dropdown por hover no planejador.

**Independent Test**: planejador com volume 60% salvo ⇒ reabrir/autosave restaura 60% (SC-004); ↑/↓ e megafone agem imediatamente no Play Show; hover no botão de áudio abre o dropdown (quickstart S5/S6).

### Implementation for User Story 3

- [X] T009 [US3] Fiação de aplicação do volume em `src/main.ts`: sync `audio.setVolume` + `musicPlayer.setVolume` a partir de `settings.volumePct` no load/reset/restore (ao lado dos `setMuted` existentes ~L1731/1750) e em toda alteração via `store.updateSettings({ volumePct, muted? })` com `captureGestureEdit` (colapso de gesto em UMA entrada de undo; dirty automático — Q6/R6), fechando/flushando a captura imediatamente para teclas discretas (`↑`/`↓`) e ao sair de `play-show` (sem vazar gesto aberto no `ESC`)
- [X] T010 [US3] Dropdown vertical de volume no botão `tb-mute-btn` da `src/ui/TopBar.ts`: hover (`mouseenter`/`mouseleave` com grace) abre/fecha controlador arrastável 0–100%; clique do botão mantém toggle de mudo (Q2); integração com `closeAllPopovers()` (`src/ui/TopBar.ts:882`) para exclusão mútua; estilos em `src/style.css`
- [X] T011 [US3] Controles de volume no Play Show (`src/ui/PlayShowBar.ts`): botão megafone (clique = mute/unmute) + barra de volume arrastável 0–100% (`data-model.md §4` `PlayShowBar.draggingVolume`); setas ↑/↓ (passo de 5, limites 0..100) no handler de teclado do T005; regras Q8: subir (`nextPct > prevPct && nextPct > 0`) partindo de mutado ⇒ unmute automático na mesma alteração; já em 100% mutado, `↑` mantém o mudo; ↓/arrasto até 0 mantém mudo; mudo não sobrescreve o nível salvo
- [X] T011b [US2/US3] Redesign visual e ergonômico da `PlayShowBar` (`src/ui/PlayShowBar.ts` + `src/style.css`, FR-010/Q11/SC-006): substituir o layout pequeno inicial por um dock flutuante generoso em *Obsidian Smoked Glass* (`width: min(860px, calc(100vw - 48px))`, `bottom: 24px`, `border-radius: 20px`), transição suave de opacidade + deslizamento vertical estilo Dock do Lucid (≤ ~300 ms), linha de progresso **acima** dos controles com trilha expansível no hover/scrub, *thumb* circular com halo âmbar, prévia de hover e tooltip flutuante de tempo (`M:SS`), ícones SVG vetoriais nítidos (sem texto/Unicode crus), layout em 3 zonas (`grid-template-columns: 1fr auto 1fr`) centralizando o botão principal Play/Pause em âmbar (`#f0a429`), foco visível acessível (`:focus-visible`), adaptação responsiva (≤ 640 px) e permanência visível enquanto o ponteiro estiver sobre a barra ou durante scrubbing/arrasto de volume
- [X] T012 [US3] Paridade MCP (R8): `volumePct` opcional (inteiro 0..100, validador estrito com erro acionável; `null` NÃO aceito) em `create_show`/`update_show_settings` (`src/mcp/createMcpServer.ts` + `src/mcp/ShowSession.ts`), `inspect_show` reporta o efetivo (`undefined ⇒ 100`, nunca ausente); extender `tests/unit/mcp-server-tools.test.ts` (contagem de tools permanece 20 — asserções NÃO mudam); gate `npm run typecheck:mcp && npm run build:mcp && python3 scripts/mcp-stdio-smoke.py --expect-tools 20`

**Checkpoint**: US3 funcional — volume persiste via `.fw` v11 e autosave; controles nos dois modos.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T013 [P] Atualizar a linha de descrição da feature 021 em `AGENTS.md` (uma linha, pt-BR) e verificar drift de documentação: grep de contagens/versões citadas (`.fw` v11, tools 20) nos artefatos e descrições MCP em `src/mcp/createMcpServer.ts`; regenerar bundle se descricao mudada
- [X] T014 Executar a validação completa do quickstart.md (S1–S7): gates automatizados em lote + gate de navegador nomeado para barra/scrubbing/volume (assertivas DOM como ground truth; cliques em botões da barra via `Input.dispatchMouseEvent` real, nunca `.click()` sintético); anexar seção datada `## Registro de validação` mapeando cada cenário ao mecanismo verificado e listando pendências honestas; então marcar critérios

---

## Dependencies & Execution Order

### Phase Dependencies

- **Foundational (Phase 2)**: T001 → base de T002/T004; T003 independente; T002 e T003 paralelizáveis entre si; T004 depende de nada além do repo (usa `resolveCueTiming` existente)
- **US1 (Phase 3)**: T005 depende de T004; T006 depende de T005 (botões usam os comandos) e da fundação
- **US2 (Phase 4)**: T007 depende de T004+T006; T008 depende de T007
- **US3 (Phase 5)**: T009 depende de T001+T003; T010/T011 dependem de T009 (e T011 de T006); T012 depende de T001
- **Polish (Phase 6)**: após as stories desejadas completas

### Within Each User Story

- RED (testes puros em `src/show/`) antes do GREEN; fiação DOM depois da camada pura
- Camada pura → fiação `main.ts` → componentes UI → validação por navegador

### Parallel Opportunities

- T002 ∥ T003 (arquivos distintos: codec vs áudio)
- T010 ∥ T011 após T009 (TopBar vs PlayShowBar — mas ambos tocam style.css: sequenciar hunks ou merge cuidadoso)
- Após a fundação, US2 e US3 tocam arquivos sobrepostos (`main.ts`, `PlayShowBar.ts`): paralelizar apenas com cuidado de merge; ordem natural P1→P2→P3 é segura

---

## Parallel Example: Foundational

```text
# Após T001 (Settings.volumePct):
Task T002: "Codec .fw v11 em src/show/FwFormat.ts + tests/unit/fw-format.test.ts"
Task T003: "setVolume em src/audio/FireworkAudio.ts e src/audio/MusicPlayer.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 2 completa (fundação bloqueia tudo)
2. Phase 3 (US1): pause/±10 s com barra mínima revelável
3. **STOP and VALIDATE**: quickstart S1/S2 no navegador

### Incremental Delivery

1. Fundação → US1 (MVP: transporte ao vivo) → US2 (scrubbing estilo vídeo) → US3 (volume persistente nos dois modos) → Polish
2. Cada story entrega valor sem quebrar as anteriores (SC-005: nada novo fora do Play Show + dropdown do planejador)

---

## Notes

- `[P]` = arquivos distintos, sem dependência de task incompleta
- Mapa de cobertura: FR-001/002 → T004/T005; FR-003 → T006; FR-004 → T007; FR-005 → T011; FR-006 → T010; FR-007 → T001/T002/T009; FR-008 → T006/T008 (escopo de modo); FR-009 → T008; FR-010 → T011b; Q1–Q11 distribuídas nas tasks citadas
- Commits limpos entre tasks; nunca misturar hunks de duas tasks no mesmo commit