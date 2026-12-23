# Data Model: Camada de Áudio — Música no Show (feature 014)

Phase 1 do `/speckit-plan`. Entidades puras de `src/show/` (domain layer), extensões de estado e regras de validação derivadas da spec (clarifications Q1–Q11). Identificadores/código em inglês; descrições em pt-BR.

---

## 1. Novas e estendidas em `src/show/ShowTypes.ts`

### 1.1 `LayerKind` (novo)

```ts
export type LayerKind = 'fireworks' | 'audio';
```

- Valor efetivo padrão quando ausente: `'fireworks'` (retrocompat v1–v7).
- **Imutável após criação** (FR-002): nenhum mutator do store o altera.

### 1.2 `ShowLayer` (estendido)

| Campo | Tipo | Regra |
|---|---|---|
| `kind?` | `LayerKind` | ausente ⇒ `'fireworks'`; fixo na criação; persistido via `LAYER_FLAG_KIND_AUDIO` no `.fw` v8 |

Demais campos (`id`, `name`, `collapsed`, `visible`, `launchDepthCm`) inalterados. `launchDepthCm` é ignorado (nunca setado) em camadas de áudio — ajustes exclusivos de fogos não se aplicam (FR-013).

### 1.3 `AudioFormatId` (novo)

```ts
export type AudioFormatId = 'mp3' | 'wav' | 'ogg' | 'm4a' | 'flac';
```

Allowlist fixa da v1 (Q10). Extensões/MIMEs aceitos mapeiam para um destes códigos; qualquer outro é recusado com aviso discreto (FR-006).

### 1.4 `AudioAsset` (novo — metadata do stash)

| Campo | Tipo | Validação |
|---|---|---|
| `id` | `string` | único no projeto; formato `audio-N` com fallback gerador de ids do store |
| `name` | `string` | nome original do arquivo (identidade — Q9); ≤ `MAX_AUDIO_NAME_LEN` (novo limite em `SHOW_LIMITS`, sugestão 120); sufixo "cópia N" quando duplicado |
| `format` | `AudioFormatId` | ∈ allowlist (Q10) |
| `durationSec` | `number` | > 0 e finito; obtido do decode no browser (R3), nunca estimado |
| `blobId` | `string` | chave imutável no registro paralelo `Map<blobId, Uint8Array>`; em **Substituir** (FR-017), gera-se novo `blobId` para manter Undo/Redo consistente sem copiar bytes no snapshot |

**Conteúdo binário NÃO vive nesta entidade**: fica em registro paralelo não-undo `Map<blobId, Uint8Array>` (R2). Bytes de um `blobId` são estritamente imutáveis após inserção; `UndoSnapshot` armazena apenas `blobId` + `durationSec`.

### 1.5 `AudioCue` (novo — bloco na timeline)

| Campo | Tipo | Validação |
|---|---|---|
| `id` | `string` | único; formato `acue-N` com fallback |
| `trackId` | `string` | deve referenciar faixa de camada `kind === 'audio'` (FR-012) |
| `assetId` | `string` | deve referenciar asset existente no stash |
| `startTime` | `number` (s) | ≥ 0; snap igual aos fogos quando habilitado |
| `trimStartSec` | `number` (s) | ∈ `[0, durationSec]`; ≤ `trimEndSec - MIN_AUDIO_BLOCK_SEC` |
| `trimEndSec` | `number` (s) | ∈ `[trimStartSec + MIN_AUDIO_BLOCK_SEC, durationSec]` |

- Trecho usado = `trimEndSec - trimStartSec`; padrão na criação: `[0, durationSec]` do asset (FR-009).
- `MIN_AUDIO_BLOCK_SEC` novo em `SHOW_LIMITS` (sugestão 0.1 s) garante trecho positivo não nulo; alças nunca se cruzam nem zeram (edge case FR-009).
- **Sem** campos exclusivos de fogos (`type`, cores, seed, trajetória, balanço, ascensão/afterglow) — Key Entity da spec.
- Ocupação exclusiva por faixa: mesma regra de sobreposição dos `ShowCue` (FR-010).

### 1.6 `ShowProject` (estendido)

| Campo novo | Tipo |
|---|---|
| `audioAssets?` | `AudioAsset[]` — stash único compartilhado por todas as camadas de áudio (FR-008) |
| `audioCues?` | `AudioCue[]` — paralelo a `cues`; ordem canônica estável para serialize/undo |

