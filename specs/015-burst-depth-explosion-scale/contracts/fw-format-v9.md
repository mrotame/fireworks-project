# Contract: `.fw` v9 — Profundidade de Explosão e Escala de Explosão (feature 015)

Normativo para `src/show/FwFormat.ts`. Complementa o contrato v8 (`specs/014-audio-layer/contracts/fw-format-v8.md`) e o v7 (`specs/012-clipboard-layer-tabs/contracts/fw-format-v7.md`), que permanecem integralmente válidos. Container inalterado: magic `PYFW` + versão uint16 LE + payload + CRC-32 IEEE 802.3 + sentinel `FWEN`, little-endian.

> **Coordenação de versões (RESOLVIDA — 2026-12-24)**: verificada a mesclagem da `014-audio-layer` em `main` e a gravação de v8 (`FwFormat.ts` L627). **v9 é o próximo número natural, sem gap** — nenhuma reavaliação necessária; T001 reduz-se a cortar a branch, confirmar o baseline verde e vendorizar `scripts/mcp-stdio-smoke.py`. Nenhuma decisão de arquitetura depende do número; apenas a constante `FORMAT_VERSION_V9` e os gates.

## 1. Versionamento

- Nova constante `FORMAT_VERSION_V9 = 9`; writer grava 9; reader aceita `{1..9}` (gate existente ganha `FORMAT_VERSION_V9`).
- Gate de campos: `hasV9Fields = version >= FORMAT_VERSION_V9` (padrão dos gates `hasV3Fields`..`hasV8Fields` existentes).
- **Escrita**: o writer sempre grava v9. Shows legados nunca são regravados silenciosamente em outro formato pelo decoder.
- **Leitura**: um arquivo v1–v8 decodificado NUNCA acessa os campos novos; `burstDepthCm` (settings/camada) e `explosionScalePct` (cue) resultam `undefined` ⇒ modo auto (explosão no plano de partida) e escala 100% — comportamento 100% idêntico ao atual (FR-013/SC-005).

## 2. Flags (extensão)

### 2.1 Settings flags

| Bit | Nome | Semântica |
|---|---|---|
| `0x40` | `FLAG_CUSTOM_BURST_DEPTH` | NOVO. `settings.burstDepthCm` presente no wire; ausente ⇒ `undefined` (auto) |

Bits existentes (`FLAG_WATER 0x01`, `LOOP 0x02`, `MUTED 0x04`, `SNAP 0x08`, `CUSTOM_CAMERA 0x10`, `CUSTOM_LAUNCH_DEPTH 0x20`) inalterados.

### 2.2 Layer flags

| Bit | Nome | Semântica |
|---|---|---|
| `0x10` | `LAYER_FLAG_CUSTOM_BURST_DEPTH` | NOVO. `layer.burstDepthCm` presente no wire; ausente ⇒ inherit |

Bits existentes (`COLLAPSED 0x01`, `VISIBLE 0x02`, `CUSTOM_LAUNCH_DEPTH 0x04`, `KIND_AUDIO 0x08`) inalterados. Camada de áudio com `LAYER_FLAG_CUSTOM_BURST_DEPTH` setado é estado inválido: o decoder ignora o bit e aplica default (campo ausente), e o writer **nunca** emite esse bit para `kind === 'audio'` (paridade com a regra do `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH` já existente).

### 2.3 Cue flags

| Bit | Nome | Semântica |
|---|---|---|
| `0x40` | `CUE_FLAG_EXPLOSION_SCALE` | NOVO. `cue.explosionScalePct` presente no wire; ausente ⇒ 100% |

Bits existentes (`CUSTOM_ASCENT 0x01`, `AFTERGLOW 0x02`, `COLOR 0x04`, `LAUNCH_X 0x08`, `LAUNCH_ANGLE 0x10`, `SWAY 0x20`) inalterados.

## 3. Layout dos campos no payload

Escrita condicional regida pelos bits acima (somente quando `version >= 9` no writer — o writer sempre é v9):

### 3.1 Settings (após o bloco existente de câmera/launch-depth)

```
se (FLAG_CUSTOM_BURST_DEPTH setado):
  float64  burstDepthCm    (250..100000 finito; validado no encode com isValidLaunchDepthCm)
```

Ordem no wire: imediatamente após o `float64` condicional de `launchDepthCm` do projeto (bloco existente ~L446–L456).

### 3.2 Layer (após o bloco existente de launch-depth da camada)

```
se (LAYER_FLAG_CUSTOM_BURST_DEPTH setado && kind !== 'audio'):
  float64  burstDepthCm    (250..100000 finito)
```

Ordem no wire: imediatamente após o `float64` condicional de `launchDepthCm` da camada (~L473–L479).

### 3.3 Cue (no registro da cue, junto dos campos condicionais existentes)

```
se (CUE_FLAG_EXPLOSION_SCALE setado):
  float64  explosionScalePct   (25..400; inteiro após sanitização — o writer serializa float64
                                como todos os numéricos de cue; o reader arredonda para inteiro
                                os valores in-range; fora de [25, 400] ⇒ recusa atômica (§4.2),
                                sem clamp silencioso)
```

Ordem no wire: após os condicionais de trajetória existentes (`launchX`/`launchAngleDeg`/`swayIntensity`, bits `0x08`–`0x20`).

## 4. Validações de decode (v9)

Regras atômicas no padrão existente (violação ⇒ erro estruturado com mensagem acionável em pt-BR, arquivo recusado):

1. `burstDepthCm` (settings ou camada) fora de `[250, 100000]` ou não-finito ⇒ recusa (mesma validação do `launchDepthCm` via `isValidLaunchDepthCm`).
2. `explosionScalePct` fora de `[25, 400]` ou não-finito ⇒ recusa atômica. (O writer sanitiza antes; o decoder não clampa silenciosamente — diverge do padrão "tolerante" apenas quando o valor é fisicamente inválido, coerente com a recusa de launch depth fora de faixa.)
3. Bit `LAYER_FLAG_CUSTOM_BURST_DEPTH` em camada `kind === 'audio'` ⇒ o bit é ignorado tolerantemente (estado inválido mas inofensivo; default aplicado), SEM recusar o arquivo — paridade com o tratamento do launch depth em áudio.
4. Capacidade do `BinaryWriter`: o estimador de tamanho existente é expandido em até +9 bytes por record (1 flag bit já coberto pelo byte de flags + 8 bytes float64 condicional) para settings, camada e cue.

## 5. Compatibilidade cruzada

| Arquivo | Abre em | Resultado |
|---|---|---|
| v1–v7 | reader v9 | Inalterado (matriz legada do `fw-format.test.ts` verde sem edições) |
| v8 | reader v9 | Inalterado; áudio carrega normalmente; campos novos ausentes ⇒ auto/100% |
| v9 sem configuração nova | reader v9/v10+ | Bytes idênticos ao v8 exceto o byte de versão (nenhum bit novo setado) — shows "limpos" não crescem |
| v9 com configuração | reader v9 | Roundtrip exato: modos auto/fixed/inherit e percentuais restaurados (US3 cenário 1) |

## 6. Testes normativos

- `tests/unit/fw-format.test.ts`: roundtrip v9 com (a) settings+camada+cue configurados, (b) show limpo (bytes ≈ v8 + versão), (c) matriz legada v1–v8 inalterada, (d) recusa atômica dos limites (§4.1/§4.2), (e) bit de burst depth em camada de áudio ignorado tolerantemente (§4.3).