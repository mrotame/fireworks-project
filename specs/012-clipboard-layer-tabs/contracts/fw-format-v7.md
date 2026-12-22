# Contrato: `.fw` v7 — view state estendido + remoção do teto de cues

Formato binário proprietário PyroLab (`src/show/FwFormat.ts`). A 012 faz duas mudanças: bump de versão para **v7** (view state) e remoção dos asserts `MAX_CUES` (FR-025). Nada mais muda no contêiner.

## Contêiner (inalterado)

`PYFW` magic + versão (`uint16`, offset 4) + payload binário little-endian + CRC-32 IEEE 802.3 + sentinela `FWEN`. A versão passa de `6` (`FORMAT_VERSION_V6`) para **`7`**.

## Deltas do bloco de view state (ramo v7)

Layout v6 (encode atual, `FwFormat.ts:~391-411`; decode em `decodePayloadV2OrHigher`, `~676+`, view state `~701-716`):

| Ordem v6 | Campo | Tipo |
|---|---|---|
| 1 | flags de settings (água, loop, mudo, snap, câmera custom, profundidade custom) | `uint8` (bits 0x01..0x20 — inalterados) |
| 2 | `playheadSec` | `float64` |
| 3 | `zoomPxPerSec` | `float64` |
| 4 | `timelineHeightPx` | `uint16` |
| 5 | `selectedCueId` (string, `''` = nulo) | string |
| 6 | `scenarioCode` | `uint8` |
| 7 | `camera` (opcional, se `FLAG_CUSTOM_CAMERA`) | `5 × float64` (`x`, `y`, `z`, `yawDeg`, `pitchDeg`) |
| 8 | `launchDepthCm` (opcional, se `FLAG_CUSTOM_LAUNCH_DEPTH`) | `float64` |

Layout **v7** (substitui o item 5 `selectedCueId` **in place**, entre `timelineHeightPx` e `scenarioCode`; demais blocos preservados exatamente na mesma ordem):

| Ordem v7 | Campo | Tipo | Regra de decode |
|---|---|---|---|
| 1–4 | idênticos ao v6 (`flags`, `playheadSec`, `zoomPxPerSec`, `timelineHeightPx`) | — | — |
| 5 | `activeLayerId` | string (`''` = não definido) | `''` ou id inexistente → **fallback: primeira camada** da ordem canônica (edge case da spec) |
| 6 | contagem de seleção | `uint16` | 0..N cues |
| 7 | `selectedCueIds[i]` | N × string | ids inexistentes são filtrados na renderização; lista vazia = sem seleção |
| 8 | `scenarioCode` | `uint8` | idêntico ao item 6 do v6 |
| 9 | `camera` (opcional, se `FLAG_CUSTOM_CAMERA`) | `5 × float64` | idêntico ao item 7 do v6 |
| 10 | `launchDepthCm` (opcional, se `FLAG_CUSTOM_LAUNCH_DEPTH`) | `float64` | idêntico ao item 8 do v6 |

Nenhuma flag bit nova é necessária: os bits 0x01–0x20 continuam designando apenas settings. A ordem canônica de camadas já é a ordem gravada do array `layers` (FR-026 não exige campo novo — reordenação persiste por simples permutação).

## Matriz de compatibilidade (leitor novo vs. arquivos)

| Arquivo | Comportamento do build 012+ |
|---|---|
| v1–v5 | inalterado desde as features 003–006: decode legado com seeds deriváveis (`deriveLegacyCueSeed`) |
| v6 | decode idêntico ao atual; na borda, `selectedCueId` único → `selectedCueIds = [id]` (ou `[]` se `''`); `activeLayerId = undefined` → fallback primeira camada |
| v7 | decode nativo acima |

**Compatibilidade inversa (arquivo v7 em build antigo)**: NÃO garantida — builds ≤ 011 rejeitam versão desconhecida. Documento é gerado por builds novos; não há downgrade suportado (mesma política das bumps v2..v6).

## Remoção dos asserts MAX_CUES (FR-025)

- Encoder (~`FwFormat.ts:327`): assert `cues.length <= SHOW_LIMITS.MAX_CUES` **removido** — mostrar com > 2000 cues passa a salvar.
- Decoders (~linhas 603 e 804): asserts correspondentes **removidos em todas as versões**. Segurança: nenhum arquivo v1–v6 com > 2000 cues pode ter existido (o encoder sempre os rejeitou), logo remover o assert de decode não aceita payload que builds antigos teriam recusado por outro motivo.
- `cueCount` já é `uint32` no binário — sem mudança estrutural.

## Requisitos de teste (`tests/unit/fw-format.test.ts`)

- Roundtrip v7: projeto com `activeLayerId` definido + `selectedCueIds` multi-elemento → encode/decode idênticos (incl. `''` → fallback primeira camada).
- v7 com seleção vazia e `activeLayerId` ausente.
- Buffers sintéticos v1–v6 construídos nos testes (estendendo o padrão `buildLegacyV1Buffer` de `tests/unit/fw-format.test.ts` para v2–v6; não há arquivos `.fw` de fixture no repositório) continuam decodificando byte-a-byte (seleção única vira lista de 0..1 elemento).
- Show com > 2000 cues: encode v7 bem-sucedido + roundtrip íntegro (antes: reprovação).
- CRC/sentinela intactos para todas as versões.