Ausência/vazio ⇒ projeto sem áudio ⇒ comportamento idêntico ao atual em todos os modos (edge case final; US4).

### 1.7 `SHOW_LIMITS` (novos)

`MAX_AUDIO_NAME_LEN`, `MIN_AUDIO_BLOCK_SEC` (+ limites de importação de arquivo se o navegador impuser — nenhum limite artificial na v1, conforme edge case).

## 2. Estado UI-local (fora do domínio, fora do `.fw`, fora do undo)

| Estado | Onde | Regra |
|---|---|---|
| Modo do painel lateral (fogos × stash) | derivado de `activeLayerId` → `kind` | não é estado novo: recomputado no render |
| Audição isolada em curso (`previewingAudioCueId`) | orquestrador (`main.ts`) / `MusicPlayer` | para ao reacionar, clique fora ou início de playback guiado (FR-018) |
| Bytes decodificados (`AudioBuffer` por assetId) | `MusicPlayer` | cache derivável; descarta-se com o projeto |

## 3. `UndoSnapshot` (estendido — R2)

Campos novos capturados pelo `structuredClone` estrutural atual: `layers` (já inclui `kind`), `audioAssets` (metadata apenas, incluindo `blobId`), `audioCues`. **Excluído por construção**: registro `blobId → Uint8Array` (não referenciado pelo snapshot; entradas só são descartadas quando não há referência no projeto atual nem em snapshots da pilha). Rótulos de ação em pt-BR no padrão existente ("adicionar camada de áudio", "importar música", "remover música", etc.). Deleção de item em uso (FR-014) = UMA entrada de undo removendo asset + todos os `audioCues` referenciantes.

## 4. Envelope de clipboard (estendido — R11/Q5)

`format: 'audio-cues'` (novo membro da union `ShowClipboardEnvelopeFormat`):

```ts
interface AudioCueClipboardEntry {
  assetName: string;        // identidade por nome original (Q9)
  startTimeSec: number;
  trimStartSec: number;
  trimEndSec: number;
  trackRef?: { layerIndex: number; trackIndex: number }; // mesmo shape dos cues
}
```

- Nunca carrega conteúdo binário (Q5).
- Colagem exige asset correspondente **por nome** no stash destino; sem ele ⇒ recusa com instrução de reimportar (FR-011).
- Envelope de camada (`format: 'layer'`) ganha variante para camada de áudio com os mesmos princípios.
- Cross-type (fogos↔áudio) recusado na validação (FR-012).

## 5. `.fw` v8 — novas seções (R7; contrato completo em `contracts/fw-format-v8.md`)

- Header: versão `8` (uint16 LE no offset 4).
- Camada: bit `LAYER_FLAG_KIND_AUDIO = 0x08` nos layer flags existentes.
- Appended após cues: tabela de assets (`uint32` count + por item: id, name, format uint8, durationSec float64, byteLength uint32, bytes crus) e tabela de audioCues (`uint32` count + por item: id, trackId, assetId, startTime, trimStartSec, trimEndSec — todos float64 exceto ids).
- Readers v1–v7 nunca acessam as seções; shows sem áudio são indistinguíveis (SC-003).

## 6. Plano de reprodução (puro — R4/R6)

`ShowPlayback` ganha projeção derivada (não persistida):

- `getVisibleAudioCues(project)`: espelho de `getVisibleShowCues` filtrando faixas de camadas visíveis **e** `kind === 'audio'` (camada oculta suprime reprodução — FR-015/edge case).
- `activeAudioPlanAt(timeSec)`: blocos ativos + offset de trim de cada um em `t`.
- `effectiveEndSec = max(durationSec, max(startTime + (trimEndSec - trimStartSec) de blocos visíveis))`; gate de loop: engine idle **e** plano vazio antes do delay de 3 s (Q4).

## 7. Máquinas de estado relevantes

**Item do stash** (FR-017): `ausente → importado` (nome livre) | `importado → substituído` (conteúdo copy-on-write; blocos permanecem, trechos clampados à nova duração) | `importado → cópia N` (novo item independente) | `em uso → removido` (cascade com blocos, 1 undo).

**Bloco de áudio**: `posicionado (trecho integral) → aparado (alças, clamp) → movido/colado/duplicado → excluído`; reprodução: `agendado → tocando → parado` (fim do trecho, pausa, stop de camada/preview interrompe).

**Reprodução do show**: máquina `PlaybackState` inalterada; ganho apenas de predicados (áudio participate do "terminou" e do `waiting-clear`).