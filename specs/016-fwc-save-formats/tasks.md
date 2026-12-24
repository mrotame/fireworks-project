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
- **Sub-tasks de divisão**: T026, T029 e T031 foram divididas em sufixos de letra (T026a/T026b, T029a/T029b, T031a/T031b) por concentrarem escopo excessivo num único commit; dependências, ordem de execução e gates que as referenciam foram atualizados no mesmo lote. Nenhum artefato fora de tasks.md referencia essas IDs.
- **Branch**: `016-fwc-save-formats` já cortada de `main` @ `6217a15` (015 mesclada); sem coordenação de versão pendente.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Baseline verificado antes de qualquer edição. A branch já existe e o script de smoke MCP já está vendorizado no repo desde a feature 015 (`scripts/mcp-stdio-smoke.py`, suporta `--expect-tools`).

- [X] T001 Verificar baseline verde na branch `016-fwc-save-formats`: `PATH="$HOME/.local/node/bin:$PATH" npm run build` e `PATH="$HOME/.local/node/bin:$PATH" npm test` (passos 1–2 de specs/016-fwc-save-formats/quickstart.md); confirmar que `scripts/mcp-stdio-smoke.py` existe no repo e que a matriz legada v1–v9 em `tests/unit/fw-format.test.ts` está verde sem edições. Sem alteração de código.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Domínio puro (`src/show/`) — módulo de formato, semântica do contêiner leve/completo e o fix FR-017 de preservação de blobs na abertura. Pré-requisitos bloqueantes para TODAS as user stories (research R1/R2/R7; a spec chama o FR-017 de "pré-requisito obrigatório"). Toda lógica aqui é pura e testável sem DOM.

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase concluir.

- [X] T002 [P] Criar `tests/unit/save-format.test.ts` em VERMELHO (deve FALHAR antes de T003): `formatFromFileName` — `.fwc` ⇒ `'fwc'`, `.fw` ⇒ `'fw'`, case-insensitive, extensão desconhecida/vazia ⇒ `'fw'` (default); `buildSaveFilename(title, format)` — mesmo slug de `buildFwFilename` em `src/show/FwFormat.ts:1388-1396` (NFD, lowercase, `[^a-z0-9]+→'-'`, trim de hifens, slice 64) com sufixo da extensão do formato (`.fw`/`.fwc`) e fallback `show-pyrolab` para título vazio; `SAVE_FORMAT_EXTENSIONS` mapeia `'fw'→'.fw'`, `'fwc'→'.fwc'`. Restrições citadas: data-model.md §2 (`SaveFormat`, `SAVE_FORMAT_EXTENSIONS`, `formatFromFileName`, `buildSaveFilename`)
- [X] T003 Criar `src/show/SaveFormat.ts` (módulo puro — GREEN de T002): tipo `SaveFormat = 'fw' | 'fwc'`, `SAVE_FORMAT_EXTENSIONS`, `formatFromFileName(fileName)` e `buildSaveFilename(title, format)` generalizando o slug de `buildFwFilename` (`src/show/FwFormat.ts:1388-1396`) — a função antiga pode delegar à nova com default `'fw'` para não quebrar call-sites existentes até a migração (T009). Restrições citadas: data-model.md §2. Depende de T002
- [X] T004 [P] Estender `tests/unit/fw-format.test.ts` em VERMELHO/VERDE imediato (R1: o codec já suporta os dois caminhos — os testes NÃO devem exigir mudança de codec): round-trip LEVE — `encodeFwFile(project)` sem blobs ⇒ tabela de assets com metadados intactos (`id`/`name`/`format`/`durationSec`) e `byteLength = 0` por item; `decodeFwFileWithBlobs` ⇒ itens presentes com blob vazio cada um; round-trip COMPLETO — `encodeFwFile(project, blobs)` ⇒ bytes idênticos, decode + reencode bit a bit; matriz legada v1–v9 intocada e verde. Restrições citadas: contracts/fwc-save-formats.md §1 (semântica encode/decode por formato), §2 (retrocompat), §6 (testes normativos); data-model.md §1.1 `AudioAsset` (invariante "sem conteúdo" = blob ausente ou `byteLength === 0`)
- [X] T005 [P] Estender `tests/unit/show-store.test.ts` em VERMELHO (deve FALHAR antes de T006): `store.loadProject(loaded, audioBlobs)` preserva os blobs recebidos no registro vivo (hoje o `clear()` incondicional em `src/show/ShowStore.ts:658` apaga tudo); `store.loadProject(loaded)` SEM o parâmetro mantém o registro vivo intocado (crítico para undo da ponte e apply remoto — `src/main.ts:2028,2213` chamam sem blobs); `resetNew` continua limpando explicitamente (`src/show/ShowStore.ts:578`); SC-009 end-to-end: abrir `.fwc` com áudio → `encodeFwFile(store.getProject(), store.getAudioBlobs())` ⇒ bytes de áudio idênticos aos de entrada. Restrições citadas: data-model.md §1.3 (registro paralelo `ShowStore.audioBlobs`, substituição condicional ao parâmetro), contracts/fwc-save-formats.md §5 (FR-017 normativo)
- [X] T006 Implementar o fix FR-017 em `src/show/ShowStore.ts` (GREEN de T005): tornar a limpeza do registro de blobs condicional no fim de `loadProject` (~`:658`) — substituir o registro SOMENTE quando o parâmetro `audioBlobs` é fornecido (a atribuição `:586-588` já faz isso); sem parâmetro ⇒ registro vivo intocado; `resetNew` (~`:578`) mantém o clear explícito. Não tocar em mais nada do store. Restrições citadas: data-model.md §1.3, contracts/fwc-save-formats.md §5. Depende de T005

**Checkpoint**: Foundation ready — domínio puro de formato + contêiner validado + abertura preserva áudio; user stories podem começar

---

## Phase 3: User Story 1 - Escolha do formato no primeiro salvamento de um projeto novo (Priority: P1) 🎯 MVP

