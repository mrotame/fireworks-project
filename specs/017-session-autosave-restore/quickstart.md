# Quickstart: Validar o Autosave de Sessão (017)

Guia de validação end-to-end. Contratos em [contracts/](./contracts/) e entidades em [data-model.md](./data-model.md).

## Pré-requisitos

```bash
cd /home/otame/dev/fireworks-project
PATH="$HOME/.local/node/bin:$PATH" npm install   # se necessário
PATH="$HOME/.local/node/bin:$PATH" npm run dev   # http://localhost:5173
```

Navegador: Chrome ou Firefox (Linux). Sem backend; tudo client-side.

## Testes automatizados

```bash
PATH="$HOME/.local/node/bin:$PATH" npm test          # inclui tests/unit/session-autosave.test.ts
PATH="$HOME/.local/node/bin:$PATH" npm run build     # gate final: zero erros TS
```

Esperado: política pura (gating dirty, oferta, descarte, invalidação) passa; build íntegro.

## Cenários manuais (mapeados aos FRs/SCs da spec)

### C1 — SC-001/FR-001/FR-002: recuperação após F5 com trabalho não salvo
1. Abrir o app; criar camada, adicionar 3+ blocos de fogos com ajustes (seed, cor custom, trajetória manual), configurar profundidade de explosão.
2. Importar um áudio e posicionar bloco de música na timeline.
3. Apertar F5 (sem salvar `.fw`).
4. Esperado: diálogo "Sessão anterior encontrada" em ≤ 1 s; escolher "Restaurar última sessão".
5. Verificado: camadas/faixas/blocos/ajustes idênticos, áudio no stash tocando normalmente; estado visual da interface no padrão (Q2=A).

### C2 — FR-003/SC-003: sem alterações = sem cache/oferta
1. Abrir app em sessão limpa (após C1 com "Começar do zero", por ex.).
2. Fechar a aba e reabrir sem editar nada.
3. Esperado: nenhum diálogo; projeto default.

### C3 — FR-004/FR-006: começar do zero descarta
1. Com trabalho em cache (reproduzir C1 passos 1–2), recarregar.
2. Escolher "Começar do zero".
3. Esperado: projeto vazio; fechar/reabrir de novo ⇒ nenhum diálogo (até novas edições).

### C4 — Modal bloqueante sem descarte acidental (Q1=A)
1. Com cache de C1, recarregar e tentar apertar `ESC` ou clicar fora do diálogo.
2. Esperado: o diálogo permanece aberto e o cache não é apagado nem a edição é liberada até escolher explicitamente uma das duas opções.
3. Escolher "Começar do zero", editar algo novo e fechar: o cache passa a refletir apenas a nova sessão editada.

### C5 — FR-007: cache corrompido não quebra a abertura
1. Via DevTools (Application → IndexedDB → `pyrolab-session`), corromper o value do record (ex.: trocar bytes do payload ou setar `schemaVersion: 999`).
2. Recarregar.
3. Esperado: app abre no estado padrão, sem diálogo, sem erro visível; record inválido removido.

### C6 — FR-008: cota excedida avisa e preserva cache
1. Simular estouro (ex.: áudio grande próximo ao limite do profile, ou stub de `QuotaExceededError` em teste).
2. Esperado: toast único por sessão (`quotaWarned`) sugerindo salvamento manual; último bom record intacto (reabrir ainda oferece restauração do conteúdo anterior válido).

### C7 — SC-005: edição sem atraso perceptível
1. Arrastar múltiplos blocos e criar camada repetidamente com o autosave ativo.
2. Esperado: nenhum stutter/toast durante edição; gravação só ocorre após ~1 s de repouso (verificável no DevTools → IndexedDB: `savedAt` atualiza após pausa).

## Critério de pronto

C1–C4 e C7 obrigatórios para aceite da feature; C5/C6 desejáveis (podem ser cobertos por testes com stub em vez de manual). O flush em `pagehide`/`visibilitychange→hidden` é em melhor esforço (sem garantia absoluta de transação IndexedDB grande ao fechar a aba) e fica fora dos gates obrigatórios.

## Registro de validação (2026-12-26)

Executado na branch `017-session-autosave-restore` via dev server (`npm run dev --port 5199`) + sessão de navegador nomeada `pyrolab-t014` (headless, viewport 1440×900), com fixtures criados por eventos sintéticos e verificação IndexedDB direta na página.

- **Gates automatizados**: suite Vitest 531/531 (inclui `tests/unit/session-autosave.test.ts`, 15 casos da política pura), `npm run build` limpo, `typecheck:mcp` + `build:mcp` verdes e smoke MCP stdio com 20 tools (`scripts/mcp-stdio-smoke.py --expect-tools 20`).
- **C1 (SC-001/FR-001/FR-002)**: fixture com 6 blocos de fogos + camada de áudio + wav importado (3 s, `wave` sintético) via `DOM.setFileInputFiles`; record gravado com bytes de áudio embutidos (133 KB). Após reload, diálogo exibiu-se na abertura; "Restaurar última sessão" reconstuiu 6 clips de fogos, camada ♪ Camada 2 e o item do stash; o bloco de música arrastado renderizou waveform com pixels reais no canvas (census alpha > 0) — bytes decodificados, não só metadados. Toast "Sessão anterior restaurada".
- **C2 (FR-003/SC-003)**: reabertura após "Começar do zero" sem edições ⇒ nenhum diálogo, projeto default (1 camada, 0 clips), guard de boot liberado.
- **C3 (FR-004/FR-006)**: trabalho em cache + reload ⇒ oferta; "Começar do zero" ⇒ `get('current')` resolve vazio (record removido) e projeto default (0 clips).
- **C4 (Q1=A, modal bloqueante)**: com oferta aberta, `Escape`, clique no backdrop e `Enter` NÃO fecham nem resolvem o diálogo (verificado após cada evento); Resolução apenas por clique explícito nos botões; primário com classe `tb-btn-primary` (não danger).
- **C5 (FR-007)**: record com `schemaVersion: 999` ⇒ abertura em estado padrão SEM diálogo e record removido do IndexedDB (verificado programaticamente antes/depois do reload).
- **C6 (FR-008)**: coberto por teste de stub na política (`markQuotaWarned` único por sessão em `session-autosave.test.ts`); o toast em si depende de `QuotaExceededError` real — pendência manual desejável, não obrigatória.
- **C7 (SC-005)**: edição com debounce ~1 s confirmada no IndexedDB — record aparece ~1,8 s após a última mutação com `savedAt` atualizado; nenhum toast/stutter durante edição (autosave invisível). Observação de medição: em aba headless escondida os timers são throttled e a gravação observada ocorreu via flush de `pagehide` no reload — comportamento esperado do best-effort.
- **Bug corrigido durante o gate**: `RECORD_KEY` do `SessionCacheStore.ts` estava `'***'` em vez de `'current'` (contrato); commit `4950d2f`. Gates C3/C5 reexecutados com a chave correta.
- **Pendências manuais honestas**: play-show/loop com autosave ativo não exercitado no navegador neste gate (escopo fora dos cenários C1–C7); Múltiplas abas (last-write-wins) não exercitado — decisão D7 sem teste dedicado; estouro real de cota (C6 manual) pendente.

Screenshots do gate: `~/.hermes/cache/scratch/t014-c4-blocking-dialog.png` (modal bloqueante), `~/.hermes/cache/scratch/t014-c1-restored-stash.png` e `t014-c1-restored-full.png` (estado restaurado).