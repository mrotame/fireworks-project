---

description: "Task list for feature 016 — Salvamento em Dois Formatos (.fw leve / .fwc completo)"
---

# Tasks: Salvamento em Dois Formatos — Projeto Simples (.fw) e Projeto Completo (.fwc) (feature 016)

**Input**: Design documents from `specs/016-fwc-save-formats/` (plan.md, spec.md com clarifications Q1–Q5 + review pós-specify, research.md R1–R10, data-model.md, contracts/, quickstart.md)

**Prerequisites**: plan.md ✅, spec.md ✅, research.md ✅, data-model.md ✅, contracts/ ✅ (fwc-save-formats.md, mcp-audio-parity.md, live-bridge-binary.md), quickstart.md ✅

**Tests**: INCLUÍDOS — o plan.md (Technical Context) e a convenção do repo exigem cobertura Vitest explícita (novo `tests/unit/audio-metadata.test.ts`; extensões de `fw-format.test.ts`, `show-store.test.ts`, `fw-file-access.test.ts`, `mcp-server-tools.test.ts`, `live-bridge.test.ts`, `mcp-bridge-client.test.ts`, `mcp-standalone.test.ts`). Tarefas de teste em VERMELHO (RED) precedem a implementação correspondente (GREEN).

**Organization**: Tasks agrupadas por user story (US1–US5 do spec.md) para implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefas incompletas)
- **[Story]**: User story à qual a tarefa pertence (US1–US5 do spec.md)
- Caminhos exatos de arquivo nas descrições
- Convenções do repo (AGENTS.md + skill `pyrolab-spec-workflow`): UI/docs em pt-BR, código/identificadores em inglês; `PATH="$HOME/.local/node/bin:$PATH"` antes de npm; commit por tarefa (`T0NN: <resumo pt-BR>`) com `[X]` no mesmo lote marcando a task; `npm run build` + testes afetados verdes antes de marcar cada tarefa; `typecheck:mcp` + `build:mcp` obrigatórios sempre que `src/show/` ou `src/mcp/` mudar (contagem de tools MCP muda 18 → 19 nesta feature — atualizar `tests/unit/mcp-standalone.test.ts:67,110`, smoke stdio, `get_pyrolab_catalog` e `README-MCP.md` no MESMO batch); tarefas visuais/DOM só `[X]` após gate de browser real (dev server + sessão nomeada, asserções de DOM como ground truth + screenshots com caminhos reportados)
- **Contêiner `.fw` (resolvido — R1)**: NENHUMA mudança de codec/versionamento; `.fwc` reusa PYFW v9. A matriz legada v1–v9 em `tests/unit/fw-format.test.ts` deve permanecer verde SEM EDIÇÕES (gate FR-011/SC-005). Qualquer falha nela ⇒ investigar antes de tocar em qualquer coisa.
- **Branch**: `016-fwc-save-formats` já cortada de `main` @ `6217a15` (015 mesclada); sem coordenação de versão pendente.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Baseline verificado antes de qualquer edição. A branch já existe e o script de smoke MCP já está vendorizado no repo desde a feature 015 (`scripts/mcp-stdio-smoke.py`, suporta `--expect-tools`).

- [ ] T001 Verificar baseline verde na branch `016-fwc-save-formats`: `PATH="$HOME/.local/node/bin:$PATH" npm run build` e `PATH="$HOME/.local/node/bin:$PATH" npm test` (passos 1–2 de specs/016-fwc-save-formats/quickstart.md); confirmar que `scripts/mcp-stdio-smoke.py` existe no repo e que a matriz legada v1–v9 em `tests/unit/fw-format.test.ts` está verde sem edições. Sem alteração de código.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Domínio puro (`src/show/`) — módulo de formato, semântica do contêiner leve/completo e o fix FR-017 de preservação de blobs na abertura. Pré-requisitos bloqueantes para TODAS as user stories (research R1/R2/R7; a spec chama o FR-017 de "pré-requisito obrigatório"). Toda lógica aqui é pura e testável sem DOM.

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase concluir.

