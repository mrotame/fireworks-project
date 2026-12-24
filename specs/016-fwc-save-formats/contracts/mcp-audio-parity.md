# Contract: Paridade MCP — formatos `.fw`/`.fwc` em disco e tool `manage_audio` (feature 016)

Normativo para FR-013 (superfície em disco), FR-014 (no MCP), FR-015 e US5. Base: research R4/R5/R9. Bridges ao vivo: contrato irmão `live-bridge-binary.md`.

## 1. Guard de extensão (`src/mcp/FwFileAccess.ts`)

- `validateFwFilePath` (hoje restringe a `.fw` — `:43-48`, mensagem de erro em pt-BR em `:44-48`): passa a aceitar `.fw` E `.fwc`; mensagens atualizadas para citar as duas extensões. Demais guardas intactos (caminho vazio, `\0`, resolve, stat, leitura atômica com `.tmp` + rename — `:187-195`).
- `readFwFileFromDisk` (hoje usa `decodeFwFile` descartando blobs — `:98`): passa a `decodeFwFileWithBlobs`, retornando `{ filePath, project, audioBlobs, bytesRead }`. Erros `FwFileError` seguem mapeados para `McpDomainError INVALID_FW_FILE` (`:104-111`).
- `saveFwFileToDisk(project, filePath, overwrite, audioBlobs?)`: codifica COM `audioBlobs` quando a extensão de destino é `.fwc` e SEM quando é `.fw` (FR-013 — hoje codifica sempre sem blobs, `:177`). Escrita atômica preservada.

## 2. Semântica de descarte não silencioso (FR-014 no MCP)

Ao sobrescrever (`overwrite: true`) um `.fw` EXISTENTE que contenha áudio embutido (≥ 1 asset com bytes > 0 no arquivo de destino), gravando no formato leve:

- Default: RECUSA com `McpDomainError` acionável em pt-BR explicando que as músicas sairiam do arquivo e recomendando (a) destino `.fwc` ou (b) repetição com `confirmAudioDiscard: true`.
- `save_fw_show` ganha o parâmetro opcional `confirmAudioDiscard: boolean` (default false). Com true, grava leve descartando os bytes deliberadamente.
- A mesma checagem NÃO se aplica a `.fwc` (que preserva/embutte áudio) nem a `.fw` sem áudio embutido no destino.

## 3. Alerta de `.fwc` incompleto (FR-016 no MCP)

Ao salvar `.fwc` com ≥ 1 asset do stash sem bytes (`getAudioBlobs().get(asset.blobId)` ausente ou `byteLength === 0`):

- Default: RECUSA com `McpDomainError` listando os nomes dos itens pendentes e sugerindo reimportar antes.
- Parâmetro opcional `allowIncompleteAudio: boolean` (default false): com true, grava com os itens marcados como pendentes (0 bytes), simétrico ao "Prosseguir mesmo assim" da UI.

## 4. Tool nova `manage_audio` (FR-015 — contagem 18 → 19)

Registrada em `src/mcp/createMcpServer.ts` no padrão das tools compostas por ação (`manage_layer`/`manage_track`). Schema union por `action`:

### 4.1 `import_asset`

| Parâmetro | Tipo | Regra |
|-----------|------|-------|
| `filePath` | string (obrigatório) | arquivo de áudio no sistema de arquivos do servidor MCP |
| `onNameConflict` | `'copy' \| 'replace' \| 'reject'` (opcional, default `'copy'`) | espelha o diálogo Substituir/"cópia N" da UI 014; identidade por nome original (`ShowStore.validateImportInput` — `src/show/ShowStore.ts:1439-1461`) |

Fluxo: reusar `detectAudioFile({ fileName: path.basename(filePath) })` de `src/show/AudioStash.ts:86-120` (allowlist MP3/WAV/OGG/OPUS/M4A/AAC/FLAC — mapeia `.opus→'ogg'` e `.aac→'m4a'`, respeita `MAX_AUDIO_NAME_LEN`, erro estruturado pt-BR fora da lista) → `fs.readFile` → `parseAudioMetadata(bytes, format)` (`src/show/AudioMetadata.ts`, R4 — duração REAL validada offline; nunca aceitar valor do agente) → `'copy'`: `generateCopyName` (`src/show/AudioStash.ts:127-136`, nome vira `"<base> cópia N.<ext>"` se taken) + `store.importAudioAsset`; `'replace'`: asset existente recebe `store.replaceAudioAssetContent(assetId, bytes, durationSec)` (copy-on-write: novo blobId, trims clampados — `ShowStore.ts:1495-1529`); `'reject'`: erro acionável citando o nome em conflito. Toda ação mutadora de `manage_audio` chama `session.bumpRevision('mcp')`.

### 4.2 `delete_asset`

`assetId` → `store.deleteAudioAsset(assetId)` (cascata de blocos já pura — `ShowStore.ts:1564-1579`, um único entry de undo). Desconhecido ⇒ erro `ASSET_NOT_FOUND` com sugestão de `inspect_show`.

### 4.3 `add_cue` / `move_cue` / `resize_trim` / `remove_cue`

Delegam aos mutadores existentes, cujos guards da 014 permanecem normativos:

