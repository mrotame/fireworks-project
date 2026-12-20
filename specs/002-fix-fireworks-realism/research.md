# Research & Design Decisions — `002-fix-fireworks-realism`

**Created**: 2026-12-20  
**Sources**: `specs/002-fix-fireworks-realism/spec.md`, `02-relatorio_analise_fogos.md`, `AGENTS.md`, e inspeção direta do código-fonte em `src/` e `tests/`.

## 1. Compilação WebGL2 Transform Feedback (`B1`) e Escala do Campo Curl (`B2`)

- **Decision**: Adicionar `precision highp sampler3D;` logo após `precision highp float;` em `SPARK_TF_VERTEX_SHADER` (`src/engine/shaders.ts`), e passar `uCurlGridSize` (ou dividir `curlUv` por `32.0` e `tShift` por `32.0`) para que o lookup normalizado `[0..1]` em `texture(uCurlTex, curlUv)` corresponda exatamente à escala de voxel `0..32` de `CurlField3D.sample()`.
- **Rationale**: Em GLSL ES 3.00 (`#version 300 es`), `sampler3D` não tem precisão padrão — qualquer driver WebGL2 estrito (Chrome/ANGLE/SwiftShader/Firefox/Safari) rejeita o shader silenciosamente, caindo no fallback CPU. Além disso, sem dividir por `gridSize = 32.0`, a textura 3D repetiria a cada `1/0.085 = 11.76` unidades em vez de `32/0.085 = 376.47`, causando turbulência **32× mais rápida e ruidosa** na GPU.
- **Alternatives considered**: Alterar `CURL_SPATIAL_FREQ` para `0.085 / 32` globalmente — rejeitado porque quebraria o contrato e o teste unitário existente em `tests/unit/curl-field.test.ts` (que espera `periodWorld = gridSize / CURL_SPATIAL_FREQ`).

## 2. Estratégia de Rastros para *Willow*, *Palm* e *Kamuro* (`B5`, `B15`, `B20`, `B21`, `B22`)

- **Decision**: Conforme Clarificação Q1 (**Opção A**), remover a alocação/uso de `RibbonRenderer` em `burstWillow`, `burstPalm` e `burstKamuro`, restaurando os rastros **100% granulados de faíscas incandescentes densas** com valores calibrados a partir do MVP (`651b0f5`):
  - `Willow`: `shedRate = 30`, `shedLife = 0.92`, `curveId = 1` (carvão/blackbody), **sem cintilação** (para diferenciar claramente de *Kamuro*, Q2).
  - `Kamuro`: `shedRate = 40`, `shedLife = 1.08`, `curveId = 3` (champanhe-prata, alinhado à cabeça ou transição harmônica champanhe/ouro), **com cintilação cristalina intensa** (`flickerMode = 0.5`).
  - `Palm`: `shedRate = 58` (líder) / `30` (demais estrelas do feixe), `curveId = 1`, mais destaque ao núcleo "coco" verde (`B11`).
  - Manter `RibbonRenderer.ts` sem alocações ativas (ou deixá-lo inativo sem quebrar a API pública `ribbons` caso seja reavaliado no futuro), garantindo `activeCount === 0` e custo de draw `0` (`drawRange(0, 0)`).
- **Rationale**: Elimina integralmente o aspecto de "bastões/lasers lisos", o despawn súbito em 1 frame (`B20`), a dependência de FPS de `sampleAccum` (`B21`) e o estouro de `MAX_RIBBONS = 1200` em rajadas (`B22`), além de aproveitar o `GpuSparkSystem` (200k partículas) assim que `B1`/`B2` estiverem corrigidos.
- **Alternatives considered**: Implementar *draining/fade-out* e textura procedural no `RibbonRenderer` — rejeitado pelo usuário na Q1 por manter maior complexidade e risco de parecer sintético em vez de faíscas orgânicas reais.

