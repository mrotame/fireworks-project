# Contract: Tool `batch_execute` (FR-008..012)

Nova tool #21 do servidor (contagem 20 → 21).

## Input

```json
{
  "operations": [ { "tool": "<name>", "args": {…}, "responseMode"?: "summary"|"full" } ],  // 1..100
  "stopOnError": true,            // padrão
  "responseMode": "summary"       // padrão do lote; passo explícito prevalece
}
```

## Allowlist de tools (validação pré-mutação)

- **Permitidas (16 tools)**: todas as 13 ferramentas de domínio do show (`create_show`, `update_show_settings`, `manage_layer`, `duplicate_layer`, `manage_track`, `manage_audio`, `add_cues`, `update_cues`, `remove_cues`, `compose_choreography`, `inspect_show`, `diagnose_show`, `get_heatmap`) + arquivos locais (`open_fw_show`, `save_fw_show`) + `get_pyrolab_catalog`.
- **Recusadas com erro claro antes de qualquer mutação**: `batch_execute` (recursão, qualquer profundidade/aninhamento), `sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`, nome desconhecido. Lista vazia → erro. >100 → erro citando o limite.

## Execução

Sequencial na ordem da lista, reutilizando os invocadores internos das próprias tools (mesma validação/erros). `stopOnError: true`: para no primeiro erro — anteriores permanecem aplicadas, posteriores não executam. `false`: continua, marcando falhas. Cada passo executa sob a mesma revisão/dirty/undo da sessão normal.

## Output

```json
{
  "status": "ok" | "partial" | "error",   // ok=todas; partial=≥1 ok e ≥1 falha; error=nenhuma
  "completedCount": 4, "totalCount": 6,
  "results": [
    { "index": 0, "ok": true,  "result": {…} },
    { "index": 1, "ok": false, "error": { "code": "INVALID_INPUT", "message": "…exata…" } }
  ]
}
```

Cada `result` de passo é o resumo compacto correspondente no modo `summary` (ou formato atual íntegro quando não há versão compacta) ou o formato completo no modo `full`.

## Testes obrigatórios (FR-018)

Sucesso total; stopOnError=true parando no meio com índice+mensagem exata; recursão recusada; ferramenta de ponte recusada; lista vazia; >100; prevalecimento do `responseMode` do passo; status parcial/erro.