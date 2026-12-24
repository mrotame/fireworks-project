# Contract: Paridade MCP — Profundidade de Explosão e Escala (feature 015)

Normativo para `src/mcp/createMcpServer.ts`, `src/mcp/ShowSession.ts` e o mirror de catálogo em `src/show/FireworkCatalog.ts`. A contagem de tools MCP **permanece 18** (asserção em `tests/unit/mcp-standalone.test.ts` L67/L110 não muda; nenhuma tool nova — FR-014 lista apenas extensão das existentes). Toda mensagem de erro/aviso em pt-BR com formatação acionável existente (`formatMcpErrorResult`).

## 1. `get_pyrolab_catalog` (resource + tool)

Extensão do objeto `limits` (mirror puro em `src/show/`):

```ts
burstDepthRange: {
  min: 250, max: 100_000,           // MESMOS limites da partida (LAUNCH_DEPTH_LIMITS)
  step: 10,
  note: 'Escala 1:10 em cm; modo automático = explosão no plano de partida efetivo'
}
explosionScaleRange: { min: 25, max: 400, default: 100 }   // percentual inteiro por fogo
```

A descrição da tool (string pt-BR enviada no bundle) deve citar ambos os ranges — strings de descrição contam para a verificação de drift da convenção do repo (grep do texto antigo repo-wide ao atualizar).

## 2. `create_show` / `update_show_settings`

| Campo | Schema | Semântica |
|---|---|---|
| `burstDepthCm` | `z.number().nullable().optional()` | Settings do projeto. `number` 250–100.000 ⇒ define override; `null` (apenas update) ⇒ remove campo ⇒ automático; omitido ⇒ no-op. Idêntico ao shape do `launchDepthCm` existente |

- `ShowSession.updateSettings` aplica via `store.updateSettings({ burstDepthCm })` com validação `validateLaunchDepthCmOrThrow` (reuso) e bumps de revisão monotônica.
- `inspect_show` passa a reportar, em `settings`, o resolvido `burstDepth: ResolvedProjectBurstDepth` e, em cada camada, `burstDepth: ResolvedCueBurstDepth` (ao lado de `launchDepth` existente em `ShowDiagnostics.ts` L222/L300) — valores efetivos + modo (auto/fixed/inherit) + source.
- Cada cue em `inspect_show` (modo detalhe) reporta `explosionScalePct` efetivo (100 quando ausente).

## 3. `manage_layer`

- Nova action: **`set_burst_depth`** — exige `layerId` + `burstDepthCm: number | null` (obrigatório para a action; `null` ⇒ herdar do projeto). Guard de camada de áudio: recusa com `McpDomainError('INVALID_INPUT', 'Profundidade de explosão é exclusiva de camadas de fogos...')` — mensagem espelhando o guard de launch depth existente (`ShowSession.ts` L854–L860).
- Action `create`: campo opcional `burstDepthCm` na camada criada (mesma validação; recusa se combinado com `kind: 'audio'`).
- Retorno inclui a camada atualizada + `burstDepth` resolvido (paridade com o retorno de `set_launch_depth`).
- `duplicate_layer`: preserva `burstDepthCm` da camada original no clone (US3 cenário 5); não clona nada além dos metadados existentes.

## 4. `add_cues` / `update_cues`

| Campo | Schema | Semântica |
|---|---|---|
| `explosionScalePct` | `z.number().optional()` (add) / `z.number().nullable().optional()` (update) | Add: inteiro 25–400 ⇒ seta no cue; ausente ⇒ 100% (campo omitido). Update: `number` ⇒ define; `null` ⇒ restaura automático (remove campo); mesmo padrão dos campos trajectory (`launchX`/`swayIntensity`, L742–L749) |

- Validação fora da faixa ⇒ erro acionável em pt-BR citando `explosionScaleRange` do catálogo (não clamp silencioso na borda MCP — clamp é comportamento do arraste de UI, não da API).
- `update_cues` com `trackId` novo (mover entre camadas): `explosionScalePct` intocado; a profundidade de explosão efetiva passa a ser a da nova camada por resolução (FR-018/Q5 — nenhum campo novo no cue para herdar).
- Avisos não bloqueantes existentes (ex.: encaixe automático na primeira camada visível) permanecem.

## 5. Ponte ao vivo (`LiveBridgeServer` / `McpBridgeClient`)

- Sincronização via projeto serializado existente — os campos novos fluem sem mudança de protocolo (o snapshot carrega `ShowProject` completo).
- Reason strings de Play Show (`empty-show`, `no-visible-cues`) e proteções não mudam (nenhum novo kind de elemento foi introduzido).
- "Desfazer" rápido da ponte cobre as novas mutações automaticamente (pilha global de undo do store — FR-017).

## 6. Testes normativos

- `tests/unit/mcp-server-tools.test.ts`: schemas aceitando/recusando os novos campos; `set_burst_depth` em camada de áudio recusado; `null` restaura; inspect reporta efetivos; duplicação preserva.
- `tests/unit/mcp-standalone.test.ts`: contagem 18 inalterada (rodar apenas se o bundle for regenerado — `npm run typecheck:mcp && npm run build:mcp`).
- Smoke stdio: `scripts/mcp-stdio-smoke.py` (handshake + contagem + um live call com `burstDepthCm`).