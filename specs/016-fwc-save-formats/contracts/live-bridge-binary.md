# Contract: Bridge ao vivo — transporte de música/binário (feature 016)

Normativo para FR-013 (requisitos operacionais i–iv) e US5 cenário 4. Base: research R6/R7. Estado atual verificado: `src/mcp/LiveBridgeServer.ts` (pareamento, `/state` `:402-469`, `/ack`, SSE `show_update` `:583-588`, `MAX_BODY_BYTES = 2 MB` `:53`, `ackTimeoutMs = 3000` `:116`) e `src/ui/McpBridgeClient.ts` (`postState` codifica SEM blobs `:360`, debounce 150 ms `:150,334-345`, `handleShowUpdateEvent` `:400-450`, `AiUndoSnapshot` `:13-15,185-188`).

## 1. Princípio: plano de controle leve + canal binário dedicado

O protocolo JSON/SSE existente NÃO muda de forma: pareamento por código, auth `X-PyroLab-Token`, proteção Play Show (recusa `play-show-active` — `McpBridgeClient.ts:415-425`, `LiveBridgeServer.ts:571-577`) e o ack com timeout de 3 s permanecem. Áudio viaja por um canal novo, sob demanda, nunca no caminho quente do debounce.

## 2. Endpoints novos no `LiveBridgeServer` (loopback 127.0.0.1, mesma auth)

| Endpoint | Método | Corpo | Limite |
|----------|--------|-------|--------|
| `/audio-blob` | POST | octet-stream cru + header obrigatório `X-PyroLab-Blob-Id` (string não-vazia) | limite PRÓPRIO por blob (suficientemente generoso para músicas — não o `MAX_BODY_BYTES` de 2 MB que continua valendo só para o JSON de controle); sem timer de ack |
| `/audio-blob/:blobId` | GET | resposta octet-stream com os bytes; 404 se o servidor não possui o blob | — |

- O servidor mantém um registro de sessão `Map<blobId, Uint8Array>` (substituído no `session_replaced`/nova pareagem, junto com o estado atual — `LiveBridgeServer.ts:359`).
- `blobId` é a chave de diff: imutável por conteúdo na 014 (Substituir cria blobId novo — copy-on-write, `src/show/ShowStore.ts:1489-1511`), logo presença por id basta; não há hash de conteúdo.
- Bytes recebidos alimentam o registro vivo do `ShowSession` via passthrough `registerAudioBlob` (data-model §6) — o store já expõe a API (`src/show/ShowStore.ts:1397,1406`).

## 3. Browser → MCP: push por diferença (FR-013 iii)

1. `postState` continua enviando `fwBase64` LEVE (projeto codado SEM blobs — hoje `McpBridgeClient.ts:360`; mantém o payload do debounce de 150 ms pequeno).
2. O corpo do `/state` ganha `blobIds: string[]` — os ids referenciados pelos assets do projeto local.
3. A resposta do `/state` (hoje `{ ok, serverRevision }` — `LiveBridgeServer.ts:459-462`) ganha `knownBlobIds: string[]` (o que o registro do servidor já possui).
4. O cliente compara e faz `POST /audio-blob` SOMENTE para os faltantes. Um segundo `/state` subsequente (ex.: arrastar bloco de fogo) NÃO reenvia blob já conhecido — requisito (iii) literal.
5. Upload é fire-and-forget por blob com retry único; falha não derruba o estado de controle (mesma filosofia do catch em `postState` — `McpBridgeClient.ts:380-382`).

## 4. MCP → Browser: pull sob demanda (FR-013 iv / US5 cenário 4)

1. `show_update` via SSE continua levando `fwBase64` LEVE + `summaryLabel` (formato do payload inalterado — `LiveBridgeServer.ts:583-588`).
2. Em `handleShowUpdateEvent`, após aplicar o projeto (`onApplyRemoteProject`), o cliente identifica assets sem bytes locais e faz `GET /audio-blob/:blobId` para cada um; registra no store (`registerAudioBlob`) e decodifica no `musicPlayer` — mesmo padrão assíncrono já usado na abertura de arquivo (`src/main.ts:1963-1975`).
3. Blobs ausentes no servidor (404) não são erro fatal: o item segue "sem conteúdo" localmente e aparece sinalizado no stash (FR-016/SC-010).
4. O ack de `show_update` (`postAck`) permanece com o timeout de 3 s — o pull de blobs é posterior/independente do handshake de ack e não passa por esse timer.

## 5. Invalidação do cache decodificado (FR-013 iv)

- `onApplyRemoteProject` (`src/main.ts:2208-2225`) e `handleUndoAiUpdate` (`src/main.ts:2021-2040`) passam a chamar `musicPlayer.dropCachedBuffer()` + redecodificação dos assets com bytes disponíveis após o `loadProject` (espelho do open — hoje nenhum dos dois invalida o cache, deixando buffers stale).
- `AiUndoSnapshot` (`src/ui/McpBridgeClient.ts:13-15`): inalterado — guarda apenas o projeto anterior; os bytes permanecem no registro vivo por copy-on-write (undo não clona binário).
- "Desfazer" da IA restaura metadados/anteriores; se o snapshot aponta para blobId que ainda está registrado, o conteúdo continua tocável sem retransferência.

## 6. Limites e timeouts (FR-013 i–ii)

- (i) Nenhum limite artificial de 2 MB para payloads de áudio: o teto de `MAX_BODY_BYTES` (`LiveBridgeServer.ts:53`) permanece restrito ao JSON de controle; `/audio-blob` tem limite próprio documentado e generoso.
- (ii) Transferências grandes não passam pelo `ackTimeoutMs = 3000` (`:116`): blob é request HTTP direto, sem o timer de ack do handshake SSE.

## 7. Testes normativos

- `tests/unit/live-bridge.test.ts`: POST/GET de blob (auth obrigatória, id vazio recusado, 404 para desconhecido); `/state` devolve `knownBlobIds`; registro substituído em nova pareagem.
- `tests/unit/mcp-bridge-client.test.ts`: push por diferença (segundo ciclo não reenvia blob conhecido; debounce de fogos não toca o canal binário); pull pós-`show_update` aplica + registra + decodifica; 404 ⇒ item fica pendente sem quebrar o apply.
- DOM (`main.ts` cache invalidation): browser gate na validação final (convenção do repo — sem harness de DOM).
