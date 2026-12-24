# Quickstart: Validação da feature 016 — Salvamento em Dois Formatos (.fw leve / .fwc completo)

Guia de validação end-to-end. Contracts normativos: [contracts/fwc-save-formats.md](./contracts/fwc-save-formats.md), [contracts/mcp-audio-parity.md](./contracts/mcp-audio-parity.md), [contracts/live-bridge-binary.md](./contracts/live-bridge-binary.md). Modelo de dados: [data-model.md](./data-model.md). Implementação e ordem de tarefas: `tasks.md` (gerado por `/speckit-tasks`).

## Pré-requisitos

- Node.js local em `~/.local/node/bin` (convenção do repo — todos os comandos abaixo já exportam o PATH quando necessário; `./dev.sh` faz isso automaticamente).
- Arquivos de áudio de teste na allowlist (ex.: um `.mp3` e um `.wav` quaisquer) para os cenários de importação/stash.
- Um `.fw` LEGADO com músicas embutidas (v8/v9) para o cenário de descarte (FR-014), o gate T018 e o cenário US3.3. **Atenção**: após implementados T008/T020/T027, nenhuma superfície grava mais áudio em `.fw` — o fixture NÃO pode ser gerado pelo app pós-feature. Gere-o antes da implementação ou por via externa:
  - Opção A (recomendada): spec temporária do Vitest (não commitar) que importa `encodeFwFile` de `src/show/FwFormat.ts`, monta um projeto com 1 asset + bytes sintéticos e grava o `.fw` em `/tmp/legado-com-audio.fw`; rode com `PATH="$HOME/.local/node/bin:$PATH" npx vitest run <arquivo-da-spec>` e delete a spec em seguida.
  - Opção B: build do pré-feature (`git worktree add /tmp/fw-pre-016 6217a15`, `npm install && npm run build` no worktree), servir o preview, importar música na UI e acionar "Salvar" como `.fw`.
  - Conferir o fixture: abrir no app (deve reproduzir o áudio) e validar `byteLength > 0` na tabela de assets do binário.

## Setup e verificações automáticas

```bash
cd /home/otame/dev/fireworks-project

# Tipos + bundle web (obrigatório após cada tarefa)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Suite completa (Vitest) — inclui audio-metadata.test.ts novo e extensões:
#   fw-format, show-store (SC-009), fw-file-access, mcp-server-tools (manage_audio),
#   live-bridge, mcp-bridge-client, mcp-standalone (contagem 19)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Superfície MCP compartilhada (src/show/ + src/mcp/) — bundle regenerado OBRIGATÓRIO
# antes de testar (mcp-standalone exercita o bundle estático gitignored):
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# Smoke stdio do MCP (handshake + contagem 19 + live call de manage_audio) —
# script vendorizado no repo desde a feature 015:
python3 scripts/mcp-stdio-smoke.py --expect-tools 19
```

Gate de retrocompatibilidade: a matriz legada v1–v9 em `tests/unit/fw-format.test.ts` deve permanecer **verde sem edições** (FR-011/SC-005). Se algum teste legado foi tocado, investigar antes de seguir.

## Dev server + gate visual (DOM)

```bash
./dev.sh   # Vite em http://localhost:5173
```

Verificações de DOM seguem a convenção do repo: sessão de browser nomeada, asserções programáticas de DOM como ground truth, screenshots salvos com caminhos reportados. Pontos visuais desta feature:

- Diálogo de formato no primeiro salvamento (2 opções + cancelar) — estilo minimalista ToastOverlay.
- Item do stash sem conteúdo marcado visualmente (`.stash-item-pending` + tooltip "Sem conteúdo…") — FR-016/SC-010.
- Toast de descarte (FR-014) e alerta de `.fwc` incompleto (FR-016).

## Cenário US1 — Escolha do formato no primeiro salvamento (SC-001)

1. Projeto novo com fogos + músicas no stash → "Salvar" → diálogo de formato aparece.
2. Cancelar → nenhum arquivo gravado, projeto segue "nunca salvo".
3. Escolher `.fwc` → arquivo gravado; "Salvar" de novo → sobrescreve SEM diálogo, mesma extensão.
4. "Salvar como…" → pergunta formato e destino; escolher `.fw` em outro local → os dois coexistem; "Salvar" seguinte atinge o `.fw`.

