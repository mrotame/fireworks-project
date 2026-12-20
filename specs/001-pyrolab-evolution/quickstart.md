# Guia Rápido de Validação — Evolução do PyroLab (M1–M14)

**Feature**: `001-pyrolab-evolution` | **Data**: `2026-12-20` | **Plano**: [`plan.md`](./plan.md)

Guia executável para validar cada fase após implementação (sem código de produção duplicado). Referências detalhadas estão em [`contracts/`](./contracts/) e [`data-model.md`](./data-model.md).

---

## 1. Pré-requisitos e Comandos Base

- **Node.js local:** `~/.local/node/bin` (não está no `PATH` global).
- **Navegadores alvo:** Chrome e Firefox no Linux (sem flags experimentais de WebGPU).

```bash
# Servidor de desenvolvimento
./dev.sh

# Testes unitários de lógica pura (após configurar Vitest em M13/Fase 1)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Verificação estrita de tipos + build de produção (obrigatório em cada fase)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Preview do build de produção
PATH="$HOME/.local/node/bin:$PATH" npm run preview
```

---

## 2. Gate de Validação — Fase 1 (`M2 → M1 → M11 → M12`)

1. Executar `npm run build` (código `0`, zero erros TypeScript) e `npm test` (testes de `buildThermalGradientLUT` e fórmulas acústicas de `M11` passando).
2. Abrir `./dev.sh` no Chrome e Firefox Linux com DevTools Console aberto (zero erros/avisos WebGL).
3. **Fumaça (M2):** disparar rajada de `Kamuro` (`0`) e `Willow` (`3`).
   - Esperado: plumas suaves sem costuras durante drift vertical; após extinção das luzes, pixels do céu permanecem `#000000` absoluto (`INV-06`).
4. **LUT térmica (M1):** testar `Kamuro` (`0`), `Willow` (`3`), `Peony` (`1`), `Strobe` (`8`) e `Pistil` (`7`).
   - Esperado: `Kamuro`/`Willow` resfriam de branco-quente → ouro → âmbar → brasa; `Peony` mantém *shift* complementar nas pontas; `Strobe`/`Pistil` núcleo preservam cor química pura sob `AgX`.
5. **Acústica 3D (M11):** clicar em bordas laterais/altas e depois no centro baixo.
   - Esperado: explosões mais distantes têm atraso maior e agudos atenuados (*low-pass*); rajada contínua de `Crackling` (`9`) não gera clipping nem engasgos.
6. **Síntese (M12):** acionar `onLaunch(..., 'whistle', 0.9)` e `onSalute(...)` via hook de teste/console temporário ou após integração na Fase 2.
   - Esperado: assobio ressonante com vibrato `28 Hz` sem desconforto de volume; `salute` seco e firme com compressor evitando clipping.

---

## 3. Gate de Validação — Fase 2 (`M13 → M6 → M7 → M8 → M9`)

1. Executar `npm run build` e `npm test` (incluindo `CurlField3D`: divergência média `< 0.05`; `AdaptiveLOD`: piso `0.45` e resposta assimétrica; `SparkPool`: `swap-remove` $O(1)$ e liberação única de `ribbonId`).
2. Abrir `./dev.sh?debug=1` e verificar mini overlay de `EngineStats` (invisível sem `?debug=1`).
3. **Modularização e LOD (M13):** confirmar que `src/engine/FireworkEngine.ts` tem `≤ 280` linhas e os 10 fogos clássicos (`1–0`) mantêm visual/cadência equivalentes ao baseline. Segurar clique para rajada contínua por `10 s` e confirmar ausência de *Major GC* no Chrome Performance e `lodScale ≥ 0.45`.
4. **Curl Noise & Vento Estratificado (M6, M7):** lançar `Willow` (`3`), `Kamuro` (`0`) e `Falling Leaves` (`Q`).
   - Esperado: turbilhonamento orgânico sem ondulação senoidal sincronizada; deriva lateral maior em altitudes altas (`y > 30`) que perto da base; folhas oscilam lateralmente em queda lenta.
5. **Pattern Shells (M8):** lançar 10 vezes seguidas `Ring` (`W`), `Heart` (`E`) e `Saturn` (`R`).
   - Esperado: 100% das aberturas permanecem legíveis de frente para a câmera (`tiltMaxRad = 0.55 rad`).
6. **Multi-Break, Time Rain & Mine (M9):**
   - `Multi-Break` (`T`): subida `thick-gold`, 2–3 aberturas sequenciais verticais encerrando com `onSalute` e flash branco-titânio.
   - `Time Rain` (`Y`): subida com **`whistle` sincronizado ao `flightTime`**, seguida de 3–4 estalos atrasados por estrela (`~0.22 s`).
   - `Mine` (`U`): disparo imediato do solo (`bottomY`), sem foguete, em cone `≤ 22°` com `onSalute`.
7. **Sidebar & Atalhos:** confirmar 17 presets com SVGs inline legíveis em viewport `1280×720`, atalhos `1–0`, `Q–U` (case-insensitive), `M` e `Tab`.

---

## 4. Gate de Validação — Fase 3 (`M14 → M3 → M4 → M5 → M10`)

1. Executar `npm run build` e `npm test`.
2. **Fallback CPU + M14 (`?cpu=1`):** abrir `./dev.sh?cpu=1&debug=1`.
   - Esperado: `mode: 'cpu'`; `aColorHeat` normalizado sem estouro de branco no bloom; upload reduzido para `56 B/faísca`.
3. **GPU Transform Feedback (`?debug=1`, padrão):** abrir `./dev.sh?debug=1`.
   - Esperado: `mode: 'gpu-tf'`; `gl.getError() === 0` no console; `BloomEffect` + `AgX` + `SmokeMesh` + `FlashMesh` preservados após `renderer.state.reset()`. Rajada intensa mista (`Kamuro` + `Peony` + `Crossette`) mantém `≥ 60 FPS` em desktop (`≥ 45 FPS` em iGPU).
4. **Ribbon Trails (M4):** lançar `Kamuro` (`0`), aguardar apagar e lançar `Willow` (`3`) no lado oposto; testar `Palm` (`5`).
   - Esperado: fitas suaves contínuas, zero linhas atravessando o céu na reciclagem dos 14 nós.
5. **Stateless Sparks (M5):** lançar `Crackling` (`9`) e `Time Rain` (`Y`).
   - Esperado: micro-faíscas de vida curta (`0.18–0.36 s`) com estiramento consistente em 60 Hz e 120/144 Hz (`INV-03`).
6. **Água / Horizonte (M10):**
   - Ao abrir/recarregar a página, o toggle "Reflexo / Horizonte" **deve iniciar sempre desligado** (`false`, céu `#000000`).
   - Ativar pelo botão da sidebar (sem atalho de teclado), disparar fogos e confirmar reflexos ondulados sincronizados às explosões e suavização analítica em `WATER_Y` com zero erros WebGL (*feedback loop*).
   - Recarregar a página e confirmar que o toggle voltou a `false` (sem persistência em `localStorage`).
7. **Build de produção final:** `npm run build && npm run preview`, verificar `dist/` contendo apenas `index.html`, `.js` e `.css` (zero ativos externos — `INV-09`).
