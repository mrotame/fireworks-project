# Data Model: Autosave de Sessão e Restauração ao Reabrir (017)

## Entidades

### CacheRecord (persistido em IndexedDB `pyrolab-session` / store `session`, key `"current"`)

| Campo | Tipo | Regras |
|-------|------|--------|
| `schemaVersion` | `number` | `1` nesta feature; decode de versão desconhecida ⇒ cache inválido (FR-007) |
| `savedAt` | `string` (ISO 8601) | timestamp da última alteração autoral gravada; usado só como metadado/depuração |
| `fw` | `ArrayBuffer` | payload `.fw` v9 produced by `encodeFwFile(project, audioBlobs)`; decodificado por `decodeFwFileWithBlobs`; erro de decode ⇒ invalidação |

Invariantes: no máximo 1 record; ausência do record ⇒ sem oferta (FR-003/FR-004); o record só é escrito após alteração autoral (`pendingSave === true`).

### SessionAutosaveState (em memória, módulo de política puro)

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `pendingSave` | `boolean` | marcado quando `ShowStore.getAuthorialRevision()` avança (mutações autorais via `touch()`, excluindo `updateView()` e `toggleLayerCollapsed()`, mesmo com `dirty === true`); limpo após `write()` bem-sucedido, `resetNew()` ou `loadProject()` — imune a `markSaved()` limpar `dirty` |
| `lastSeenAuthorialRevision` | `number` | última revisão autoral observada pelo agendador; realinhada em `loadProject()`/`resetNew()` |
| `offerPending` | `boolean` | `true` entre boot com cache válido e a decisão explícita do usuário |
| `quotaWarned` | `boolean` | garante aviso único de cota excedida por sessão (FR-008) |

## Fluxos de estado

```
abertura ── cache existe, válido e não vazio? ── não ──> projeto default, sem oferta
                │ sim
                v
        oferta modal bloqueante (sem ESC/backdrop)
           ├── "Restaurar última sessão" ──> decode + reset view/collapsed + pipeline completo de abertura (com áudio) ──> edição
           └── "Começar do zero" ──────────> clear() record + projeto default

edição autoral ── pendingSave=true ── debounce ~1s (ou flush antes de markSaved) ── encodeFwFile ── put(record)
   └── falha (QuotaExceeded) ── mantém record anterior + aviso único (FR-008)
novo show confirmado (handleNewShow) ── clear() record + projeto default
```

## Validações (derivadas da spec)

- `savedAt` e `schemaVersion` válidos + payload decodificável + `isProjectNonEmpty(project)` são pré-condição de oferta; payload ilegível/corrompido ⇒ apagar record, abrir padrão (FR-007).
- **`isProjectNonEmpty(project)`**: retorna `true` se qualquer campo autoral diferir do projeto default (`layers`, `tracks`, `cues`, `audioAssets`, `audioCues`, `title`, `durationSec`, `settings`), ignorando explicitamente `createdAt`, `updatedAt`, `view` e `layer.collapsed` (evita falso positivo por timestamp de criação).
- Restauração aplica reset do `project.view` ao padrão e `layer.collapsed = false` antes do carregamento (clarificação Q2=A); conteúdo autoral intacto (SC-004).
- Áudio: bytes via blob registry do decode + decodificação assíncrona (`musicPlayer.decode`/`cacheBuffer`) seguindo o pipeline de `handleOpenFile`; nenhum cue de áudio órfão pode resultar do restore (invariância já garantida pelo domínio `AudioStash.purgeAssetReferences` no load).