## Cenário US2 — `.fwc` autocontido (SC-002/SC-006)

1. Show com N músicas no stash + blocos na timeline → salvar como `.fwc`.
2. Abrir o `.fwc` em sessão limpa SEM os arquivos originais → stash restaurado integralmente, reprodução com áudio, zero importações.
3. Editar (fogos, faixas, trims) → "Salvar" → `.fwc` sobrescrito com músicas atuais.

## Cenário US3 — Formato do arquivo aberto + proteções (SC-003/SC-005/SC-007/SC-009)

1. Abrir `.fwc` → editar → "Salvar" → mesmo arquivo, `.fwc`, sem diálogo; músicas preservadas.
2. Abrir `.fw` leve → itens aparecem no stash **marcados como sem conteúdo**; reimportar pelo MESMO nome original → conteúdo religado aos blocos existentes (reajuste de duração).
3. Abrir `.fw` legado com músicas embutidas → "Salvar" (formato corrente leve) → confirmação de descarte com opção "Salvar como .fwc"; continuar só após confirmar.
4. **SC-009 (crítico)**: abrir qualquer arquivo com áudio → "Salvar" imediato → bytes de áudio preservados em disco (regressão do bug `ShowStore.loadProject:658`).
5. `.fw` v1–v9 legados abrem com comportamento idêntico ao atual (matriz automatizada verde sem edições).

## Cenário US4 — "Salvar como…" (SC-004)

Qualquer estado do projeto → "Salvar como…" pergunta formato + destino; a escolha vira o formato corrente dos "Salvar" subsequentes. Fallback sem handle (Firefox/drop): download com a extensão correta + aviso discreto de "nova cópia baixada".

## Cenário US5 — Edição de áudio 100% via MCP (SC-008)

Via stdio puro (sem navegador), usando `python3 scripts/mcp-stdio-smoke.py` como base ou cliente MCP qualquer:

1. `manage_layer(create, kind: 'audio')` → camada criada.
2. `manage_audio(import_asset, filePath: <mp3>)` → item no stash com duração REAL extraída offline (confirmar via `inspect_show`; arquivo fora da allowlist/corrompido ⇒ erro estruturado pt-BR).
3. `manage_audio(add_cue)` com trims → bloco posicionado; `move_cue`/`resize_trim`/`remove_cue` respeitam ocupação exclusiva e `MIN_AUDIO_BLOCK_SEC`.
4. `save_fw_show(filePath: <destino.fwc>)` → reabrir (`open_fw_show`) → assets com conteúdo, camadas, faixas e blocos idênticos.
5. `save_fw_show` em `.fw` sobre destino legado com áudio ⇒ recusa sem `confirmAudioDiscard`; com true ⇒ grava leve.
6. Opcional: abrir o mesmo arquivo na UI e reproduzir.

## Cenário bridge ao vivo (US5 cenário 4 — browser gate)

1. App web + MCP pareados (popover MCP / `get_live_bridge_status`).
2. Agente importa música via `manage_audio` → aba do navegador recebe `show_update` leve + `audioManifest`, faz pull apenas dos hashes ausentes e o item aparece no stash **com conteúdo** (cache `musicPlayer` decodificado).
3. Editar fogos na UI (debounce 150 ms) → NENHUM blob é retransmitido (canal binário só para hashes faltantes).
4. "Desfazer" da IA na aba → cache de áudio coerente com o projeto restaurado (músicas inalteradas não são redecodificadas).

## Critério de pronto da feature

- [ ] `npm run build` verde; `npm test` completo verde (matriz legada sem edições).
- [ ] `typecheck:mcp` + `build:mcp` verdes; smoke stdio com contagem **19** e live call de `manage_audio`.
- [ ] SC-001..SC-010 mapeados a pelo menos um mecanismo de verificação (automação ou browser gate nomeado) no registro final.
- [ ] Diálogos/visual em pt-BR minimalista; nenhum `.fw`/`.fwc` hardcoded visível remanescente nos 15 pontos do inventário (contract §4 — com grep repo-afora em `src/ui/` e `src/main.ts`).

## Registro de validação

(preenchido na task final de validação — mapear cada cenário acima ao mecanismo que o verificou, com números/screenshots e pendências honestas.)
