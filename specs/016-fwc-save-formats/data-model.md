# Data Model: Salvamento em Dois Formatos — .fw simples / .fwc completo (feature 016)

Phase 1 do `/speckit-plan`. Citações verificadas por leitura direta na branch `016-fwc-save-formats`. Normativo para o que existe HOJE em `src/show/ShowTypes.ts`; indicado explicitamente o que é novo nesta feature.

## 1. Tipos existentes reutilizados (sem mudança — feature 014)

### 1.1 `AudioAsset` (`src/show/ShowTypes.ts:74-85`)

| Campo | Tipo | Observações |
|-------|------|-------------|
| `id` | `string` | imutável; identidade interna |
| `name` | `string` | nome ORIGINAL do arquivo — chave de identidade para reimportação (FR-003) |
| `format` | `AudioFormatId` | 5 formatos internos (`AudioFormatId` em `src/show/ShowTypes.ts:23`; `AUDIO_FORMAT_ORDER` em :26) a partir de 7 extensões aceitas (`.opus→'ogg'`, `.aac→'m4a'` via `detectAudioFile` em `src/show/AudioStash.ts`) |
| `durationSec` | `number` | > 0 e finito; fonte autoritativa na UI = `decodeAudioData`; no MCP = parser offline (R4) |
| `blobId` | `string` | chave imutável no registro paralelo `Map<blobId, Uint8Array>` fora do undo |

**Invariantes relevantes para esta feature**: um item é "sem conteúdo / aguardando reimportação" quando `audioBlobs.get(asset.blobId)` é ausente ou tem `byteLength === 0` (estado normal de um `.fw` leve reaberto — `FwFormat.ts:1165-1166` registra arrays vazios). Nenhum campo novo é necessário para expressar esse estado: ele é derivado do registro de blobs.

### 1.2 `AudioCue` (`src/show/ShowTypes.ts:88+`)

`id`, `trackId` (faixa de camada `kind === 'audio'`), `assetId`, `startTime`, `trimStartSec`, `trimEndSec`. Estrutura independente do formato de salvamento — preservada integralmente nos dois formatos (FR-003/FR-010).

### 1.3 Registro paralelo de blobs (`ShowStore.audioBlobs`)

`Map<blobId, Uint8Array>` fora de `structuredClone` do undo (`UndoHistory.ts:75-87` clona só metadados). API existente: `registerAudioBlob(blobId, bytes)` (`ShowStore.ts:1406`), `getAudioBlobs()` (`:1397`). **Mudança nesta feature (FR-017/R7)**: `loadProject(loaded, audioBlobs?)` passa a substituir o registro SOMENTE quando o parâmetro é fornecido; sem parâmetro, o registro vivo permanece (remove o `clear()` incondicional de `:658`).

## 2. Novo módulo puro `src/show/SaveFormat.ts` (R2)

```ts
export type SaveFormat = 'fw' | 'fwc';

export const SAVE_FORMAT_EXTENSIONS: Record<SaveFormat, string> = {
  fw: '.fw',
  fwc: '.fwc',
};

/** Extensão de um nome de arquivo → formato; desconhecida ⇒ 'fw' (default). */
export function formatFromFileName(fileName: string): SaveFormat;

/** Nome sugerido a partir do título, com a extensão do formato escolhido. */
export function buildSaveFilename(title: string, format: SaveFormat): string;
```

- `buildSaveFilename` generaliza o slug atual de `buildFwFilename` (`src/show/FwFormat.ts:1388-1396`: NFD, lowercase, `[^a-z0-9]+→'-'`, trim de hifens, slice 64, fallback `show-pyrolab`) trocando apenas o sufixo hardcoded `.fw` pela extensão do formato. FR-012.
- `formatFromFileName`: case-insensitive; `.fwc` ⇒ `'fwc'`; `.fw` ⇒ `'fw'`; outro ⇒ `'fw'`.

## 3. Estado transitório de UI/sessão (fora do domínio, fora do undo)

Vive em `src/main.ts` ao lado de `currentFileHandle`:

| Estado | Tipo | Semântica |
|--------|------|-----------|
| `currentSaveFormat` | `SaveFormat \| null` | `null` = nunca salvo (primeiro "Salvar" pergunta — FR-004). Definido por: extensão do arquivo aberto (regra 3), escolha no primeiro salvamento, ou escolha em "Salvar como…" (FR-008) |
| `openedFileHadEmbeddedAudio` | `boolean` | true quando o decode do arquivo aberto retornou ≥ 1 blob com `byteLength > 0`; dispara a confirmação de descarte do FR-014 quando o formato corrente é leve |

Nenhum desses estados entra em `ShowProject`, `UndoSnapshot` ou envelope de clipboard (Assunção da spec: "a escolha de formato não é estado autoral do show"). Zerados em `handleNewShow` e em toda troca de projeto (`handleOpenFile`).

## 4. Novo módulo puro `src/show/AudioMetadata.ts` (R4)

