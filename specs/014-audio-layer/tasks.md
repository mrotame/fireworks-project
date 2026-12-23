---

description: "Task list for feature 014 — Camada de Áudio (Música no Show)"
---

# Tasks: Camada de Áudio — Música no Show (feature 014)

**Input**: Design documents from `specs/014-audio-layer/` (plan.md, spec.md com clarifications Q1–Q11, research.md R1–R12, data-model.md, contracts/, quickstart.md)

**Prerequisites**: plan.md ✅, spec.md ✅, research.md ✅, data-model.md ✅, contracts/ ✅, quickstart.md ✅

**Tests**: INCLUÍDOS — o plan.md (Technical Context) exige cobertura Vitest explícita (`tests/unit/audio-stash.test.ts`, `audio-playback.test.ts`, extensões de `fw-format.test.ts`, `show-store.test.ts`, `show-clipboard.test.ts`, `mcp-server-tools.test.ts`). Tarefas de teste em vermelho (RED) precedem a implementação correspondente.

**Organization**: Tasks agrupadas por user story para implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefas incompletas)
- **[Story]**: User story à qual a tarefa pertence (US1–US4 do spec.md)
- Caminhos exatos de arquivo nas descrições
- Convenções do repo (AGENTS.md): UI/docs em pt-BR, código/identificadores em inglês; `PATH="$HOME/.local/node/bin:$PATH"` antes de npm; `npm run build` verde após cada tarefa; `typecheck:mcp` + `build:mcp` obrigatórios sempre que `src/show/` mudar

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Baseline verificado antes de qualquer mudança na branch `014-audio-layer`.

- [X] T001 Confirmar baseline verde em `014-audio-layer`: rodar `PATH="$HOME/.local/node/bin:$PATH" npm run build` e `npm test` (passos 1–2 de specs/014-audio-layer/quickstart.md) e registrar que estão verdes antes da primeira edição

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Modelo de domínio puro e undo — pré-requisitos bloqueantes para TODAS as user stories. Toda lógica aqui fica em `src/show/` (pura, testável, sem DOM).

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase concluir.

- [X] T002 Estender `src/show/ShowTypes.ts` com o modelo de domínio novo: `LayerKind = 'fireworks' | 'audio'`, campo opcional `ShowLayer.kind` (ausente ⇒ `'fireworks'`; imutável após criação — FR-002), `AudioFormatId`, `AudioAsset`, `AudioCue`, `ShowProject.audioAssets?`/`audioCues?` e novos limites em `SHOW_LIMITS` (`MAX_AUDIO_NAME_LEN`, `MIN_AUDIO_BLOCK_SEC`). Citar restrições canônicas de data-model.md: `AudioAsset.id` único no projeto no formato `audio-N` com fallback (data-model.md §1.4 `AudioAsset.id`); `AudioAsset.name` ≤ `MAX_AUDIO_NAME_LEN` e identidade por nome original (data-model.md §1.4 `AudioAsset.name`); `AudioAsset.format` ∈ allowlist `AudioFormatId` (data-model.md §1.4 `AudioAsset.format`); `AudioAsset.durationSec` > 0 e finito, nunca estimado (data-model.md §1.4 `AudioAsset.durationSec`); `AudioAsset.blobId` chave imutável no registro paralelo `Map<blobId, Uint8Array>` (data-model.md §1.4 `AudioAsset.blobId`); `AudioFormatId` ∈ allowlist {mp3, wav, ogg, m4a, flac} (data-model.md §1.3 `AudioFormatId`); `AudioCue.id` único no formato `acue-N` com fallback (data-model.md §1.5 `AudioCue.id`); `AudioCue.startTime` ≥ 0 (data-model.md §1.5 `AudioCue.startTime`); `AudioCue.trackId`/`assetId` referenciam faixa de camada `kind === 'audio'` e asset existente (data-model.md §1.5 `AudioCue.trackId`, `AudioCue.assetId`)
- [X] T003 Estender `src/show/UndoHistory.ts`: snapshot estrutural captura `layers` (já com `kind`), `audioAssets` (metadata apenas, incluindo `blobId`) e `audioCues`; registro `blobId → Uint8Array` fica EXCLUÍDO por construção (R2); rótulos de ação em pt-BR no padrão existente ("adicionar camada de áudio", "importar música", "remover música"); deleção de item em uso (FR-014) = UMA entrada de undo. Restrições: data-model.md §3 `UndoSnapshot`

