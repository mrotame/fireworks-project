# Data Model: Profundidade de Explosão Independente e Escala Manual da Explosão (feature 015)

Phase 1 do `/speckit-plan`. Entidades puras de `src/show/` (domain layer), extensões de estado, regras de validação e transições derivadas da spec (clarifications Q1–Q5) e das decisões R1–R12 do research.md. Identificadores/código em inglês; descrições em pt-BR.

---

## 1. Novas e estendidas em `src/show/ShowTypes.ts`

### 1.1 `ShowSettings` (estendido)

| Campo | Tipo | Regra |
|---|---|---|
| `burstDepthCm?` | `number` | NOVO. Profundidade padrão de **explosão** do projeto em `cm` (escala 1:10, faixa 250–100.000 — mesma da partida). Ausente ⇒ modo `auto` (explosão no plano de partida efetivo — FR-003). Persistido via `FLAG_CUSTOM_BURST_DEPTH` no `.fw` v9. |

Demais campos (`waterEnabled`, `loopShow`, `muted`, `scenario`, `camera?`, `launchDepthCm?`) inalterados.

### 1.2 `ShowLayer` (estendido)

| Campo | Tipo | Regra |
|---|---|---|
| `burstDepthCm?` | `number` | NOVO. Override por camada em `cm` (mesma escala/faixa). Ausente ⇒ modo `inherit` (herda a efetiva do projeto). **Ignorado/nunca setado** em camadas `kind === 'audio'` (FR-002; paridade com o guard de `launchDepthCm`). Persistido via `LAYER_FLAG_CUSTOM_BURST_DEPTH` no `.fw` v9. |

### 1.3 `ShowCue` (estendido)

| Campo | Tipo | Regra |
|---|---|---|
| `explosionScalePct?` | `number` | NOVO. Fator de escala de explosão do fogo em percentual inteiro. Ausente ⇒ 100%. Faixa segura `[SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT = 25, MAX_EXPLOSION_SCALE_PCT = 400]` (FR-006; valores ajustáveis no planejamento). Sem cascata projeto/camada (clarify Q2) — sempre por fogo. **Não existe em `AudioCue`** (camadas de áudio ignoram escala — Edge Cases). Persistido via `CUE_FLAG_EXPLOSION_SCALE` no `.fw` v9. |

### 1.4 `SHOW_LIMITS` (estendido)

| Constante | Valor | Regra |
|---|---|---|
| `MIN_EXPLOSION_SCALE_PCT` | `25` | Clamp inferior do fator (Edge Case "arrastar até os limites") |
| `MAX_EXPLOSION_SCALE_PCT` | `400` | Clamp superior do fator |
| `DEFAULT_EXPLOSION_SCALE_PCT` | `100` | Valor de restauro em 1 clique / duplo clique (FR-008) |

## 2. Novo módulo `src/show/BurstDepth.ts` (R1)

Espelha a estrutura de `LaunchDepth.ts`, reutilizando `LAUNCH_DEPTH_LIMITS`, `sanitizeLaunchDepthCm`, `launchDepthCmToWorldZ` e `isLaunchDepthBehindHorizon`.

### 2.1 Tipos

```ts
export type BurstDepthMode = 'auto' | 'fixed';            // projeto: ausente ⇒ auto
export type LayerBurstDepthMode = 'inherit' | 'fixed';    // camada: ausente ⇒ inherit
export type BurstDepthSource = 'layer' | 'project' | 'launch-plane';

export interface ResolvedCueBurstDepth {
  mode: 'auto' | 'fixed';          // efetivo do cue (auto quando nada configurado na cascata)
  source: BurstDepthSource;        // de onde veio o valor efetivo
  configuredCm: number | null;     // override próprio (camada) ou do projeto, se houver
  effectiveCm: number;             // cm efetivos (fallback = profundidade de partida efetiva da camada)
  worldZ: number;                  // launchDepthCmToWorldZ(effectiveCm)
  isBehindHorizon: boolean;        // oclusão pela curvatura do mar (night-beach)
}
```

