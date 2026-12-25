# Contract: Bridge ao vivo — transporte de música/binário (feature 016)

Normativo para FR-013 (requisitos operacionais i–iv) e US5 cenário 4. Base: research R6/R7. Estado atual verificado: `src/mcp/LiveBridgeServer.ts` (pareamento, `/state` `:402-469`, `/ack`, SSE `show_update` `:583-588`, `MAX_BODY_BYTES = 2 MB` `:53`, `ackTimeoutMs = 3000` `:116`) e `src/ui/McpBridgeClient.ts` (`postState` codifica SEM blobs `:360`, debounce 150 ms `:150,334-345`, `handleShowUpdateEvent` `:400-450`, `AiUndoSnapshot` `:13-15,185-188`).

## 1. Princípio: plano de controle leve + canal binário dedicado

O protocolo JSON/SSE existente NÃO muda de forma: pareamento por código, auth `X-PyroLab-Token`, proteção Play Show (recusa `play-show-active` — `McpBridgeClient.ts:415-425`, `LiveBridgeServer.ts:571-577`) e o ack com timeout de 3 s permanecem. Áudio viaja por um canal novo, sob demanda, nunca no caminho quente do debounce.

## 2. Endpoints novos no `LiveBridgeServer` (loopback 127.0.0.1, mesma auth)

| Endpoint | Método | Corpo | Limite |
|----------|--------|-------|--------|
| `/audio-blob` | POST | octet-stream cru + header obrigatório `X-PyroLab-Blob-Hash` (SHA-256 hex lowercase dos bytes, 64 chars) | limite PRÓPRIO por blob (suficientemente generoso para músicas — não o `MAX_BODY_BYTES` de 2 MB que continua valendo só para o JSON de controle); sem timer de ack |
| `/audio-blob/:blobHash` | GET | resposta octet-stream com os bytes; 404 se o servidor não possui o blob | — |

- **CORS obrigatório (`LiveBridgeServer.setCorsHeaders`, `:240-243`)**: adicionar `X-PyroLab-Blob-Hash` em `Access-Control-Allow-Headers` (hoje libera apenas `Content-Type, X-PyroLab-Token`). Sem isso, o preflight `OPTIONS` do navegador bloqueia 100% dos uploads `POST /audio-blob` (testes com `fetch` de Node não detectam).
- **Por que SHA-256 (`blobHash`) e NÃO `asset.blobId`**: `FwFormat.ts:625-631` não serializa `asset.blobId` no `.fw`; `FwFormat.ts:1165` sempre regenera `blob-fw-${i + 1}-${id}` no decode; e `ShowStore.nextBlobId()` (`ShowStore.ts:1423-1431`) é um contador sequencial local (`blob-1`, `blob-2`, ...) que colide entre browser e MCP. O hash SHA-256 resolve os três problemas de uma vez (sobrevive ao round-trip `.fw`, elimina colisão entre lados e deduplica uploads idênticos) sem alterar o contêiner PYFW v9.
- **Fonte única da verdade no servidor**: `LiveBridgeServer` **NÃO** mantém um registro duplicado separado que seria apagado em `session_replaced`/nova pareagem. Ele lê/resolve blobs diretamente a partir de `session.store.getAudioBlobs()` (com cache `WeakMap<Uint8Array, string>` para `blobHash` → zero re-hash em edições leves) e mantém apenas um staging transitório `Map<blobHash, Uint8Array>` para bytes enviados via `POST /audio-blob` que ainda aguardam o próximo `/state` associá-los ao `assetId`. Reconectar/substituir aba **nunca** apaga áudio já importado na `ShowSession` (ex.: via `manage_audio`).
- **Tipo `AudioManifestEntry`**: `{ assetId: string; blobHash: string; byteLength: number }` (assets pendentes/0 bytes ficam fora do manifest ou com `blobHash` ausente).

## 3. Browser → MCP: push por diferença (FR-013 iii)

1. `postState` continua enviando `fwBase64` LEVE (projeto codado SEM blobs — hoje `McpBridgeClient.ts:360`; mantém o payload do debounce de 150 ms pequeno).
2. O corpo do `/state` ganha `audioManifest: AudioManifestEntry[]` — um item por asset local com bytes > 0, usando `blobHash` (SHA-256 em cache `WeakMap<Uint8Array, string>`, custo ~0 ms no debounce).
3. A resposta do `/state` (hoje `{ ok, serverRevision }` — `LiveBridgeServer.ts:459-462`) ganha `knownBlobHashes: string[]` (hashes presentes no registro vivo de `session.store.audioBlobs` + staging).
4. Ao receber `/state` com `fwBase64`, o servidor decodifica o projeto (`loadProjectFromBrowser`) e **reconcilia** cada entrada de `audioManifest` pelo `assetId`: se o hash já existir no store/staging, registra/associa os bytes ao `asset.blobId` recém-gerado pelo `decodeFwFile` (nunca deixa `blob-fw-1-audio-1` órfão).
5. O cliente compara `audioManifest` com `knownBlobHashes` e faz `POST /audio-blob` SOMENTE para os hashes faltantes (associando via `X-PyroLab-Blob-Hash`). Um segundo `/state` subsequente (ex.: arrastar bloco de fogo) NÃO reenvia blob já conhecido — requisito (iii) literal.
6. Upload é fire-and-forget por blob com retry único; ao concluir um upload de hash que corresponde a um `assetId` presente na sessão, o servidor liga os bytes ao `asset.blobId` vivo do `ShowSession`. Falha não derruba o estado de controle (mesma filosofia do catch em `postState` — `McpBridgeClient.ts:380-382`).
7. **`FetchLike` (`McpBridgeClient.ts:35-38`)**: estender o tipo de retorno com `json(): Promise<unknown>` e `arrayBuffer(): Promise<ArrayBuffer>` (hoje só declara `{ ok: boolean; status: number }`).

