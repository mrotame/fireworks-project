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