- [ ] T002 [P] Criar `tests/unit/save-format.test.ts` em VERMELHO (deve FALHAR antes de T003): `formatFromFileName` — `.fwc` ⇒ `'fwc'`, `.fw` ⇒ `'fw'`, case-insensitive, extensão desconhecida/vazia ⇒ `'fw'` (default); `buildSaveFilename(title, format)` — mesmo slug de `buildFwFilename` em `src/show/FwFormat.ts:1388-1396` (NFD, lowercase, `[^a-z0-9]+→'-'`, trim de hifens, slice 64) com sufixo da extensão do formato (`.fw`/`.fwc`) e fallback `show-pyrolab` para título vazio; `SAVE_FORMAT_EXTENSIONS` mapeia `'fw'→'.fw'`, `'fwc'→'.fwc'`. Restrições citadas: data-model.md §2 (`SaveFormat`, `SAVE_FORMAT_EXTENSIONS`, `formatFromFileName`, `buildSaveFilename`)
- [ ] T003 Criar `src/show/SaveFormat.ts` (módulo puro — GREEN de T002): tipo `SaveFormat = 'fw' | 'fwc'`, `SAVE_FORMAT_EXTENSIONS`, `formatFromFileName(fileName)` e `buildSaveFilename(title, format)` generalizando o slug de `buildFwFilename` (`src/show/FwFormat.ts:1388-1396`) — a função antiga pode delegar à nova com default `'fw'` para não quebrar call-sites existentes até a migração (T009). Restrições citadas: data-model.md §2. Depende de T002
- [ ] T004 [P] Estender `tests/unit/fw-format.test.ts` em VERMELHO/VERDE imediato (R1: o codec já suporta os dois caminhos — os testes NÃO devem exigir mudança de codec): round-trip LEVE — `encodeFwFile(project)` sem blobs ⇒ tabela de assets com metadados intactos (`id`/`name`/`format`/`durationSec`) e `byteLength = 0` por item; `decodeFwFileWithBlobs` ⇒ itens presentes com blob vazio cada um; round-trip COMPLETO — `encodeFwFile(project, blobs)` ⇒ bytes idênticos, decode + reencode bit a bit; matriz legada v1–v9 intocada e verde. Restrições citadas: contracts/fwc-save-formats.md §1 (semântica encode/decode por formato), §2 (retrocompat), §6 (testes normativos); data-model.md §1.1 `AudioAsset` (invariante "sem conteúdo" = blob ausente ou `byteLength === 0`)
- [ ] T005 [P] Estender `tests/unit/show-store.test.ts` em VERMELHO (deve FALHAR antes de T006): `store.loadProject(loaded, audioBlobs)` preserva os blobs recebidos no registro vivo (hoje o `clear()` incondicional em `src/show/ShowStore.ts:658` apaga tudo); `store.loadProject(loaded)` SEM o parâmetro mantém o registro vivo intocado (crítico para undo da ponte e apply remoto — `src/main.ts:2028,2213` chamam sem blobs); `resetNew` continua limpando explicitamente (`src/show/ShowStore.ts:578`); SC-009 end-to-end: abrir `.fwc` com áudio → `encodeFwFile(store.getProject(), store.getAudioBlobs())` ⇒ bytes de áudio idênticos aos de entrada. Restrições citadas: data-model.md §1.3 (registro paralelo `ShowStore.audioBlobs`, substituição condicional ao parâmetro), contracts/fwc-save-formats.md §5 (FR-017 normativo)
- [ ] T006 Implementar o fix FR-017 em `src/show/ShowStore.ts` (GREEN de T005): tornar a limpeza do registro de blobs condicional no fim de `loadProject` (~`:658`) — substituir o registro SOMENTE quando o parâmetro `audioBlobs` é fornecido (a atribuição `:586-588` já faz isso); sem parâmetro ⇒ registro vivo intocado; `resetNew` (~`:578`) mantém o clear explícito. Não tocar em mais nada do store. Restrições citadas: data-model.md §1.3, contracts/fwc-save-formats.md §5. Depende de T005

**Checkpoint**: Foundation ready — domínio puro de formato + contêiner validado + abertura preserva áudio; user stories podem começar

---

## Phase 3: User Story 1 - Escolha do formato no primeiro salvamento de um projeto novo (Priority: P1) 🎯 MVP

**Goal**: "Salvar" em projeto nunca salvo apresenta a escolha entre "Projeto simples (.fw)" e "Projeto completo (.fwc)" antes de gravar; a escolha vira o formato corrente e os "Salvar" seguintes sobrescrevem o mesmo arquivo no mesmo formato sem perguntar (FR-004/FR-005; US1 cenários 1–3).

**Independent Test**: criar projeto novo com fogos e músicas no stash → "Salvar" → diálogo de formato aparece; cancelar ⇒ nada gravado e projeto segue "nunca salvo"; escolher um formato ⇒ arquivo gravado com a extensão escolhida; "Salvar" de novo ⇒ nenhum diálogo, mesmo arquivo sobrescrito no mesmo formato.

### Implementation for User Story 1

