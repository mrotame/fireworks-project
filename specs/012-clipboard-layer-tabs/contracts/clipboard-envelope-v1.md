# Contrato: Envelope de clipboard v1 (`text/plain`)

Transporte do copiar/colar da feature 012. Implementação pura esperada em `src/show/ShowClipboard.ts` (sem DOM); teste em `tests/unit/show-clipboard.test.ts`.

## Transporte e escopo

- MIME type: `text/plain` na área de transferência do SO (Async Clipboard API — ver research.md R3).
- Funciona entre abas/janelas do PyroLab e com apps externos (o JSON é legível; colar em editor de texto não causa dano).
- **Não-objetivos**: transporte binário, rich text, colagem de mídia/imagem, sincronização automática entre janelas.

## Estrutura geral

```jsonc
{
  "app": "pyrolab",          // literal obrigatório — mismatch → rejeição
  "format": "cues" | "layer", // obrigatório
  "version": 1,               // inteiro; apenas 1 aceito nesta revisão
  // + campos específicos do format (abaixo)
}
```

Campos desconhecidos extras são **ignorados** (tolerância a evolução). `version > 1` → rejeição com toast ("payload de versão futura — atualize o PyroLab"). JSON inválido ou campos obrigatórios ausentes → rejeição **atômica** (nenhuma mutação no show) + toast claro.

## Formato `"cues"` — seleção de blocos (FR-001..FR-006, FR-023)

Payload: lista `cues[]`. Cada item é um subconjunto serializável de `ShowCue` **sem `id` e sem `trackId`** (sempre regenerados na colagem):

| Campo | Tipo | Obrigatório | Validação (fontes: `SHOW_LIMITS`, `src/show/ShowTypes.ts:55-79`) |
|---|---|---|---|
| `type` | `FireworkTypeId` | sim | ∈ `FIREWORK_TYPE_ORDER` (17 tipos) |
| `colorPalette` | `ColorPaletteId` | sim | ∈ `COLOR_PALETTE_ORDER` (11 modos) |
| `customColorHex` | string `#rrggbb` | condicional | obrigatório quando `colorPalette === 'custom'`; piso de luminância via `normalizeCustomFireworkRgb` na colagem |
| `seed` | inteiro | sim | ∈ [`MIN_SEED`, `MAX_SEED`] (1..999999) |
| `startTime` | number ≥ 0 | sim | sem teto superior (FR-025); `addCue`/`ensureDurationFits` estendem a duração do show se preciso |
| `x`, `y` | number | sim | `0.04..0.96` / `0.06..0.82` (clamp na colagem) |
| `customAscentSec` | number | não | 0 para mine; 0.25..29.65 para foguetes; omitido = auto (seed) |
| `customAfterglowSec` | number | não | 0.35..30.0; omitido = auto |
| `launchX` | number | não | 0.04..0.96; omitido = auto (seed) |
| `launchAngleDeg` | number | não | −60..+60; omitido = auto (seed) |
| `swayIntensity` | number | não | 0..1; omitido = auto (seed) |

Exemplo:

```json
{
  "app": "pyrolab",
  "format": "cues",
  "version": 1,
  "cues": [
    { "type": "peony", "colorPalette": "gold", "seed": 482913, "startTime": 2.5, "x": 0.5, "y": 0.3 },
    { "type": "willow", "colorPalette": "custom", "customColorHex": "#ff8800", "seed": 7, "startTime": 4.0, "x": 0.62, "y": 0.45, "swayIntensity": 0.3 }
  ]
}
```

**Âncora de colagem (R6)**: o menor `startTime` do payload é remontado para `playheadSec`; intervalos relativos preservados. Faixas: primeira faixa livre da **camada ativa**; se não couber, cria faixa nova nessa camada; nunca salta entre camadas (FR-004).

## Formato `"layer"` — camada inteira (FR-019, Q2, Q3)

Payload: objeto `layer`. Clone **fiel dos tempos absolutos** (Q2 — sem remontagem para o playhead):

```jsonc
{
  "app": "pyrolab",
  "format": "layer",
  "version": 1,
  "layer": {
    "name": "Camada 2",            // ≤ MAX_LAYER_NAME_LEN (40)
    "visible": true,
    "launchDepthCm": 660,           // opcional; omitido = herda do projeto
    "tracks": [
      { "ref": "t0", "name": "Faixa 1" },
      { "ref": "t1", "name": "Faixa 2" }
    ],
    "cues": [
      { "trackRef": "t0", "type": "kamuro", "colorPalette": "silver", "seed": 101, "startTime": 1.0, "x": 0.5, "y": 0.4 }
    ]
  }
}
```

Regras: `trackRef` de todo cue deve apontar para um `ref` declarado em `tracks[]` (órfão → rejeição atômica); `collapsed` não é transportado (estado puramente de visão); na colagem, **nova camada é criada** (não mescla — FR-019), posicionada imediatamente após a camada ativa, com ids regenerados de camada/faixas/cues e nome da origem (sufixo de unicidade em colisão).

## Falhas e feedback

| Situação | Comportamento |
|---|---|
| Permissão de leitura negada (`NotAllowedError`/`SecurityError`) | toast orientando a conceder acesso à área de transferência; nenhuma mutação |
| Área de transferência vazia ou não-texto | toast discreto "nada para colar"; nenhuma mutação |
| Payload externo (outro app) | mesma rejeição atômica do envelope inválido |
| Colagem de camada sem camada ativa válida | fallback: primeira camada (mesma regra do `activeLayerId`) |

## Requisitos de teste (contrato ↔ Vitest)

- Roundtrip: serializar seleção → desserializar → cues semanticamente iguais com ids novos.
- Cada regra de validação da tabela acima tem caso de rejeição atômica.
- `version: 2` rejeitado; campos extras ignorados.
- Formato `"layer"`: `trackRef` órfão rejeitado; tempos absolutos preservados; nome truncado a 40 chars.