**Checkpoint**: Foundation ready — tipos de domínio e undo prontos; user stories podem começar

---

## Phase 3: User Story 1 - Criar camada de áudio e importar músicas (Priority: P1) 🎯 MVP

**Goal**: Dropdown de tipo no botão `+`, painel-stash escuro na sidebar (substituindo a biblioteca de fogos com camada de áudio ativa), importação por drag-and-drop e por explorador de arquivos com allowlist de formatos, identidade por nome (Substituir/cópia N) e deleção de itens.

**Independent Test**: Criar projeto novo → `+` → "Camada de Áudio" → sidebar vira painel escuro com texto de orientação → importar `.mp3` por arraste e `.wav` pelo explorador → item aparece; `.txt` é recusado com toast pt-BR; reimportar mesmo nome pergunta Substituir/Adicionar cópia; deletar item funciona; drop com camada de fogos ativa é ignorado (quickstart.md §Cenário US1).

### Tests for User Story 1 (RED first) ⚠️

- [ ] T004 [P] [US1] Criar `tests/unit/audio-stash.test.ts` (deve FALHAR antes de T005): allowlist de formatos (recusa `.pdf`/`.txt` e MIMEs fora da lista), identidade por nome original, geração de "cópia N", prompt Substituir vs cópia, cascata de deleção FR-014 e clamp de trim
- [ ] T005 [P] [US1] Estender `tests/unit/show-store.test.ts` (deve FALHAR antes de T007): `addLayer` com `kind` default `'fireworks'`, imutabilidade de `ShowLayer.kind` (FR-002), coexistência fogos+áudio no mesmo projeto, mutators de stash (importar/substituir/cópia/deletar) e deleção em cascata com entrada única de undo (FR-014)

### Implementation for User Story 1