- [ ] T007 [US1] Estender `src/ui/ToastOverlay.ts` com diálogo de escolha de 2 opções + cancelar no estilo minimalista/translúcido existente (mesmo padrão de `confirmAction`/`promptText` já usados em `src/main.ts:1919,1944`): opções pt-BR "Projeto simples (.fw)" / "Projeto completo (.fwc)", botão cancelar/fechar ⇒ aborta sem gravar nem alterar o projeto (US1 cenário 3). Retornar a escolha (`'fw' | 'fwc' | null`)
- [ ] T008 [US1] Implementar estado de sessão e o fluxo de "Salvar" em `src/main.ts`: campos `currentSaveFormat: SaveFormat | null` e `openedFileHadEmbeddedAudio: boolean` ao lado de `currentFileHandle` (zerados em `handleNewShow` ~`:2005-2019` e em troca de projeto); reescrever `handleSaveFile` (~`:1849-1875`): formato `null` ⇒ diálogo T007 antes de gravar (cancelar ⇒ aborta, FR-004); encode COM blobs quando formato `'fwc'`, SEM quando `'fw'`; com handle ⇒ sobrescreve via `writeToFileHandle` (~`:1840-1847`) no formato corrente sem diálogo (FR-005); sem handle ⇒ download preservando a extensão do formato + toast discreto de "nova cópia baixada" (FR-006). Estender `triggerBrowserDownload` (`src/main.ts:1824-1836`, hoje força sufixo `.fw`) para respeitar a extensão recebida. Restrições citadas: data-model.md §3 (`currentSaveFormat`, `openedFileHadEmbeddedAudio`), contracts/fwc-save-formats.md §3.1–3.3, §4 (linha `src/main.ts:1825-1827`). Depende de T003, T006, T007
- [ ] T009 [US1] Migrar os call-sites de nome de arquivo para `buildSaveFilename(title, format)` de `src/show/SaveFormat.ts`: `src/main.ts:1856` (nome do handle no toast), `:1866` (fallback de download) e `:1880` (suggestedName do "Salvar como…"); atualizar `buildFwFilename` em `src/show/FwFormat.ts:1388-1396` para delegar à nova função com default `'fw'` (ou removê-la se não restarem call-sites — verificar com grep). Depende de T003, T008
- [ ] T010 [US1] Gate de browser do US1 (SC-001): dev server + sessão nomeada; asserções de DOM do diálogo no primeiro salvamento (aparece/cancela/aborta sem gravar), extensão do arquivo gravado por formato, "Salvar" subsequente sem diálogo; screenshots com caminhos reportados. Depende de T008, T009

**Checkpoint**: US1 funcional e testável de forma independente — MVP da feature

---

## Phase 4: User Story 2 - Projeto completo (.fwc): abrir em qualquer lugar sem reimportar músicas (Priority: P1)

**Goal**: `.fwc` é pacote autocontido: gravação embutindo todos os bytes do stash, abertura aceita `.fwc` em qualquer fluxo (picker/input/drop), reprodução sem importação manual; salvar `.fwc` com itens pendentes alerta antes (FR-002/FR-009/FR-016; US2 cenários 1–3).

**Independent Test**: show com N músicas no stash e blocos na timeline → salvar como `.fwc` → abrir em sessão limpa SEM os arquivos originais ⇒ stash integral + reprodução com áudio, zero importações; projeto sem camada de áudio salvo como `.fwc` reabre normalmente.

### Implementation for User Story 2

- [ ] T011 [US2] Aceitar `.fwc` na abertura em todos os fluxos: `src/ui/TopBar.ts:439` (`accept=".fw,.fwc"` no `<input id="tb-file-input">`), `src/ui/FileDropOverlay.ts:96` (validação de drop aceita `.fw` E `.fwc`), mensagens de erro de abertura em `src/main.ts:1985-1990` citando as duas extensões; `handleOpenFile` (~`:1942-1990`) já decodifica via `decodeFwFileWithBlobs` + repassa blobs (preservado pelo fix T006). Restrições citadas: contracts/fwc-save-formats.md §4 (linhas TopBar/FileDropOverlay), FR-009. Depende de T004, T006
- [ ] T012 [US2] Alerta de `.fwc` incompleto (FR-016/SC-010): antes de gravar `.fwc` (fluxos de T008 e do "Salvar como…" — T020), derivar do registro (`store.getAudioBlobs()`) os assets sem conteúdo (blob ausente ou `byteLength === 0` — invariante data-model.md §1.1) e, se houver, exibir diálogo listando os nomes pendentes com "Cancelar" (reimportar antes) ou "Prosseguir mesmo assim" (grava com itens marcados como pendentes) — nunca `.fwc` silenciosamente incompleto; reusar o padrão de diálogo estendido em T007 quando necessário. Restrições citadas: contracts/fwc-save-formats.md §3.5, data-model.md §1.1 + §3. Depende de T007, T008
- [ ] T013 [US2] Gate de browser do US2 (SC-002/SC-006): salvar `.fwc` com músicas → reabrir em sessão limpa sem os originais → stash integral + reprodução; editar (fogos/faixas/trims) → "Salvar" → `.fwc` sobrescrito com músicas atuais; cenário `.fwc` sem camada de áudio reabrindo normalmente; screenshots. Depende de T011, T012

**Checkpoint**: US2 funcional — `.fwc` autocontido ponta a ponta na UI

---

## Phase 5: User Story 3 - Projeto carregado mantém o formato do arquivo aberto (Priority: P1)