## 3. Cor Complementar (`B3`) e *Saturn* (`B3`, `B17`)

- **Decision**:
  1. Em `src/engine/presets.ts`, ampliar a condição dourada/âmbar de `getComplementary(rgb)` de `rgb.b < 0.45` para `rgb.b < 0.62`, cobrindo `GOLD_CHAMPAGNE = { r: 1.0, g: 0.85, b: 0.56 }` e retornando azul safira `{ r: 0.2, g: 0.58, b: 1.0 }`.
  2. Em `src/engine/bursts/patterns.ts`, `burstSaturn` deve usar `p.secondary` diretamente (sem descartar `p.secondary` em favor de `getComplementary(p.primary)` quando `p.palette === 'authentic'`).
  3. Garantir inclinação mínima legível em `burstSaturn`: `rx` sorteado fora de `[-0.26, 0.26]` (ex.: sinal aleatório × `rand(0.28, 0.54)` rad), evitando que o anel apareça como linha reta horizontal.
  4. Adicionar `shedRate` leve (`8–12`) em `burstSaturn` (enviando as estrelas do anel/núcleo para `ctx.sparks` com trilha leve em vez de `gpuSparks` direto) para manter consistência de poeira de rastro e recorte de água.
- **Rationale**: Mantém a cor complementar consistente em `presets.ts` e no espelho GLSL `pyrotechnicComplement()` em `shaders.ts` (`c.b < 0.62`), garante anel dourado + núcleo azul em 100% dos disparos autênticos de *Saturn* e evita o anel "de quina".
- **Alternatives considered**: Apenas trocar `p.secondary` em `burstSaturn` — rejeitado porque deixaria `getComplementary(GOLD_CHAMPAGNE)` quebrado em outros pontos.

## 4. *Multi-Break* (`B6` + Clarificação Q3)

- **Decision**:
  1. Adicionar `palette: ColorPaletteId` e opcionalmente `primary`/`secondary` propagados via `SparkPool` (ou mapa mínimo por índice/evento? Melhor: manter zero-GC em `SparkPool` armazenando `originColor` — já temos `cr[i], cg[i], cb[i]` no `carrier`! — e um `Uint8Array` ou encoding de `palette` no `popsRemaining`/novo campo simples `originPalette` em `SparkPool`? Ou mais simples ainda: no `carrier`, `cr/cg/cb` guarda a cor primária da bomba e um `preserveColor` flag — ex.: quando `p.palette !== 'authentic' && p.palette !== 'multicolor'`, reutiliza exatamente `cr/cg/cb` do `carrier` nas quebras 2 e 3!).
  2. Para `palette === 'authentic'` ou `'multicolor'`, cada nova quebra continua podendo escolher cor vibrante aleatória; para qualquer paleta fixa (`gold`, `strontium`, `barium`, `copper`, `sodium`, `violet`, `silver`), **todas as estrelas de todas as quebras usam a cor escolhida** (Q3 Opção A).
  3. Remover o flash duplicado na quebra final (`remaining === 1`): em `triggerNextMultiBreak`, quando `nextRem === 1`, disparar **apenas um** clarão central breve branco-prateado (`r: 1, g: 0.96, b: 0.9`, tamanho moderado) e não disparar um segundo dentro de `burstMultiBreak`.
  4. Aumentar a separação vertical entre estágios: `carrier` com `vy = 23.0`, `gravScale = 0.25`, `linDrag = 0.08`, `triggerTime = 0.68s`, `maxLife = 0.75s` → deslocamento vertical ≈ `~14–16` unidades antes da próxima detonação (vs. `~4.7` hoje), garantindo separação clara sem sair da tela.
- **Rationale**: Respeita 100% a escolha de paleta do usuário (Q3 Opção A), elimina o clarão branco duplo e garante quebras distintas em escada vertical.
- **Alternatives considered**: Deixar a quebra final 100% branca — rejeitado na Clarificação Q3.