- [ ] T006 [US1] Criar `src/show/AudioStash.ts` (módulo puro — GREEN de T004): mapeamento extensão/MIME → `AudioFormatId`, validação de allowlist, identidade por nome original com dedupe e geração de sufixo "cópia N" (FR-017/Q9), regras de clamp de trim reaproveitáveis (`MIN_AUDIO_BLOCK_SEC`), mensagens/toasts em pt-BR. Restrições citadas: data-model.md §1.3 `AudioFormatId`, §1.4 `AudioAsset.format` (∈ allowlist), §1.4 `AudioAsset.name` (identidade ≤ `MAX_AUDIO_NAME_LEN`) e §1.7 `SHOW_LIMITS`. Contrato: contracts/audio-ui-interactions.md §2 itens 2/5
- [ ] T007 [US1] Implementar em `src/show/ShowStore.ts` (GREEN de T005): registro paralelo de bytes `Map<blobId, Uint8Array>` NÃO-undo com blobs imutáveis (R2); `addLayer(name, options)` ganha `options.kind` opcional default `'fireworks'`; mutators de stash — importar asset (metadata validada da UI + novo `blobId`), Substituir conteúdo (novo `blobId`, blocos permanecem com trecho clampado à nova duração e Undo/Redo restaurando `blobId` + `durationSec` + trims anteriores), Adicionar cópia, deletar asset COM cascata dos `audioCues` referenciantes numa única operação reversível (FR-014); depende de T006
- [ ] T008 [P] [US1] Implementar dropdown de tipo em `src/ui/LayerTabsBar.ts`: clique no `.ltb-add` (~L90, handler ~L112) passa a abrir menu popup de duas opções "Camada de Fogos" / "Camada de Áudio" reutilizando o padrão de menu contextual do arquivo (viewport-clamp; Esc e clique-fora fecham sem efeito — ~L520); callback novo `onAddLayer(kind)` mantendo criar+ativar. Contrato: contracts/audio-ui-interactions.md §1 (FR-001)
- [ ] T009 [US1] Unificar gatilhos de criação em `src/ui/TimelineView.ts` + `src/main.ts`: botão "+ Camada" do timeline (`TimelineView.ts` ~L227, callback ~L502 → wiring `main.ts:573/726`) recebe o MESMO dropdown de T008 (sem segundo caminho divergente); `onAddLayer(kind)` cria a camada escolhida e a ativa/seleciona com entrada única de undo. Depende de T007, T008
- [ ] T010 [P] [US1] Criar `src/audio/MusicPlayer.ts` (escaffold — SEM agendamento de reprodução ainda): `AudioContext` compartilhado preguiçoso, `decodeAudioData` sobre o buffer bruto como verificação de integridade + fonte de `durationSec` e de picos para waveform (R3), padrão `unlock()`/mute reusando precedente de `src/audio/FireworkAudio.ts:70` (R5); decode falho ⇒ item não entra no stash (edge case "corrompido")
- [ ] T011 [P] [US1] Criar `src/ui/AudioStashPanel.ts`: painel escuro (fundo preto, estilo minimalista) ocupando o contêiner da sidebar — texto de orientação pt-BR visível enquanto vazio e some/reaparece com importações (FR-004/SC-006); drop zone aceita `dragover`/`drop` SOMENTE neste modo (FR-005); botão "Abrir arquivos…" com `<input type="file" multiple accept="...">` da allowlist (FR-007); lista de itens (nome, duração) com ação deletar por item e toast "Desfazer" do `ToastOverlay` (FR-014); prompt Substituir / Adicionar cópia em conflito de nome (FR-017). Contrato: contracts/audio-ui-interactions.md §2
- [ ] T012 [US1] Integrar painel na sidebar e pipeline de importação em `src/ui/Sidebar.ts` + `src/main.ts`: trocar biblioteca de fogos ↔ painel-stash conforme `kind` da camada ativa (derivado de `activeLayerId`, sem estado novo); ligar drop/arquivo → validação `AudioStash` → decode `MusicPlayer` → mutator do store; recusas (formato fora da allowlist, integridade falha) com toast discreto pt-BR explicando o motivo (FR-006); `FileDropOverlay` de `.fw` intocado (contracts/audio-ui-interactions.md §5). Depende de T007, T010, T011

**Checkpoint**: US1 totalmente funcional e testável sozinha — camada de áudio criada, músicas importadas/deletadas, stash compartilhado entre camadas de áudio (FR-008)

---

## Phase 4: User Story 2 - Editar músicas na timeline exatamente como os fogos (Priority: P2)

**Goal**: Blocos de áudio nas faixas com regras idênticas às dos fogos (ocupação exclusiva, multi-faixas, mover/selecionar/copiar/colar/duplicar/excluir, undo), alças de trim sem esticar, audição isolada pelo menu contextual e operações de camada simétricas.

**Independent Test**: Importar duas músicas → soltar na timeline em T (bloco de duração integral na primeira faixa livre) → mover entre faixas, marquee/seleção múltipla, copiar/colar, duplicar camada, excluir — tudo revertível por Desfazer; alças de trim nunca se cruzam nem zeram; "Ouvir" no menu contextual toca o trecho aparado e para ao reacionar/clique fora/click em Play (quickstart.md §Cenário US2).

### Tests for User Story 2 (RED first) ⚠️

