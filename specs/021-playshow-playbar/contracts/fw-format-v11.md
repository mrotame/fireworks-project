# Contract: `.fw` v11 — apêndice appended do volume do projeto

Extensão minimalista do codec binário proprietário (research R4). Estrutura
little-endian existente (`PYFW` magic + versão uint16 + payload + CRC-32 +
sentinela `FWEN`) INTACTA; nenhuma reestruturação.

## Layout (apêndice, após o payload existente)

```text
... payload v10 existente ...
+0      uint8    presentationFlags   (v10 — intocado; bits 0x01/0x02 em uso,
                                      3..7 reservados e tolerados no decode)
+1      uint8    volumePct           (NOVO em v11 — inteiro 0..100; sempre
                                      presente quando version >= 11)
```

- O byte `volumePct` é gravado APÓS o byte de presentation flags do v10 e
  ANTES da verificação de consumo completo do payload
  (`assertData(reader.remaining() === 0)`).
- Encode: `hasV11Fields ⇒ payload.writeUint8(clamp(settings.volumePct ?? 100, 0, 100))`.
  Sempre escrito em v11 (sem bit de presença — o próprio version gate decide).
- Decode: `hasV11Fields ⇒ volumePct = reader.readUint8()`; se > 100 ( arquivo
  corrompido/manual), clamp defensivo para 100 sem falha estrutural.
- Versões < 11: campo ausente no project decodificado (`undefined` ⇒ runtime
  usa 100). Matriz legada v1–v10 verde SEM edições.

## Writer bump

- `FORMAT_VERSION_V11 = 11`; o encoder sempre emite 11.
- Testes de writer: as 14 asserções `getUint16(4, true)).toBe(10)` em
  `tests/unit/fw-format.test.ts` mudam para `toBe(11)` no mesmo lote.
- Testes de decode legado (legacy builders v1..v10) permanecem intocados.

## Retrocompat

| Leitura | Arquivo v1–v10 | Arquivo v11 |
| :--- | :--- | :--- |
| Build nova lê v1–v10 | inalterado (sem byte de volume; `volumePct = undefined` ⇒ 100) | lê o apêndice; round-trip idêntico |
| Build nova grava | sempre v11 | v11 |

CRC-32 IEEE e sentinela `FWEN` cobrem o payload estendido automaticamente —
nenhuma mudança neles.

## Cache de sessão (feature 017)

`CacheRecord.fw` é o payload de `encodeFwFile(project, blobs)` — herda v11 sem
mudança de schema (`CACHE_SCHEMA_VERSION` permanece 1). Abrir `.fw` v11 + F5
restaura volume via o mesmo caminho de sempre.

## MCP

- `create_show` / `update_show_settings`: campo opcional `volumePct`
  (inteiro 0..100; fora da faixa ⇒ erro acionável, convenção dos settings
  estritos da feature 019). `null` NÃO é aceito (ausente = inalterado;
  default runtime = 100).
- `inspect_show`: reporta `volumePct` efetivo (`undefined ⇒ 100`, nunca ausente).
- Contagem de tools permanece 20.