# Implementation Plan: Salvamento em Dois Formatos — Projeto Simples (.fw) e Projeto Completo (.fwc)

**Branch**: `016-fwc-save-formats` | **Date**: 2026-12-24 | **Spec**: [spec.md](./spec.md)

**Nota de base**: a branch `016-fwc-save-formats` foi cortada de `main` em 2026-12-24 (main @ `6217a15`); a feature anterior `015-burst-depth-explosion-scale` já foi MESCLADA em `main` — não há ponto de convergência pendente e os controles de arquivo do menu `Arquivo ▾` estão intactos em main (verificado por leitura direta: `src/ui/TopBar.ts:411-439`, `src/main.ts:1849-1940`). Instrução verbatim do cabeçalho da spec — preservar.

## Summary

A feature cria dois formatos de salvamento distinguíveis por extensão e nome amigável: **projeto simples (`.fw`)** — leve, sem bytes de áudio, preservando camadas/faixas/blocos e metadados dos itens do stash (nome original, formato, duração), com reimportação por nome original para religar o conteúdo — e **projeto completo (`.fwc`)** — pacote autocontido que embute todos os bytes de áudio e restaura o show sem importação manual.

O fluxo "Salvar" passa a ter memória de formato: projeto nunca salvo pergunta o formato antes de gravar (FR-004); salvamentos seguintes sobrescrevem o mesmo arquivo no mesmo formato (FR-005); projeto carregado mantém o formato do arquivo aberto, com fallback de download preservando a extensão quando não há handle de escrita (FR-006). "Salvar como…" sempre pergunta formato e destino e torna a escolha o formato corrente (FR-007/FR-008). Proteção contra perda silenciosa de áudio: confirmação antes de descartar bytes embutidos ao gravar `.fw` leve por cima de arquivo com áudio (FR-014) e alerta ao salvar `.fwc` com itens sem conteúdo (FR-016).

No container binário, **não há nova versão de formato**: `.fwc` reusa o contêiner PYFW v9 existente — a tabela de assets v8 (`src/show/FwFormat.ts:614-633`) já grava metadados + bytes por item de forma independente, e o writer sempre emite v9 (`FwFormat.ts:675`). A distinção simples/completo passa a ser decidida no **call-site de gravação** (passar `store.getAudioBlobs()` ou não) + extensão do arquivo. Isso mantém a matriz de retrocompatibilidade v1–v9 100% intocada (FR-011/SC-005).

A superfície MCP local alcança paridade total: guard de extensão aceita `.fw`/`.fwc`; `save_fw_show` grava leve/completo conforme a extensão; `open_fw_show` preserva bytes quando presentes; **nova tool `manage_audio`** fecha a paridade 100% da edição de áudio (importar por caminho com extração offline de `durationSec`, substituir conteúdo, cascata de exclusão, posicionar/mover/aparar/excluir blocos) — contagem de tools 18 → 19. O bridge ao vivo passa a transportar música/binário com protocolo próprio: manifesto de áudio no caminho quente + canal dedicado de blobs sob demanda (sem re-upload total no debounce de 150 ms), com invalidação do cache `musicPlayer` em apply remoto e "Desfazer" da IA.

Correção pré-requisito do bug existente: `ShowStore.loadProject` limpa o registro de blobs incondicionalmente (`src/show/ShowStore.ts:658`) após atribuir os recebidos (`:586-588`) — e `handleOpenFile` (`src/main.ts:1942-1990`) JÁ repassa os blobs decodificados (`store.loadProject(loaded, audioBlobs)` em `:1962`), logo o clear é a única causa da perda: abrir um `.fw`/`.fwc` com áudio e salvar em seguida zera os bytes hoje (FR-017/SC-009).

Abordagem técnica: extensão dos call-sites de salvamento/abertura em `src/main.ts` + diálogo de formato minimalista reusando padrões de overlay existentes; novo módulo puro `src/show/AudioMetadata.ts` (parsers offline de duração/integridade por formato, testado em Vitest com buffers sintéticos); extensão de `src/mcp/FwFileAccess.ts`/`ShowSession.ts`/`createMcpServer.ts` (guard `.fwc`, round-trip de blobs, tool `manage_audio`); protocolo de blobs no `LiveBridgeServer`/`McpBridgeClient`; sinalização visual de itens 0 bytes no `AudioStashPanel`. Toda lógica testável fica em `src/show/` e `src/mcp/` coberta por Vitest; DOM confinado a `src/ui/` e `src/main.ts`.

## Technical Context

**Language/Version**: TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Vite 6; UI em DOM vanilla (`src/ui/*.ts`); servidor MCP Node.js ESM (`src/mcp/`, bundle único via esbuild)

