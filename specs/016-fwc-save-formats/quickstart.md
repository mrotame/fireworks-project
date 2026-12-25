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

- [x] `npm run build` verde; `npm test` completo verde (matriz legada sem edições).
- [x] `typecheck:mcp` + `build:mcp` verdes; smoke stdio com contagem **19** e live call de `manage_audio`.
- [x] SC-001..SC-010 mapeados a pelo menos um mecanismo de verificação (automação ou browser gate nomeado) no registro final.
- [x] Diálogos/visual em pt-BR minimalista; nenhum `.fw`/`.fwc` hardcoded visível remanescente nos 15 pontos do inventário (contract §4 — com grep repo-afora em `src/ui/` e `src/main.ts`).

## Registro de validação

Data da validação final: **2026-12-24** (branch `016-fwc-save-formats`).

### Gates automáticos (batch final T036)

| Gate | Resultado | Detalhe |
| :--- | :---: | :--- |
| `npm run build` | ✅ PASS | `tsc && vite build` verde em 3.72 s (`dist/assets/index-D3d7xHG4.js`, `index-DxQOBQR7.css`) |
| `npm run typecheck:mcp` | ✅ PASS | `tsc -p tsconfig.mcp.json --noEmit` sem erros |
| `npm run build:mcp` | ✅ PASS | `dist-mcp/index.mjs` + `public/mcp/pyrolab-mcp.mjs` gerados (1.8 MB) |
| `npm test` (Vitest) | ✅ PASS | **38/38 arquivos, 455/455 testes** em 1.87 s (matriz legada v1–v9 em `fw-format.test.ts` intacta) |
| `python3 scripts/mcp-stdio-smoke.py --expect-tools 19` | ✅ PASS | `SMOKE OK` — 19 tools, `duplicate_layer`, `burstDepthCm` (set/refuse/reset) e `manage_audio` (`import_asset` offline 0.5 s + `delete_asset` net-zero) |
| `T034a` (US5 stdio E2E) | ✅ PASS | `manage_layer(kind:'audio')` → `import_asset` WAV 1.0 s offline → recusa `.txt` (`UNSUPPORTED_FORMAT`) → `add_cue` (trim 0.1→0.8) → recusa sobreposição (`TRACK_OVERLAP`) → `move_cue` (2.0 s) → `resize_trim` (0.2→0.9) → `save_fw_show .fwc` (16.345 B) → `open_fw_show` + `inspect_show` idêntico (`hasContent:true`) → `.fw` leve (301 B) → `.fwc` incompleto recusado (`INCOMPLETE_AUDIO`) / aceito com `allowIncompleteAudio:true` → `.fw` legado com áudio recusado (`AUDIO_DISCARD_REQUIRED`) / aceito com `confirmAudioDiscard:true` (301 B) |
| Grep de drift `.fw` em `src/ui/` e `src/main.ts` | ✅ PASS | Apenas comentários, constante `SAVE_FORMAT_CHOICE_FW` e fallback quando sem extensão conhecida |

### Mapeamento US1–US5 e SC-001..SC-010

