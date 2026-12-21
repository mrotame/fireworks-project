# Data Model: Cores Variadas, Seletor Livre, Seed Determinística e Scrubbing

**Feature**: `006-color-seed-deterministic-scrub` | **Date**: 2026-12-20

---

## 1. Core Domain Types (`src/types.ts` & `src/show/ShowTypes.ts`)

### `ColorPaletteId`

| Binary Code | ID | Label (pt-BR) | Visual Swatch | Comportamento |
| :---: | :--- | :--- | :--- | :--- |
| `0` | `authentic` | Autêntica *(padrão)* | Gradiente cônico arco-íris | Cores pirotécnicas tradicionais por tipo (preserva shows legados). |
| `1` | `gold` | Ouro | `#ffbe55` | Carvão & Titânio. |
| `2` | `strontium` | Vermelho | `#ff2b45` | Estrôncio (Sr). |
| `3` | `barium` | Verde | `#2eff75` | Bário (Ba). |
| `4` | `copper` | Azul | `#3296ff` | Cobre (Cu). |
| `5` | `sodium` | Âmbar | `#ff8a24` | Sódio (Na). |
| `6` | `violet` | Violeta | `#bd52ff` | Sr + Cu. |
| `7` | `silver` | Prata | `#e8f3ff` | Magnésio (Mg). |
| `8` | `multicolor` | Show Multi | Gradiente diagonal 4 cores | Mistura multicolorida dentro da mesma explosão. |
| `9` | `random` | **Aleatório** | **Bolinha branca (`#ffffff`) com `?` vermelho (`#e6233b`)** | Espectro completo (12 matizes) para todos os 17 tipos; anti-repetição no modo Teste; guiado pela `seed` na timeline. |
| `10` | `custom` | **Cor livre** | Cor hexadecimal ativa escolhida no *color picker* | Usa `customColorHex` (`#rrggbb`) com piso mínimo de luminância para visibilidade sobre céu preto. |

> **Invariante de compatibilidade binária**: `COLOR_PALETTE_ORDER` mantém os índices `0..8` exatamente inalterados e anexa `'random'` (`9`) e `'custom'` (`10`). Na UI, `'random'` é exibido na 2ª posição (logo após `'authentic'`) e o botão do *Color Picker* (`'custom'`) aparece ao final da paleta.

---

### `ShowCue` (entidade estendida)

| Campo | Tipo | Obrigatório | Validação / Domínio | Notas |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `string` | Sim | Não vazio, único no projeto | Identificador estável do bloco. |
| `trackId` | `string` | Sim | Referencia `ShowTrack.id` existente | Faixa exclusiva (sem sobreposição). |
| `type` | `FireworkTypeId` | Sim | Um dos 17 tipos em `FIREWORK_TYPE_ORDER` | Trocável via menu contextual. |
| `colorPalette` | `ColorPaletteId` | Sim | Um dos 11 modos em `COLOR_PALETTE_ORDER` | Inclui `'random'` e `'custom'`. |
| `customColorHex` | `string` | Condicional | Regex `/^#[0-9a-f]{6}$/i` (normalizado em minúsculas) | Obrigatório quando `colorPalette === 'custom'`; omitido caso contrário. |
| `seed` | `number` | Sim | Inteiro em `[1, 999999]` (`SHOW_LIMITS.MIN_SEED..MAX_SEED`) | Gerado aleatoriamente na criação; legado recebe `deriveLegacyCueSeed(id, idx)`. |
| `startTime` | `number` | Sim | `[0, SHOW_LIMITS.MAX_DURATION_SEC]` | Instante de disparo em segundos. |
| `x` | `number` | Sim | `[0.04, 0.96]` | Coordenada horizontal normalizada no céu. |
| `y` | `number` | Sim | `[0.06, 0.82]` | Coordenada vertical normalizada no céu. |
| `customAscentSec` | `number` | Não | `0` para `mine`, `[0.25, 29.65]` para foguetes | Tempo customizado de subida. |
| `customAfterglowSec` | `number` | Não | `[0.35, 30.0]` | Tempo customizado de pós-explosão. |

### Limites adicionados em `SHOW_LIMITS`

- `MIN_SEED = 1`
- `MAX_SEED = 999_999`
- `DEFAULT_CUSTOM_COLOR_HEX = '#00f5d4'`

---

## 2. Seeded PRNG & Color Resolution Model (`src/show/SeededRandom.ts` & `src/engine/presets.ts`)

### Funções Puras de Seed (`src/show/SeededRandom.ts`)
- `sanitizeSeed(raw: unknown, fallback?: number): number`: converte entrada numérica/textual para inteiro clamped em `[1, 999999]`; retorna `fallback` (ou `1`) se inválido/NaN.
- `generateRandomSeed(): number`: gera inteiro uniforme em `[1, 999999]`.
- `deriveLegacyCueSeed(cueId: string, index: number): number`: hash FNV-1a 32-bit determinístico mapeado para `[1, 999999]`.
- `normalizeCustomColorHex(raw: unknown, fallback = '#00f5d4'): string`: normaliza `#rgb` ou `#rrggbb` para `#rrggbb` minúsculo válido.
- `hexToRgb(hex: string): RGB`: converte `#rrggbb` para `{ r, g, b }` em `[0, 1]`.
- `normalizeCustomFireworkRgb(hex: string): RGB`: garante piso mínimo de luminância (`max(r, g, b) >= 0.30`) preservando o matiz (ou âmbar quente suave se preto puro `#000000`), evitando fogos invisíveis sobre céu preto.
- `nextMulberry32(state: number): { value: number; state: number }` e `createSeededRng(seed: number)`: PRNG determinístico de 32 bits com `.next()`, `.nextUint32()`, `.range(min, max)`, `.pick(arr)` e `.fork(salt)`.

