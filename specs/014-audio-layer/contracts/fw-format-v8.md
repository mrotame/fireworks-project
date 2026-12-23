# Contract: `.fw` v8 — Seções de Áudio (feature 014)

Normativo para `src/show/FwFormat.ts`. Complementa o contrato v7 (`specs/012-clipboard-layer-tabs/contracts/fw-format-v7.md`), que permanece integralmente válido. Container inalterado: magic `PYFW` + versão uint16 LE + payload + CRC-32 IEEE 802.3 + sentinel `FWEN`, little-endian.

## 1. Versionamento

- Nova constante `FORMAT_VERSION_V8 = 8`; writer grava 8; reader aceita `{1..8}` (gate existente em `FwFormat.ts` ~L1012 ganha `FORMAT_VERSION_V8`).
- Gate de campos: `hasV8Fields = version >= FORMAT_VERSION_V8`.
- **Escrita**: projetos sem áudio podem ser gravados como v8 com tabelas de count 0 — a invariante normativa é do lado LEITOR (v1–v7 leem tudo; v8 lê v8). Shows legados nunca são regravados silenciosamente em outro formato pelo decoder.
- **Leitura**: um arquivo v1–v7 decodificado NUNCA acessa as seções de áudio; `audioAssets`/`audioCues` resultam vazios/ausentes e `ShowLayer.kind` fica `undefined` (efetivamente `'fireworks'`). Comportamento idêntico ao atual (SC-003).

## 2. Layer flags (extensão)

| Bit | Nome | Semântica |
|---|---|---|
| `0x08` | `LAYER_FLAG_KIND_AUDIO` | camada é `'audio'`; ausente ⇒ `'fireworks'` |

Bits existentes (`LAYER_FLAG_COLLAPSED 0x01`, `VISIBLE 0x02`, `CUSTOM_LAUNCH_DEPTH 0x04`) inalterados. Camadas de áudio com `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH` setado é estado inválido: o decoder aplica default (ignora a profundidade customizada) e o writer nunca emite esse bit para `kind === 'audio'`.

## 3. Seções appended (após a tabela de cues, antes do fim do payload)

Escritas apenas quando `version >= 8`. Ordem fixa: assets → audioCues.

### 3.1 Tabela de assets de áudio

```
uint32   assetCount
repeat assetCount:
  string    id            (mesma codificação de string das cues: uint16 length + UTF-8)
  string    name          (nome original do arquivo; identidade — Q9)
  uint8     formatCode    (0=mp3, 1=wav, 2=ogg, 3=m4a, 4=flac — ordem estável AUDIO_FORMAT_ORDER)
  float64   durationSec   (> 0, finito)
  uint32    byteLength
  bytes[byteLength]       (conteúdo binário cru do arquivo)
```

### 3.2 Tabela de blocos de áudio

```
uint32   audioCueCount
repeat audioCueCount:
  string    id
  string    trackId        (deve referenciar faixa de camada de áudio — validação pós-decode)
  string    assetId        (deve referenciar asset da tabela 3.1)
  float64   startTime      (>= 0)
  float64   trimStartSec   (>= 0)
  float64   trimEndSec     (> trimStartSec; <= durationSec do asset)
```

## 4. Validações de decode (v8)

Regras atômicas no padrão existente (violação ⇒ erro estruturado, arquivo recusado):

1. `assetId` de todo `audioCue` deve existir na tabela de assets; caso contrário o decode falha com mensagem acionável em pt-BR.
2. `trackId` de todo `audioCue` deve referenciar faixa cuja camada tem `kind === 'audio'`.
3. `trimEndSec <= durationSec` e `trimStartSec >= 0`; fora disso ⇒ clamp defensivo ou recusa (decisão de implementação: recusar por consistência com a validação atômica do formato).
4. `formatCode` ∉ {0..4} ⇒ arquivo recusado.
5. Capacidade do `BinaryWriter` somada com `assetCount` + somas de `byteLength` (evitar subalocação — o estimador atual em ~L365/L455 é expandido).

## 5. Compatibilidade cruzada

- **v8 → v7 writer** (downgrade não existe na v1): salvar projeto com áudio sempre grava v8; o app não faz downgrade.
- **CRC/sentinel**: inalterados — cobrem o payload estendido automaticamente.
- Testes obrigatórios (`tests/unit/fw-format.test.ts`): round-trip v8 com assets+blocos+trim; leitura de cada fixture/versão legada preservada (a suíte atual de retrocompat v1–v7 deve permanecer 100% verde sem mudanças).