- [ ] T013 [P] [US2] Estender `tests/unit/show-store.test.ts` (deve FALHAR antes de T014): mutators de `audioCues` — posicionamento com trecho padrão `[0, durationSec]`, ocupação exclusiva por faixa sem sobreposição, encaixe na primeira faixa livre + criação de faixa, mover/duplicar/excluir, recusa cross-type FR-012 (colar/drag de fogos em camada de áudio e vice-versa)
- [ ] T014 [P] [US2] Estender `tests/unit/show-clipboard.test.ts` (deve FALHAR antes de T016): novo formato `'audio-cues'` carrega SOMENTE metadados (`assetName`, `startTimeSec`, `trimStartSec`, `trimEndSec`, `trackRef?`) nunca bytes (Q5); colagem exige asset correspondente POR NOME no stash destino, senão recusa com instrução de reimportar (FR-011); variante de envelope de camada para camada de áudio; validação atômica recusa cross-type (FR-012). Shape canônico: data-model.md §4 `AudioCueClipboardEntry`

### Implementation for User Story 2

- [ ] T015 [US2] Implementar mutators de `audioCues` em `src/show/ShowStore.ts` (GREEN de T013): CRUD completo com as mesmas regras de ocupação/snap dos `ShowCue`, estender `ensureDurationFits` (`ShowStore.ts:361`) usando `startTime + trechoUsado` para blocos de áudio (R6), guards cross-type FR-012 em colar/drag, tudo coberto pela pilha global de Desfazer. Restrições citadas: data-model.md §1.5 `AudioCue.startTime` ≥ 0, `AudioCue.trimStartSec` ≤ `trimEndSec - MIN_AUDIO_BLOCK_SEC`, `AudioCue.trimEndSec` ∈ `[trimStartSec + MIN_AUDIO_BLOCK_SEC, durationSec]` (alças nunca cruzam/zeram — FR-009). Depende de T013
- [ ] T016 [US2] Implementar envelope `'audio-cues'` + variante de camada de áudio em `src/show/ShowClipboard.ts` (GREEN de T014): validação atômica do novo membro da union `ShowClipboardEnvelopeFormat` com entries no shape canônico de data-model.md §4 `AudioCueClipboardEntry` (`assetName`, `startTimeSec`, `trimStartSec`, `trimEndSec`, `trackRef?` — nunca bytes), correspondência por nome original ao colar, recusa com instrução de reimportação; contrato v1 dos formatos antigos permanece válido (R11). Depende de T014
- [ ] T017 [US2] Implementar ramo de render de `AudioCue` em `src/ui/TimelineView.ts`: largura proporcional ao trecho usado (`trimEnd - trimStart`) no eixo global, waveform simplificado derivado dos picos do asset (gerados no decode), SEM alça de pico de explosão e SEM esticamento com câmera lenta (exclusivos de fogos — Q2/R10; estados `peakDrag`/`stretchDrag` ~L170-175 não se aplicam); alças de trim nas duas bordas com clamp dentro de `[0, durationSec]` impedindo cruzamento/inversão/trecho nulo (FR-009); mover entre faixas/tempos reusa `handleClipDragMove` (~L852) com ocupação exclusiva e snap; seleção múltipla/marquee, copiar/colar (via T016), duplicar e excluir idênticos aos fogos (FR-011/SC-005); drag da biblioteca de fogos sobre timeline de áudio (e vice-versa) recusado com toast discreto (FR-012). Depende de T015, T016
- [ ] T018 [US2] Implementar audição isolada (FR-018/Q11/R12): item "Ouvir"/"Parar" no menu contextual do bloco de áudio (`src/ui/CueContextMenu.ts` + ramo de áudio do `src/ui/TimelineView.ts`) chamando novo método `playPreview(assetId, trimStart, trimEnd)` em `src/audio/MusicPlayer.ts`; parar ao acionar novamente, em listener global de `pointerdown` (padrão dos menus de `LayerTabsBar.ts:225`) ou ao iniciar Play Preview/Play Show (orquestração em `src/main.ts`, estado `previewingAudioCueId` — data-model.md §2). Depende de T010, T017
- [ ] T019 [US2] Simetria de operações de camada para áudio em `src/ui/LayerTabsBar.ts` + `src/show/ShowStore.ts`: visibilidade (olho), recolher/expandir, reordenar DnD, menu contextual, duplicar e excluir funcionando para `kind === 'audio'`; ajustes exclusivos de fogos (profundidade de disparo etc.) NÃO oferecidos a camadas de áudio (FR-013); duplicação de camada de áudio preserva faixas/blocos/referências de asset sem clone de binário (stash compartilhado); excluir camada mantém os assets no stash (edge case FR-008). Depende de T015