### 2.2 Resolvers (cascata Camada → Projeto → Plano de Partida)

| Função | Assinatura | Semântica |
|---|---|---|
| `resolveProjectBurstDepth(settings)` | `Pick<ShowSettings, 'scenario' \| 'launchDepthCm' \| 'burstDepthCm'>` → `{ mode, configuredCm, effectiveCm?, worldZ? }` | `burstDepthCm` definido e finito ⇒ `fixed`; ausente ⇒ `auto` (sem valor próprio — o efetivo só existe por camada/cenário) |
| `resolveLayerBurstDepth(project, layer)` | → `ResolvedCueBurstDepth` | Camada com override ⇒ `fixed/source:'layer'`; senão projeto `fixed` ⇒ `source:'project'`; senão ⇒ `auto/source:'launch-plane'` com `effectiveCm` = `resolveLayerLaunchDepth(...).effectiveCm` (FR-003: plano de partida efetivo, incluindo default por cenário) |
| `resolveCueBurstDepth(project, cue)` | → `ResolvedCueBurstDepth` | Resolve via track→camada (mesmo caminho de `resolveCueLaunchDepth`, `LaunchDepth.ts` L240–L249). Camada inexistente ⇒ fallback à primeira camada (paridade) |
| `sanitizeExplosionScalePct(value)` | → `number` inteiro em [25, 400] | Clamp + `Math.round`; não-finito ⇒ 100 |
| `isValidExplosionScalePct(value)` | type guard | Mesmo padrão de `isValidLaunchDepthCm` (L108–L115) |

**Invariantes**: (1) `mode === 'auto'` ⇔ `effectiveCm === launchDepthEfetiva da camada` e `worldZ` idêntico ao do resolver de partida — garantia estrutural da retrocompatibilidade (FR-003/SC-005); (2) camadas de áudio nunca retornam valor fixo (guard no mutator e no decoder, não no resolver — o resolver pode ser chamado livremente); (3) `Mine` ignora o resultado no engine (FR-010 — ver §5.3).

## 3. Novo módulo `src/show/BurstExtent.ts` (R5)

```ts
export const BURST_GUIDE_RATIO = 0.9;   // círculo-guia ≈ 90% da extensão real (padding interno)
export function estimateBurstExtentM(type: FireworkTypeId): number;  // metros, tabela pura de 17 entradas
```

- Tabela calibrada a partir das velocidades-base dos geradores (`src/engine/bursts/*`: peony 27–32, chrysanthemum 30–35, willow 21–26, brocade 28–34, kamuro 33–40, ring 26–30 m/s etc.) × tempo de vida típico das estrelas, com fator `BURST_GUIDE_RATIO`.
- **Uso exclusivo de UI transitória** (raio do círculo-guia em `SkyStageOverlay`); nunca entra em simulação, `.fw`, undo ou MCP.
- Vitest fixa os 17 valores (snapshot numérico com tolerância) e o comportamento para tipos sem subida (`mine` → extensão do jato, ainda assim finita > 0).

## 4. Estado transitório de UI (fora do domínio, fora do undo)

| Estado | Onde | Ciclo de vida |
|---|---|---|
| `scaleDragPct: number \| null` | `SkyStageOverlay` (campo privado) | `pointerdown` no ícone ⇒ calcula; `pointermove` ⇒ atualiza pill/círculo; `pointerup` ⇒ commit único via `store.updateCue`; cancelamento ⇒ descarta sem tocar o store (FR-017: "valor de visualização transitória não polui o histórico") |
| `burstDragSession` (alvo + baseline + entrada de undo) | `main.ts` (espelho do `depthSession*` existente, L1082+) | Uma captura de gesto por sessão de arraste; net-zero ⇒ descarte da entrada órfã (mesma regra da 010) |

## 5. Regras de validação e transições

### 5.1 Profundidade de explosão (settings/camada)