**Goal**: "Salvar" sobrescreve o arquivo aberto no formato dele sem perguntar, com handle de escrita quando o navegador suportar e fallback de download preservando a extensão; proteção contra perda silenciosa de áudio (FR-006/FR-014 + marcação visual de itens pendentes ao abrir `.fw` leve); legados v1–v9 intactos (US3 cenários 1–5).

**Independent Test**: abrir `.fwc` → editar → "Salvar" → mesmo arquivo sobrescrito continuando `.fwc`, sem diálogo; abrir `.fw` → idem; abrir `.fw` legado COM músicas → "Salvar" leve ⇒ confirmação de descarte com opção `.fwc`; abrir `.fw` leve sem originais ⇒ itens marcados como sem conteúdo no stash.

### Implementation for User Story 3

- [ ] T014 [US3] Abertura com handle de escrita + formato herdado: em `handleOpenFile` (`src/main.ts:1942-1990`, hoje zera `currentFileHandle` em `:1959`), quando `window.showOpenFilePicker` existir, usar o picker com `types` aceitando `.fw,.fwc` e guardar handle + `currentSaveFormat` derivado de `handle.name` (via `formatFromFileName`); fallback input/drop ⇒ sem handle, formato de `file.name`; definir `openedFileHadEmbeddedAudio` = decode retornou ≥ 1 blob com `byteLength > 0`; zerar ambos os estados em toda troca de projeto. Restrições citadas: data-model.md §3 (`currentSaveFormat`, `openedFileHadEmbeddedAudio`), contracts/fwc-save-formats.md §3.4, FR-006. Depende de T003, T011
- [ ] T015 [US3] Fallback de download preservando formato (FR-006): no "Salvar" sem handle ou com permissão revogada (hoje o fallback silencia em `src/main.ts:1860-1863`), gravar via `triggerBrowserDownload` com a extensão do formato corrente + toast discreto informando que uma nova cópia foi baixada em vez de sobrescrita no disco. Depende de T008, T014
- [ ] T016 [US3] Confirmação de descarte de áudio embutido (FR-014/SC-007): no "Salvar" em que `currentSaveFormat === 'fw'` E `openedFileHadEmbeddedAudio === true`, exibir ANTES de gravar diálogo (padrão T007) avisando que as músicas sairiam do arquivo, com "Continuar" ou "Salvar como .fwc" (esta última opção aciona o fluxo de "Salvar como…" pré-selecionado em `.fwc`); nunca perda silenciosa. Depende de T007, T014
- [ ] T017 [US3] Marcação visual de itens sem conteúdo no stash (FR-003/SC-010): `src/ui/AudioStashPanel.ts` — `render` (~`:210-255`, hoje desenha todos os itens iguais) passa a receber o conjunto de `assetIds` sem conteúdo, derivado em `src/main.ts` via `store.getAudioBlobs().get(asset.blobId)` ausente ou `byteLength === 0`; item pendente ganha classe `.stash-item-pending` + selo/ícone discreto + tooltip pt-BR "Sem conteúdo — reimporte o arquivo original para restaurar o áudio" (`src/style.css`, estilo minimalista da sidebar); drag para a timeline permanece permitido (bloco continua válido; conteúdo volta na reimportação por nome — regras 014). Restrições citadas: data-model.md §1.1 (invariante "sem conteúdo"), contracts/fwc-save-formats.md §1. Depende de T006, T011
- [ ] T018 [US3] Gate de retrocompatibilidade (FR-011/SC-005): rodar a matriz legada completa em `tests/unit/fw-format.test.ts` SEM edições no arquivo (verde) + abrir na UI um `.fw` legado v8/v9 com músicas e confirmar comportamento idêntico ao atual (gate de browser: abertura + reprodução + salvar sobrescrevendo no formato do legado). Depende de T014
- [ ] T019 [US3] Gate de browser do US3 (SC-003/SC-007/SC-009/SC-010): abrir `.fwc` → editar → "Salvar" mantém `.fwc` sem diálogo; abrir `.fw` legado com áudio → "Salvar" leve ⇒ confirmação de descarte (com opção `.fwc`); SC-009: abrir arquivo com áudio → "Salvar" imediato ⇒ bytes preservados (verificar tamanho/conteúdo do arquivo em disco); abrir `.fw` leve sem originais ⇒ stash com itens marcados; screenshots. Depende de T015, T016, T017

**Checkpoint**: US3 funcional — regra 3 completa + proteções contra perda de áudio

---

## Phase 6: User Story 4 - "Salvar como…" sempre pergunta formato e destino (Priority: P2)

**Goal**: em qualquer estado do projeto, "Salvar como…" pergunta formato (`.fw`/`.fwc`) e destino; a escolha vira o formato corrente dos "Salvar" seguintes (FR-007/FR-008; US4 cenários 1–2).

