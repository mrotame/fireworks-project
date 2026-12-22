# Data Model: Ponto de Disparo Fixo e Profundidade em Cenários 3D

**Feature**: `010-launch-origin-depth`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md)

## 1. Novas Constantes e Tipos de Domínio (`src/show/LaunchDepth.ts`)

### `LAUNCH_DEPTH_LIMITS`
| Campo | Valor | Significado |
| :--- | :--- | :--- |
| `MIN_CM` | `250` | Distância mínima permitida (`25 m` à frente do observador padrão, sobre a areia) |
| `MAX_CM` | `5000` | Distância máxima permitida (`500 m` à frente do observador padrão, alto-mar) |
| `SCALE_WORLD_PER_CM` | `0.1` | Escala 1:10 (`1 cm` configurado = `10 cm` = `0.1 m` no mundo 3D) |
| `CLASSIC_REF_CM` | `660` | Referência clássica (`z = 0`, distância `66 m` da câmera padrão `z = +66`) |
| `DEFAULT_BLACK_CM` | `660` | Padrão automático para `scenario = 'black'` (comportamento clássico exato) |
| `DEFAULT_NIGHT_BEACH_CM` | `1500` | Padrão automático para `scenario = 'night-beach'` (`z = -84`, mar aberto além da arrebentação) |
| `STEP_CM` | `10` | Incremento padrão nos controles numéricos |
| `SCALE_EXPONENT` | `0.72` | Expoente da compensação suave cinematográfica `pow(dist / 66, 0.72)` |
| `MIN_VISUAL_SCALE` | `0.50` | Piso da escala visual compensada |
| `MAX_VISUAL_SCALE` | `4.35` | Teto da escala visual compensada |

### `LaunchDepthMode` & `LaunchDepthSource`
- `ProjectLaunchDepthMode = 'auto' | 'fixed'`
- `LayerLaunchDepthMode = 'inherit' | 'fixed'`
- `LaunchDepthSource = 'layer' | 'project' | 'scenario-default'`

### `ResolvedProjectLaunchDepth`
| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `mode` | `'auto' \| 'fixed'` | `'fixed'` se `project.settings.launchDepthCm` está definido; `'auto'` caso contrário |
| `configuredCm` | `number \| null` | Valor explícito salvo no projeto ou `null` em modo automático |
| `effectiveCm` | `number` | Profundidade efetiva em `cm` (escala 1:10, `[250, 5000]`) |
| `worldZ` | `number` | Coordenada Z do plano de disparo (`66 - effectiveCm * 0.1`) |
| `worldDistanceM` | `number` | Distância física em metros à frente do observador padrão (`effectiveCm * 0.1`) |
| `visualScale` | `number` | Fator de escala visual compensada suave (`1.0` em `660 cm`) |
| `usesClassicScreenBase` | `boolean` | `true` somente quando `scenario === 'black'` e `mode === 'auto'` |

### `ResolvedLayerLaunchDepth`
| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `mode` | `'inherit' \| 'fixed'` | `'fixed'` se `layer.launchDepthCm` está definido; `'inherit'` caso contrário |
| `source` | `'layer' \| 'project' \| 'scenario-default'` | Origem real na cascata `Camada → Projeto → Padrão automático` |
| `configuredCm` | `number \| null` | Override salvo na camada ou `null` quando herdando |
| `effectiveCm` | `number` | Profundidade efetiva resolvida em `cm` (`[250, 5000]`) |
| `worldZ` | `number` | Coordenada Z do plano de disparo (`66 - effectiveCm * 0.1`) |
| `worldDistanceM` | `number` | Distância física em metros (`effectiveCm * 0.1`) |
| `visualScale` | `number` | Fator de escala visual compensada suave |
| `usesClassicScreenBase` | `boolean` | `true` somente quando `scenario === 'black'` e `source === 'scenario-default'` |

---

## 2. Extensões nas Entidades Existentes (`src/show/ShowTypes.ts` & `src/show/ScenarioCatalog.ts`)

### `ScenarioDefinition` (extensão)
| Novo Campo | Tipo | Valores Iniciais |
| :--- | :--- | :--- |
| `defaultLaunchDepthCm` | `number` | `black`: `660`; `night-beach`: `1500` |
| `hasTerrainSurface` | `boolean` | `black`: `false`; `night-beach`: `true` |

### `ShowSettings` (extensão)
| Campo | Tipo | Obrigatório | Validação |
| :--- | :--- | :---: | :--- |
| `launchDepthCm` | `number \| undefined` | Não | Quando definido: finito, arredondado para no máximo 1 casa decimal (`round(v * 10) / 10`), `[250, 5000]`. `undefined` = modo automático por cenário |

### `ShowLayer` (extensão)
| Campo | Tipo | Obrigatório | Validação |
| :--- | :--- | :---: | :--- |
| `launchDepthCm` | `number \| undefined` | Não | Quando definido: finito, arredondado para no máximo 1 casa decimal (`round(v * 10) / 10`), `[250, 5000]`. `undefined` = herdar do projeto |

