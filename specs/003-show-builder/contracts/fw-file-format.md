# Contract: Formato Binário Proprietário `.fw` (v1)

**Feature**: `003-show-builder` | **Module**: `src/show/FwFormat.ts` | **Extension**: `.fw`

## 1. Visão Geral

O formato `.fw` é um contêiner binário proprietário little-endian autossuficiente projetado para salvar e restaurar integralmente uma cena (`ShowProject`) do PyroLab com detecção imediata de corrupção, truncamento ou versão incompatível.

- **MIME type sugerido para download**: `application/octet-stream`
- **Extensão obrigatória**: `.fw`
- **Endianness**: Little-Endian para todos os campos numéricos (`uint16`, `uint32`, `float32`, `float64`)
- **Strings**: UTF-8 com prefixo de comprimento `uint16` (`byteLength` em bytes, máx. 65535)

---

## 2. Layout do Contêiner Binário

```text
Offset   Size    Type      Field
------   -----   -------   ------------------------------------------------------
0        4       bytes     Magic Signature: ASCII "PYFW" (0x50 0x59 0x46 0x57)
4        2       uint16    Format Version: 1
6        2       uint16    Flags: 0x0000 (reservado para extensões futuras)
8        4       uint32    Payload Length (N bytes, exclui cabeçalho e sentinela)
12       4       uint32    CRC-32 (IEEE 802.3) sobre [bytes 4..11] + [bytes 16..16+N-1]
16       N       bytes     Binary Payload (estrutura detalhada na Seção 3)
16+N     4       bytes     EOF Sentinel: ASCII "FWEN" (0x46 0x57 0x45 0x4E)
```

Tamanho total exato do arquivo: `20 + N` bytes.

---

## 3. Estrutura do Payload Binário (v1)

Ordem sequencial exata de leitura/escrita dentro dos `N` bytes de payload:

1. **Metadados do Show**:
   - `title`: `string` (`uint16` len + UTF-8 bytes)
   - `createdAt`: `string` (`uint16` len + UTF-8 bytes, ISO-8601)
   - `updatedAt`: `string` (`uint16` len + UTF-8 bytes, ISO-8601)
   - `durationSec`: `float64` (segundos, `5..3600`)
2. **Flags de Configuração & Estado de Edição**:
   - `boolFlags`: `uint8` bitmask:
     - `bit 0 (0x01)`: `settings.waterEnabled`
     - `bit 1 (0x02)`: `settings.loopShow`
     - `bit 2 (0x04)`: `settings.muted`
     - `bit 3 (0x08)`: `view.snapEnabled`
     - `bits 4..7`: reservado (`0`)
   - `view.playheadSec`: `float64`
   - `view.zoomPxPerSec`: `float64`
   - `view.selectedCueId`: `string` (`""` quando `null`)
3. **Faixas (`tracks`)**:
   - `trackCount`: `uint16` (`1..32`)
   - Para cada faixa (`0 .. trackCount - 1`):
     - `id`: `string`
     - `name`: `string`
4. **Eventos Pirotécnicos (`cues`)**:
   - `cueCount`: `uint32` (`0..2000`)
   - Para cada evento (`0 .. cueCount - 1`):
     - `id`: `string`
     - `trackIndex`: `uint16` (índice `0 .. trackCount - 1` referenciando `tracks`)
     - `typeCode`: `uint8` (tabela fixa de 17 tipos na Seção 4)
     - `colorCode`: `uint8` (tabela fixa de 9 paletas na Seção 4)
     - `startTime`: `float64` (segundos, `0..3600`)
     - `x`: `float64` (coordenada normalizada `[0.04, 0.96]`)
     - `y`: `float64` (coordenada normalizada `[0.06, 0.82]`)

---

## 4. Tabelas de Códigos Estáveis (v1)

### `typeCode` (`uint8`) — `FireworkTypeId`

| Código | ID | Código | ID |
| ------ | -- | ------ | -- |
| `0` | `peony` | `9` | `kamuro` |
| `1` | `chrysanthemum` | `10` | `falling-leaves` |
| `2` | `willow` | `11` | `ring` |
| `3` | `brocade` | `12` | `heart` |
| `4` | `palm` | `13` | `saturn` |
| `5` | `crossette` | `14` | `multibreak` |
| `6` | `pistil` | `15` | `timerain` |
| `7` | `strobe` | `16` | `mine` |
| `8` | `crackling` | | |

### `colorCode` (`uint8`) — `ColorPaletteId`

| Código | ID | Código | ID |
| ------ | -- | ------ | -- |
| `0` | `authentic` | `5` | `sodium` |
| `1` | `gold` | `6` | `violet` |
| `2` | `strontium` | `7` | `silver` |
| `3` | `barium` | `8` | `multicolor` |
| `4` | `copper` | | |

---

## 5. Regras de Validação e Erros (`FwFileError`)

Ao decodificar (`decodeFwFile(buffer: ArrayBuffer): ShowProject`), o parser DEVE validar na ordem abaixo e lançar `FwFileError` com código tipado e mensagem clara em português (`pt-BR`) se qualquer checagem falhar:

| Código | Condição de Falha | Mensagem ao Usuário (`pt-BR`) |
| ------ | ----------------- | ----------------------------- |
| `INVALID_SIZE` | `buffer.byteLength < 20` | "Arquivo inválido ou incompleto: não é um arquivo de show `.fw` válido." |
| `INVALID_MAGIC` | Bytes `0..3 !== "PYFW"` | "Formato não reconhecido: este arquivo não possui a assinatura `.fw` do PyroLab." |
| `UNSUPPORTED_VERSION` | `version !== 1` | "Versão do arquivo `.fw` não suportada por esta versão do PyroLab." |
| `TRUNCATED_OR_EXTRA` | `20 + payloadLength !== buffer.byteLength` ou sentinela final `!== "FWEN"` | "Arquivo `.fw` corrompido ou truncado." |
| `CHECKSUM_MISMATCH` | CRC-32 calculado `!==` CRC-32 do cabeçalho | "Falha na verificação de integridade: o arquivo `.fw` foi corrompido ou adulterado." |
| `INVALID_DATA` | Qualquer campo fora do intervalo permitido (enum desconhecido, `NaN`, `trackIndex` fora dos limites, `trackCount === 0`, ID duplicado, bytes sobrando no fim do payload) | "Dados internos do arquivo `.fw` inválidos ou incompatíveis." |

## 6. Invariante de Round-Trip (`SC-003`)

Para qualquer `ShowProject` válido `P`:
`decodeFwFile(encodeFwFile(P))` DEVE produzir um objeto profundamente igual a `P` bit a bit (igualdade exata em todos os campos numéricos `float64`, strings, flags e listas após salvar e recarregar).