| Ação | Mutador | Parâmetros | Guards (existentes + MCP) |
|------|---------|-----------|---------------------------|
| `add_cue` | `store.addAudioCue` (`ShowStore.ts:1644`) | `trackId`, `assetId`, `startTime?`, `trimStartSec?`, `trimEndSec?` | faixa deve ser de camada `kind === 'audio'`; trim default = duração total clampada. **ATENÇÃO**: `store.addAudioCue` **não** checa `hasAudioTrackOverlap` — o handler MCP (ou helper público no store) **MUST** recusar sobreposição com `McpDomainError('TRACK_OVERLAP', ...)` pt-BR (FR-015) |
| `move_cue` | `store.moveAudioCue` (`:1715`) | `cueId`, `targetTrackId`, `desiredStartTime` | camada de áudio + resolução anti-sobreposição flush esquerda/direita. **ATENÇÃO**: quando bloqueado, `store.moveAudioCue` retorna o `cue` inalterado (não `null` — `:1769-1772`); comparar posição antes/depois para reportar `{ cue, moved, snapped, blocked }` com honestidade |
| `resize_trim` | `store.resizeAudioCueTrim` (`:1840`) | `cueId`, `trimStartSec`, `trimEndSec` | `MIN_AUDIO_BLOCK_SEC`; clamp à duração do asset |
| `remove_cue` | `store.removeAudioCue` (`:1825`) | `cueId` | desconhecido ⇒ erro acionável |

Recusas dos mutadores (`null`/false) convertem-se em `McpDomainError INVALID_INPUT` pt-BR no padrão `formatMcpErrorResult`. Camadas de áudio são criadas via `manage_layer(create, kind: 'audio')` já existente (`src/mcp/ShowSession.ts:807-845`) — a description de `manage_audio` cita isso.

### 4.4 `inspect_show` e `get_pyrolab_catalog` (descoberta pelo agente)

- **`inspectShow` (`src/show/ShowDiagnostics.ts:320-332`)**: hoje retorna apenas `audioAssetCount`, `audioCueCount` e `audioAssets` sem status de conteúdo, e **omite `audioCues`**. Passar `audioBlobs?: ReadonlyMap<string, Uint8Array>` (a partir de `session.store.getAudioBlobs()`) para:
  - Expor `hasContent: boolean` em cada item de `audioAssets` (`true` se blob existe e `byteLength > 0`, `false` se pendente).
  - Expor `audioCues[]` (`id`, `trackId`, `assetId`, `startTime`, `trimStartSec`, `trimEndSec`, `durationSec`) sempre que houver blocos de áudio — sem isso o agente não descobre IDs/trims para `move_cue`, `resize_trim` e `remove_cue`.
- **`get_pyrolab_catalog`**: ganhar seção `audio` com a allowlist de formatos (incl. `.opus`/`.aac`), `minBlockSec` e as políticas de conflito — paridade informacional com o catálogo de fogos.

### 4.5 O que NÃO muda

- `add_cues`/`update_cues` continuam recusando camadas de áudio (guard cross-type da 014 — ex. `ShowSession.ts:1377`): paridade de edição de áudio é exclusivamente via `manage_audio`.
- A **mensagem** pt-BR do guard (`src/mcp/ShowSession.ts:1380` — hoje "Conteúdo de camada de áudio é criado apenas pela interface web.") é atualizada no mesmo batch para citar `manage_audio` (ex.: "Conteúdo de camada de áudio é criado via manage_audio ou pela interface web.") — o comportamento de recusa permanece intacto.

## 5. `ShowSession` — blobs em disco e no bridge

- `loadProjectFromDisk(project, filePath, audioBlobs?)`: repassa os blobs ao `store.loadProject` (FR-017 vale também aqui; hoje chama sem blobs — `src/mcp/ShowSession.ts:548-552`).
- `isUntouchedEmptyDraft()` (`src/mcp/ShowSession.ts:533-535`): considerar também `(project.audioAssets?.length ?? 0) === 0 && (project.audioCues?.length ?? 0) === 0` (hoje só olha `cues.length === 0`, tratando shows só com música como rascunho vazio).
- **`encodeToFwBase64()` (`:559-562`) vs `encodeToFwBase64Light()`**: criar/expor `encodeToFwBase64Light()` (`encodeFwFile(this.store.getProject())` — **sem blobs**) para uso obrigatório por `LiveBridgeServer.syncToBrowser()` (contrato `live-bridge-binary.md` §4). Manter `encodeToFwBase64()` com blobs apenas para uso explícito que precise do pacote completo.
- Novos passthroughs para o bridge: registro/leitura de blob sob demanda (`registerAudioBlob`/blob getter + `blobHash` via `node:crypto` SHA-256) alimentando o canal de blobs.

## 6. Atualizações obrigatórias no mesmo batch (convenção do repo)

- `tests/unit/mcp-standalone.test.ts:67,110`: `expect(tools.tools.length).toBe(19)` (stdio e --http).
- Smoke stdio (script do skill `pyrolab-spec-workflow`) + `README-MCP.md` + descriptions dos tools afetados (`open_fw_show`/`save_fw_show` citam `.fw`/`.fwc`).
- `npm run typecheck:mcp` + `npm run build:mcp` antes de testar (bundle estático gitignored envelhece e a asserção de contagem falha contra o bundle velho).

## 7. Testes normativos

- Guard: `.fwc` aceito; `.fwx`/outro recusado com mensagem citando as duas extensões.
- Round-trip em disco: salvar `.fwc` com blobs → reabrir → `audioBlobs` idênticos; salvar `.fw` leve → reabrir → metadados intactos, blobs vazios.
- Descarte: `save_fw_show(overwrite)` sobre `.fw` com áudio ⇒ erro sem `confirmAudioDiscard`; com true ⇒ grava leve.
- `manage_audio`: todas as 6 ações + as 3 políticas de conflito + corrompido/truncado (`parseAudioMetadata` falha) + guard de camada errada + duração real (não aceita valor do agente — não há parameter de duração no schema).
