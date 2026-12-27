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

_(preenchido na fase final de `/speckit-implement`, com data e mecanismo por cenário)_