- Entrada numérica: `sanitizeLaunchDepthCm` (clamp 250–100.000, arredonda 0,1 cm) — reuso integral, sem nova constante.
- `null` na borda MCP/UI ⇒ remove o campo (`delete`) ⇒ volta ao modo anterior da cascata ("Usar padrão" no projeto; "Herdar do projeto" na camada — FR-005/US1 cenário 5).
- Mutator de camada recusa `kind === 'audio'` com erro estruturado em pt-BR (paridade com o guard de launch depth em `ShowSession.ts` L854–L860).
- Transições de modo: `auto → fixed` (define valor), `fixed → auto/inherit` (remove valor), `fixed → fixed` (troca valor). Nenhuma transição afeta durações de timeline (Q3).

### 5.2 Fator de escala de explosão (cue)

- `updateCue({ explosionScalePct })`: valor fora da faixa ⇒ clamp (nunca rejeita silenciosamente — Edge Case de arraste além dos limites); `null` na borda MCP ⇒ remove o campo ⇒ 100%.
- Duplicação (`duplicateCue`, `duplicateCues`, cola via envelope `'cues'`) **preserva** `explosionScalePct` do original (US3 cenário 5); envelope com valor fora da faixa ⇒ rejeição atômica entry-a-entry com mensagem acionável (padrão do clipboard existente).
- Mover cue entre faixas/camadas (`moveCueNonOverlapping`, `trackId` patch): **não** toca `explosionScalePct` e a profundidade de explosão efetiva passa a ser a da nova camada automaticamente por resolução em tempo de uso (FR-018/Q5 — não há campo no cue para herdar).

### 5.3 Regras de engine (motor, não domínio)

- **Modo fixo** (`source !== 'launch-plane'`): `targetZ = worldZ` exato, sem jitter por seed entre morteiros (FR-004). **Modo auto**: jitter natural atual preservado (`FireworkEngine.ts` L349–L360/L437–L450).
- **`Mine`** (`ascentStyle === 'none'`): ignora `burstDepthCm` — detonação permanece na base/plano de partida; o fator de escala, quando presente, afeta apenas jato/partículas, nunca a origem (Edge Cases/FR-010).
- **Multi-Break**: todos os estágios verticais detonam no mesmo `targetZ` do plano efetivo (o scheduler interno já usa o alvo do foguete — verificar em tarefa; FR-010).
- **Composição de escala** (R4): `fatorEfetivoDetonacao = computeDepthVisualScale(burstEffectiveCm) × (explosionScalePct ?? 100)/100`, aplicado somente em `handleDetonate` e geradores de burst; subida/rastro/clarão de boca usam o escala do plano de partida sem o fator manual (FR-009/SC-004). Áudio intocado (Q4).

## 6. Persistência `.fw` v9 (resumo — normativo em `contracts/fw-format-v9.md`)

| Record | Bit novo | Payload condicional | Gate de leitura |
|---|---|---|---|
| Settings | `FLAG_CUSTOM_BURST_DEPTH = 0x40` | `float64 burstDepthCm` após o bloco camera/launch-depth | `hasV9Fields` |
| Layer | `LAYER_FLAG_CUSTOM_BURST_DEPTH = 0x10` | `float64 burstDepthCm` após o bloco launch-depth; nunca para áudio | `hasV9Fields` |
| Cue | `CUE_FLAG_EXPLOSION_SCALE = 0x40` | `float64 explosionScalePct` no registro da cue | `hasV9Fields` |

v1–v8 decodificam inalterados (campos ausentes ⇒ auto/100%); CRC-32 e sentinel `FWEN` intocados; writer sempre grava v9.

## 7. Relações entre entidades

```text
ShowProject.settings.burstDepthCm?  ──herda──▶  ShowLayer.burstDepthCm?  (override; ignorado em kind='audio')
        (auto se ausente)                          (inherit se ausente)
                                                      │
                                                      ▼
                                        ResolvedCueBurstDepth (via track→camada, por cue)
                                                      │ fallback auto
                                                      ▼
                                    Plano de partida efetivo (resolveLayerLaunchDepth — feature 010)

ShowCue.explosionScalePct?  ──independente──▶  composição multiplicativa no detonator
                                               (sem cascata — clarify Q2)
```