**Independent Test**: em projeto já salvo como `.fw`, "Salvar como…" → diálogo pergunta formato e destino; escolher `.fwc` em outro local ⇒ os dois arquivos coexistem e o próximo "Salvar" atinge o `.fwc`.

### Implementation for User Story 4

- [ ] T020 [US4] Reescrever `handleSaveFileAs` (`src/main.ts:1877-1940`) para SEMPRE perguntar formato + destino (FR-007): com `showSaveFilePicker` disponível, estender `types.accept` para as duas extensões (hoje só `.fw` — `:1893-1900`) e apresentar a escolha de formato (diálogo T007 antes ou via seleção de tipo do picker — decidir na implementação mantendo o diálogo como fonte da verdade pt-BR); fallback prompt (`:1919-1929`, hoje força `.fw` em `:1927-1929`) pergunta formato e anexa a extensão escolhida; a escolha vira `currentSaveFormat` (FR-008) e passa pelo alerta FR-016 quando `.fwc` com itens pendentes (T012); suggestedName via `buildSaveFilename` (T009). Restrições citadas: contracts/fwc-save-formats.md §3.5, §4 (linha `src/main.ts:1927-1929`), data-model.md §3. Depende de T007, T009, T012
- [ ] T021 [US4] Gate de browser do US4 (SC-004): "Salvar como…" a partir de cada estado (nunca salvo / salvo / carregado) ⇒ pergunta formato e destino em 100% das execuções; após escolha com formato diferente, o "Salvar" seguinte atinge o arquivo/local novo no formato recém-escolhido; screenshots. Depende de T020

**Checkpoint**: US4 funcional — mudança de formato explícita disponível em qualquer estado

---

## Phase 7: User Story 5 - Edição de áudio 100% via MCP/agente + bridge com música (Priority: P2)

**Goal**: toda a superfície de edição de áudio disponível via MCP (importar por caminho com duração real validada offline, camadas de áudio via `manage_layer` existente, posicionar/mover/aparar/excluir blocos, substituir stash, cascata de exclusão) e o bridge ao vivo transportando música/binário nos dois sentidos sem retransmitir tudo a cada edição leve (FR-013/FR-015; US5 cenários 1–4).

**Independent Test**: sessão MCP pura via stdio (sem navegador): importar `.mp3` por caminho → criar camada de áudio → posicionar blocos com trims → salvar como `.fwc` → reabrir e inspecionar: assets (com conteúdo), camadas, faixas e blocos idênticos; smoke stdio com contagem 19.

### Tests for User Story 5 (RED first)

- [ ] T022 [P] [US5] Criar `tests/unit/audio-metadata.test.ts` em VERMELHO (deve FALHAR antes de T023): `parseAudioMetadata(bytes, format)` com buffers sintéticos por formato — WAV (chunk `fmt `/`data` ⇒ duração exata), FLAC (`STREAMINFO` totalSamples/sampleRate), OGG (granule da última página), MP3 (header Xing/VBRI ⇒ exato; sem Xing ⇒ contagem de frames), M4A/AAC (`moov/mvhd`+`mdhd` ⇒ duration/timescale; ADTS ⇒ contagem de frames); casos corrompidos/truncados/vazios ⇒ `{ ok: false, message }` pt-BR no padrão de `DECODE_FAILURE_MESSAGE` (`src/audio/MusicPlayer.ts:26-27`). Restrições citadas: data-model.md §4 (`AudioMetadataOk`/`AudioMetadataErr`/`parseAudioMetadata`), research R4 (estratégia por formato)
- [ ] T023 [P] [US5] Estender `tests/unit/fw-file-access.test.ts` em VERMELHO (deve FALHAR antes de T025): guard de extensão aceita `.fw` E `.fwc` (outro ⇒ recusa citando as duas); `readFwFileFromDisk` devolve `audioBlobs` (`decodeFwFileWithBlobs`); `saveFwFileToDisk` grava COMPLETO para destino `.fwc` e LEVE para `.fw`; sobrescrita de `.fw` existente com áudio embutido ⇒ recusa sem `confirmAudioDiscard`, grava leve com true; `.fwc` com itens pendentes ⇒ recusa sem `allowIncompleteAudio`, grava com true. Restrições citadas: contracts/mcp-audio-parity.md §1, §2, §3, §7
- [ ] T024 [P] [US5] Estender `tests/unit/mcp-server-tools.test.ts` em VERMELHO (deve FALHAR antes de T027): tool `manage_audio` — as 6 ações (`import_asset`, `delete_asset`, `add_cue`, `move_cue`, `resize_trim`, `remove_cue`); `import_asset` com as 3 políticas `onNameConflict` (`copy` ⇒ "cópia N", `replace` ⇒ copy-on-write com trims clampados, `reject` ⇒ erro citando o nome); fora da allowlist/corrompido ⇒ erro estruturado pt-BR; schema SEM parâmetro de duração (duração só via parser offline); guards: camada errada (faixa de fogos), `MIN_AUDIO_BLOCK_SEC`, ocupação exclusiva; `get_pyrolab_catalog` com seção `audio` (allowlist, minBlockSec, políticas de conflito). Restrições citadas: contracts/mcp-audio-parity.md §4.1–§4.4, §7
- [ ] T025 [P] [US5] Estender `tests/unit/live-bridge.test.ts` e `tests/unit/mcp-bridge-client.test.ts` em VERMELHO (deve FALHAR antes de T030/T031): servidor — `POST /audio-blob` (auth obrigatória, `X-PyroLab-Blob-Id` vazio recusado), `GET /audio-blob/:blobId` (404 para desconhecido), `/state` devolvendo `knownBlobIds`, registro substituído em nova pareagem (`session_replaced`); cliente — push por diferença (segundo ciclo NÃO reenvia blob já conhecido; debounce de edição de fogos não toca o canal binário), pull pós-`show_update` (aplica + registra + decodifica; 404 ⇒ item fica pendente sem quebrar o apply). Restrições citadas: contracts/live-bridge-binary.md §2, §3, §4, §7