**Checkpoint**: US1 e US2 independentemente funcionais — edição de áudio com paridade total de UX com fogos

---

## Phase 5: User Story 3 - Ouvir a música sincronizada com o show (Priority: P2)

**Goal**: Reprodução em sincronia total durante Play Preview/Play Show: cada bloco toca exatamente no tempo marcado a partir do trecho aparado, polifonia total entre faixas (Q8), pausa/seek determinísticos (Q6), Loop aguardando áudio + fumaça + 3 s (Q4); Modo Teste sem reprodução.

**Independent Test**: Show com música iniciando em 10 s + fogos depois → Play Show inicia a música em 10 s com desvio ≤ 0,1 s (SC-004); Loop reinicia música e timeline juntos em 0,0 s; dois blocos sobrepostos em faixas distintas tocam simultaneamente sem dropout; pausar/scrub mantêm offset exato ao retomar; Modo Teste não reproduz (quickstart.md §Cenário US3).

### Tests for User Story 3 (RED first) ⚠️

- [ ] T020 [P] [US3] Criar `tests/unit/audio-playback.test.ts` + estender `tests/unit/show-playback.test.ts` (devem FALHAR antes de T021): plano de áudio visível filtrando camadas ocultas (`kind === 'audio'` + olho desligado suprime — FR-015), `getActiveAudioPlan(timeSec)` com offsets de trim, `effectiveEndSec = max(durationSec, fim do último bloco visível)`, gate `waiting-clear` do Loop exigindo engine idle E plano de áudio vazio antes dos 3 s (`LOOP_CLEAR_DELAY_SEC` — `ShowPlayback.ts:13`), sandbox sem plano de áudio. Projeção canônica: data-model.md §6

### Implementation for User Story 3

- [ ] T021 [US3] Implementar plano de áudio puro em `src/show/ShowPlayback.ts` (GREEN de T020): `getVisibleAudioCues(project)` espelhando `getVisibleShowCues` (~L15) filtrando faixas de camadas visíveis E `kind === 'audio'`; callbacks novos `onAudioBlockStart(block, offsetSec)` / `onAudioBlockStop(blockId)`; consulta `activeAudioPlanAt(timeSec)` (blocos ativos + offset de trim em `t`); condição "show terminou" passa a `allFired && currentTime >= effectiveEnd` (R6). Depende de T020
- [ ] T022 [US3] Implementar motor de reprodução em `src/audio/MusicPlayer.ts`: para cada bloco agendado, iniciar `AudioBufferSourceNode` próprio no relógio do `AudioContext` com lookahead ~50–100 ms e `start(when, trimStart + elapsed)` (desvio alvo 0,1 s — R4/SC-004); polifonia total com um nó por bloco ativo, mesmo asset incluído (Q8); `pause()`/`resume()`/`seekPreview()` (`ShowPlayback.ts:115-152`) recalculam o plano e reposicionam cada bloco no offset exato `trimStartSec + (t - startTime)` (Q6/determinístico como os fogos); Loop reinicia música do início em sincronia com a timeline; respeita `ShowSettings.muted` (mudo global silencia música junto — R5) e reusa o padrão de `unlock()`. Depende de T021
- [ ] T023 [US3] Orquestrar reprodução em `src/main.ts`: ligar `ShowPlayback` ↔ `MusicPlayer` nos modos `preview`/`play-show`; Modo Teste (`sandbox`) nunca agenda blocos de áudio (R5/US3-caso-3); iniciar qualquer modo guiado interrompe audição isolada em curso (FR-018); camada oculta suprime reprodução dos seus blocos via filtro do plano (T021). Depende de T018, T022

