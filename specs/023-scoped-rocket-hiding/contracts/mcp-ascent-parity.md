# Contrato: paridade MCP — decisões de subida por camada/cue (feature 023)

Estende as superfícies MCP existentes SEM criar tool nova (contagem permanece **20** — R5 de research.md). Convenções herdadas: erro estruturado `McpDomainError` com `hint` pt-BR acionável; `null`/omissão = "herdar" (convenção dos campos `number | null` das features 010/015, estendida a booleanos).

## 1. `manage_layer`

Ação nova no union `LayerActionInput` (`src/mcp/ShowSession.ts:149-159`):

```ts
{ action: 'set_ascent'; layerId: string;
  hideAscentVisuals?: boolean | null;   // null | omitido = herdar
  muteLaunchAudio?:   boolean | null }
```

- Pelo menos um dos dois campos presente e não-`undefined` (ação sem efeito é erro com hint).
- Recusa em camada `kind = 'audio'` com hint pt-BR (parity com `set_launch_depth`/`set_burst_depth`).
- Ação `create` aceita os mesmos dois campos opcionais.

## 2. `add_cues` / `update_cues`

Dois campos opcionais por cue no schema zod:

```ts
hideAscentVisuals?: z.boolean().nullable().optional()  // null | omitido = herdar
muteLaunchAudio?:   z.boolean().nullable().optional()
```

- Validação estrita (booleano ou `null`); tipo inválido ⇒ `McpDomainError` com hint citando o domínio tri-state.
- Em cue `mine`: aceitos e persistidos, sem efeito na simulação (FR-012) — possivelmente com warning não bloqueante no payload (parity com o warning de profundidade em `mine` da feature 008).

## 3. `inspect_show`

Por camada de fogos e por cue (onde já há detalhe), novo bloco:

```
ascent: { hideVisuals, muteAudio,            // decisões cruas (undefined quando herdar)
          hideVisualsEffective, muteAudioEffective }  // resolvidos pela cascata (FR-011/SC-007)
```

O bloco de settings da feature 019 (`ShowDiagnostics.ts:331`) permanece como está. Quando `inspect_show` exige flag de detalhe para listar cues, os blocos por cue seguem a mesma gate (convenção verificada: payload de cues é gated por include).

## 4. Ponte ao vivo 127.0.0.1

Nenhum endpoint novo — a sincronização espelha o projeto via codec `.fw` v12 e herda a paridade por construção (precedente 019/T015). Teste pinned: round-trip encode/decode do snapshot leve com decisões em camada/cue.

## 5. Bundle standalone

`src/show/*` muda ⇒ par obrigatória `npm run typecheck:mcp` + `npm run build:mcp`; contagem de tools inalterada ⇒ asserções `toHaveLength`/`toBe(20)`/`(20 tools)` NÃO mudam (verificar por grep antes de afirmar — skill rule).