```ts
export interface AudioMetadataOk { ok: true; durationSec: number }
export interface AudioMetadataErr { ok: false; message: string } // pt-BR pronto para toast/erro MCP
export function parseAudioMetadata(bytes: Uint8Array, format: AudioFormatId): AudioMetadataOk | AudioMetadataErr;
```

- Determinístico, sem I/O, sem dependências. Cobertura por formato conforme R4 (WAV/FLAC/OGG exatos por cabeçalho; MP3 via Xing/VBRI ou contagem de frames; M4A/AAC via `moov`/`mdhd` ou ADTS).
- `message` em pt-BR no padrão de `DECODE_FAILURE_MESSAGE` (`src/audio/MusicPlayer.ts:26-27`).
- Consumido APENAS por `src/mcp/` (importação por caminho — FR-015). O bundle web não o importa.

## 5. Extensões MCP (normativo em `contracts/mcp-audio-parity.md`)

- `FwFileAccess`: `validateFwFilePath` passa a aceitar `.fw` e `.fwc` (hoje restringe a `.fw` — `src/mcp/FwFileAccess.ts:43-48`); `readFwFileFromDisk` usa `decodeFwFileWithBlobs` e devolve os blobs; `saveFwFileToDisk(project, filePath, overwrite, audioBlobs?)` codifica COM blobs quando a extensão de destino é `.fwc` e SEM quando é `.fw` (FR-013).
- `ShowSession`: `loadProjectFromDisk(project, filePath, audioBlobs?)` repassa os blobs ao `store.loadProject`; novo passthrough para registro/leitura de blob sob demanda do bridge.
- Nova tool `manage_audio` (R5) — contagem 18 → 19 (`tests/unit/mcp-standalone.test.ts:67,110`).

## 6. Estado do bridge (normativo em `contracts/live-bridge-binary.md`)

- `LiveBridgeServer`: **fonte única da verdade** = `session.store.audioBlobs` (não duplica mapa que se perde em `session_replaced`), mais apenas um staging transitório `Map<blobHash, Uint8Array>` para uploads que precedem o `/state`. Endpoints `POST /audio-blob` (octet-stream cru, header `X-PyroLab-Blob-Hash` SHA-256 hex, liberado em `Access-Control-Allow-Headers`!, limite próprio por blob — não o `MAX_BODY_BYTES` de 2 MB do JSON de controle, `src/mcp/LiveBridgeServer.ts:53`) e `GET /audio-blob/:blobHash`. Auth `X-PyroLab-Token` idêntica ao restante. `syncToBrowser()` usa `encodeToFwBase64Light()` + `audioManifest`.
- `McpBridgeClient`: push por diferença usando `audioManifest: Array<{ assetId, blobHash, byteLength }>` (cache `WeakMap<Uint8Array, string>`) vs `knownBlobHashes` retornado pelo `/state`; upload só do que falta. Pull pós-`show_update` reconcilia por `assetId`/`blobHash` (`GET` só dos hashes ausentes localmente). `postState` continua codando o projeto SEM blobs (`src/ui/McpBridgeClient.ts:360`). `FetchLike` (`:35-38`) ganha `.json()` e `.arrayBuffer()`.
- `AiUndoSnapshot` (`src/ui/McpBridgeClient.ts:13-15`): inalterado (projeto anterior apenas); os bytes permanecem no registro vivo por copy-on-write da 014.

## 7. Relações entre entidades

```text
ShowProject.audioAssets[] ──blobId──> ShowStore.audioBlobs (Map, fora do undo)
ShowProject.audioCues[]  ──assetId──> AudioAsset
audioCues[].trackId      ──> Track (camada kind === 'audio')

Formato de salvamento (sessão, main.ts):
  currentSaveFormat ──decide──> encodeFwFile(project)          ⇒ .fw  leve (bytes 0)
                            └──> encodeFwFile(project, blobs)  ⇒ .fwc completo (bytes reais)

Abertura: decodeFwFileWithBlobs(buffer) ⇒ { project, audioBlobs }
  ⇒ store.loadProject(project, audioBlobs)   [FR-017: registro sobrevive]
  ⇒ openedFileHadEmbeddedAudio = ∃ blob com byteLength > 0
```

## 8. Regras de validação e transições (resumo normativo)

1. `.fw` nunca carrega bytes no encode; `.fwc` sempre que o blob existir (item pendente grava 0 bytes + alerta FR-016 se o usuário prosseguir).
2. Sobrescrever arquivo com áudio embutido usando formato leve ⇒ confirmação prévia (FR-014); MCP ⇒ parâmetro `confirmAudioDiscard`.
3. Arquivos legados v1–v9: leitura idêntica ao hoje; nenhum arquivo existente é reescrito/invalidado pela feature (FR-011).
4. Importação MCP: allowlist por extensão + `parseAudioMetadata` obrigatório; conflito de nome resolvido por `onNameConflict` (`copy` default / `replace` / `reject`).
5. Bloco de áudio (AudioCue) só em faixa de camada `kind === 'audio'`; ocupação exclusiva, `MIN_AUDIO_BLOCK_SEC` e clamp de trim herdam 100% dos mutadores existentes.
