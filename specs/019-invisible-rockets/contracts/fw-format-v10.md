# Contrato: `.fw` v10 — byte de apresentação de subida (apêndice)

Extensão do contêiner binário `PYFW` (little-endian). _magic + versão + payload + CRC-32 IEEE 802.3 + sentinela `FWEN`_ **inalterados**. Este contrato cobre APENAS a seção nova.

## 1. Cabeçalho de versão

- Campo de versão do header passa a aceitar `10` (`FORMAT_VERSION_V10`).
- Encoder grava `10`; decoders v9 e anteriores continuam lendo arquivos ≤ 9 sem alteração (matriz legada intocada).

## 2. Seção apêndice (gravada SOMENTE quando versão gravada ≥ 10)

Posição: imediatamente após o fim da tabela de Audio Cues (seção 7 do layout v8/v9), antes do CRC/sentinela.

```
offset  tipo     conteúdo
+0      uint8    presentationFlags
                   bit 0x01  hideAscentVisuals (settings.hideAscentVisuals === true)
                   bit 0x02  muteLaunchAudio   (settings.muteLaunchAudio === true)
                   bits 3..7  reserva = 0 no encode; tolerados no decode
```

Tamanho fixo: **1 byte**. Sem contagem prévia, sem strings, sem floats.

## 3. Decodificação

- `hasV10Fields := version >= 10`.
- Se `hasV10Fields`: lê 1 byte; `hideAscentVisuals = (flags & 0x01) !== 0`; `muteLaunchAudio = (flags & 0x02) !== 0`.
- Se não: ambos ausentes (`undefined`) — comportamento clássico (FR-005 / SC-003).
- Arquivos v10 com byte truncado ⇒ falha estrutural normal do contêiner (CRC/length), não fallback silencioso.

## 4. Retrocompatibilidade

| Arquivo | Leitura |
|---|---|
| v1–v9 gravados por builds antigas | inalterada — nunca tocam o apêndice |
| v10 gravado por build nova, aberto por decoder novo | restaura as duas opções |
| v10 aberto por decoder antigo (v9) | fora de escopo (app é versionado junto); o contrato web só garante leitura ascendente |

A matriz de testes legados existente (`tests/unit/fw-format.test.ts`) deve permanecer verde **sem edição** — declaração obrigatória da decisão R4 (research.md).

## 5. Testes de contrato obrigatórios

1. Round-trip: show com `{true,false}`, `{false,true}` e `{true,true}` ⇒ encode/decode preserva cada campo independentemente.
2. Show clássico (`undefined`/`false`) em v10 ⇒ ambos ausentes no decode.
3. Buffers legados sintéticos v1–v9 (builders existentes do arquivo de teste) ⇒ decode sem erro, ambas `undefined`.
4. Byte de apresentação truncado v10 ⇒ erro estrutural.