### Espectro Completo (`FULL_SPECTRUM_COLORS` — 12 matizes)
12 cores químicas vivas distribuídas ao longo dos 360° do círculo cromático:
1. Carmesim (`#ff2040`)
2. Laranja Tangerina (`#ff6a14`)
3. Ouro Quente (`#ffbe2e`)
4. Amarelo Limão (`#ffe626`)
5. Verde Lima (`#84ff24`)
6. Esmeralda (`#16ff64`)
7. Turquesa (`#12f0d8`)
8. Azul Celeste (`#1ebcff`)
9. Azul Safira (`#2864ff`)
10. Índigo Elétrico (`#6b38ff`)
11. Violeta Vívido (`#b634ff`)
12. Magenta Rosa (`#ff249c`)

### Regra de Resolução de Cores (`resolveShellColors`)
- **`custom`**: `primary = normalizeCustomFireworkRgb(customColorHex)`, `secondary = getComplementary(primary)`.
- **`random`**:
  - Se houver `forcedHueIndex` (usado pelo *shuffle-bag* anti-repetição no modo Teste), usa `FULL_SPECTRUM_COLORS[forcedHueIndex]`; caso contrário, sorteia índice `idx = Math.floor(rng.next() * 12)` via PRNG da *seed*.
  - `secondary = FULL_SPECTRUM_COLORS[(idx + 4 + Math.floor(rng.next() * 5)) % 12]` (sempre um matiz fortemente contrastante a 120°–240° de distância).
- **`multicolor`**: `primary` sorteado de `FULL_SPECTRUM_COLORS` e `secondary` contrastante; cada estrela do gerador sorteia de `FULL_SPECTRUM_COLORS` (em vez de um subconjunto pequeno).
- **Cores predefinidas (`gold`, `strontium`, `barium`, `copper`, `sodium`, `violet`, `silver`)**: cor RGB da paleta + complementar.
- **`authentic`**: comportamento clássico preservado por tipo (Salgueiro/Kamuro/Brocado/Palmeira dourados, Coração rosa, Anel turquesa, Saturno dourado+azul, etc.), com sorteios internos usando `rng` determinístico.

---

## 3. Estado da Simulação Determinística & Transições (`FireworkEngine` + `main.ts`)

### Estados de Visualização no Modo Planejamento (`builder`)

```text
[Idle / Stopped (Editing)]
  - Engine em modo determinístico (SparkPool CPU 55k, lodScale = 1.0)
  - Renderiza frame congelado exato do show em `playheadSec`
  - Qualquer scrub na régua ou edição de cue -> `engine.seekShowToTime(project, playheadSec)`
  - Abrir menu contextual e alterar seed com playhead FORA do cue ->
      entra em [Isolated Cue Preview]: renderiza apenas o cue em edição no pico pós-explosão,
      sem mover `playheadSec`. Ao fechar o menu -> restaura `engine.seekShowToTime(project, playheadSec)`.

[Preview Playing]
  - Acumulador de passo fixo `FIXED_STEP_SEC = 1/60` avança `playback` e `engine` em lockstep
  - Áudio habilitado para disparos/explosões que ocorrem durante a reprodução
  - Pausar -> transita para [Preview Paused] sem avançar nenhum passo adicional

[Preview Paused]
  - `engine.update(dt)` NÃO é chamado; `elapsedTime` e `uTime` ficam congelados
  - `sceneRenderer.render()` continua desenhando o frame congelado (suporta resize/hover sem mover partículas)
  - Scrubbing ou edição de cue enquanto pausado -> `engine.seekShowToTime(project, newTimeSec)` silencioso
  - Retomar -> retoma o acumulador de passo fixo exatamente do estado atual na memória
```

### Relacionamento com `sandbox` e `play-show`
- **`sandbox` (Modo Teste)**: `deterministicMode = false` (pode usar `GpuSparkSystem` normalmente); cada clique recebe uma *seed* aleatória nova; se `activeColor === 'random'`, usa o seletor *shuffle-bag* anti-repetição (`RandomColorDeck`) para garantir cobertura ampla dos 12 matizes sem repetir a cor anterior.
- **`play-show` (Apresentação em Tela Cheia)**: `deterministicMode = true` em passo fixo (`1/60s`) com áudio ativo e usando exatamente `cue.seed` e `cue.customColorHex` de cada elemento (idêntico ao `Play Preview`, inclusive em Loop).

---

## 4. Persistência `.fw` v3 (Resumo Estrutural)

- **v1 (leitura)**: faixas agrupadas em `Camada 1`, `seed = deriveLegacyCueSeed(id, i)`.
- **v2 (leitura)**: camadas + faixas + tempos customizados, `seed = deriveLegacyCueSeed(id, i)`.
- **v3 (leitura e escrita padrão)**: tudo da v2 + `colorCode` expandido (`0..10`) + `seed: uint32` por cue + `CUE_FLAG_CUSTOM_COLOR (0x04)` com `r, g, b: uint8` quando `colorPalette === 'custom'`.
- Ver especificação byte-a-byte em [contracts/fw-v3-binary-format.md](./contracts/fw-v3-binary-format.md).