**Checkpoint**: US1, US2 e US3 independentemente funcionais — música no show de ponta a ponta (Q1)

---

## Phase 6: User Story 4 - Salvar e reabrir o show com música intacta (Priority: P3)

**Goal**: `.fw` v8 appended com tabelas de assets (bytes embutidos) e blocos de áudio, `LAYER_FLAG_KIND_AUDIO`, retrocompatibilidade integral v1–v7; shows sem áudio permanecem indistinguíveis.

**Independent Test**: Show com camada de áudio + músicas → Salvar como… `.fw` → fechar → Abrir existente… → camadas, faixas, blocos, trims e stash 100% idênticos; qualquer `.fw` legado (v1–v7) abre sem mudança de comportamento; round-trip programático verde em `tests/unit/fw-format.test.ts` (quickstart.md §Cenário US4).

### Tests for User Story 4 (RED first) ⚠️

- [ ] T024 [P] [US4] Estender `tests/unit/fw-format.test.ts` (deve FALHAR antes de T025): round-trip v8 encode→decode preservando assets (id/name/format/durationSec/bytes crus), audioCues (tempos/trims) e `kind` de camada; leitura das fixtures legadas v1–v7 permanece 100% verde SEM mudanças (`audioAssets`/`audioCues` vazios, `kind` `undefined`); recusas atômicas do contrato: `assetId` órfão, `trackId` de camada não-áudio, `trimEndSec > durationSec`, `formatCode ∉ {0..4}`. Contratos: contracts/fw-format-v8.md §1/§4/§5

### Implementation for User Story 4

- [ ] T025 [US4] Implementar `.fw` v8 em `src/show/FwFormat.ts` (GREEN de T024): `FORMAT_VERSION_V8 = 8` (constantes ~L29-35) + gate `hasV8Fields = version >= 8` no reader (~L1012 aceita `{1..8}`); bit `LAYER_FLAG_KIND_AUDIO = 0x08` nos layer flags (~L51-55) — writer nunca emite esse bit junto com `CUSTOM_LAUNCH_DEPTH` para `kind === 'audio'` e decoder aplica default nesse estado inválido; seções APPENDED após as cues na ordem fixa assets → audioCues conforme contracts/fw-format-v8.md §3 (tabela de assets: string id, string name, `uint8 formatCode` na ordem estável `AUDIO_FORMAT_ORDER` 0=mp3..4=flac, `float64 durationSec`, `uint32 byteLength` + bytes crus; tabela de audioCues: id/trackId/assetId strings + startTime/trimStartSec/trimEndSec float64); expandir estimador de capacidade do `BinaryWriter` (~L365/L455) somando `assetCount` + somas de `byteLength`; validações atômicas de decode §4 com erros acionáveis em pt-BR; CRC-32 e sentinel `FWEN` inalterados. Restrições citadas: data-model.md §1.4 `AudioAsset.durationSec` (> 0, finito — gravado como float64), §5 (bitflags e tabelas). Depende de T007 (registro de bytes alimenta o encoder), T024
- [ ] T026 [US4] Verificar ciclo completo de salvar/abrir com áudio em `src/main.ts` + fluxo `.fw` do `src/ui/TopBar.ts`: salvar projeto com áudio grava v8 e reabrir restaura 100% (camadas, faixas, blocos, trims, stash — SC-003), recarregando o cache de buffers decodificados do `MusicPlayer` a partir dos bytes do arquivo; show sem áudio salva/abre indistinguível do comportamento atual em todos os modos (edge case final); downgrade para v7 não existe na v1 (contracts/fw-format-v8.md §5). Depende de T025

**Checkpoint**: US1–US4 independentemente funcionais — feature completa com persistência

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Paridade MCP estrutural (Q7 — nenhuma tool nova, contagem permanece 18), ponte local, documentação e validação final.

