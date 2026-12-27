# Contract: Modos de Resposta nas Tools de Escrita (FR-001..004, 007)

Aplica-se a `add_cues`, `update_cues`, `remove_cues`, `compose_choreography`.

## Parâmetro novo

```json
{ "responseMode": "summary" | "full" }   // opcional; padrão: "summary"
```

## Modo "summary" (novo padrão)

Envelope de sucesso das 4 tools (campos completos em data-model.md §1):

```json
{
  "ok": true,
  "tool": "add_cues",
  "affectedCount": 300,
  "revision": 7,
  "context": { "layerId": "layer-abc" },
  "warningsTotal": 24,
  "warnings": ["…até 10 únicos, ordem de ocorrência…"],
  "firstId": "cue-0001",
  "lastId": "cue-0300"
}
```

Regras: `ok: true` sempre presente em sucesso; omitir array completo de cues; dedup de avisos ≤ 10 mantendo `warningsTotal`; `firstId`/`lastId` = IDs na ordem da chamada (identificador natural quando não há cue IDs; omitidos quando `affectedCount === 0`). Erros usam o envelope existente `{error:true, code, message, hint?, details?}`.

## Modo "full"

Retorno integralmente idêntico ao contrato atual de cada tool (`revision`, `createdCount`, `cues: AddedCueSummary[]`, `warnings`…; `updatedCount`/`updatedCueIds`; `removedCount`/`remainingCueCount`; resultado de coreografia). **Retrocompatibilidade do caminho `full` é requisito (FR-003).**

## Limites e validação

- `add_cues`: máx **500** cues por chamada (antes 200); erro acima disso citando o limite.
- `update_cues`: aceita `updates: [{cueId, patch}]` (≤ 500) OU o modo atual (`cueIds`/`filter` + `patch` único). Misturar `updates` com `cueIds|filter|patch` → recusa por ambiguidade antes de qualquer mutação. `updates` é atômico: cueId inexistente, patch inválido ou cueId duplicado ⇒ zero mutação + erro com índice e cueId.

## Retrocompatibilidade (FR-016)

Chamadas legadas sem parâmetros novos continuam válidas — a única mudança observável é o envelope de sucesso passar a ser o summary; `responseMode: "full"` restaura byte a byte o formato anterior. Documentar em `pyrolab_mcp_spec.md`.