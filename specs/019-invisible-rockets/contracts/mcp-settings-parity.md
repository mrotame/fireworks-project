# Contrato: paridade MCP das opções de ascensão (feature 019)

Superfície: servidor MCP local (`src/mcp/`), 19 tools (contagem inalterada). Validação em `ShowSession.ts`, schemas em `createMcpServer.ts`.

## 1. `create_show` — bloco `settings` (extensão opcional)

```
settings.hideAscentVisuals?: boolean   // ausente ⇒ false (clássico)
settings.muteLaunchAudio?: boolean     // ausente ⇒ false (clássico)
```

- Tipo não-booleano ⇒ erro `McpDomainError` estruturado com hint (mesma política de `waterEnabled`/`launchDepthCm`).
- Ausência ⇒ no-op, comportamento clássico preservado (retrocompat de chamadas antigas).

## 2. `update_show_settings` — patch (extensão opcional)

Mesmos dois campos opcionais diretamente no topo do `inputSchema` (padrão de `waterEnabled`, `loopShow`, `muted`):

```
{ hideAscentVisuals?: boolean, muteLaunchAudio?: boolean }
```

- Patch só altera os campos presentes; `null` NÃO é aceito para estes campos (diferente de `launchDepthCm`/`burstDepthCm`, que usam `null` ⇒ automático): o valor clássico aqui é simplesmente omitir ou enviar `false`.
- Registro no undo do navegador via snapshot estrutural (FR-010) quando aplicado pela ponte ao vivo.

## 3. `inspect_show` — saída (extensão)

No bloco de settings do projeto, reporta os estados EFETIVOS:

```
settings.hideAscentVisuals: boolean   // efetivo (undefined ⇒ false)
settings.muteLaunchAudio: boolean     // efetivo (undefined ⇒ false)
```

## 4. `get_pyrolab_catalog` — sem mudança

Não há limites numéricos novos a expor (flags booleanas). A descrição da tool não menciona as opções (não há contagem/string a corrigir além das que já citam settings em geral).

## 5. Ponte ao vivo `127.0.0.1`

- Sem endpoint novo: o `McpBridgeClient` sincroniza o projeto via `encodeFwFile`/`decodeFwFile`; os campos viajam no payload `.fw` v10 automaticamente (R4/R5).
- `LiveBridgeServer` não valida settings individualmente no `/state` (o corpo é o snapshot serializado) ⇒ zero mudança em `src/mcp/LiveBridgeServer.ts`.

## 6. Testes de contrato obrigatórios (`tests/unit/mcp-server-tools.test.ts`)

1. `create_show` com as duas opções ativadas ⇒ aceito; `inspect_show` reporta `true/true`.
2. `update_show_settings` alternando cada uma isoladamente ⇒ efeito refletido em inspeção; invariância da outra.
3. Valor não-booleano (`"sim"`, `1`, `null`) ⇒ erro com hint.
4. Chamada sem os campos (cliente antigo) ⇒ show clássico, inspeção reporta `false/false`.

## 7. Gates de build obrigatórios

Tocar `src/mcp/` ou `src/show/` exige `npm run typecheck:mcp` + `npm run build:mcp` (bundle estático exercitado por `tests/unit/mcp-standalone.test.ts`); contagem de tools permanece 19 ⇒ sem bump em asserts de contagem.