| Critério / História | Mecanismo de verificação | Evidência / Observação |
| :--- | :--- | :--- |
| **US1 / SC-001** (escolha de formato no 1º salvar) | Browser gate `T010` (`pyrolab-t010`) + `save-format.test.ts` (7/7) | Diálogo modal pt-BR com `.fw`/`.fwc`/Cancelar; cancelar aborta; 2º Ctrl+S não pergunta. Screenshots: `/home/otame/.hermes/cache/scratch/t010-format-dialog.png`, `t010-save-toast.png` |
| **US2 / SC-002** (`.fwc` autocontido) | Browser gate `T013` (`pyrolab-t013`) + `fw-format.test.ts` (26/26) | `.fwc` (5.821.877 B) com 3 WAVs reaberto em sessão limpa com stash integral, trims e waveforms. Screenshot: `/home/otame/.hermes/cache/scratch/t013/t013-fwc-reaberto-stash-waveforms.png` |
| **US2 / SC-006** (tempo de abertura `.fwc` vs `.fw`) | Browser gate `T013` (`pyrolab-t013`) | Ambos sub-segundo (`.fwc` 5,8 MB ≈ 0,26 s vs `.fw` 614 B — mesma ordem de grandeza; codec PYFW v9 inalterado) |
| **US3 / SC-003** (mantém formato do arquivo aberto) | Browser gate `T019` (`pyrolab-t013`) | `.fwc` aberto + editado + Ctrl+S ⇒ `.fwc` sem diálogo (5.822.015 B). Screenshot: `t019-sc003-fwc-mantido.png` |
| **US3 / SC-005** (retrocompatibilidade v1–v9) | Automação `fw-format.test.ts` (26/26 sem edições) + Browser gate `T018` | Fixture `/tmp/legado-com-audio.fw` (PYFW v9, 8.394 B) aberto, reproduzido e salvo respeitando FR-014 |
| **US3 / SC-007** (confirmação de descarte FR-014) | Browser gates `T016`/`T019` + `fw-file-access.test.ts` (10/10) + `T034a` | Diálogo "As músicas sairiam do arquivo" (UI) e `AUDIO_DISCARD_REQUIRED` (MCP). Screenshot: `t019-sc007-descarte-legado.png` |
| **US3 / SC-009** (abrir → salvar preserva bytes, FR-017) | Automação `show-store.test.ts` (77/77) + Browser gate `T019` | `loadProject` preserva `audioBlobs` quando fornecido / não limpa quando omitido; bytes RIFF verificados no `.fwc` re-salvo |
| **US3 / SC-010** (marcação pendente + alerta `.fwc` incompleto) | Browser gates `T017`/`T019` + `fw-file-access.test.ts` + `T034a` | 3 itens `.stash-item-pending` com tooltip; substituição remove marcação só daquele item; `INCOMPLETE_AUDIO` no MCP. Screenshots: `t017-stash-pending-marking.png`, `t017-stash-pos-substituicao.png`, `t019-sc010-stash-marcado.png` |
| **US4 / SC-004** ("Salvar como…" sempre pergunta) | Browser gate `T021` (`pyrolab-t013`) | Testado nos 3 estados (nunca salvo / salvo / carregado); picker restrito à extensão escolhida. Screenshots: `t021-salvar-como-formato.png`, `t021-estado-carregado.png` |
| **US5 / SC-008** (paridade 100% áudio via MCP + bridge) | `audio-metadata.test.ts` (20/20), `mcp-server-tools.test.ts` (22/22), `mcp-standalone.test.ts` (2/2), `live-bridge.test.ts` (8/8), `mcp-bridge-client.test.ts` (5/5), `mcp-stdio-smoke.py`, `T034a` | Tool `manage_audio` (6 ações, duração offline) + canal binário `/audio-blob` SHA-256 + `audioManifest` leve no SSE + invalidação seletiva em `src/main.ts` (`syncMusicPlayerCacheSelectively`) |

### Pendências honestas

- **T034b (screenshot interativo do bridge no navegador):** nenhum CLI de browser headless (`agent-browser`, `chromium`, `google-chrome` ou `playwright`) está instalado neste ambiente. O protocolo binário, o push/pull por diferença (`knownBlobHashes`/`audioManifest`), a não-retransmissão em edições de fogos (debounce 150 ms) e o tratamento de 404/reconexão estão cobertos por `tests/unit/live-bridge.test.ts` (8/8) e `tests/unit/mcp-bridge-client.test.ts` (5/5), e a integração de invalidação seletiva em `src/main.ts` foi compilada e validada por `npm run build` — mas a checagem visual manual do pareamento live app+MCP em navegador real permanece recomendada quando o usuário abrir o app.
