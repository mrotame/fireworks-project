# Data Model: Mapa de Calor de Explosões (feature 020)

## Entidades

### BurstPoint (ponto de detonação — derivado, não persistido)

| Campo | Tipo | Origem | Validação |
| :--- | :--- | :--- | :--- |
| `cueId` | `string` | `ShowCue.id` | id existente no projeto |
| `nx` | `number` [0..1] | `cue.x` (clamp `SHOW_LIMITS`) | finito |
| `ny` | `number` [0..1] | `cue.y` (clamp `SHOW_LIMITS`) | finito |
| `depthCm` | `number` [250..100000] | cascata `resolveCueLaunchDepth`/`resolveCueBurstDepth` | dentro dos limites existentes |
| `detonationSec` | `number` ≥ 0 | `cue.startSec + estimateAscentDuration(type, cue.y)` (R2) | `mine` ⇒ subida 0 |

Regras: camadas `kind === 'audio'` nunca geram BurstPoint (FR-010); escopo padrão filtra `layer.visible === false`, a menos que `includeHiddenLayers === true` ou o cue esteja em `selectedCueIds` (seleção explícita ignora visibilidade).

### HeatmapScope (escopo do cálculo)

| Campo | Tipo | Default | Semântica |
| :--- | :--- | :--- | :--- |
| `view` | `'front' \| 'top'` | `'front'` | plano de projeção: `nx×ny` vs `nx×profundidade-normalizada` |
| `includeHiddenLayers` | `boolean` | `false` | Q3 — inclui camadas ocultas no modo global |
| `cueIds` | `string[]?` | `undefined` | restrição explícita (UI: seleção da timeline; MCP: parâmetro) |
| `timeRangeSec` | `{start, end}?` | `undefined` | só via MCP; filtra por `detonationSec ∈ [start, end]` (R2) |

### HeatmapGrid (resultado — efêmero, não persistido)

| Campo | Tipo | Observação |
| :--- | :--- | :--- |
| `width`, `height` | `number` | fixos: 96 × 54 (R3) |
| `heat` | `Float32Array(width*height)` | acumulado, pré-alocado e reutilizado entre recalculos |
| `maxHeat` | `number` | célula mais quente; `maxHeat === 0` ⇒ mapa totalmente transparente |

Invariantes testáveis (Vitest): (1) soma do calor conservada pelo splat (peso total = nº de cues); (2) mesmo `(project, scope)` ⇒ grade idêntica (determinismo, base da paridade SC-002); (3) `cueIds` vazios/ inexistentes ⇒ erro; (4) camadas de áudio excluídas em todos os escopos.

## Mapeamento de coordenadas por vista

- **Frontal**: coluna = `nx` → `[0, width)`; linha = `ny` invertida (céu no topo).
- **Topo**: coluna = `nx`; linha = profundidade normalizada entre `LAUNCH_DEPTH_LIMITS` (250 cm próximo da câmera → 100000 cm distante), com `launchDepthCmToWorldZ` como ponte de escala.

## Estado de UI (efêmero, fora de `ShowStore`/undo/`.fw`)

| Campo | Tipo | Default |
| :--- | :--- | :--- |
| `enabled` | `boolean` | `false` (toggle TopBar) |
| `view` | `'front' \| 'top'` | `'front'` |
| `includeHiddenLayers` | `boolean` | `false` |

## Transições de estado (overlay)

`desligado → ligado` (toggle; usa seleção atual se não vazia, senão global) → recálculo em: mudança de cues/camadas/seleção (`store.subscribe`), troca de vista, troca de escopo. `ligado → desligado`: canvas limpo e oculto (SC-005). Modos sandbox/play-show e HUD recolhida: overlay suprimido sem perder estado local.