### Implementation for User Story 5

- [ ] T026 [US5] Criar `src/show/AudioMetadata.ts` (módulo puro — GREEN de T022): `parseAudioMetadata(bytes, format)` com parsers estruturais por formato conforme research R4 (WAV/FLAC/OGG exatos por cabeçalho; MP3 Xing/VBRI ou contagem de frames; M4A `moov/mdhd`; ADTS contagem de frames); integridade = parse estrutural + tamanho mínimo não-vazio; mensagens pt-BR. Consumido APENAS por `src/mcp/` (bundle web não importa). Restrições citadas: data-model.md §4. Depende de T022
- [ ] T027 [US5] Implementar guard `.fwc` + round-trip de blobs em disco em `src/mcp/FwFileAccess.ts`: `validateFwFilePath` aceita `.fw`/`.fwc` (hoje restringe a `.fw` — `:43-48`; mensagens citando as duas extensões); `readFwFileFromDisk` (~`:98`) usa `decodeFwFileWithBlobs` devolvendo `{ filePath, project, audioBlobs, bytesRead }`; `saveFwFileToDisk(project, filePath, overwrite, audioBlobs?)` codifica COM blobs para `.fwc` e SEM para `.fw` (hoje `:177` codifica sempre sem); checagens de descarte antes de gravar: destino `.fw` existente com áudio embutido ⇒ erro acionável sem `confirmAudioDiscard: true`; destino `.fwc` com sessão tendo itens pendentes ⇒ erro listando nomes sem `allowIncompleteAudio: true`. Escrita atômica (`.tmp` + rename, ~`:187-195`) preservada. Restrições citadas: contracts/mcp-audio-parity.md §1–§3. Depende de T023
- [ ] T028 [US5] Atualizar `src/mcp/ShowSession.ts` + wiring em `src/mcp/createMcpServer.ts` para os tools de arquivo: `loadProjectFromDisk(project, filePath, audioBlobs?)` repassa blobs ao `store.loadProject` (hoje `:548-552` chama sem); `save_fw_show`/`open_fw_show` ganha parâmetros opcionais `confirmAudioDiscard`/`allowIncompleteAudio` e descrições citando `.fw`/`.fwc` com a semântica leve/completo (FR-013). Depende de T027
- [ ] T029 [US5] Implementar a tool `manage_audio` em `src/mcp/createMcpServer.ts` + handlers de ação em `src/mcp/ShowSession.ts` (GREEN de T024): padrão de tool composta por ação (`manage_layer`/`manage_track`); `import_asset` (guard allowlist por extensão → `fs.readFile` → `parseAudioMetadata` (T026) → política `onNameConflict`: `copy` renomeia para "cópia N" + `store.importAudioAsset`; `replace` ⇒ `store.replaceAudioAssetContent` (`src/show/ShowStore.ts:1495-1529`); `reject` ⇒ erro acionável); `delete_asset` ⇒ `store.deleteAudioAsset` (cascata `:1564-1579`); `add_cue`/`move_cue`/`resize_trim`/`remove_cue` ⇒ `store.addAudioCue` (`:1644`) / `moveAudioCue` (`:1715`) / `resizeAudioCueTrim` (`:1840`) / `removeAudioCue` (`:1825`), convertendo recusas (`null`/false) em `McpDomainError INVALID_INPUT` pt-BR; `get_pyrolab_catalog` ganha seção `audio`. Guards cross-type de `add_cues`/`update_cues` contra camadas de áudio PERMANECEM intactos. Restrições citadas: contracts/mcp-audio-parity.md §4.1–§4.4. Depende de T024, T026
- [ ] T030 [US5] Batch de contagem + bundle MCP (convenção do repo — OBRIGATÓRIO antes de testar): atualizar `tests/unit/mcp-standalone.test.ts:67,110` para `expect(tools.tools.length).toBe(19)`; `PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp` + `npm run build:mcp` (regenera `dist-mcp/index.mjs` e `public/mcp/pyrolab-mcp.mjs`); smoke `python3 scripts/mcp-stdio-smoke.py --expect-tools 19` com live call de `manage_audio`. Depende de T028, T029
- [ ] T031 [US5] Implementar canal binário no servidor em `src/mcp/LiveBridgeServer.ts`: registro de sessão `Map<blobId, Uint8Array>` (substituído em nova pareagem — junto do estado atual ~`:359`); endpoint `POST /audio-blob` (octet-stream cru + header obrigatório `X-PyroLab-Blob-Id`, limite próprio generoso — NÃO o `MAX_BODY_BYTES` de 2 MB que segue restrito ao JSON de controle `:53`; sem timer de ack); `GET /audio-blob/:blobId` (octet-stream; 404 se ausente); auth `X-PyroLab-Token` idêntica ao restante; resposta do `/state` (~`:459-462`) ganha `knownBlobIds`; bytes recebidos alimentam o registro via passthrough `registerAudioBlob` do `ShowSession`. Restrições citadas: contracts/live-bridge-binary.md §2, §6. Depende de T025
- [ ] T032 [P] [US5] Implementar push por diferença + pull no cliente em `src/ui/McpBridgeClient.ts`: corpo do `/state` ganha `blobIds` (referenciados pelos assets locais) e compara com `knownBlobIds` da resposta ⇒ `POST /audio-blob` SOMENTE para faltantes (fire-and-forget com retry único; falha não derruba o controle — filosofia do catch em `:380-382`); `postState` continua codando SEM blobs (`:360`) e o debounce de 150 ms (~`:150,334-345`) não toca o canal binário; após aplicar `show_update` (`handleShowUpdateEvent` ~`:400-450`), identificar assets sem bytes locais e fazer `GET /audio-blob/:blobId` → `registerAudioBlob` → decodificar no `musicPlayer` (padrão do open — `src/main.ts:1963-1975`); 404 ⇒ item segue pendente sem erro fatal. `AiUndoSnapshot` (`:13-15`) inalterado. Restrições citadas: contracts/live-bridge-binary.md §3, §4. Depende de T025, T031
- [ ] T033 [US5] Invalidação do cache decodificado em apply remoto e undo da IA (FR-013 iv): `onApplyRemoteProject` (`src/main.ts:2208-2225`) e `handleUndoAiUpdate` (`src/main.ts:2021-2040`) passam a chamar `musicPlayer.dropCachedBuffer()` + redecodificar os assets com bytes disponíveis após o `loadProject` (espelho do open ~`:1963-1975`) — hoje nenhum dos dois invalida o cache. Depende de T032
- [ ] T034 [US5] Gates de validação do US5: (a) stdio puro — cenário US5 do quickstart.md passos 1–5 via cliente MCP (importar `.mp3` por caminho, camada de áudio, blocos com trims, `save_fw_show .fwc` → reabrir → inspecionar idêntico; recusas de descarte/incompleto); (b) gate de browser do bridge — pareamento app+MCP, agente importa música ⇒ aba faz pull e o item aparece COM conteúdo; editar fogos na UI (debounce) ⇒ nenhum blob retransmitido; "Desfazer" da IA ⇒ cache coerente; screenshots. Restrições citadas: contracts/mcp-audio-parity.md §7, contracts/live-bridge-binary.md §7, quickstart.md (cenário US5 + bridge). Depende de T030, T033

