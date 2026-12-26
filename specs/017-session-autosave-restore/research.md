# Research: Autosave de Sessão e Restauração ao Reabrir (017)

Nenhum NEEDS CLARIFICATION remanescente no Technical Context — todas as decisões abaixo derivam do código existente do repo e de padrões estabelecidos de navegador. Sem pesquisa externa necessária.

## D1 — Mecanismo de armazenamento local

- **Decision**: IndexedDB (API nativa, assíncrona), banco único `pyrolab-session` com um object store `session`.
- **Rationale**: o payload inclui bytes de áudio importados (dezenas de MB possíveis); localStorage tem limite ~5 MB e é síncrono (bloqueia a main thread — viola SC-005); IndexedDB é assíncrono, tem capacidade muito maior e é suportado em Chrome/Firefox Linux sem flags. Sem biblioteca: o adaptador é pequeno (~100 linhas).
- **Alternatives considered**: localStorage (rejeitado: tamanho + síncrono); Cache API (rejeitada: pensada para responses HTTP, sem índice/limpeza natural); OPFS (rejeitada: mais complexa que IndexedDB para um único record).

## D2 — Formato do payload do cache

- **Decision**: reutilizar `encodeFwFile(project, audioBlobs)` / `decodeFwFileWithBlobs(buffer)` de `src/show/FwFormat.ts` (formato `.fw` v9) como bytes do cache; envolver em um envelope mínimo `{ schemaVersion: 1, savedAt: ISO string, fw: ArrayBuffer }`.
- **Rationale**: o encoder v9 já cobre 100% do estado autoral (camadas, faixas, cues com seeds/cores/trajetórias/profundidades, configurações, stash e blocos de áudio com bytes embutidos) e é exaustivamente testado (`tests/unit/fw-format.test.ts`); decoder já aceita v1–v9 (tolerância a caches gravados por versões mais antigas do app). Evita um segundo formato serializado a manter.
- **Alternatives considered**: JSON snapshot do `ShowProject` + blobs à parte (rejeitado: duplicaria lógica de serialização, áudio binary exigiria encoding base64 ~33% maior); novo formato dedicado (rejeitado: manutenção duplicada sem ganho).

## D3 — Gatilho de gravação (dirty tracking + `pendingSave`)

- **Decision**: assinar `store.subscribe(...)` e rastrear um contador monotônico `authorialRevision` no `ShowStore` (incrementado em `touch()`, nunca em `updateView(..., false)` ou `toggleLayerCollapsed()`). Somente quando `authorialRevision` avançar em relação à última revisão vista, o agendador marca `pendingSave = true` e reseta o debounce de ~1000 ms (evita regravar em navegação/scrubbing quando `dirty` já está `true`). Quando o timer dispara, a gravação usa `pendingSave` (não relê `store.isDirty()`), evitando perder edições feitas `< 1 s` antes de um salvamento manual (`store.markSaved()` zera `dirty`). Todos os fluxos de salvar `.fw`/`.fwc` (`handleSaveFile`/Save As, 4 chamadas a `store.markSaved()` em `src/main.ts`) aguardam eventual `write()` em voo e fazem flush do `pendingSave` antes de `markSaved()`. Eventos não autorais (`loadProject`, `resetNew`, `updateView`, `toggleLayerCollapsed`) nunca agendam gravação (`resetNew` e `loadProject` cancelam qualquer `pendingSave` pendente e realinham `lastSeenAuthorialRevision`). Em `pagehide`/`visibilitychange→hidden`, tentar flush em melhor esforço — sem prometer garantia absoluta de conclusão de `IDBTransaction` grande durante o fechamento da aba.
- **Rationale**: `ShowStore.dirty` ainda é a fonte canônica de "houve alteração autoral", mas `markSaved()` e `toggleLayerCollapsed()` têm semânticas que conflitam com o debounce puro. O `pendingSave` + flush explícito preserva FR-003, evita perda em `Ctrl+S` → fechar e garante que `encodeFwFile` não rode a cada frame de arrasto na timeline (SC-005).
- **Alternatives considered**: checar apenas `store.isDirty()` quando o debounce dispara (rejeitado: race condition com `markSaved()` em `< 1 s`); gravar em toda mutação sem debounce (rejeitado: encode+IDB em arrasto contínuo — risco SC-005).