## 4. MCP → Browser: pull sob demanda (FR-013 iv / US5 cenário 4)

1. **`LiveBridgeServer.syncToBrowser()` (encode em `:580`) MUST chamar a variante leve `this.session.encodeToFwBase64Light()`** (sem blobs — corrige o estado atual em que `encodeToFwBase64()` em `ShowSession.ts:559-562` embute todos os bytes no SSE!). O evento `show_update` leva `fwBase64` LEVE + `summaryLabel` + `audioManifest: AudioManifestEntry[]` (com os hashes dos assets que têm bytes > 0 no servidor).
2. Em `handleShowUpdateEvent`, após aplicar o projeto (`onApplyRemoteProject`), o cliente reconcilia cada item de `audioManifest` pelo `assetId` contra seu cache local por `blobHash` (`WeakMap<Uint8Array, string>`): se o browser já tem os bytes daquele hash, apenas religa ao novo `asset.blobId` (zero download, zero re-decode!). Para hashes ausentes localmente, faz `GET /audio-blob/:blobHash`, valida/registra no store (`registerAudioBlob(asset.blobId, bytes)`) e decodifica no `musicPlayer` — mesmo padrão assíncrono já usado na abertura de arquivo (`src/main.ts:1963-1975`).
3. Blobs ausentes no servidor (404) não são erro fatal: o item segue "sem conteúdo" localmente e aparece sinalizado no stash (FR-016/SC-010).
4. O ack de `show_update` (`postAck`) permanece com o timeout de 3 s — o pull de blobs é posterior/independente do handshake de ack e não passa por esse timer.

## 5. Invalidação seletiva do cache decodificado (FR-013 iv)

- `onApplyRemoteProject` (`src/main.ts:2208-2225`) e `handleUndoAiUpdate` (`src/main.ts:2021-2040`) passam a sincronizar o cache do `musicPlayer` **de forma seletiva por `blobHash`/`assetId`**:
  - Assets removidos ⇒ `musicPlayer.dropCachedBuffer(assetId)`.
  - Assets cujo `blobHash` mudou (ex.: `Substituir` via MCP ou undo que reverteu uma substituição) ⇒ `dropCachedBuffer(assetId)` + redecodificação dos bytes correspondentes.
  - Assets inalterados (mesmo `blobHash`) ⇒ buffer decodificado preservado sem re-decode nem interrupção (evita redimensionar/redecodificar músicas de 5 min quando a IA só mexe em fogos).
- `AiUndoSnapshot` (`src/ui/McpBridgeClient.ts:13-15`): inalterado — guarda apenas o projeto anterior; os bytes permanecem no registro vivo por copy-on-write (undo não clona binário).
- "Desfazer" da IA restaura metadados/anteriores; se o snapshot aponta para `blobId` que ainda está registrado, o conteúdo continua tocável sem retransferência.

## 6. Limites e timeouts (FR-013 i–ii)

- (i) Nenhum limite artificial de 2 MB para payloads de áudio: o teto de `MAX_BODY_BYTES` (`LiveBridgeServer.ts:53`) permanece restrito ao JSON de controle; `/audio-blob` tem limite próprio documentado e generoso.
- (ii) Transferências grandes não passam pelo `ackTimeoutMs = 3000` (`:116`): blob é request HTTP direto, sem o timer de ack do handshake SSE.

## 7. Testes normativos

- `tests/unit/live-bridge.test.ts`: POST/GET de blob (auth obrigatória, hash vazio/inválido recusado, 404 para desconhecido); preflight `OPTIONS` retorna `X-PyroLab-Blob-Hash` em `Access-Control-Allow-Headers`; `/state` devolve `knownBlobHashes` e reconcilia `audioManifest` com os `blob-fw-*` gerados pelo decode; `syncToBrowser` envia `fwBase64` LEVE (sem bytes de áudio no SSE) + `audioManifest`; reconexão/nova pareagem **não** apaga áudio importado na `ShowSession`.
- `tests/unit/mcp-bridge-client.test.ts`: push por diferença (segundo ciclo não reenvia hash conhecido; debounce de fogos não toca o canal binário); pull pós-`show_update` reconcilia por `assetId`/`blobHash` (reaproveita bytes já existentes localmente sem GET; baixa e decodifica apenas hashes faltantes; 404 ⇒ item fica pendente sem quebrar o apply); `FetchLike` com `.json()`/`.arrayBuffer()`.
- DOM (`main.ts` cache invalidation seletiva): browser gate na validação final (convenção do repo — sem harness de DOM).
