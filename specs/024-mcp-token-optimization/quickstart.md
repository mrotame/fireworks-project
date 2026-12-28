# Quickstart: Validação da Feature 024 (Otimização de Tokens do MCP)

Guia de execução das verificações end-to-end. Detalhes de campos em [data-model.md](./data-model.md) e contratos em [contracts/](./contracts/).

## Pré-requisitos

- Node.js local em `~/.local/node/bin` (não no PATH global).
- Repositório limpo na branch `024-mcp-token-optimization`.

## Setup

```bash
cd ~/dev/fireworks-project
export PATH="$HOME/.local/node/bin:$PATH"
npm install   # se necessário
```

## Gates obrigatórios (todas as tarefas concluídas)

```bash
npm test                 # Vitest: suíte existente + novos testes (FR-018/SC-005)
npm run typecheck:mcp    # TS estrito de src/mcp + src/show
npm run build:mcp        # Bundle único dist-mcp/index.mjs → public/mcp/pyrolab-mcp.mjs
npm run build            # Frontend: zero erros de TS (não deve ser afetado)
```

Resultado esperado: 0 falhas; contagem de tools 21 nas asserções atualizadas.

## Cenários de validação rápida (via cliente MCP stdio, ex.: `./mcp.sh` ou teste automatizado)

1. **US1 — summary vs full**: `create_show` → `add_cues` com 300 cues sem `responseMode`; medir caracteres da resposta; repetir com `responseMode: "full"`. Esperado: summary ≥70% menor (SC-001), contém `affectedCount=300`, ≤10 avisos únicos, `firstId`/`lastId`, sem array de cues; `full` idêntico ao formato antigo.
2. **US2 — batch**: uma chamada `batch_execute` com create_show → manage_layer (profundidades) → compose_choreography. Esperado: `status: "ok"`, show final igual ao construído passo a passo, 1 requisição (SC-004). Incluir no teste: operação inválida no meio (`stopOnError: true`), `batch_execute` aninhado (recusado) e ferramenta de ponte (recusada).
3. **US3 — updates heterogêneo**: criar 500 cues; `update_cues` com `updates` de 500 `{cueId, patch}` distintos → todos aplicados em 1 chamada (SC-003); variante com cueId inexistente no índice 7 → nenhuma mutação + erro com índice/cueId; variante misturando `updates` + `patch` → recusa por ambiguidade.
4. **US4 — inspeção compacta**: show com 1000+ cues; `inspect_show {format:"compact", fields:["id","type","burstTime","x","y","launchX","explosionScalePct"]}` → tabela completa em 1 requisição, payload ≥60% menor que JSON (SC-002); `fields: ["campoInexistente"]` → erro listando o campo; chamada legada sem parâmetros → saída idêntica à atual.
5. **US5 — retrocompatibilidade**: rodar a suíte legada de `tests/unit/mcp-server-tools.test.ts` sem alterações de contrato (exceto contagem 20→21 e envelopes summary das escritas); conferir diff do `pyrolab_mcp_spec.md` cobrindo todos os parâmetros novos, limites (500/500/100/2500) e o novo padrão `responseMode: "summary"`.

## Smoke manual opcional (ponte local)

```bash
./mcp.sh   # stdio; verificar tools/list = 21 ferramentas, incluindo batch_execute
```

## Registro de validação

Data: 2026-12-27 · Branch: `024-mcp-token-optimization` · Suíte: 645 testes verdes (48 arquivos).

Gates executados: `npm test` ✓ · `npm run typecheck:mcp` ✓ · `npm run build:mcp` ✓ · `npm run build` ✓ (frontend, zero erros) · `python3 scripts/mcp-stdio-smoke.py --expect-tools 21` ✓ (SMOKE OK).

Mapeamento cenário/critério → verificador:

| Cenário / SC | Mecanismo que verificou |
|---|---|
| US1 — summary padrão, `full` íntegro, dedup ≤10 + `warningsTotal`, teto 500/501 (SC-001 ≥70%) | `tests/unit/mcp-server-tools.test.ts` bloco "Feature 024" (mede caracteres summary vs full com 500 cues) + `tests/unit/tool-summarizers.test.ts` (dedup/firstId/lastId puros) |
| US2 — batch em 1 requisição, stopOnError, recursão/ponte recusadas, responseMode por passo (SC-004) | `tests/unit/mcp-server-tools.test.ts` bloco "Feature 024 US2" (6 casos: ok/partial/error, lista vazia, >100, prevalecimento do passo) |
| US3 — 500 patches em 1 chamada, atômico com índice+cueId, anti-mistura (SC-003) | `tests/unit/mcp-server-tools.test.ts` bloco "Feature 024 US3" (5 casos, inclui verificação de zero mutação via inspect_show) |
| US4 — tabela compacta ≥60% menor, teto 2500/500, campo desconhecido, legada idêntica (SC-002) | `tests/unit/mcp-server-tools.test.ts` bloco "Feature 024 US4" (6 casos com show de 1050 cues) + `tests/unit/show-diagnostics.test.ts` (maxLimit padrão 500 inalterado) |
| US5 — retrocompatibilidade dos contratos `full`/`json` | Suíte legada verde: 8 testes migrados explicitamente para `responseMode: 'full'` (mesmas mutações/erros), testes de inspeção legada sem `format`/`fields` idênticos, contagem 20→21 em `mcp-server-tools.test.ts` + `mcp-standalone.test.ts` |
| Contrato público sincronizado (FR-016/FR-017) | `pyrolab_mcp_spec.md` atualizado (§3 introdução + §3.4–3.8 + limites globais). Obs.: arquivo é gitignored por convenção do repo — sincronizado localmente, não commitado |

Pendências honestas de verificação manual:

- **SC-002 (≥60% menor)** foi medido nos testes como razão payload-por-cue compact-vs-json (projeção de 3 campos), não como comparação de dois payloads completos lado a lado em uma chamada real de agente — a redução real com colunas canônicas completas é menor que a projetada; validar com cliente MCP real antes de publicar números.
- **`./mcp.sh` interativo** com cliente MCP externo (ex.: Claude Code/agy) não foi executado nesta sessão; o smoke stdio cobre handshake + tools/list = 21 + chamadas ao vivo de guard/áudio.
- Comportamento do bundle standalone fora do repo exercitado apenas por `mcp-standalone.test.ts` (stdio + --http), não por instalação manual em máquina limpa.