**Checkpoint**: US4 e US5 funcionais — paridade MCP completa + bridge com música

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: drift de documentação, inventário de hardcodes e validação final da feature.

- [ ] T035 [P] Corrigir drift de documentação/strings: grep repositório-afora pelas strings antigas (convenção do repo — fixar docs E descrições de código no mesmo batch): `README-MCP.md` e `public/mcp/install.md` (formatos `.fw`/`.fwc`, contagem 19 de tools, nova tool `manage_audio`), descriptions dos tools em `src/mcp/createMcpServer.ts` (`open_fw_show`/`save_fw_show` já atualizadas em T028 — verificar restantes), e regenerar bundle (`typecheck:mcp` + `build:mcp`) se houver mudança em código. Depende de T030
- [ ] T036 Verificação final da feature: rodar o checklist do quickstart.md de ponta a ponta em batch (`npm run build`, `npm test` completo com matriz legada sem edições, `typecheck:mcp` + `build:mcp`, `python3 scripts/mcp-stdio-smoke.py --expect-tools 19`); mapear SC-001..SC-010 e US1–US5 ao mecanismo que os verificou (automação vs browser gate nomeado) appendando a seção "## Registro de validação" em `specs/016-fwc-save-formats/quickstart.md` com números/screenshots e pendências honestas (cenários manuais não exercitados ficam explícitos). Depende de T010, T013, T019, T021, T034

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: nenhuma dependência — começar imediato
- **Foundational (Phase 2)**: depende do Setup — BLOQUEIA todas as user stories (FR-017 é pré-requisito declarado da spec; SaveFormat/contêiner são base de US1–US4)
- **User Stories (Phases 3–7)**: dependem da Foundational; US1→US2→US3 têm ordem recomendada por compartilhamento de `src/main.ts` (T008 precede T012/T015/T016; T014 precede T016–T019); US4 depende de T007/T009/T012; US5 é majoritariamente independente das fases 3–6 (arquivos `src/mcp/` + bridge), podendo rodar em paralelo após a Foundational, exceto T033 (depende do padrão de decode do open) e o gate T034b (depende de UI estável)
- **Polish (Phase 8)**: depende de todas as user stories desejadas