### `ShowCue` (sem quebra de schema)
- `ShowCue` **não** ganha campo de profundidade individual (preserva rigorosamente a decisão do usuário: apenas `launchX` horizontal por fogo).
- A profundidade efetiva de um `ShowCue` é derivada puramente via `resolveCueLaunchDepth(project, cue)` olhando `track.layerId → layer → project.settings → scenario`.

---

## 3. Regras de Validação e Transições de Estado

### Cascata de Resolução
```text
resolveEffectiveLaunchDepth(scenario, projectLaunchDepthCm, layerLaunchDepthCm):
  if finite(layerLaunchDepthCm) ->
      effectiveCm = sanitize(layerLaunchDepthCm), source = 'layer'
  else if finite(projectLaunchDepthCm) ->
      effectiveCm = sanitize(projectLaunchDepthCm), source = 'project'
  else ->
      effectiveCm = getScenarioDefinition(scenario).defaultLaunchDepthCm, source = 'scenario-default'
```

### Transições de Estado
1. **Alterar cenário (`black` ↔ `night-beach`)**:
   - Se `settings.launchDepthCm === undefined` (auto), a profundidade efetiva das camadas herdadas atualiza automaticamente (`660 cm` ↔ `1500 cm`).
   - Se `settings.launchDepthCm` ou `layer.launchDepthCm` foi explicitamente fixado, o valor numérico em `cm` é preservado.
2. **Alterar profundidade do projeto (`updateSettings({ launchDepthCm })`)**:
   - Passar `number` (`250..5000`): define override do projeto; camadas com `layer.launchDepthCm === undefined` acompanham imediatamente; camadas com override próprio permanecem intactas.
   - Passar `null`: limpa `settings.launchDepthCm` para `undefined` (retorna ao padrão automático do cenário).
3. **Alterar profundidade de camada (`setLayerLaunchDepth(layerId, cm | null)`)**:
   - Passar `number` (`250..5000`): fixa a profundidade daquela camada.
   - Passar `null`: limpa `layer.launchDepthCm` para `undefined` (camada volta a herdar do projeto).
4. **Mover fogo entre faixas de camadas diferentes (`moveCue`)**:
   - O `cue.trackId` passa a apontar para a faixa da nova camada; automaticamente sua profundidade efetiva, linha-guia, escala compensada e assinatura determinística passam a usar a nova camada.
5. **Modos espaciais exclusivos no Planejador**:
   - `Idle` ↔ `DepthDragMode(target: { kind: 'project' } | { kind: 'layer'; layerId: string }, initialCm: number | undefined)` (recolhe toda a HUD; `Concluir` mantém valor; `Cancelar` restaura `initialCm`).
   - `Idle` ↔ `CameraMode3D` (recolhe toda a HUD mantendo apenas `#camera-hud-pill`).
   - Entrar em `DepthDragMode` desativa `CameraMode3D` e vice-versa; entrar em `Play Show` ou `Modo Teste` cancela `DepthDragMode`.

---

## 4. Layout Binário `.fw` v6 (`src/show/FwFormat.ts`)

### Cabeçalho (16 bytes — inalterado)
- Bytes `0..3`: Magic `"PYFW"`
- Bytes `4..5`: `uint16` version = `6` (leitura suporta `1`, `2`, `3`, `4`, `5`, `6`)
- Bytes `6..7`: `uint16` reserved = `0`
- Bytes `8..11`: `uint32` payloadLength
- Bytes `12..15`: `uint32` CRC-32 IEEE 802.3

### Bloco Settings (v6 vs v5)
- `flags` (`uint8`):
  - `0x01`: `FLAG_WATER`
  - `0x02`: `FLAG_LOOP`
  - `0x04`: `FLAG_MUTED`
  - `0x08`: `FLAG_SNAP`
  - `0x10`: `FLAG_CUSTOM_CAMERA`
  - **`0x20`: `FLAG_CUSTOM_LAUNCH_DEPTH`** *(novo em v6)*
- Após o bloco opcional de câmera (`5 × float64` se `0x10`):
  - Se `version >= 6` e `(flags & 0x20) !== 0`: **`float64` `project.settings.launchDepthCm`** (validado finito em `[250, 5000]`).

### Bloco Layers (v6 vs v5)
- Para cada camada:
  - `id` (`string`), `name` (`string`), `layerFlags` (`uint8`):
    - `0x01`: `LAYER_FLAG_COLLAPSED`
    - `0x02`: `LAYER_FLAG_VISIBLE`
    - **`0x04`: `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH`** *(novo em v6)*
  - Se `version >= 6` e `(layerFlags & 0x04) !== 0`: **`float64` `layer.launchDepthCm`** (validado finito em `[250, 5000]`).

### Retrocompatibilidade
- Arquivos v1–v5 são decodificados sem erros com `settings.launchDepthCm = undefined` e `layer.launchDepthCm = undefined` em todas as camadas.
- `FLAGS_V6_MASK = 0x3f` e `LAYER_FLAGS_V6_MASK = 0x07` rejeitam bits reservados corrompidos com `FwFileError('INVALID_DATA')`.