## 5. *Mine* + *Reflexo / Horizonte* (`B4`, `B18`) e Recorte de Água Uniforme (`B8`)

- **Decision**:
  1. Em `src/engine/SceneRenderer.ts`, expor `isWaterEnabled(): boolean` e manter `WATER_Y = -2.0`.
  2. Em `src/engine/systems/RocketSystem.ts`, quando `type === 'mine'` e `waterEnabled === true`, elevar a origem da mina para `Math.max(bottomY, WATER_Y + 0.55)` para que toda a base e o corpo do jato nasçam acima do plano d'água, eliminando o corte horizontal (`sheet_mine_water.png`).
  3. Em `src/engine/bursts/ground.ts`, aumentar velocidade de ejeção de `28..42` para `40..58`, reduzir `gravScale` de `0.95` para `0.78` e `linDrag` de `0.38` para `0.28`, atingindo confortavelmente **30–50% da altura da janela**.
  4. Adicionar `onMineLaunch(pan, dist3D)` (ou estender `FireworkAudio` mantendo compatibilidade com `FireworkAudioEvents`) para tocar um **lift curto + jato/chiado cônico contínuo** (`0.9–1.2s`) em vez de apenas `onSalute`.
  5. Adicionar uniforms `uWaterEnabled`, `uWaterY` e `uSoftScale` em `GPU_SPARK_RENDER_VS`/`GPU_SPARK_RENDER_FS` (e atualizar em `GpuSparkSystem.renderToTarget` via `setWaterEnabled`) e em `RIBBON_VERTEX_SHADER`/`RIBBON_FRAGMENT_SHADER` (para consistência arquitetural).
- **Rationale**: Corrige simultaneamente o desaparecimento da *Mine* com água ligada, a altura modesta sem água, o áudio incoerente e a paridade entre CPU e GPU-TF quando *Reflexo / Horizonte* está ativo.
- **Alternatives considered**: Desligar `uWaterEnabled` apenas para partículas da *Mine* — rejeitado porque quebraria a coerência do horizonte de água e exigiria flag por partícula.

## 6. Diferenciação de *Time Rain* vs. *Crackling* (`Q2`) e *Willow* vs. *Kamuro* (`Q2`)

- **Decision**:
  - **Time Rain (`Y`)**: transformar em **cortina dourada descendente retardada** — maior gravidade (`gravScale = 1.05`), velocidade inicial um pouco mais contida horizontalmente (`speed 20–26` com viés superior `dir.y = dir.y * 0.8 + 0.25`), paleta quente dourada (`curveId = 1`), primeiro pop mais atrasado (`triggerTime = rand(1.15, 1.55)`), `3–4` pops cadenciados em queda (`interval = 0.28s`), destacando claramente a "chuva retardada" do *Crackling* esférico rápido (`0.75–1.3s`, 1 pop).
  - **Willow (`3`)**: tom carvão âmbar escuro (`GOLD_CHARCOAL`), `heat = 0.65`, **zero cintilação** na cabeça e na trilha, queda lenta em arcos longos (`3.5–4.6s`), `shedRate = 30`.
  - **Kamuro (`0`)**: tom champanhe-prata brilhante (`GOLD_CHAMPAGNE` + toque de `SILVER_BRIGHT`), expansão inicial rápida (`33–40`) seguida de frenagem aerodinâmica forte (`quadDrag = 0.125`), **alta densidade** (`280` estrelas, `shedRate = 40`) e **cintilação cristalina intensa** (`flickerMode = 0.5`) tanto na cabeça quanto na trilha.
- **Rationale**: Entrega identidades visuais distintas e fidedignas à pirotecnia real conforme aprovado em Q2 Opção A.

## 7. Polimentos Cirúrgicos (`B7`, `B9`, `B10`, `B11`, `B12`, `B13`, `B14`, `B16`, `B19`)