## D4 — Estado visual da interface no cache e na restauração

- **Decision**: o payload `.fw` pode conter o estado de visão (`project.view`) e `layer.collapsed`, mas a política OBRIGA reset ao padrão na restauração (clarificação 2026-12-24 Q2=A): ao restaurar, `project.view` é substituído pelo view padrão e `layer.collapsed` é definido como `false` em todas as camadas antes do carregamento. Além disso, `ShowStore.toggleLayerCollapsed()` não deve marcar `dirty = true` (ou o autosave deve ignorar emits causados apenas por recolher/expandir camada).
- **Rationale**: mantém o encoder `.fw` sem ramificações e honra integralmente a decisão registrada na spec, evitando tanto restaurar camadas recolhidas quanto gravar cache quando o usuário só recolheu uma camada.
- **Alternatives considered**: stripping do view/collapsed no encode (rejeitado: tocaria o encoder compartilhado com `.fw`).

## D5 — Oferta na abertura e comportamento da escolha

- **Decision**: no boot (`main.ts`), bloquear edição enquanto lê o record; se existir payload válido E `isProjectNonEmpty(loaded)` for verdadeiro (ignora `createdAt`/`updatedAt`/`view`/`layer.collapsed`), abrir diálogo modal bloqueante de escolha (helper dedicado em `ToastOverlay` sem estilo `tb-btn-danger` e sem fechamento/confirmação por `Escape`, clique fora ou `Enter`) com **"Restaurar última sessão"** (primária) e **"Começar do zero"** (secundária). Restaurar = reaproveitar o `{ project: loaded, audioBlobs }` já decodificado no boot (sem decode duplo) → reset de `project.view` e `layer.collapsed` → reutilizar o pipeline completo de abertura de `handleOpenFile` (`engine.reset()`, `musicPlayer.dropCachedBuffer()`, limpeza de `lastCachedAudioBytesByAssetId`, `store.loadProject(loaded, audioBlobs)`, decodificação assíncrona `musicPlayer.decode`/`cacheBuffer` + `timeline.render`, `clearTransientLayerUiStates()`, `undoHistory.clear()` e `syncEngineAndSidebarFromProject()`). Começar do zero (e também `handleNewShow()` confirmado) = `clear()` do record + projeto default.
- **Rationale**: um modal realmente bloqueante impede edição antes da decisão e elimina o risco de `ESC`/clique fora do `confirmAction` apagar o cache por engano. Reaproveitar o helper de `handleOpenFile` garante que os áudios restaurados toquem normalmente. A checagem pelo conteúdo decodificado (e não por comparação de `savedAt` com o timestamp do boot atual) evita falso negativo, já que qualquer sessão anterior tem `savedAt` anterior ao boot atual.
- **Alternatives considered**: reutilizar `confirmAction()` existente (rejeitado: botão primário vermelho `tb-btn-danger` e `ESC`/backdrop resolvem `false`); comparar `savedAt > defaultProject.createdAt` (rejeitado: logicamente sempre falso na reabertura); banner não bloqueante (rejeitado: conflita com a escolha "antes de qualquer edição").

## D6 — Cache inválido, corrompido e cota excedida

- **Decision**: decode que lançar erro ⇒ apagar o record e abrir em estado padrão silenciosamente (FR-007). `QuotaExceededError` na escrita ⇒ manter cache anterior intacto (não gravar parcial), emitir aviso único por sessão (`quotaWarned`) via toast sugerindo salvamento manual `.fw`/`.fwc` (FR-008).
- **Rationale**: abertura nunca pode quebrar por cache; escrita falha não deve destruir o último bom snapshot.
- **Alternatives considered**: re-tentar com podagem de áudio (rejeitado: perda silenciosa de dados autorais — viola "tudo deve ser salvo").

## D7 — Múltiplas abas

- **Decision**: last-write-wins simples; sem BroadcastChannel/lock. O record gravado por qualquer aba é o oferecido na próxima abertura.
- **Rationale**: edge case já documentado na spec sem exigência de sincronização em tempo real; lock/broadcast adiciona complexidade injustificada (YAGNI).
- **Alternatives considered**: BroadcastChannel para sync entre abas (rejeitado: fora de escopo da spec).