### User Story Dependencies

- **US1 (P1)**: após Foundational — sem dependência de outras stories (MVP)
- **US2 (P1)**: após Foundational + T007/T008 de US1 (diálogo e fluxo de salvar reusados por T012)
- **US3 (P1)**: após Foundational + partes de US1 (T008) — T014/T016/T017 encadeiam
- **US4 (P2)**: após US1 (T007, T009) e T012 de US2 (alerta FR-016 no "Salvar como…")
- **US5 (P2)**: após Foundational; interno: T022→T026, T023→T027→T028, T024→T029, T030 após T028/T029, T025→T031→T032→T033, T034 por último

### Within Each User Story

- Testes RED antes da implementação GREEN correspondente
- Domínio puro (`src/show/`, `src/mcp/`) antes de wiring DOM (`src/main.ts`, `src/ui/`)
- Core antes de integração; gate de browser por story antes do checkpoint

### Parallel Opportunities

- Phase 2: T002 ∥ T004 ∥ T005 (arquivos de teste diferentes); T003 e T006 sequenciais após seus REDs
- Phase 7: T022 ∥ T023 ∥ T024 ∥ T025 (quatro arquivos de teste distintos); T031 ∥ nada (T032 depende de T031 pelo contrato partilhado, apesar de arquivos diferentes)
- Após Foundational: US5 (trabalho `src/mcp/`) pode avançar em paralelo com US1–US4 (trabalho `src/main.ts`/`src/ui/`)

---

## Parallel Example: Phase 2 (Foundational)

```bash
# REDs independentes (arquivos de teste distintos) juntos:
Task: "T002 tests/unit/save-format.test.ts (SaveFormat)"
Task: "T004 tests/unit/fw-format.test.ts (semântica leve/completo)"
Task: "T005 tests/unit/show-store.test.ts (FR-017 loadProject)"

# Depois, GREENs em sequência curta:
Task: "T003 src/show/SaveFormat.ts"
Task: "T006 src/show/ShowStore.ts (fix loadProject)"
```

## Parallel Example: Phase 7 (User Story 5)

```bash
# Quatro REDs em paralelo (arquivos distintos):
Task: "T022 tests/unit/audio-metadata.test.ts"
Task: "T023 tests/unit/fw-file-access.test.ts"
Task: "T024 tests/unit/mcp-server-tools.test.ts"
Task: "T025 tests/unit/live-bridge.test.ts + mcp-bridge-client.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1: Setup (baseline verde)
2. Phase 2: Foundational (CRITICAL — bloqueia tudo; inclui o fix FR-017 que protege áudio em qualquer salvamento pós-abertura)
3. Phase 3: User Story 1 (diálogo de formato + memória + encode por formato)
4. **STOP and VALIDATE**: cenário US1 do quickstart independentemente

### Incremental Delivery

1. Setup + Foundational → fundação pronta (abertura já não zera áudio — valor imediato mesmo sem mais nada)
2. US1 → escolha de formato no primeiro salvamento (MVP demo)
3. US2 → `.fwc` autocontido (o valor declarado da feature)
4. US3 → regra 3 + proteções de descarte/pendência
5. US4 → "Salvar como…" completo
6. US5 → paridade MCP 100% + bridge com música (pode ser desenvolvido em paralelo das fases 3–6)
7. Polish → docs/bundle + validação final

### Notas

- Commit por tarefa (`T0NN: <resumo pt-BR>`) marcando `[X]` no mesmo lote; árvore limpa entre tarefas.
- Tarefas que tocam `src/show/` ou `src/mcp/` exigem `npm run build` + testes afetados verdes; mudanças de tools MCP exigem o batch T030-style (contagem 19 + bundle + smoke) no MESMO commit.
- Gates visuais (T010, T013, T019, T021, T034b) só `[X]` com verificação em browser real (sessão nomeada, asserções de DOM, screenshots reportados).
- A matriz legada v1–v9 nunca é editada; se quebrar, a causa é outra task — investigar antes de prosseguir.