- [ ] T027 [P] Estender `tests/unit/mcp-server-tools.test.ts` (deve FALHAR antes de T028): `manage_layer(create)` com parâmetro `kind` (default `'fireworks'`) cria camada de áudio; `set_launch_depth` em camada de áudio recusado com erro acionável; `add_cues`/coreografias/`update_cues` com alvo de camada de áudio recusados ("conteúdo de camada de áudio é criado apenas pela interface web"); `duplicate_layer` simétrica para áudio (referências de asset intactas, sem clone de binário); remoção de camada de áudio mantém assets no stash; `inspect_show` reporta `kind` por camada + contagens de assets/blocos; asserção de contagem de tools permanece 18. Contratos: contracts/mcp-audio-parity.md §1–5/§7
- [ ] T028 Implementar paridade MCP em `src/mcp/createMcpServer.ts` + `src/mcp/ShowSession.ts` (GREEN de T027): parâmetro opcional `kind: 'fireworks' | 'audio'` em `manage_layer` create (`createMcpServer.ts:367-416`); recusas acionáveis em pt-BR para conteúdo em camadas de áudio; `inspect_show` com kinds e contagens de `audioAssets`/`audioCues`; `get_pyrolab_catalog` pode expor a allowlist de formatos como informação (sem nova tool); ciclo de vida `.fw` lê v1–v8 e grava v8 com áudio via `FwFileAccess` (guard estrito/destino obrigatório/`overwrite=false` inalterados). Depende de T025, T027
- [ ] T029 [P] Atualizar snapshots bidirecionais da ponte local em `src/mcp/LiveBridgeServer.ts` + `src/ui/McpBridgeClient.ts`: incluir camadas de áudio e blocos (estrutura + metadata; NUNCA conteúdo binário — o bridge não transporta músicas); proteção Play Show existente inalterada. Contratos: contracts/mcp-audio-parity.md §6. Depende de T002
- [ ] T030 Regenerar e validar bundle MCP: `PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp` + `npm run build:mcp` verdes (bundle estático gitignored exercitado por `tests/unit/mcp-standalone.test.ts`, contagem de tools = 18) e smoke stdio com `python3 scripts/mcp-stdio-smoke.py` (handshake + tools/list + uma chamada viva) após as mudanças de schema. Depende de T028, T029
- [ ] T031 [P] Atualizar documentação pt-BR: seção de estrutura e convenções em `AGENTS.md` (novos módulos `src/show/AudioStash.ts`, `src/audio/MusicPlayer.ts`, `src/ui/AudioStashPanel.ts`; `.fw` v8; testes novos) e verificar se `README-MCP.md`/`public/mcp/install.md` mencionam a paridade estrutural de camadas de áudio
- [ ] T032 Validação final ponta a ponta conforme specs/014-audio-layer/quickstart.md: `npm run build` + `npm test` completos, `npm test -- tests/unit/deterministic-scrub.test.ts` isolado (flake conhecido de SC-004 sob carga paralela), cenários US1–US4 e MCP do quickstart executados no dev server com gate visual (sessão de browser nomeada + assertions DOM + screenshots com caminhos absolutos reportados) e checklist `specs/014-audio-layer/checklists/requirements.md` revalidado com nova `Iteração N`. Depende de T001–T031

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: imediato — baseline verde antes de editar
- **Foundational (Phase 2)**: depende do Setup — BLOQUEIA todas as user stories
- **US1 (Phase 3)**: após Foundational; é o MVP e pré-requisito prático de US2/US3 (importação precisa existir para posicionar/reproduzir músicas)
- **US2 (Phase 4)**: após Foundational; depende de US1 concluída para ser exercitado ponta a ponta (stash com músicas), mas os mutators/envelopes puros (T013–T016) podem ser escritos em paralelo ao final de US1
- **US3 (Phase 5)**: após Foundational; depende de US1 (MusicPlayer scaffold T010) e US2 (blocos na timeline T017) para teste independente completo; a parte pura (T020–T021) pode antecipar
- **US4 (Phase 6)**: após Foundational; T025 depende do registro de bytes de US1 (T007); teste de round-trip não depende de UI
- **Polish (Phase 7)**: depende de todas as user stories desejadas concluídas