**Primary Dependencies**: nenhuma nova. Reuso integral de `encodeFwFile`/`decodeFwFileWithBlobs` (`src/show/FwFormat.ts:340-343,1300`), registro paralelo de blobs do `ShowStore` (`registerAudioBlob :1406`, `getAudioBlobs :1397`), mutadores de áudio da 014 (`importAudioAsset :1469`, `replaceAudioAssetContent :1495`, `deleteAudioAsset :1564`, `addAudioCue :1644`, `moveAudioCue :1715`, `resizeAudioCueTrim :1840`, `removeAudioCue :1825`), `MusicPlayer.decode/dropCachedBuffer` (`src/audio/MusicPlayer.ts:105-131,148-158`) e padrões de diálogo do `ToastOverlay`. Parsers de metadados de áudio: implementação própria em TS puro (sem dependência nova — ver research R4).

**Storage**: contêiner binário `.fw`/`.fwc` PYFW **v9 inalterado** (`MAGIC "PYFW"` + versão uint16 + payload + CRC-32 + sentinel `"FWEN"`); a diferença entre os formatos é (a) a extensão do arquivo e (b) se o call-site de encode passa o registro de blobs. Leitura v1–v9 permanece idêntica (matriz de retrocompat intocada).

**Testing**: Vitest (`npm test`); extensões de `tests/unit/fw-format.test.ts` (semântica leve/completo nos call-sites), `show-store.test.ts` (preservação de blobs em `loadProject` — FR-017/SC-009), novo `tests/unit/audio-metadata.test.ts` (parsers offline por formato), extensões de `fw-file-access.test.ts` (guard `.fwc`, round-trip de blobs), `mcp-server-tools.test.ts` (tool `manage_audio`, paridade com regras da 014), `live-bridge.test.ts` + `mcp-bridge-client.test.ts` (canal de blobs, manifest, cache), `mcp-standalone.test.ts:67,110` (contagem 18 → 19). Gates: `npm run build`, `npm run typecheck:mcp` + `npm run build:mcp` (bundle estático ignorado no git — asserção de contagem do standalone falha contra bundle velho), smoke stdio via JSON-RPC.

**Target Platform**: navegador Linux (Chrome/Firefox) para o app web; Node.js ≥ 20 para o bundle MCP autossuficiente (`dist-mcp/index.mjs` / `public/mcp/pyrolab-mcp.mjs`)

**Project Type**: web app client-side 100% + servidor MCP local stdio/HTTP loopback compartilhando a camada pura `src/show/*`

**Performance Goals**: abrir `.fwc` sem tempo perceptivelmente pior que o atual para tamanho comparável (SC-006); bridge: edições leves de fogos não retransmitem bytes de áudio (FR-013 iii); `durationSec` offline sem quebrar o bundle autossuficiente (FR-015)

**Constraints**: zero assets/dependências externas no bundle MCP; `.fw` v1–v9 nunca invalidado (FR-011); bytes de áudio FORA do caminho `structuredClone` do `UndoHistory` (registro paralelo não-undo da 014 — snapshots permanecem baratos); UI pt-BR minimalista/discreta; allowlist de áudio inalterada (MP3/WAV/OGG/OPUS/M4A/AAC/FLAC)

**Scale/Scope**: ~6 arquivos de `src/show`+`src/mcp` tocados, ~5 de `src/ui`+`main.ts`, 1 módulo novo puro (`AudioMetadata.ts`), 1 tool MCP nova (19 no total), 7-8 arquivos de teste estendidos + 1 novo

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

A constituição do projeto (`.specify/memory/constitution.md`) é um template não preenchido (placeholders intactos — verificado por leitura direta): **nenhum princípio constitucional é materializável**. O check é executado contra os gates de convenção do repositório (AGENTS.md + skill `pyrolab-spec-workflow`):

| Gate | Status | Evidência |
|------|--------|-----------|
| Lógica pura em `src/show/` + cobertura Vitest | PASS (planejado) | Parsers de metadados em novo `src/show/AudioMetadata.ts`; semântica de formato nos call-sites puros; mutadores de áudio da 014 já testados |
| `npm run build` verde por task | PASS (processo) | Convenção do repo: build + testes afetados antes de cada commit de task |
| Paridade de bundle MCP (`typecheck:mcp`/`build:mcp`) quando tools mudam | PASS (planejado) | Tool nova `manage_audio` ⇒ regenerar `dist-mcp/index.mjs` + `public/mcp/pyrolab-mcp.mjs`; atualizar contagem em `mcp-standalone.test.ts:67,110`, smoke stdio, catálogo e `README-MCP.md` no mesmo batch |
| Retrocompatibilidade `.fw` v1–v9 intacta | PASS (por decisão R1) | Nenhuma mudança no contêiner/codec; matriz legada verde sem edições |
| Bytes de áudio fora do `structuredClone` do undo | PASS (herda 014) | Registro paralelo não-undo (`ShowStore.audioBlobs`); snapshot da ponte estende por referência, não clone de bytes (R6) |
| Strings de UI pt-BR + estilo minimalista | PASS (planejado) | Diálogos de formato/descarte/pendência no padrão ToastOverlay/confirm existentes |