- **B7 (Cintilação independente em *stateless*)**: Em `STATELESS_SPARK_VS`, incorporar variação por partícula usando `aInitVel` e `aSpawnPos` (já disponíveis sem nenhum byte extra!) como seed de fase: `float seed = fract(sin(dot(aInitVel.xz + aSpawnPos.xy, vec2(12.9898, 78.233))) * 43758.5453);` → `abs(sin(uTime * 58.0 + seed * 6.28318))`. Zero aumento de memória por partícula!
- **B9 (*Falling Leaves*)**: Aumentar `speed` para `26–33`, reduzir arrasto excessivo (`quadDrag: 0.24 → 0.145`, `linDrag: 1.45 → 0.92`), aumentar `gravScale: 0.28 → 0.42`, elevar brilho (`1.15–1.45 → 1.45–1.80`), ampliar amplitude de oscilação lateral (`flutterAmp: 3.5–7.0`, `flutterFreq: 5.5–9.5`), e no modo `authentic` usar paleta multicolorida quente (vermelho/âmbar/ouro/verde-lima/rosa) para leitura clara das folhas flutuando.
- **B10 (Fumaça central mais sutil)**: Em `FireworkEngine.ts`, reduzir `smokePuffs` de `12/16` para `8/10` e `baseAlpha` de `0.15–0.25` para `0.08–0.13` (reduzindo a "bola cinza leitosa" que lava *Pistil*, *Heart*, *Ring* e *Brocade*).
- **B11 (Núcleo "coco" da *Palm*)**: Aumentar vida (`0.75–1.2 → 1.4–1.9s`), brilho (`1.1 → 1.55`), tamanho (`0.16–0.24 → 0.22–0.32`) e velocidade (`5–11 → 7.5–13.5`) para sobreviver ao clarão inicial e se destacar no centro verde/complementar antes de apagar.
- **B12 (`#debug-overlay`)**: Mover de `top: 12px; left: 12px;` para `bottom: 12px; right: 12px;` em `src/main.ts` — zero colisão com `#sidebar-toggle` tanto aberta quanto recolhida.
- **B13 (`statelessHighWater`)**: Rastrear o maior tempo de expiração (`statelessMaxEndTime`) em `SceneRenderer.ts`; quando `elapsedTime > statelessMaxEndTime`, resetar `statelessHighWater = 0`, `statelessCursor = 0`, `statelessGeo.instanceCount = 0`. Telemetria volta a `stl:0` imediatamente após o fim dos estalos!
- **B14 (*Heart* uniforme por arco)**: Gerar uma tabela densa de pontos da curva paramétrica do coração (`~256` amostras), acumular comprimento de arco (`arcLen`) e amostrar `count` pontos equidistantes ao longo do perímetro (em módulo reutilizável / inicialização estática — zero alocação no loop).
- **B16 (*Peony* pura)**: Quando `shiftTips === false`, usar `curveId = 0` (cor química pura, sem deriva dourada) em vez de `curveId = 5`.
- **B19 (Testes automatizados)**: Adicionar testes em `tests/unit/` validando:
  - Presença de `precision highp sampler3D` (ou `highp sampler3D`) em todo shader `#version 300 es` com `sampler3D`,
  - Divisão por `CURL_GRID_SIZE` / equivalência de período espacial em `SPARK_TF_VERTEX_SHADER`,
  - `uWaterEnabled` / `uWaterY` presentes em `GPU_SPARK_RENDER_FS` e `RIBBON_FRAGMENT_SHADER`,
  - `getComplementary(GOLD_CHAMPAGNE)` retornando azul (e `resolveShellColors('saturn', 'authentic')`),
  - Ausência de `allocate` de ribbon em `Willow`, `Palm` e `Kamuro`,
  - Reamostragem uniforme do `Heart` (razão entre maior e menor espaçamento entre pontos adjacentes < `1.5×`).
