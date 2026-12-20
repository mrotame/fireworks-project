# Contrato de Parâmetros — Fogos, Cores e Diagnóstico

**Escopo**: `src/engine/presets.ts`, `src/engine/bursts/*.ts`, `src/engine/systems/RocketSystem.ts`, `src/engine/FireworkEngine.ts`, `src/audio/FireworkAudio.ts`, `src/main.ts`

## 1. `presets.ts` (`B3`, `B9`, `Q2`)

- `getComplementary(rgb)`: condição dourado/âmbar alterada de `rgb.b < 0.45` para `rgb.b < 0.62` (cobre `GOLD_CHAMPAGNE = { r: 1.0, g: 0.85, b: 0.56 }` → azul safira `{ r: 0.2, g: 0.58, b: 1.0 }`).
- `resolveShellColors('falling-leaves', 'authentic')`: paleta quente/variada (ex.: sorteia ou usa combinação coral/âmbar/ouro/verde-lima/rosa em `burstFallingLeaves`).
- `resolveShellColors('timerain', 'authentic')`: mantém `GOLD_WARM` / `GOLD_CHAMPAGNE` para reforçar cortina dourada descendente (`Q2`).

## 2. Parâmetros de Burst Alvo

| Fogo | Mudanças Obrigatórias | Bugs / Requisitos |
| :--- | :--- | :--- |
| **Peony** | `curveId = shiftTips ? 4 : 0` (cor química pura sem deriva dourada). | `B16`, `FR-016` |
| **Willow** | Remover `ribbons.allocate/setRibbon`; `shedRate = 30`, `shedLife = 0.92`, `heat = 0.65`, **sem cintilação** (`flickerMode = 0`), `GOLD_CHARCOAL`, `maxLife = 3.5–4.6`. | `B5`, `B20–B22`, `FR-003–FR-005`, `FR-017` |
| **Kamuro** | Remover `ribbons.allocate/setRibbon`; `count = 280`, `baseSpeed = 33–40`, `quadDrag = 0.125`, `shedRate = 40`, `shedLife = 1.08`, `curveId = 3` (champanhe-prata), `flickerMode = 0.5` cabeça e trilha. | `B5`, `B15`, `B20–B22`, `FR-003–FR-005`, `FR-017` |
| **Palm** | Remover `ribbons.allocate/setRibbon`; `shedRate = 58` (líder) / `30` (feixe); núcleo "coco" mais brilhante/duradouro (`maxLife = 1.4–1.9`, `brightness = 1.55`, `size = 0.22–0.32`, `speed = 7.5–13.5`). | `B5`, `B11`, `B20–B22`, `FR-003–FR-005`, `FR-014` |
| **Saturn** | Usar `p.secondary` diretamente (inclusive em `authentic`); `tiltX` com magnitude mínima (`>= 0.28 rad`); enviar para `ctx.sparks` com `shedRate = 10` (poeira sutil e paridade de água). | `B3`, `B17`, `FR-006`, `FR-007` |
| **Heart** | Reamostrar `count` pontos por comprimento de arco (`arc-length`) sobre tabela pré-computada de 256 amostras. | `B14`, `FR-015` |
| **Falling Leaves** | `baseSpeed = 26–33`, `quadDrag = 0.145`, `linDrag = 0.92`, `gravScale = 0.42`, `brightness = 1.45–1.80`, `flutterAmp = 3.5–7.0`, `flutterFreq = 5.5–9.5`; modo `authentic` com cores variadas quentes/vivas. | `B9`, `FR-012` |
| **Multi-Break** | Propagar `paletteId` e cor base pelo `carrier`; cor fixa mantém todas as estrelas na paleta escolhida; **apenas 1 flash breve branco-prateado** na quebra final; `carrier` com `vy = 23.0`, `gravScale = 0.25`, `linDrag = 0.08`, `triggerTime = 0.68s`, `maxLife = 0.75s`. | `B6`, `Q3`, `FR-008` |
| **Time Rain** | Cortina dourada descendente: `curveId = 1`, `speed = 20–26` com viés `dir.y * 0.8 + 0.25`, `gravScale = 1.05`, primeiro pop em `1.15–1.55s`, `3–4` pops com intervalo `0.28s`. | `Q2`, `FR-017` |
| **Mine** | Origem `waterEnabled ? Math.max(bottomY, WATER_Y + 0.55) : bottomY`; `speed = 40–58`, `gravScale = 0.78`, `linDrag = 0.28`; áudio via `onMineLaunch` (lift + chiado cônico contínuo). | `B4`, `B18`, `FR-009` |

## 3. Fumaça Central (`FireworkEngine.ts`, `B10`)

- `smokePuffs`: `10` (`kamuro`/`brocade`), `6` (`mine`), `8` (demais).
- `baseAlpha`: `rand(0.08, 0.13)` (antes `0.15–0.25`).

## 4. Overlay `?debug=1` (`src/main.ts`, `B12`)

- Posicionamento fixo alterado de `top: 12px; left: 12px;` para `bottom: 12px; right: 12px;`, garantindo zero colisão com `#sidebar-toggle` tanto recolhido quanto expandido.