### User Story Dependencies

- **US1 (P1)**: Foundational apenas — nenhuma dependência entre stories
- **US2 (P2)**: Foundational + usa stash de US1 (exercício ponta a ponta); lógica pura própria testável isoladamente
- **US3 (P2)**: Foundational + MusicPlayer de US1 + blocos de US2 para validação completa; plano puro (ShowPlayback) independente
- **US4 (P3)**: Foundational + registro de bytes de US1; decoder/encoder v8 puro e testável isoladamente

### Within Each User Story

- Testes (RED) escritos e FALHANDO antes da implementação correspondente (GREEN)
- Domínio puro (`src/show/`) antes de UI (`src/ui/`) e orquestração (`src/main.ts`)
- Core antes de integração; checkpoint validado antes da próxima prioridade

### Parallel Opportunities

- T004 ∥ T005 (arquivos de teste distintos); T013 ∥ T014; T024 é único na fase mas ∥ com nada pendente
- T008 ∥ T010 ∥ T011 (LayerTabsBar / MusicPlayer scaffold / AudioStashPanel — arquivos distintos, todos após T007 no grafo apenas parcialmente: T008 e T010 não dependem de store; T011 depende só de contrato)
- T028 ∥ T029 (createMcpServer/ShowSession ∥ LiveBridge/McpBridgeClient)
- Após Foundational, as partes puras de US2/US3/US4 (T013–T016, T020–T021, T024) são candidatas a desenvolvimento paralelo

---

## Parallel Example: User Story 1

```bash
# Testes RED juntos (arquivos distintos):
Task: "Criar tests/unit/audio-stash.test.ts"            # T004
Task: "Estender tests/unit/show-store.test.ts (stash)"  # T005

# UI/escaffold paralelo após domínio pronto:
Task: "Dropdown em src/ui/LayerTabsBar.ts"       # T008
Task: "Scaffold src/audio/MusicPlayer.ts"        # T010
Task: "Painel src/ui/AudioStashPanel.ts"         # T011
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1: Setup (T001)
2. Phase 2: Foundational (T002–T003) — CRÍTICO, bloqueia tudo
3. Phase 3: User Story 1 (T004–T012)
4. **STOP and VALIDATE**: quickstart.md §Cenário US1 + gate visual
5. Demo se pronto — importar música já entrega valor central visível

### Incremental Delivery

1. Setup + Foundational → foundation ready
2. + US1 → stash funcional → demo (MVP)
3. + US2 → edição na timeline → demo
4. + US3 → reprodução sincronizada → demo ("música no show" completa)
5. + US4 → persistência `.fw` v8 → feature prodizável
6. Polish MCP/docs/validação final → pronto

### Parallel Team Strategy

1. Equipe conclui Setup + Foundational juntos
2. Depois: Dev A → US1; Dev B → partes puras de US2/US4 (T013–T016, T024); Dev C → plano puro de US3 (T020)
3. Integração nos checkpoints de cada story sem quebrar as anteriores

---

## Notes

- [P] = arquivos diferentes, sem dependência de tarefas incompletas
- `[USx]` mapeia tarefa à user story do spec.md para rastreabilidade
- Testes RED devem falhar antes do GREEN correspondente
- Commit após cada tarefa ou grupo lógico; parar em qualquer checkpoint valida a story isoladamente
- Sempre `npm run build` verde (AGENTS.md); `typecheck:mcp` + `build:mcp` sempre que `src/show/` mudar
- Evitar: tarefas vagas, conflitos no mesmo arquivo entre tarefas [P], dependências cross-story que quebrem independência