**Goal**: "Salvar" em projeto nunca salvo apresenta a escolha entre "Projeto simples (.fw)" e "Projeto completo (.fwc)" antes de gravar; a escolha vira o formato corrente e os "Salvar" seguintes sobrescrevem o mesmo arquivo no mesmo formato sem perguntar (FR-004/FR-005; US1 cenários 1–3).

**Independent Test**: criar projeto novo com fogos e músicas no stash → "Salvar" → diálogo de formato aparece; cancelar ⇒ nada gravado e projeto segue "nunca salvo"; escolher um formato ⇒ arquivo gravado com a extensão escolhida; "Salvar" de novo ⇒ nenhum diálogo, mesmo arquivo sobrescrito no mesmo formato.

### Implementation for User Story 1

- [X] T007 [US1] Reusar `ToastOverlay.chooseAction()` já existente (`src/ui/ToastOverlay.ts:137-205`) com um helper fino em `src/main.ts` (ou wrapper tipado `chooseSaveFormat` em `src/ui/ToastOverlay.ts`) para a escolha de formato: opções pt-BR "Projeto simples (.fw)" / "Projeto completo (.fwc)", cancelar/ESC/clique fora ⇒ `null` (aborta sem gravar nem alterar o projeto — US1 cenário 3). Retornar `'fw' | 'fwc' | null`. *(Não recriar modal do zero: `chooseAction` já implementa backdrop, ESC, foco e `aria-modal`.)* Restrições citadas: contracts/fwc-save-formats.md §3.1, research R9.
- [X] T008 [US1] Implementar estado de sessão e o fluxo de "Salvar" em `src/main.ts`: campos `currentSaveFormat: SaveFormat | null` e `openedFileHadEmbeddedAudio: boolean` ao lado de `currentFileHandle` (zerados em `handleNewShow` ~`:2005-2019` e em troca de projeto); reescrever `handleSaveFile` (~`:1849-1875`): formato `null` ⇒ diálogo T007 antes de gravar (cancelar ⇒ aborta, FR-004); encode COM blobs quando formato `'fwc'`, SEM quando `'fw'`; com handle ⇒ sobrescreve via `writeToFileHandle` (~`:1840-1847`) no formato corrente sem diálogo (FR-005); sem handle ⇒ download preservando a extensão do formato + toast discreto de "nova cópia baixada" (FR-006). Estender `triggerBrowserDownload` (`src/main.ts:1824-1836`, hoje força sufixo `.fw`) para respeitar a extensão recebida; o toast de erro do catch (~`src/main.ts:1872`, hoje "Não foi possível salvar o arquivo .fw.") deixa de citar `.fw` seco (inventário §4). Restrições citadas: data-model.md §3 (`currentSaveFormat`, `openedFileHadEmbeddedAudio`), contracts/fwc-save-formats.md §3.1–3.3, §4 (linha `src/main.ts:1825-1827`). Depende de T003, T006, T007
- [X] T009 [US1] Migrar os call-sites de nome de arquivo para `buildSaveFilename(title, format)` de `src/show/SaveFormat.ts`: `src/main.ts:1856` (nome do handle no toast), `:1866` (fallback de download) e `:1880` (suggestedName do "Salvar como…"); atualizar `buildFwFilename` em `src/show/FwFormat.ts:1388-1396` para **delegar** à nova função com default `'fw'` (**NÃO remover**: `tests/unit/fw-format.test.ts:674,677` testa `buildFwFilename` diretamente e a matriz legada não deve ser editada). Restrições citadas: data-model.md §2 (`buildSaveFilename`), contracts/fwc-save-formats.md §3.6 e §4 (linha `src/show/FwFormat.ts:1388-1396`). Depende de T003, T008
- [X] T010 [US1] Gate de browser do US1 (SC-001): dev server + sessão nomeada; asserções de DOM do diálogo no primeiro salvamento (aparece/cancela/aborta sem gravar), extensão do arquivo gravado por formato, "Salvar" subsequente sem diálogo; screenshots com caminhos reportados. Depende de T008, T009. **Gate executado (sessão `pyrolab-t010`, http://localhost:5199):** diálogo `role=dialog`/`aria-modal` com as 3 opções no primeiro Ctrl+S; cancelar ⇒ `__dl` vazio ere- pergunta; escolher `.fw` ⇒ download `novo-show.fw`; segundo Ctrl+S ⇒ sem diálogo + toast "Nova cópia baixada"; escolher `.fwc` ⇒ `novo-show.fwc`. Screenshots: /home/otame/.hermes/cache/scratch/t010-format-dialog.png e t010-save-toast.png

**Checkpoint**: US1 funcional e testável de forma independente — MVP da feature

---

## Phase 4: User Story 2 - Projeto completo (.fwc): abrir em qualquer lugar sem reimportar músicas (Priority: P1)

**Goal**: `.fwc` é pacote autocontido: gravação embutindo todos os bytes do stash, abertura aceita `.fwc` em qualquer fluxo (picker/input/drop), reprodução sem importação manual; salvar `.fwc` com itens pendentes alerta antes (FR-002/FR-009/FR-016; US2 cenários 1–3).

**Independent Test**: show com N músicas no stash e blocos na timeline → salvar como `.fwc` → abrir em sessão limpa SEM os arquivos originais ⇒ stash integral + reprodução com áudio, zero importações; projeto sem camada de áudio salvo como `.fwc` reabre normalmente.

### Implementation for User Story 2

- [X] T011 [US2] Aceitar `.fwc` na abertura em todos os fluxos e atualizar textos `.fw` do inventário: `src/ui/TopBar.ts:422` (atalho visual `.fw/.fwc`) e `:439` (`accept=".fw,.fwc"` no `<input id="tb-file-input">`), `src/ui/FileDropOverlay.ts:32` (título `"Solte o arquivo .fw ou .fwc..."`) e `:96` (validação de drop aceita `.fw` E `.fwc`), texto do popover MCP em `src/ui/TopBar.ts:324`, toasts de conexão em `src/ui/McpBridgeClient.ts:244,251`, toast de rejeição em `src/main.ts:414`, confirmação dirty em `src/main.ts:1946` e mensagens de erro de abertura em `src/main.ts:1985-1990` citando as duas extensões; `handleOpenFile` (~`:1942-1990`) já decodifica via `decodeFwFileWithBlobs` + repassa blobs (preservado pelo fix T006). Os textos `src/main.ts:1872`/`:1920-1921`/`:1937` ficam cobertos pelas reescritas de T008/T020. Restrições citadas: contracts/fwc-save-formats.md §4 (inventário ampliado — 15 pontos), FR-009. Depende de T004, T006
- [X] T012 [US2] Alerta de `.fwc` incompleto (FR-016/SC-010): antes de gravar `.fwc` (fluxos de T008 e do "Salvar como…" — T020), derivar do registro (`store.getAudioBlobs()`) os assets sem conteúdo (blob ausente ou `byteLength === 0` — invariante data-model.md §1.1) e, se houver, exibir diálogo listando os nomes pendentes com "Cancelar" (reimportar antes) ou "Prosseguir mesmo assim" (grava com itens marcados como pendentes) — nunca `.fwc` silenciosamente incompleto; reusar o padrão de diálogo estendido em T007 quando necessário. Restrições citadas: contracts/fwc-save-formats.md §3.5, data-model.md §1.1 + §3. Depende de T007, T008
- [X] T013 [US2] Gate de browser do US2 (SC-002/SC-006): salvar `.fwc` com músicas → reabrir em sessão limpa sem os originais → stash integral + reprodução; editar (fogos/faixas/trims) → "Salvar" → `.fwc` sobrescrito com músicas atuais; cenário `.fwc` sem camada de áudio reabrindo normalmente; observação qualitativa do tempo de abertura (`.fwc` vs `.fw` do build pré-feature — mesma ordem de grandeza, SC-006) no relatório do gate; screenshots. Depende de T011, T012. **Gate executado (sessão `pyrolab-t013`, http://localhost:5205):** fixture = camada de áudio + 3 músicas WAV importadas (8s/5s/20s) + 3 blocos na timeline + fogo Peony; 1º Ctrl+S → diálogo de formato → "Projeto completo (.fwc)" ⇒ download de 5.821.877 bytes (PYFW, overhead de só 545 bytes sobre os 5.821.332 de áudio = bytes embutidos); reload (sessão limpa) → abrir `.fwc` via `#tb-file-input` ⇒ toast de sucesso em ~0,26s (wall-clock c/ polling), stash integral (3 itens, nomes+durações corretos), 3 clipes restaurados com trims exatos, waveforms desenhadas a partir dos bytes decodificados (px não-vazios 3468/2236/5508 = decode OK sem os originais), Play Preview avançou a 2,4s (musica-a dispara em 2,0s) sem toast de erro; edição (Willow adicionado) → Ctrl+S ⇒ nova cópia `.fwc` (fallback de download headless sem File System Access handle — o caminho de sobrescrita com handle será exercido no gate T019) reaberta ⇒ Peony+Willow + stash/blocos intactos; `.fwc` só de fogos (236 bytes) reabre normalmente (Camada 1, sem modo áudio); SC-006: `.fw` leve do mesmo show = 614 bytes vs `.fwc` = 5,8MB, aberturas ambas sub-segundo — mesma ordem de grandeza (codec inalterado, R1). Screenshots: /home/otame/.hermes/cache/scratch/t013/t013-fwc-reaberto-stash-waveforms.png e t013-fixtures em /home/otame/.hermes/cache/scratch/t013/

**Checkpoint**: US2 funcional — `.fwc` autocontido ponta a ponta na UI

---

## Phase 5: User Story 3 - Projeto carregado mantém o formato do arquivo aberto (Priority: P1)

**Goal**: "Salvar" sobrescreve o arquivo aberto no formato dele sem perguntar, com handle de escrita quando o navegador suportar e fallback de download preservando a extensão; proteção contra perda silenciosa de áudio (FR-006/FR-014 + marcação visual de itens pendentes ao abrir `.fw` leve); legados v1–v9 intactos (US3 cenários 1–5).

**Independent Test**: abrir `.fwc` → editar → "Salvar" → mesmo arquivo sobrescrito continuando `.fwc`, sem diálogo; abrir `.fw` → idem; abrir `.fw` legado COM músicas → "Salvar" leve ⇒ confirmação de descarte com opção `.fwc`; abrir `.fw` leve sem originais ⇒ itens marcados como sem conteúdo no stash.

### Implementation for User Story 3

- [X] T014 [US3] Abertura com handle de escrita + formato herdado: no clique de `#tb-open-btn` (`src/ui/TopBar.ts:713-718`), delegar a um novo callback `onOpenFileRequest` em `src/main.ts` que, quando `window.showOpenFilePicker` existir, abre o picker **diretamente na user-activation do clique** (NÃO dentro de `handleOpenFile(file)`, pois lá o `<input type="file">` já executou!) com `types` aceitando `.fw,.fwc`; só depois checa `store.isDirty()` antes de aplicar o projeto; guarda handle + `currentSaveFormat` derivado de `handle.name` (via `formatFromFileName`). Fallback `<input type="file">` / drag-and-drop ⇒ `handleOpenFile(file)` sem handle, formato de `file.name`; definir `openedFileHadEmbeddedAudio` = decode retornou ≥ 1 blob com `byteLength > 0`; zerar ambos os estados em toda troca de projeto. Restrições citadas: data-model.md §3 (`currentSaveFormat`, `openedFileHadEmbeddedAudio`), contracts/fwc-save-formats.md §3.4, FR-006. Depende de T003, T011
- [X] T015 [US3] Fallback de download preservando formato (FR-006): no "Salvar" sem handle ou com permissão revogada (hoje o fallback silencia em `src/main.ts:1860-1863`), gravar via `triggerBrowserDownload` com a extensão do formato corrente + toast discreto informando que uma nova cópia foi baixada em vez de sobrescrita no disco. Depende de T008, T014 **Implementado no lote T007–T009 (commit bae8b83); gate de browser executado agora (sessão pyrolab-t013): handle com createWritable rejeitando (permissão revogada) + Ctrl+S ⇒ writeToFileHandle falha, handle é limpo, fallback grava download `novo-show (2).fwc` (614B, extensão do formato herdado) + toast "Nova cópia baixada: novo-show.fwc (o arquivo original não foi sobrescrito)"; bônus: alerta FR-016/T012 disparou corretamente antes (abertura de .fw leve com assets sem conteúdo)**
- [X] T016 [US3] Confirmação de descarte de áudio embutido (FR-014/SC-007): no "Salvar" em que `currentSaveFormat === 'fw'` E `openedFileHadEmbeddedAudio === true`, exibir ANTES de gravar diálogo (padrão T007) avisando que as músicas sairiam do arquivo, com "Continuar" ou "Salvar como .fwc" (esta última opção chama `handleSaveFileAs('fwc')` com `preselectedFormat`, evitando perguntar o formato de novo — **antecipa de T020 APENAS a assinatura opcional `preselectedFormat?: SaveFormat` + passthrough; o diálogo/pergunta de formato permanece em T020**, sem ela T016 não passa no gate de build verde por tarefa); nunca perda silenciosa. Restrições citadas: data-model.md §3 (`openedFileHadEmbeddedAudio`), contracts/fwc-save-formats.md §3.2 (FR-014). Depende de T007, T014 **Implementado + gate de browser executado (sessão pyrolab-t013): placeholder `void openedFileHadEmbeddedAudio` removido (T016 é o primeiro leitor); diálogo "As músicas sairiam do arquivo" com Continuar/Salvar como .fwc/Cancelar antes de qualquer gravação; handle .fw com áudio embutido (legado simulado via picker stub) + Ctrl+S ⇒ Cancelar aborta sem gravar; Continuar grava LEVE (614B PYFW) no handle; "Salvar como .fwc" passa preselectedFormat que semeia o nome sugerido (.fwc) e grava completo (5,8MB com áudio); .fwc com áudio NÃO dispara diálogo (grava 5,8MB direto). Flag zerada apenas em troca de show (handleNewShow/handleOpenFile), conforme data-model §3 — SC-007 "100% das tentativas"**
- [X] T017 [US3] Marcação visual de itens sem conteúdo no stash (FR-003/SC-010): `src/ui/AudioStashPanel.ts` — `render` (~`:210-255`, hoje desenha todos os itens iguais) passa a receber o conjunto de `assetIds` sem conteúdo, derivado em `src/main.ts` via `store.getAudioBlobs().get(asset.blobId)` ausente ou `byteLength === 0`; item pendente ganha classe `.stash-item-pending` + selo/ícone discreto + tooltip pt-BR "Sem conteúdo — reimporte o arquivo original para restaurar o áudio" (`src/style.css`, estilo minimalista da sidebar); drag para a timeline permanece permitido (bloco continua válido; conteúdo volta na reimportação por nome — regras 014). Restrições citadas: data-model.md §1.1 (invariante "sem conteúdo"), contracts/fwc-save-formats.md §1. Depende de T006, T011 **Implementado + gate de browser executado (sessão pyrolab-t013): `render(project, pendingAssetIds?)` novo parâmetro opcional; `syncAudioStashMode` deriva o conjunto do registro vivo de blobs a cada mudança de projeto (reimportação/undo atualizam a marcação sozinhos); CSS âmbar discreto (borda tracejada + badge "!" + ícone tingido) sobre o vocabulário existente do painel. Verificado: abrir .fw LEVE com 3 músicas sem originais ⇒ os 3 itens `.stash-item-pending` com tooltip exato; reimportar musica-a.wav via Substituir (diálogo de conflito 014) ⇒ marcação SOME só daquele item (FR-003). Screenshots: ~/.hermes/cache/scratch/t013/t017-stash-pending-marking.png e t017-stash-pos-substituicao.png. Build ✓ + 413 testes verdes**
- [X] T018 [US3] Gate de retrocompatibilidade (FR-011/SC-005): rodar a matriz legada completa em `tests/unit/fw-format.test.ts` SEM edições no arquivo (verde) + abrir na UI um `.fw` legado v8/v9 com músicas (fixture gerado conforme os pré-requisitos do quickstart.md — o app pós-feature não produz mais `.fw` com áudio) e confirmar comportamento idêntico ao atual (gate de browser: abertura + reprodução + salvar sobrescrevendo no formato do legado). Depende de T014 **Executado: matriz legada v1–v9 verde SEM edições (26/26 em fw-format.test.ts; diff da branch sobre main é puramente aditivo — apenas os +118 linhas da T004, zero remoções/alterações nos testes legados). Fixture gerado pela Opção A do quickstart (spec temporária do Vitest, NÃO commitada e removida em seguida): /tmp/legado-com-audio.fw = PYFW v9, 8.394 B, WAV sintético mono 8 kHz 0,5 s embutido (byteLength > 0 validado no decode). Gate de browser (sessão pyrolab-t013): abertura ⇒ 'Show "Legado com Audio" carregado com sucesso' + camada ♪ restaurada; item musica-a.wav no stash SEM marcação pendente (conteúdo presente); bloco na timeline com trecho 0.0s–0.5s; preview reproduz sem erros; salvar no formato do legado (corrente .fw herdado do nome) ⇒ confirmação de descarte FR-014 dispara e 'Continuar' grava a cópia leve (toast 'Nova cópia baixada: legado-com-audio.fw'). Build ✓ + 413 testes verdes**
- [X] T019 [US3] Gate de browser do US3 (SC-003/SC-007/SC-009/SC-010): abrir `.fwc` → editar → "Salvar" mantém `.fwc` sem diálogo; abrir `.fw` legado com áudio (fixture dos pré-requisitos do quickstart) → "Salvar" leve ⇒ confirmação de descarte (com opção `.fwc`); SC-009: abrir arquivo com áudio → "Salvar" imediato ⇒ bytes preservados (verificar tamanho/conteúdo do arquivo em disco); abrir `.fw` leve sem originais ⇒ stash com itens marcados; screenshots. Depende de T015, T016, T017 **Executado (sessão pyrolab-t013, 4 cenários): SC-003 — editado.fwc aberto + fogo adicionado + Ctrl+S ⇒ SEM diálogo, download novo-show (3).fwc 5.822.015 B PYFW; SC-007 — /tmp/legado-com-audio.fw (fixture real T018) aberto + Ctrl+S ⇒ diálogo 'As músicas sairiam do arquivo' com Continuar/Salvar como .fwc/Cancelar; SC-009 — binário do download verificado: musica-a.wav embutida íntegra (bytes originais presentes) + 3 marcadores RIFF = áudio preservado em disco após abrir→salvar imediato (regressão FR-017); SC-010 — .fw LEVE reaberto sem originais ⇒ 3 itens .stash-item-pending. Screenshots: ~/.hermes/cache/scratch/t013/t019-sc003-fwc-mantido.png, t019-sc007-descarte-legado.png, t019-sc010-stash-marcado.png. Build ✓ + 413 testes verdes**

**Checkpoint**: US3 funcional — regra 3 completa + proteções contra perda de áudio

---

## Phase 6: User Story 4 - "Salvar como…" sempre pergunta formato e destino (Priority: P2)

**Goal**: em qualquer estado do projeto, "Salvar como…" pergunta formato (`.fw`/`.fwc`) e destino; a escolha vira o formato corrente dos "Salvar" seguintes (FR-007/FR-008; US4 cenários 1–2).

**Independent Test**: em projeto já salvo como `.fw`, "Salvar como…" → diálogo pergunta formato e destino; escolher `.fwc` em outro local ⇒ os dois arquivos coexistem e o próximo "Salvar" atinge o `.fwc`.

### Implementation for User Story 4

- [X] T020 [US4] Reescrever `handleSaveFileAs(preselectedFormat?: SaveFormat)` (`src/main.ts:1877-1940`) para SEMPRE perguntar formato + destino (FR-007): usar o diálogo T007 como fonte única da verdade (pulado apenas quando `preselectedFormat` vier da confirmação FR-014 em T016); com `showSaveFilePicker` disponível, passar `types` **restrito apenas à extensão escolhida** (impede gravar conteúdo leve com `.fwc` ou vice-versa; se `handle.name` ainda assim tiver outra extensão, revalidar FR-014/FR-016 antes de gravar); fallback prompt (`:1919-1929`) usa a extensão escolhida — incluindo título/corpo em `:1920-1921` e o toast de erro do catch em `:1937` (hoje citam `.fw` seco; inventário §4); a escolha vira `currentSaveFormat` (FR-008) e passa pelo alerta FR-016 quando `.fwc` com itens pendentes (T012); suggestedName via `buildSaveFilename` (T009). Restrições citadas: contracts/fwc-save-formats.md §3.5, §4 (linha `src/main.ts:1927-1929`), data-model.md §3. Depende de T007, T009, T012 **Implementado: `handleSaveFileAs` agora abre SEMPRE com `chooseSaveFormat()` (pulado só via `preselectedFormat` da confirmação FR-014); a escolha vira `currentSaveFormat` (FR-008) antes de abrir o destino; `types` do picker restrito à extensão escolhida (`SAVE_FORMAT_EXTENSIONS[format]`); mismatch de extensão em `handle.name` ⇒ revalida FR-016 + descarte FR-014 antes de gravar; fallback prompt com título/corpo/toast neutro `.fw/.fwc` (inventário §4); encoding unificado no helper `encodeProjectForFormat(project, format)` compartilhado por "Salvar" e "Salvar como…" (FR-001/FR-002 nunca divergem); `confirmIncompleteFwcSave(format?)` com escopo por formato (`.fw` não dispara). Verificado no browser: picker recebe `types:[.fwc]`+`suggestedName novo-show.fwc` quando `.fwc` escolhido; `.fw` ⇒ `types:[.fw]`. Build ✓ + 413 testes verdes**
- [X] T021 [US4] Gate de browser do US4 (SC-004): "Salvar como…" a partir de cada estado (nunca salvo / salvo / carregado) ⇒ pergunta formato e destino em 100% das execuções; após escolha com formato diferente, o "Salvar" seguinte atinge o arquivo/local novo no formato recém-escolhido; screenshots. Depende de T020 **Executado (sessão pyrolab-t013, 3 estados): NUNCA SALVO — Ctrl+Shift+S ⇒ diálogo "Salvar show" com 3 opções + picker `.fw` (171B leve gravado no handle stub); SALVO — após "Salvar como .fw", Ctrl+S seguinte ⇒ SEM diálogo, grava 171B no handle novo, toast "Show salvo em novo-show.fw" (FR-008 ok); CARREGADO (.fwc editado.fwc) — "Salvar como…" ⇒ MAIS pergunta formato (não herda `.fwc` do aberto) + picker restringido a `.fw` com suggestedName `novo-show.fw`. Screenshots: ~/.hermes/cache/scratch/t013/t021-salvar-como-formato.png e t021-estado-carregado.png. Build ✓ + 413 testes verdes**

**Checkpoint**: US4 funcional — mudança de formato explícita disponível em qualquer estado

---

## Phase 7: User Story 5 - Edição de áudio 100% via MCP/agente + bridge com música (Priority: P2)

**Goal**: toda a superfície de edição de áudio disponível via MCP (importar por caminho com duração real validada offline, camadas de áudio via `manage_layer` existente, posicionar/mover/aparar/excluir blocos, substituir stash, cascata de exclusão) e o bridge ao vivo transportando música/binário nos dois sentidos sem retransmitir tudo a cada edição leve (FR-013/FR-015; US5 cenários 1–4).

**Independent Test**: sessão MCP pura via stdio (sem navegador): importar `.mp3` por caminho → criar camada de áudio → posicionar blocos com trims → salvar como `.fwc` → reabrir e inspecionar: assets (com conteúdo), camadas, faixas e blocos idênticos; smoke stdio com contagem 19.

### Tests for User Story 5 (RED first)

- [X] T022 [P] [US5] Criar `tests/unit/audio-metadata.test.ts` em VERMELHO (deve FALHAR antes de T026a/T026b): `parseAudioMetadata(bytes, format: AudioFormatId)` com buffers sintéticos por formato — WAV (chunk `fmt `/`data` + padding par/chunk `JUNK` antes de `fmt ` ⇒ duração exata), FLAC (`STREAMINFO` totalSamples de 36 bits / sampleRate), OGG (Vorbis granule/sampleRate E Opus granule/48000 menos `pre-skip`), MP3 (header Xing/VBRI com e sem tag ID3v2; sem Xing ⇒ ≥ 3 frames consecutivos válidos), M4A/AAC (`moov/mvhd`+`mdhd` v0 e v1, inclusive `moov` no final; ADTS ⇒ contagem de frames); casos corrompidos/truncados/vazios ⇒ `{ ok: false, message }` pt-BR no padrão de `DECODE_FAILURE_MESSAGE` (`src/audio/MusicPlayer.ts:26-27`). Restrições citadas: data-model.md §4 (`AudioMetadataOk`/`AudioMetadataErr`/`parseAudioMetadata`), research R4 (estratégia por formato) **RED verificado: módulo `src/show/AudioMetadata.ts` inexistente ⇒ suíte falha na resolução do import (`npx vitest run tests/unit/audio-metadata.test.ts` → 1 failed). Cobertura: 5 formatos × casos exatos/grandiosos (FLAC >2^32 via BigInt, mvhd v1 64-bit, granule OGG 26.4M samples) + corrompidos/truncados/vazios por formato; builders sintéticos de contêiner real (RIFF+JUNK ímpar, STREAMINFO 36 bits, OggS pages com segment table, ID3v2 synchsafe, Xing/Info flags, VBRI no offset fixo +36 big-endian conforme Windszus, ADTS 7 bytes AAC-LC@44.1k, BMFF moov non-faststart)**
- [ ] T023 [P] [US5] Estender `tests/unit/fw-file-access.test.ts` em VERMELHO (deve FALHAR antes de T027): guard de extensão aceita `.fw` E `.fwc` (outro ⇒ recusa citando as duas); `readFwFileFromDisk` devolve `audioBlobs` (`decodeFwFileWithBlobs`); `saveFwFileToDisk` grava COMPLETO para destino `.fwc` e LEVE para `.fw`; sobrescrita de `.fw` existente com áudio embutido ⇒ recusa sem `confirmAudioDiscard`, grava leve com true; `.fwc` com itens pendentes ⇒ recusa sem `allowIncompleteAudio`, grava com true. Restrições citadas: contracts/mcp-audio-parity.md §1, §2, §3, §7
- [ ] T024 [P] [US5] Estender `tests/unit/mcp-server-tools.test.ts` em VERMELHO (deve FALHAR antes de T029a/T029b): tool `manage_audio` — as 6 ações (`import_asset`, `delete_asset`, `add_cue`, `move_cue`, `resize_trim`, `remove_cue`); `import_asset` com `.opus`/`.aac` (via `detectAudioFile`) e as 3 políticas `onNameConflict` (`copy` ⇒ `"<base> cópia N.<ext>"`, `replace` ⇒ copy-on-write com trims clampados, `reject` ⇒ erro citando o nome); fora da allowlist/corrompido ⇒ erro estruturado pt-BR; schema SEM parâmetro de duração (duração só via parser offline); guards: camada errada (faixa de fogos), `MIN_AUDIO_BLOCK_SEC`, **ocupação exclusiva no `add_cue` (`TRACK_OVERLAP`)**, detecção de movimento bloqueado no `move_cue`; `inspect_show` retorna `audioCues[]` e `audioAssets[].hasContent`; `get_pyrolab_catalog` com seção `audio` (allowlist, minBlockSec, políticas de conflito). Restrições citadas: contracts/mcp-audio-parity.md §4.1–§4.5, §7
- [ ] T025 [P] [US5] Estender `tests/unit/live-bridge.test.ts` e `tests/unit/mcp-bridge-client.test.ts` em VERMELHO (deve FALHAR antes de T031a/T031b/T032): servidor — `POST /audio-blob` (auth obrigatória, `X-PyroLab-Blob-Hash` vazio/inválido recusado), `GET /audio-blob/:blobHash` (404 para desconhecido), preflight `OPTIONS` libera `X-PyroLab-Blob-Hash` em `Access-Control-Allow-Headers`, `/state` devolve `knownBlobHashes` e reconcilia `audioManifest` com os `blob-fw-*` gerados pelo decode, `syncToBrowser` envia `fwBase64` **LEVE** (sem bytes de áudio no SSE) + `audioManifest`, reconexão/nova pareagem **não** apaga áudio da `ShowSession`; cliente — push por diferença via `audioManifest`/`blobHash` (segundo ciclo NÃO reenvia hash conhecido; debounce de edição de fogos não toca o canal binário), pull pós-`show_update` reconcilia por `assetId`/`blobHash` (reaproveita bytes locais sem GET; baixa/decodifica apenas faltantes; 404 ⇒ item fica pendente sem quebrar o apply). Restrições citadas: contracts/live-bridge-binary.md §2, §3, §4, §7

### Implementation for User Story 5

- [X] T026a [US5] Criar `src/show/AudioMetadata.ts` — parte 1 de 2 (GREEN parcial de T022): módulo puro com parsers estruturais de contêineres WAV/FLAC/M4A conforme research R4 — WAV (chunk `fmt `/`data` + padding par/chunk `JUNK` antes de `fmt `); FLAC (`STREAMINFO` totalSamples de 36 bits com `BigInt`/sampleRate); M4A/AAC (`moov` em qualquer posição incluindo no fim + `mvhd`/`mdhd` versão 0 (32-bit) e versão 1 (64-bit); ADTS ⇒ contagem de frames). Integridade = parse estrutural + tamanho mínimo não-vazio; mensagens pt-BR. Consumido APENAS por `src/mcp/` (bundle web não importa). Depende de T022 **Implementado: `parseAudioMetadata(bytes, format)` com dispatch por formato; WAV caminha chunks RIFF com padding ímpar (JUNK) e usa byteRate do fmt (fallback cálculo sampleRate×channels×bits/8); FLAC lê STREAMINFO empacotado em 64 bits via BigInt (sampleRate nos 20 bits altos, totalSamples nos 36 baixos — sem drift float >2^32); M4A/AAC faz walk de boxes ISO BMFF recursivo (containers moov/trak/mdia/minf/stbl/udta, limite de profundidade 8) achando mvhd primeiro e mdhd em trak>mdia como fallback, com mediaHeaderDuration v0/v1; ADTS valida syncword 0xFFF0, extrai freqIndex/frameLength (bits 30..42) e conta frames ×1024/sampleRate com guard de taxas mistas. OGG/MP3 permanecem RED (stub pt-BR) até T026b. Bugs de teste corrigidos no caminho: bmffBox tinha ordem invertida (id antes do tamanho — BMFF é tamanho primeiro) e mdhd sem box header no builder; helpers de teste ADTS/VBRI/Xing ajustados (frame 384 B = header+32 side info+tag). Build ✓; suíte: 12/20 do arquivo verde (WAV×3, FLAC×3, M4A/BMFF×5, ADTS×1), 8 vermelhos = escopo T026b**
- [ ] T026b [US5] Completar `src/show/AudioMetadata.ts` — parte 2 de 2 (GREEN restante de T022): parsers de formatos comprimidos conforme research R4 — OGG (Vorbis granule/sampleRate E Opus granule/48000 menos `pre-skip`) e MP3 (pulando ID3v2 synchsafe + header Xing/VBRI com e sem tag; sem Xing ⇒ ≥ 3 frames consecutivos válidos); casos corrompidos/truncados/vazios ⇒ `{ ok: false, message }` pt-BR no padrão de `DECODE_FAILURE_MESSAGE` (`src/audio/MusicPlayer.ts:26-27`). Depende de T026a. Restrições citadas: data-model.md §4
- [ ] T027 [US5] Implementar guard `.fwc` + round-trip de blobs em disco em `src/mcp/FwFileAccess.ts`: `validateFwFilePath` aceita `.fw`/`.fwc` (hoje restringe a `.fw` — `:43-48`; mensagens citando as duas extensões); `readFwFileFromDisk` (~`:98`) usa `decodeFwFileWithBlobs` devolvendo `{ filePath, project, audioBlobs, bytesRead }`; `saveFwFileToDisk(project, filePath, overwrite, audioBlobs?)` codifica COM blobs para `.fwc` e SEM para `.fw` (hoje `:177` codifica sempre sem); checagens de descarte antes de gravar: destino `.fw` existente com áudio embutido ⇒ erro acionável sem `confirmAudioDiscard: true`; destino `.fwc` com sessão tendo itens pendentes ⇒ erro listando nomes sem `allowIncompleteAudio: true`. Escrita atômica (`.tmp` + rename, ~`:187-195`) preservada. Restrições citadas: contracts/mcp-audio-parity.md §1–§3. Depende de T023
- [ ] T028 [US5] Atualizar `src/mcp/ShowSession.ts`, `src/show/ShowDiagnostics.ts` + wiring em `src/mcp/createMcpServer.ts` para arquivos, inspeção e encoding leve: `loadProjectFromDisk(project, filePath, audioBlobs?)` repassa blobs ao `store.loadProject` (hoje `:548-552` chama sem); `isUntouchedEmptyDraft()` (`:533-535`) considera também `audioAssets`/`audioCues`; criar `encodeToFwBase64Light()` (sem blobs, para o bridge SSE — `syncToBrowser`) mantendo `encodeToFwBase64()` explícito; `inspectShow` (`src/show/ShowDiagnostics.ts:320-332`) recebe `audioBlobs` opcional para expor `audioAssets[].hasContent` e inclui `audioCues[]` (ids/trackIds/assetIds/startTime/trims/durationSec); `save_fw_show`/`open_fw_show` ganham `confirmAudioDiscard`/`allowIncompleteAudio` e descrições `.fw`/`.fwc` (FR-013). Restrições citadas: contracts/mcp-audio-parity.md §4.4 e §5, data-model.md §5. Depende de T027
- [ ] T029a [US5] Registrar a tool `manage_audio` em `src/mcp/createMcpServer.ts` (padrão de tool composta por ação, como `manage_layer`/`manage_track`) + handlers de ASSETS em `src/mcp/ShowSession.ts` (GREEN parcial de T024): `import_asset` (reusar `detectAudioFile` de `src/show/AudioStash.ts:86-120` para `.opus`/`.aac`/allowlist/`MAX_AUDIO_NAME_LEN` → `fs.readFile` → `parseAudioMetadata` (T026a/T026b) → política `onNameConflict`: `copy` usa `generateCopyName` + `store.importAudioAsset`; `replace` ⇒ `store.replaceAudioAssetContent` (`src/show/ShowStore.ts:1495-1529`); `reject` ⇒ erro acionável citando o nome); fora da allowlist/corrompido ⇒ erro estruturado pt-BR; schema SEM parâmetro de duração (duração só via parser offline); `delete_asset` ⇒ `store.deleteAudioAsset` (cascata `:1564-1579`); toda ação mutadora chama `session.bumpRevision('mcp')`; `get_pyrolab_catalog` ganha seção `audio` (allowlist, minBlockSec, políticas de conflito). Restrições citadas: contracts/mcp-audio-parity.md §4.1–§4.5, §7. Depende de T024, T026a/T026b
- [ ] T029b [US5] Handlers de CUES da tool `manage_audio` em `src/mcp/ShowSession.ts` (GREEN restante de T024): `add_cue` ⇒ **verificar sobreposição antes de chamar `store.addAudioCue` (`:1644`, que não checa `hasAudioTrackOverlap`!)** recusando com `McpDomainError('TRACK_OVERLAP', ...)` pt-BR; `move_cue` ⇒ `store.moveAudioCue` (`:1715`) comparando posição antes/depois (quando bloqueado retorna o `cue` inalterado, não `null` — `:1769-1772`) para retornar `{ cue, moved, snapped, blocked }`; `resize_trim`/`remove_cue` ⇒ `resizeAudioCueTrim` (`:1840`) / `removeAudioCue` (`:1825`); guards de camada errada (faixa de fogos) e `MIN_AUDIO_BLOCK_SEC`; Guards cross-type de `add_cues`/`update_cues` contra camadas de áudio PERMANECEM intactos em comportamento — mas a mensagem pt-BR em `src/mcp/ShowSession.ts:1380` ("...criado apenas pela interface web.") passa a citar `manage_audio` (contract §4.5). Restrições citadas: contracts/mcp-audio-parity.md §4.1–§4.5, §7. Depende de T029a
- [ ] T030 [US5] Batch de contagem + bundle MCP (convenção do repo — OBRIGATÓRIO antes de testar): atualizar `tests/unit/mcp-standalone.test.ts:67,110` para `expect(tools.tools.length).toBe(19)`; `PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp` + `npm run build:mcp` (regenera `dist-mcp/index.mjs` e `public/mcp/pyrolab-mcp.mjs`); smoke `python3 scripts/mcp-stdio-smoke.py --expect-tools 19` com live call de `manage_audio`. Depende de T028, T029a/T029b
- [ ] T031a [US5] Implementar os endpoints binários no servidor em `src/mcp/LiveBridgeServer.ts` — parte 1 de 2 (GREEN parcial de T025): adicionar `X-PyroLab-Blob-Hash` em `Access-Control-Allow-Headers` (`:240-243` — obrigatório para preflight CORS); usar `session.store.audioBlobs` como **fonte única da verdade** (hash SHA-256 via `node:crypto` cacheado em `WeakMap<Uint8Array, string>`) + staging transitório `Map<blobHash, Uint8Array>` para uploads pré-`/state` (reconexão/`session_replaced` **nunca** apaga áudio da `ShowSession`); endpoint `POST /audio-blob` (octet-stream cru + header obrigatório `X-PyroLab-Blob-Hash` 64 hex, limite próprio generoso — NÃO o `MAX_BODY_BYTES` de 2 MB que segue restrito ao JSON de controle `:53`; sem timer de ack); `GET /audio-blob/:blobHash` (octet-stream; 404 se ausente); auth `X-PyroLab-Token` idêntica ao restante. Restrições citadas: contracts/live-bridge-binary.md §2, §6. Depende de T025, T028
- [ ] T031b [US5] Reconciliação `/state` + sync leve no servidor em `src/mcp/LiveBridgeServer.ts` — parte 2 de 2 (GREEN restante de T025): `/state` reconcilia `audioManifest` pelo `assetId` com os `blob-fw-*` gerados pelo decode e devolve `knownBlobHashes`; `syncToBrowser()` (encode em `:580`) **MUST** usar `session.encodeToFwBase64Light()` (sem bytes de áudio no SSE!) e anexar `audioManifest`. Restrições citadas: contracts/live-bridge-binary.md §3–§4, §6. Depende de T031a
- [ ] T032 [US5] Implementar push por diferença + pull/reconciliação no cliente em `src/ui/McpBridgeClient.ts`: estender `FetchLike` (`:35-38`) com `.json()` e `.arrayBuffer()` (e mocks correspondentes); corpo do `/state` ganha `audioManifest: Array<{ assetId, blobHash, byteLength }>` (SHA-256 via `crypto.subtle.digest` cacheado em `WeakMap<Uint8Array, string>`) e compara com `knownBlobHashes` da resposta ⇒ `POST /audio-blob` (`X-PyroLab-Blob-Hash`) SOMENTE para faltantes (fire-and-forget com retry único; falha não derruba o controle — filosofia do catch em `:380-382`); `postState` continua codando SEM blobs (`:360`) e o debounce de 150 ms (~`:150,334-345`) não toca o canal binário; após aplicar `show_update` (`handleShowUpdateEvent` ~`:400-450`), reconciliar `audioManifest` pelo `assetId`/`blobHash` (reaproveitar bytes já locais sem GET; `GET /audio-blob/:blobHash` apenas para faltantes → `registerAudioBlob(asset.blobId, bytes)` → decodificar no `musicPlayer`); 404 ⇒ item segue pendente sem erro fatal. `AiUndoSnapshot` (`:13-15`) inalterado. Restrições citadas: contracts/live-bridge-binary.md §3, §4. Depende de T025, T031a/T031b
- [ ] T033 [US5] Invalidação **seletiva** do cache decodificado em apply remoto e undo da IA (FR-013 iv): `onApplyRemoteProject` (`src/main.ts:2208-2225`) e `handleUndoAiUpdate` (`src/main.ts:2021-2040`) sincronizam `musicPlayer` comparando `blobHash`/`blobId` por `assetId` — `dropCachedBuffer(assetId)` para assets removidos ou alterados (redecodificando os alterados quando há bytes), preservando intactos os buffers de músicas inalteradas em vez de dropar/redecodificar tudo a cada edição de fogos da IA. Restrições citadas: contracts/live-bridge-binary.md §5 (FR-013 iv), data-model.md §6. Depende de T032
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
- **US5 (P2)**: após Foundational; interno: T022→T026a→T026b, T023→T027→T028, T024→T029a→T029b, T030 após T028/T029a/T029b, T025→T031a→T031b→T032→T033, T034 por último

### Within Each User Story

- Testes RED antes da implementação GREEN correspondente
- Domínio puro (`src/show/`, `src/mcp/`) antes de wiring DOM (`src/main.ts`, `src/ui/`)
- Core antes de integração; gate de browser por story antes do checkpoint

### Parallel Opportunities

- Phase 2: T002 ∥ T004 ∥ T005 (arquivos de teste diferentes); T003 e T006 sequenciais após seus REDs
- Phase 7: T022 ∥ T023 ∥ T024 ∥ T025 (quatro arquivos de teste distintos); T026a/T026b e T031a/T031b são sequenciais entre si (mesmo arquivo); T032 depende de T031b pelo contrato partilhado, apesar de arquivos diferentes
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
- T016 antecipa de T020 apenas a assinatura opcional `preselectedFormat?: SaveFormat` de `handleSaveFileAs` (passthrough mínimo para o gate de build verde); a reescrita completa do "Salvar como…" permanece em T020.
- Divisões aplicadas: cada sub-task (T026a/b, T029a/b, T031a/b) é um commit próprio (`T026a: <resumo pt-BR>` etc.); os REDs correspondentes (T022/T024/T025) permanecem únicos e cobrem o GREEN das duas partes.