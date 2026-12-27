# Contract: Leitura Compacta em `inspect_show` (FR-013..015)

## Parâmetros novos

```json
{ "format": "json" | "compact",        // opcional; padrão "json" (retrocompat)
  "fields": ["id","type","burstTime"]  // opcional; projeção de colunas/propriedades
}
```

## `format: "json"` (padrão)

- Resposta integralmente idêntica à atual quando `fields` não é informado.
- `limit` máx **500** (inalterado).
- Com `fields`: cada cue retorna apenas as propriedades pedidas (mesma estrutura de objeto).

## `format: "compact"`

- Cues serializados em tabela colunar: `{ "columns": string[], "rows": any[][] }` — sem repetição de chaves JSON por cue.
- `limit` máx **2500** (acima → erro citando o teto; exclusivo do modo compact).
- `fields` define as colunas (na ordem pedida); sem `fields`, colunas canônicas fixas (alinhadas a `InspectedCueDetail` em data-model.md §5).
- Quando `includeCues: false`, `columns`/`rows` são omitidos (mesma presença opcional de `cues`).
- Demais seções da inspeção (camadas, faixas, janelas, áudio) mantêm o formato atual.

## Validação de `fields`

Campo fora da lista canônica → `McpDomainError` listando o campo desconhecido e **nada é serializado** (erro antes da leitura).

## Retrocompatibilidade

Chamada legada sem `format`/`fields` ⇒ saída idêntica à atual (cenário 3 do US4). Documentar em `pyrolab_mcp_spec.md`.