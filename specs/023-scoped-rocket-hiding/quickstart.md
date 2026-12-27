# Quickstart: validação end-to-end — feature 023 (esconder foguetes por camada e cue)

Guia de validação da feature; implementação detalhada vive em tasks.md (fase `/speckit-tasks`). Referências: [data-model.md](./data-model.md), [research.md](./research.md), contratos em `contracts/`.

## Pré-requisitos

```bash
# Node local no PATH (ver AGENTS.md)
export PATH="$HOME/.local/node/bin:$PATH"
cd ~/dev/fireworks-project
git checkout 023-scoped-rocket-hiding   # branch cortada de main na fase de implementação
npm install  # se necessário
```

## Gates automatizados (obrigatórios por tarefa e antes de merge)

```bash
npm test                 # suite completa (Vitest) — inclui ascent-cascade, fw-format, mcp-server-tools
npm run build            # typecheck estrito + bundle de produção
npm run typecheck:mcp && npm run build:mcp   # par obrigatória (src/show e src/mcp mudam)
python3 scripts/mcp-stdio-smoke.py --expect-tools 20   # bundle standalone íntegro, contagem inalterada
```

Expectativas: suite verde sem edições na matriz legada de `.fw`; smoke stdio com 20 tools.

## Cenários funcionais (mapeamento SC)

1. **SC-001/SC-002 — escondimento por camada e por cue** (browser gate): criar show com 2 camadas e 2 cues na mesma faixa; ativar "Esconder subida" na camada A e em um cue da camada B; Play Preview — camada A e o cue marcado detonam sem corpo/rastro/clarão/luz/reflexo de subida; vizinhos sobem normalmente; posições/temporais de detonação inalterados.
2. **SC-003 — cascata** (Vitest `ascent-cascade.test.ts`): matriz 3×3×2 por canal — cue `false` com global `true` exibe subida (cenário US1-4); tudo herdar = comportamento clássico da feature 019.
3. **SC-004 — persistência** (Vitest `fw-format.test.ts` + browser): salvar `.fw` com decisões, reabrir ⇒ estados idênticos; abrir `.fw` v11 ou anterior ⇒ carrega sem erro, tudo "herdar"; contrato em `contracts/fw-format-v12.md`.
4. **SC-005 — UI rápida** (browser gate): marcar camada via modal `Configurações da camada…` e cue via menu contextual/inspetor em < 30 s no total.
5. **SC-006 — performance**: Play Preview com escondimentos ativos mantém a mesma taxa de quadros do clássico (queda ≤ 5%).
6. **SC-007 — MCP** (stdio smoke + testes): `manage_layer(set_ascent)`, `create` com campos, `add_cues`/`update_cues` com os dois campos, `inspect_show` reporta cru + efetivo; contrato em `contracts/mcp-ascent-parity.md`.
7. **SC-008 — ícones do bloco** (browser gate): foguete branco/traço vermelho e megafone branco/vermelho conforme o EFETIVO; clique inverte override local com undo; `Mine` omite; bloco estreito oculta os ícones — contrato em `contracts/timeline-status-icons.md`.
8. **FR-007 — Modo Teste**: entrar no sandbox ⇒ foguetes visíveis e áudio ligado por default (ignora global do projeto); toggles do painel de sessão não alteram o show nem o undo; sair do modo reseta.
9. **FR-010 — clipboard/duplicação**: Ctrl+C/Ctrl+V de cues e de camada, e `duplicateLayer` (UI + MCP), preservam `herdar`/`true`/`false` nos dois canais.

## Registro de validação

Preenchido em 27/12/2026 na fase final de `/speckit-implement` (feature 023). Mecanismo por cenário; o que não foi exercitado permanece como pendência manual honesta.

- **SC-001/002/003 — cascata e precedência estrita**: Vitest `ascent-cascade.test.ts` + `ascent-scoped.test.ts` (resolver puro com os 8 estados por canal, incluindo cue `false` sob global `true`) + gates de engine por-foguete (T027: `RocketSystem` com precedência `??`). Automatizado.
- **SC-004 — persistência**: Vitest `fw-format.test.ts` (round-trip v12 + matriz legada v1–v11 sem edições) e gate de navegador (sessão `pyrolab-023-gate`): save `.fw` v12 capturado com decisões (camada `true` + cue) ⇒ reabrir no browser preserva ícone/estado; `.fw` v11 legado gerado pré-feature ⇒ carrega sem erro com tudo "herdar" (modal e ícones). Automatizado + navegador.
- **SC-005 — UI rápida**: exercitado no gate de navegador (modal `Configurações da camada…` define decisão por select; ícone do bloco inverte com 1 clique); cronometragem < 30 s não medida formalmente — aceito pela simplicidade do fluxo. Navegador.
- **SC-006 — performance**: pendência manual (comparação de FPS do Play Preview com escondimentos ativos vs clássico). Não exercitado nesta fase. (Atualizado na Phase 8: medido via gate de navegador sessão `pyrolab-t034` — fixture de 20 cues pesados (chrysanthemum/willow/kamuro/brocade) colados na Camada 1, Play Preview com pump de screenshots coletando o `#debug-overlay` (EMA de frame): clássico fixado em 16.7ms sob pico de ~54.9k sparks; com `hideAscentVisuals=true` na camada, EMA igualmente fixado em 16.7ms sob pico de ~54.9k sparks — queda 0% ≤ 5%, critério atendido. Evidência: `~/.hermes/cache/scratch/023-t034-hidden.png`.)
- **SC-007 — MCP**: `npm test` (mcp-server-tools: set_ascent/create/add_cues/update_cues/inspect) + `scripts/mcp-stdio-smoke.py --expect-tools 20` + par `typecheck:mcp`/`build:mcp`. Automatizado.
- **SC-008 — ícones do bloco**: gate de navegador US1 (commit `b2fe6c0`: efetivo via cascata, quick-toggle com undo, Mine omite, bloco estreito oculta) reafirmado no gate de persistência desta fase. Navegador.
- **FR-007 — Modo Teste**: gate de navegador US1 (`SandboxAscentPanel` reseta e não toca o show/undo/`.fw`, commit `b2fe6c0`) + testes de painel. Automatizado + navegador.
- **FR-010 — clipboard/duplicação**: gate de navegador desta fase: Ctrl+C/Ctrl+V de cue preserva `hideAscentVisuals:false`; cópia e cola de camada preservam decisão da camada (bug no `pasteLayerEnvelope` descoberto pelo gate e corrigido no mesmo commit, com teste dedicado em `show-store.test.ts`); `duplicateLayer` preserva camada + cues (teste T019/T028 + verificação de clone no navegador). Automatizado + navegador.

Suíte completa no fechamento: 607/607 (47 arquivos) verdes; `npm run build`, `typecheck:mcp`, `build:mcp` e smoke stdio OK. Evidência visual do reabertura v12: `~/.hermes/cache/scratch/023-t020-reopen-v12.png`.