**Re-check pós-Phase 1**: design (research R1–R9, data-model, contracts, quickstart) reavaliado contra a mesma tabela — sem violações novas; nenhum gate reprovado.

## Project Structure

### Documentation (this feature)

```text
specs/016-fwc-save-formats/
├── plan.md              # Este arquivo (/speckit-plan)
├── research.md          # Phase 0 — decisões R1–R9
├── data-model.md        # Phase 1 — entidades e estados
├── quickstart.md        # Phase 1 — guia de validação end-to-end
├── contracts/           # Phase 1
│   ├── fwc-save-formats.md      # Contêiner + semântica de extensão nos call-sites
│   ├── mcp-audio-parity.md      # Tool manage_audio + guard .fw/.fwc + durationSec offline
│   └── live-bridge-binary.md    # Manifesto de áudio + canal de blobs + invalidação de cache
└── tasks.md             # Phase 2 (/speckit-tasks — NÃO criado por /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── show/
│   ├── SaveFormat.ts          # NOVO — SaveFormat, formatFromFileName, buildSaveFilename
│   ├── FwFormat.ts            # buildFwFilename delega para buildSaveFilename (mantida por teste legado); SEM mudança de codec
│   ├── ShowStore.ts           # FR-017: loadProject preserva/registra blobs condicionalmente
│   ├── ShowDiagnostics.ts     # inspectShow expõe audioCues[] e audioAssets[].hasContent
│   └── AudioMetadata.ts       # NOVO — parsers offline (duração + integridade) por formato (AudioFormatId)
├── mcp/
│   ├── FwFileAccess.ts        # guard .fw/.fwc; read com blobs; write leve/completo por extensão
│   ├── ShowSession.ts         # loadProjectFromDisk/Browser com blobs; encodeToFwBase64Light; isUntouchedEmptyDraft com áudio; passthrough blobs
│   ├── createMcpServer.ts     # NOVA tool manage_audio (19 tools); descrições atualizadas; inspect_show recebe audioBlobs
│   └── LiveBridgeServer.ts    # CORS X-PyroLab-Blob-Hash; POST /audio-blob + GET /audio-blob/:blobHash; fonte única session.store.audioBlobs + staging; syncToBrowser leve + audioManifest
├── ui/
│   ├── McpBridgeClient.ts     # FetchLike com json/arrayBuffer; push por diferença (SHA-256 audioManifest); pull/reconcile por assetId+blobHash
│   ├── AudioStashPanel.ts     # marcação visual de itens sem bytes (FR-016/SC-010)
│   ├── TopBar.ts              # input accept=".fw,.fwc"; label .fw/.fwc; showOpenFilePicker no clique de #tb-open-btn
│   └── FileDropOverlay.ts     # drop aceita .fw e .fwc; texto atualizado
├── audio/
│   └── MusicPlayer.ts         # sem mudança de API; call-sites passam a invalidar cache seletivamente por blobHash em apply/undo
└── main.ts                    # estado de formato corrente; diálogos (reuso ToastOverlay.chooseAction);
                               # handleOpenFile + onOpenFileRequest com handle de escrita; fallback de
                               # download com extensão correta; encode leve/completo por formato; preselectedFormat em Save As

tests/unit/
├── audio-metadata.test.ts     # NOVO — parsers por formato (buffers sintéticos)
├── fw-format.test.ts          # + semântica leve/completo nos call-sites de encode
├── show-store.test.ts         # + loadProject preserva blobs (SC-009)
├── fw-file-access.test.ts     # + guard .fwc, round-trip de blobs em disco
├── mcp-server-tools.test.ts   # + manage_audio (todas as actions), guards de camada de áudio
├── live-bridge.test.ts        # + canal de blobs, manifest, limites por endpoint
├── mcp-bridge-client.test.ts  # + upload por diferença, fetch sob demanda, undo com registro
└── mcp-standalone.test.ts     # contagem 18 → 19 (linhas 67 e 110)
```

**Structure Decision**: projeto único existente (web app + MCP no mesmo repo); nenhum diretório novo fora da estrutura atual. O único módulo novo é `src/show/AudioMetadata.ts` (lógica pura compartilhável entre MCP e testes; o bundle web não o importa — confinado ao caminho Node via `src/mcp/`).

## Complexity Tracking

> Preencher SOMENTE se o Constitution Check tiver violações que exijam justificativa.

Nenhuma violação — seção intencionalmente vazia.
