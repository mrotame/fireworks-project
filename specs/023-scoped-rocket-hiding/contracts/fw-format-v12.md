# Contrato: `.fw` v12 — decisões de apresentação de subida por camada e cue

Extensão do contêiner binário `PYFW` (little-endian). Magic, versão, payload, CRC-32 IEEE 802.3 e sentinela de fim permanecem **inalterados**. Este contrato cobre APENAS a extensão nova (R3 de research.md).

## 1. Cabeçalho de versão

- Campo de versão passa a aceitar `12` (`FORMAT_VERSION_V12`); o writer passa a gravar `12`.
- Decoders continuam aceitando `1..12`; arquivos ≤ 11 decodificam sem qualquer mudança (matriz legada v1–v11 intocada).

## 2. Layout normativo: byte de apresentação condicionado por registro

Caminho e cue usam o MESMO esquema — um bit de presença no byte de flags existente + 1 uint8 condicionado gravado logo após os campos condicionais existentes do registro:

- Camada: bit novo `LAYER_FLAG_APEX_EXT = 0x20` (maior bit usado hoje: `0x10`, FwFormat.ts:67-76).
- Cue: bit novo `CUE_FLAG_APEX_EXT = 0x80` (maior bit usado hoje: `0x40`, FwFormat.ts:78-93).

O uint8 de apresentação é gravado SOMENTE quando algum dos dois canais tem valor explícito (`true` OU `false`); bit ausente ⇒ ambos os canais `undefined` (herdar). Codificação:

```
bits 0..1  hideAscentVisuals: 00 = herdar | 01 = true   | 10 = false | 11 = reservado
bits 2..3  muteLaunchAudio:   00 = herdar | 01 = true   | 10 = false | 11 = reservado
bits 4..7  reserva = 0 no encode; tolerados no decode
```

Valores `11` (reservados): o encoder nunca os emite; o decode os trata como `undefined` (herdar) — tolerância simétrica aos reserved bits já praticados no byte de apresentação global da 019.

## 3. Regras por tipo de registro

- **Camadas de áudio**: encoder NUNCA grava o bit/byte (camada não tem fogos); decode em `kind = 'audio'` tolera e descarta — parity com a política do bit de burst da feature 015.
- **Cues `mine`**: o encoder pode gravar decisões (sem efeito na simulação, FR-012), mas a UI nunca as apresenta; o decoder preserva o round-trip.

## 4. Decodificação e falhas

- Os bytes estendidos são presenciais pelo bit `*_APEX_EXT`, não por gate de versão; arquivos v12 truncados falham estruturalmente (length/CRC) — sem fallback silencioso.
- Bits `*_APEX_EXT` em arquivo < v12: impossível por construção (o writer só os emite em v12).

## 5. Compatibilidade retroativa (SC-004)

- Arquivos v1–v11: nenhum byte lido a mais; campos novos `undefined` ⇒ cascata reduzida ao valor do projeto ⇒ comportamento clássico da feature 019 bit a bit.
- Round-trip estável: show clássico sem decisões ⇒ payload v12 idêntico ao de v11 (a diferença é só o byte de versão no header); decisões em camada/cue acrescentam exatamente os bits+bytes condicionais acima.

## 6. Testes pinned

- Round-trip v12 nos 3 estados × 2 canais × {camada, cue}, incluindo show clássico (nenhum bit extra) e mix explícito (`true` em um canal + `false` no outro).
- Matriz legada v1–v11 verde SEM edições.
- Writer bump: asserções `toBe(11)` em `tests/unit/fw-format.test.ts` (16 ocorrências verificadas por grep nesta sessão) → `toBe(12)` no mesmo batch; testes de decode legado intocados.