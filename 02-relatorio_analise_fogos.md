# Relatório de Análise Profunda — PyroLab (v2 / Pós-Evolução)

**Data:** 2026-12-20  
**Commit analisado:** `114b72b` (`main`)  
**Comparativo de referência (MVP):** `651b0f5`  
**Metodologia:**
1. Execução real do bundle de produção (`dist/?debug=1`) em **Brave Headless** (`WebGL2` / `ANGLE` + `SwiftShader`).
2. Capturas **pontuais de alta resolução** (`960×540` e `1280×720`) para os 17 fogos + casos especiais (`multibreak` em Vermelho e `mine` com *Reflexo / Horizonte* ligado).
3. Capturas **frame a frame em contact sheets 4×4** (16 frames cobrindo todo o ciclo: lançamento → subida → detonação → expansão → efeitos secundários → fadeout) para **todos os 17 fogos + `mine_water`** (18 folhas / 288 frames analisados).
4. Auditoria estática linha a linha de todos os shaders, pools, sistemas, geradores de burst e `presets.ts` em comparação direta com o MVP (`651b0f5`).
5. Cálculo quantitativo de **similaridade paramétrica e visual** entre todos os 136 pares possíveis de fogos.

> [!IMPORTANT]
> **Nota sobre o ambiente de execução:** No Brave Headless com `SwiftShader`, o app rodou a ~`20 fps` (`~50 ms/frame`), o que ativou o `AdaptiveLOD` no piso (`LOD 0.45`). Isso reduz a contagem de partículas em relação a uma GPU dedicada a 60+ fps, **mas não causa** os bugs de shader, cor, recorte de água ou geometria documentados abaixo — todos esses bugs são reproduzíveis independentemente da GPU ou do FPS.

---

## 1. Resumo Executivo

Os 17 fogos **estão muito bonitos na base** — a subida balística é exata, o clarão ilumina a fumaça de forma cinematográfica, a paleta química via AgX é vibrante, e efeitos como *Crossette*, *Heart*, *Ring*, *Brocade Crown*, *Strobe*, *Crackling* e *Time Rain* têm excelente leitura visual.

No entanto, a análise combinada (visual frame a frame + código) revelou **bugs críticos reais** e **regressões visuais não intencionais** introduzidos na evolução:

- **1 bug crítico de compilação GPU (blocker):** o `GpuSparkSystem` (WebGL2 Transform Feedback de 200k partículas) **falha ao compilar** em todo navegador WebGL2 estrito e **cai silenciosamente para o modo CPU** (`mode: cpu`).
- **4 bugs visuais/funcionais de alta severidade:** *Saturn* sem núcleo azul no modo autêntico; *Mine* cortada/invisível na base com *Reflexo / Horizonte* ativo; *Multi-Break* ignorando a cor selecionada pelo usuário nas quebras 2–3 e sobrepondo explosões verticalmente; e *Palm*/*Willow*/*Kamuro* com aspecto artificial de "bastões/lasers lisos" por causa do `RibbonRenderer` aliado à redução drástica de `shedRate`.
- **1 bug latente grave no shader GPU:** quando o `sampler3D` for corrigido, o `SPARK_TF_VERTEX_SHADER` vai aplicar turbulência Curl **32× mais frequente no espaço e no tempo** do que a CPU.
- **2 pares no limiar de ~90% de similaridade:** `chrysanthemum ↔ pistil` (`92,9%` paramétrica, mas visualmente bem distintos pelo núcleo contrastante), `peony ↔ chrysanthemum` (`89,9%` paramétrica, muito parecidos nos primeiros `0,4s`) e, **visualmente na versão atual**, `willow ↔ kamuro` (~85–90% parecidos na fase de queda `f48–f90` por causa do `RibbonRenderer` liso).

---

## 2. Bugs Críticos e Alterações Não Intencionais Encontrados

### P0 — Blocker

| # | Bug | Local | Evidência / Impacto |
| :-: | :--- | :--- | :--- |
| **B1** | **`GpuSparkSystem` não compila em WebGL2 (cai sempre para CPU)** | [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L356) (`SPARK_TF_VERTEX_SHADER`) | Erro real do console em **100% das execuções**: `ERROR: 0:29: 'sampler3D' : No precision specified`. Em GLSL ES 3.00 (`#version 300 es`), `sampler3D` não tem precisão padrão. Falta `precision highp sampler3D;` (ou `uniform highp sampler3D uCurlTex;`). Resultado: **toda a arquitetura GPU Transform Feedback (M3) está inativa** e o app sempre mostra `cpu \| gpu:0`. |

### P1 — Alta Severidade (Visual / Funcional)

| # | Bug | Local | Evidência / Impacto |
| :-: | :--- | :--- | :--- |
| **B2** | **Frequência do campo Curl 32× maior na GPU do que na CPU (bug latente ao corrigir B1)** | [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L384) vs [CurlField3D.ts](file:///home/otame/dev/fireworks-project/src/engine/CurlField3D.ts#L97-L99) | Na CPU (e no teste [curl-field.test.ts](file:///home/otame/dev/fireworks-project/tests/unit/curl-field.test.ts#L50)), `wx * 0.085` é coordenada de **voxel** (`0..32`), gerando período de `32 / 0.085 = 376.47` unidades. No `SPARK_TF_VERTEX_SHADER`, `pos * uCurlSpatialFreq` é usado direto como **UV normalizado** (`0..1`), gerando período de `1 / 0.085 = 11.76` unidades — **32× mais rápido/ruidoso** no espaço e no tempo. Deve dividir por `gridSize` (`32.0`). |
| **B3** | **`Saturn` perde o núcleo azul no modo `authentic` (fica tudo dourado)** | [patterns.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/patterns.ts#L146-L147) + [presets.ts](file:///home/otame/dev/fireworks-project/src/engine/presets.ts#L265-L296) | `resolveShellColors('saturn', 'authentic')` define corretamente `primary = GOLD_CHAMPAGNE` e `secondary = azul (0.18, 0.56, 1.0)`. Mas `burstSaturn` **descarta `p.secondary`** quando `palette === 'authentic'` e chama `getComplementary(GOLD_CHAMPAGNE)`. Como `GOLD_CHAMPAGNE.b = 0.56` **falha** no teste `rgb.b < 0.45`, a função cai no fallback padrão `(1.0, 0.78, 0.36)` (dourado). Confirmado visualmente em `sheet_saturn.png` (`f27–f45`): anel e núcleo **100% dourados**. |
| **B4** | **`Mine` tem a base cortada/apagada quando *Reflexo / Horizonte* está ligado (e é pequena demais mesmo desligado)** | [RocketSystem.ts](file:///home/otame/dev/fireworks-project/src/engine/systems/RocketSystem.ts#L100-L102), [SceneRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/SceneRenderer.ts#L32), [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L148) | `Mine` nasce em `bottomY` (24px abaixo da borda inferior da tela), que fica **abaixo de `WATER_Y = -2.0`**. Com *Reflexo / Horizonte* ativo, `smoothstep(0.0, 0.35, vWorldY - uWaterY)` **apaga completamente o jato inicial** (`sheet_mine_water.png`, `f0–f2`) e mantém a parte inferior cortada em linha horizontal reta (`f4–f30`), fazendo as faíscas parecerem flutuar no ar. Mesmo sem água (`sheet_mine.png`), o cone só ocupa ~12–15% da altura da tela. |
| **B5** | **Regressão visual de *RibbonRenderer* em `Willow`, `Palm` e `Kamuro` ("bastões/lasers lisos")** | [classic.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/classic.ts#L97), [classic.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/classic.ts#L175), [structural.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/structural.ts#L48), [RibbonRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/RibbonRenderer.ts#L5-L6) | Para justificar as fitas contínuas (`14 nós × 0.025s = 0.35s`), o `shedRate` foi cortado em **~66–70%** em relação ao MVP (`Willow: 30→10`, `Kamuro: 40→14`, `Palm: 58/30→18/10`). Como as fitas não têm textura granulada nem cintilação, **Palm vira feixes de 6 "varetas/lasers" paralelos rígidos** (`sheet_palm.png`, `f40–f60`), e **Willow/Kamuro viram agulhas douradas lisas** (`sheet_willow.png`, `f48–f90`). Compare com `sheet_brocade.png` (que **não** usa ribbons): Brocade ficou muito mais orgânico e realista! |
| **B6** | **`Multi-Break` ignora a paleta do usuário nas quebras 2–3, sobrepõe explosões e gera clarão duplo** | [secondary.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/secondary.ts#L213-L265) | Testado com paleta **Vermelho (Estrôncio)** em `sheet_multibreak.png`: a quebra #1 (`f24–f32`) sai vermelha, mas a quebra #2 (`f36–f60`) sai **branca/dourada**, porque `triggerNextMultiBreak` fixa `palette: 'authentic'` e força `sec = (0.96, 0.96, 1.0)` na quebra final. Além disso, o `carrier` sobe apenas ~`4.7` unidades antes de detonar (contra raio ~`15–20`), fazendo a quebra #2 estourar **dentro da metade superior da #1** (`f36–f40`). Por fim, na quebra final (`remaining === 1`), o flash branco é disparado em dobro (em `triggerNextMultiBreak` e dentro de `burstMultiBreak`). |

### P2 — Média Severidade (Realismo / Consistência / UX)

| # | Bug / Quirk | Local | Evidência / Impacto |
| :-: | :--- | :--- | :--- |
| **B7** | **Micro-faíscas *stateless* piscam 100% em sincronia no mesmo estalo** | [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L684) (`STATELESS_SPARK_VS`) | `abs(sin(uTime * 58.0 + aTiming.x * 13.7))` usa apenas `spawnTime` como fase. Todas as 6–9 micro-faíscas de um mesmo estalo de `Crackling` ou `Time Rain` têm o mesmo `spawnTime`, logo **piscam juntas em uníssono** em vez de cintilar aleatoriamente (ao contrário do MVP, que dava `flickerPhase` individual). |
| **B8** | **Falta de recorte `uWaterEnabled` na GPU-TF e nas ribbons** | [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L480-L515), [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L565-L586) | Apenas CPU sparks, fumaça e stateless aplicam `smoothstep(0.0, uSoftScale, vWorldY - uWaterY)`. Quando B1 for corrigido, faíscas GPU-TF e fitas `RibbonRenderer` vão ignorar o horizonte da água. |
| **B9** | **`Falling Leaves` expande pouco, cai quase parado e é opaco/apagado** | [leaves.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/leaves.ts#L4-L45) | Combinação de `speed = 18–24`, `quadDrag = 0.24`, `linDrag = 1.45` e `gravScale = 0.28` + sustentação de `flutter` deixa o efeito preso numa **bola minúscula (~1/3 do raio dos outros fogos)** durante `f30–f90`, com brilho baixo e pouca leitura da oscilação lateral. Também usa cor única aleatória no modo `authentic` (em vez de multicolorido/quente). |
| **B10** | **Fumaça central muito densa/esbranquiçada nos primeiros 1–2s** | [FireworkEngine.ts](file:///home/otame/dev/fireworks-project/src/engine/FireworkEngine.ts#L162-L176) | `12–16` puffs de fumaça sobrepostos no centro (`alpha 0.15–0.25`) criam uma **bola cinza leitosa** que reduz o contraste do núcleo da `Pistil` (`sheet_pistil.png`, `f28–f32`), preenche demais o interior do `Heart` (`sheet_heart.png`) e encobre o `Brocade` (`sheet_brocade.png`, `f36–f54`). |
| **B11** | **Núcleo "coco" verde da `Palm` encoberto pelo clarão e pelas fitas** | [structural.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/structural.ts#L81-L111) | Com `maxLife = 0.75–1.2s` e velocidade baixa (`5–11`), o núcleo verde morre ou fica ofuscado durante `f24–f32` pelo flash branco (`1.22×`) e pelas fitas douradas grossas saindo do mesmo centro (`sheet_palm.png`). |
| **B12** | **Overlay `?debug=1` sobreposto pelo botão de recolher a sidebar** | [main.ts](file:///home/otame/dev/fireworks-project/src/main.ts#L44-L48) | `#debug-overlay` fica em `top:12px; left:12px`, exatamente atrás do `#sidebar-toggle` colapsado (`left:14px; top:22px`), tampando `cpu \|` e `cpu:` em todas as capturas. |
| **B13** | **`statelessHighWater` nunca decresce** | [SceneRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/SceneRenderer.ts#L446-L472) | Após `Crackling` ou `Time Rain`, o contador `stl:918` permanece travado no máximo mesmo com a tela 100% preta (`crackling_3.png`), gerando draw de instâncias mortas no VS (custo leve de vertex shader e telemetria enganosa). |
| **B14** | **Agrupamento de pontos na ponta do `Heart`** | [patterns.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/patterns.ts#L68-L74) | Parametrização uniforme em `t ∈ [0, 2π)` concentra partículas no bico inferior e na fenda superior onde `|dP/dt|` é menor, deixando as curvas laterais mais esparsas (`sheet_heart.png`, `f33–f45`). |
| **B15** | **`Kamuro` mistura curvas térmicas diferentes entre cabeça e fita** | [classic.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/classic.ts#L194-L203) | Cabeça da estrela usa `curveId = 1` (charcoal/blackbody), mas a fita `RibbonRenderer` usa `curveId = 3` (brocade champagne), enquanto a trilha de faíscas também usa `3`. Cria transição levemente destoante sob cores não-douradas. |
| **B16** | **`Peony` perdeu o escurecimento natural do MVP quando `shiftTips = false`** | [classic.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/classic.ts#L39) | No MVP, `Peony` esmaecia `starCol → mix(starCol, marrom, 0.35)`. Agora usa `curveId = 5` (Warm gold tail, igual ao `Chrysanthemum`), deslocando levemente cores frias (azul/verde/violeta) para dourado no final da vida. |
| **B17** | **`Saturn` pode sair quase "de lado" (linha reta) e não tem trilha nem `dust`** | [patterns.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/patterns.ts#L110-L171) | `frontBiasedOrientation(ctx, 0.48, 0.45)` permite `tiltX ≈ 0` (anel visto de quina). E como `Saturn` manda tudo direto para `gpuSparks.queueSpawn`, ele nunca cria trilha secundária (`shedRate = 0`) — único efeito geométrico completamente "seco" sem poeira de rastro. |
| **B18** | **`Mine` dispara áudio `onSalute` sem rugido contínuo de morteiro/fonte** | [ground.ts](file:///home/otame/dev/fireworks-project/src/engine/bursts/ground.ts#L32) | Soa como uma bomba aérea de saúde/salute, em vez de um estalo seco no solo seguido do chiado característico de ejeção cônica. |
| **B19** | **Cobertura de testes não valida compilação GLSL** | `tests/unit/*.test.ts` | Os testes unitários verificam apenas lógica pura (LUT, Curl, LOD, acústica, SparkPool) — por isso B1 e B2 passaram despercebidos. |
| **B20** | **Despawn instantâneo em 1 frame das fitas lisas (`RibbonRenderer`)** | [RibbonRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/RibbonRenderer.ts#L173-L180), [SparkPool.ts](file:///home/otame/dev/fireworks-project/src/engine/pools/SparkPool.ts#L250-L307), [shaders.ts](file:///home/otame/dev/fireworks-project/src/engine/shaders.ts#L565-L587) | **Confirmado (causa exata do "desespawnar do nada").** O `RibbonRenderer` **não tem atributo de `alpha`/`lifeRatio` da estrela-mãe**: a fita continua em `intensity * 0.82` enquanto a cabeça apaga (`fadeOut` em `lifeRatio 0.65→1.0`). No exato frame em que `age >= maxLife`, `SparkPool.remove(i)` chama `ribbons.release(id)`, zerando `active[id] = 0` e `width[id] = 0` — **a fita inteira (14 nós) some instantaneamente em 1 único frame**, especialmente visível em *Willow*, *Kamuro* e *Palm*. |
| **B21** | **`sampleAccum` da fita não acompanha `dt > 0.025s` (quebra independência de FPS)** | [RibbonRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/RibbonRenderer.ts#L161-L170) | `pushSample` usa `if (sampleAccum >= 0.025)` (avança só 1 nó por frame) em vez de `while` ou normalização temporal. Em FPS < 40 (`dt > 0.025s`), o acumulador cresce sem limite, alongando a fita além de `0.35s` (a 20 fps chega a `~0.70s`), o que agrava ainda mais o corte brusco quando a estrela morre. |
| **B22** | **Sem fade de exaustão ao atingir `MAX_RIBBONS = 1200` em rajadas** | [RibbonRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/RibbonRenderer.ts#L4), [RibbonRenderer.ts](file:///home/otame/dev/fireworks-project/src/engine/RibbonRenderer.ts#L135) | Em rajadas de *Kamuro* (265 fitas por bomba), 5 bombas simultâneas estouram o pool de 1200; novas estrelas recebem `id = -1` e ficam sem fita (inconsistência visual dentro da mesma explosão). |

---

## 3. Análise Individual dos 17 Fogos (Realismo + Frame a Frame)

| Atalho | Fogo | Realismo (1–10) | Avaliação Frame a Frame (Lançamento → Fadeout) | Principais Pontos / Bugs |
| :---: | :--- | :---: | :--- | :--- |
| `1` | **Peony** | **8,5** | Subida limpa (`f0–f21`), detonação exata (`f24`), esfera limpa de gotas (`f27–f33`), apagamento homogêneo (`f36–f45`). | Muito bom. Apenas **B16** (`curveId=5` puxa cores frias para dourado no final). |
| `2` | **Chrysanthemum** | **8,5** | Subida limpa (`f0–f20`), início quase idêntico à Peônia (`f24–f36`), pétalas/rastros longos se destacam bem em `f40–f60`. | Bom, porém em `LOD 0.45` o rastro fica mais ralo que o ideal. Em gpu-tf será muito mais denso quando **B1/B2** forem corrigidos. |
| `3` | **Willow** | **5,5** | Detonação (`f24`) abre em raios **muito lisos** (`f30–f48`) e vira chuva de **agulhas retas verticais** (`f54–f90`) que **somem em 1 frame** ao morrer. | **B5 + B20 + B21 críticos:** `RibbonRenderer` + `shedRate: 10` (era 30) matou a textura de pó de carvão e faz as fitas despawnarem do nada sem fadeout. |
| `4` | **Brocade Crown** | **9,0** | Excelente! Clarão (`f24`), cúpula cintilante (`f30–f48`), renda dourada/champanhe orgânica (`f54–f78`), fade longo (`f84–f90`). | **O mais realista dos dourados.** Único detalhe: fumaça central um pouco leitosa (**B10**). |
| `5` | **Palm** | **4,5** | Subida excelente com fumaça iluminada (`f24`), mas em `f36–f60` os 10 ramos se abrem em **6 varetas paralelas rígidas por ramo** que **cortam abruptamente em 1 frame** ao expirar. | **B5 + B20 + B21 + B11:** pior vítima do `RibbonRenderer`. Núcleo verde ("coco") invisível sob flash/fitas. |
| `6` | **Crossette** | **8,5** | Subida fina prateada (`f0–f21`), 16 cometas (`f27–f30`), **divisão em `+` impecável em `f33`**, cruzes abertas até `f45`. | Um dos efeitos mais fiéis. Leve perda de nitidez do `+` no fim pela rotação 3D e pouca cauda. |
| `7` | **Pistil** | **8,5** | Dupla esfera muito legível (`f28–f44`): núcleo interno verde-água dentro da casca violeta-rosa. | Fumaça central reduz contraste do núcleo em `f28–f32` (**B10**). |
| `8` | **Strobe** | **9,0** | Subida limpa, nuvem de diamantes brancos/prateados flutuando e piscando intensamente de `f30` até `f84`. | Excelente realismo e identidade única. Sem bugs visuais. |
| `9` | **Crackling** | **8,5** | Casca dourada (`f24–f33`) seguida por estalos assíncronos branco-ouro muito convincentes (`f36–f45`). | **B7** (cintilação sincronizada por pop) e **B13** (`stl` travado no overlay). |
| `0` | **Kamuro** | **6,0** | Clarão grandioso (`f24`), cúpula densa (`f30–f42`), queda pesada em linhas lisas (`f48–f90`) que **desaparecem inteiras em 1 frame**. | **B5 + B20 + B21 + B15:** perdeu a textura de "fios de cabelo de ouro líquido" do MVP. Ficou próximo demais do `Willow` na fase de queda. |
| `Q` | **Falling Leaves** | **5,0** | Clarão (`f24`) e **bola muito pequena e escura** (`f30–f90`) quase parada no ar. | **B9:** pouco alcance radial, brilho tímido e queda lenta demais impedem ler as "folhas" balançando no céu. |
| `W` | **Ring** | **9,0** | Aro verde-água extremamente limpo, simétrico e legível de `f24` até `f45`. | Excelente execução. Único detalhe: fumaça preenche o miolo do anel (**B10**). |
| `E` | **Heart** | **8,5** | Silhueta de coração impecável em `f24–f36`, leve perda de densidade nas bochechas em `f39–f45`. | **B14:** ponta inferior mais concentrada por `t` uniforme + fumaça no interior (**B10**). |
| `R` | **Saturn** | **5,5** | Forma de anel inclinado + planeta central muito boa em `f27–f45`, **mas totalmente monocromática dourada**. | **B3 crítico** (núcleo azul quebrado em `authentic`) + **B17** (risco de anel de quina, zero trilha). |
| `T` | **Multi-Break** | **5,5** | Break #1 vermelho (`f24–f32`), Break #2 branco/dourado (`f36–f60`) **colado dentro do #1**. | **B6 crítico:** ignora cor do usuário nas quebras seguintes, separação vertical curta demais (~4.7u) e flash duplo. |
| `Y` | **Time Rain** | **8,0** | Casca dourada (`f25–f30`) e múltiplos estalos sucessivos em cascata (`f35–f60`), ótimo som de apito no código. | Visualmente convincente, mas **muito próximo de `Crackling`** nos primeiros frames (**seção 4**). **B7** também afeta aqui. |
| `U` | **Mine** | **5,0** (sem água) / **2,0** (com água) | Cone baixo e discreto na borda inferior (`f2–f22`). Com água ligada, base **desaparece em `f0–f2`** e corte horizontal em `f4–f30`. | **B4 crítico** (incompatível com `WATER_Y = -2.0`) + altura curta demais + **B18** (som). |

---

## 4. Análise de Redundância / Similaridade (≥ 90% igual a outro?)

### 4.1. Top 10 Pares Mais Similares (Cálculo Paramétrico — 16 variáveis contínuas + 4 categóricas)

| Par | Similaridade Total (Visual + Cinemática) | Similaridade Só Cinemática | Veredito Prático (Olho Humano) |
| :--- | :---: | :---: | :--- |
| **`chrysanthemum` ↔ `pistil`** | **92,9%** | 89,1% | **Passa de 90% nos números, mas NÃO no visual** — o núcleo interno contrastante da `Pistil` diferencia bem o efeito (exceto quando a fumaça encobre `f28–f32`). |
| **`peony` ↔ `chrysanthemum`** | **89,9%** | 84,5% | **Quase 90%.** Nos primeiros `0,4s` pós-explosão (`f24–f36`) são muito parecidos; a diferença aparece só na segunda metade com as caudas longas do `Chrysanthemum`. **B16** (`curveId=5` na Peônia) reduziu ainda mais a distância entre os dois. |
| **`peony` ↔ `pistil`** | **88,9%** | 82,9% | Visualmente distintos graças ao núcleo interno. |
| **`ring` ↔ `saturn`** | **84,6%** | 89,8% | Distintos em formato (aro vazio vs anel + planeta), **mas B3** (Saturno todo dourado) e **B17** (risco de anel de quina) prejudicam Saturno. |
| **`ring` ↔ `heart`** | 80,9% | **97,6%** | **Cinemática 97,6% idêntica**, mas silhuetas 100% distintas (anel vs coração). Totalmente aceitável. |
| **`strobe` ↔ `falling-leaves`** | 77,8% | 65,8% | Conceitos diferentes (piscar parado vs folhas oscilando), mas **B9** deixa `Falling Leaves` tímido/pequeno demais para se destacar com força. |
| **`peony` ↔ `ring`** | 77,6% | 92,4% | Formatos completamente diferentes (esfera vs aro). |
| **`brocade` ↔ `kamuro`** | 75,7% | 79,4% | Hoje parecem bem diferentes **porque Brocade não usa ribbons** (mais bonito/natural!) e Kamuro usa ribbons lisas. |
| **`crackling` ↔ `timerain`** | 74,3% | **92,1%** | **Maior sobreposição conceitual dos 7 novos efeitos!** Cinemática **92,1% igual**: ambos soltam esfera de estrelas com cauda média que estalam em micro-faíscas branco-ouro. A diferença real (apito + 3–4 pops vs 1 pop) é ótima no áudio/duração, mas **no pico visual** parecem irmãos gêmeos. |
| **`willow` ↔ `kamuro`** *(observação visual)* | ~72% paramétrico | ~75% paramétrico | **Atenção visual:** na fase de queda (`f48–f90` de `sheet_willow.png` vs `sheet_kamuro.png`), os dois ficam **~85–90% parecidos** (cortina de varetas/agulhas douradas lisas caindo), pois as ribbons mascaram o glitter e a diferença de densidade. |

### 4.2. Resposta Direta à Pergunta: *"Há algum fogo ≥ 90% igual a outro?"*
- **Estrictamente 90%+ no código/cinemática:**
  - `chrysanthemum ↔ pistil` (**92,9%** total) — salvo pelo núcleo interno.
  - `peony ↔ chrysanthemum` (**89,9%** total) — literalmente no limite; precisa diferenciar mais a cauda/cor de fim da Peônia.
  - `ring ↔ heart` (**97,6%** só cinemática), `peony ↔ ring` (**92,4%** só cinemática), `crackling ↔ timerain` (**92,1%** só cinemática) — os dois primeiros têm formas opostas; já `crackling ↔ timerain` compartilham tanto a cinemática quanto o visual de esfera + estalos branco-ouro.
- **Não há nenhum par que seja 90% visualmente idêntico do início ao fim**, mas **`willow ↔ kamuro`** (na queda), **`peony ↔ chrysanthemum`** (no início) e **`crackling ↔ timerain`** (na dinâmica de pops) estão desconfortavelmente próximos e se beneficiariam de maior diferenciação.

---

## 5. Comparação Rápida: O Que Mudou vs. MVP (`651b0f5`)

- **Melhorias reais confirmadas:**
  - Arquitetura modular muito mais limpa (`pools/`, `systems/`, `bursts/`).
  - Shaders com LUT térmica 2D (`256×8`), fumaça procedural por textura (mais leve que 8 passos FBM ALU), `StereoPanner` com pool particionado e absorção atmosférica no áudio.
  - 7 novos efeitos ótimos conceitualmente (*Heart*, *Ring*, *Time Rain* com apito, *Saturn*, *Multi-Break*, *Falling Leaves*, *Mine*).
  - Flags úteis (`?debug=1`, `?cpu=1`) e botão opcional de água.
- **Regressões reais frente ao MVP:**
  - `GpuSparkSystem` (nova feature principal da Fase 3) não compila (`B1`) e teria frequência Curl errada (`B2`).
  - `Willow`, `Palm` e `Kamuro` **pioraram em realismo** frente ao MVP devido ao `RibbonRenderer` com `shedRate` cortado em 66–70% (`B5`).
  - `Peony` perdeu a curva própria sem deriva dourada (`B16`).
  - `Crackling` perdeu a fase individual de cintilação nas micro-faíscas (`B7`).

---

## 6. Plano de Correções Priorizado (Recomendações)

1. **Corrigir `B1` + `B2` (GpuSparkSystem):**
   - Adicionar `precision highp sampler3D;` em `SPARK_TF_VERTEX_SHADER` (`shaders.ts`).
   - Dividir `pos * uCurlSpatialFreq` (e `tShift`) por `32.0` (`CURL_GRID_SIZE`) no shader TF para igualar exatamente a CPU.
   - Adicionar um teste de smoke em WebGL2 (ou checagem de regex estática em Vitest para `sampler3D` + precisão em `#version 300 es`).
2. **Corrigir `B3` (Saturn):**
   - Em `burstSaturn` (`patterns.ts`), usar `p.secondary` diretamente quando `p.palette === 'authentic'`.
   - Em `getComplementary` (`presets.ts`), ampliar `rgb.b < 0.45` para `rgb.b < 0.62` (cobrindo `GOLD_CHAMPAGNE`).
   - Dar um `tiltX` mínimo (ex.: `0.28..0.55 rad`) para o anel nunca virar linha reta, e adicionar `shedRate` leve (ex.: `8–12`) para textura orgânica.
3. **Corrigir `B5` + `B20` + `B21` (RibbonRenderer em `Palm`, `Willow`, `Kamuro`):**
   - Ou **remover ribbons** de `Palm` (e voltar `shedRate` para `58/30` como no MVP) e reduzir muito o alpha/largura em `Willow`/`Kamuro` restaurando `shedRate` (`28–40`), **ou** adicionar ruído longitudinal/cintilação + afinamento orgânico nas ribbons para parecer rastro de faíscas incandescentes e nunca "bastão liso".
   - **Se mantiver ribbons:** passar o `fadeOut`/`headAlpha` da estrela-mãe para o shader da fita (ou deixar a fita em estado *draining/tail-fade* por mais `0.35s` após a cabeça morrer, em vez de chamar `release()` zerando `width = 0` no mesmo frame) e corrigir `sampleAccum` com `while` / clamp para manter independência de FPS (`B21`).
   - Alinhar `curveId` da fita e cabeça em `Kamuro` (`B15`).
4. **Corrigir `B4` (Mine + Água):**
   - Subir o ponto de spawn da `Mine` para `Math.max(bottomY, WATER_Y + 0.5)` quando `waterEnabled === true` (ou desativar o fade de água acima da origem da mina), e aumentar velocidade/duração da `Mine` (`speed 38–56`, `gravScale 0.80`) para atingir 30–50% da altura da tela.
   - Trocar áudio `onSalute` por lift + chiado/jato contínuo (`B18`).
5. **Corrigir `B6` (Multi-Break):**
   - Propagar `p.palette` e cores derivadas em `triggerNextMultiBreak` (em vez de fixar `'authentic'`).
   - Aumentar `vy` do `carrier` (`10.5 → 22..26`) e `triggerTime` (`0.52 → 0.68s`) para separar visualmente os 2–3 estágios verticais (~12–16 unidades em vez de ~4.7).
   - Remover flash duplicado na quebra final.
6. **Polimentos rápidos (`B7`, `B8`, `B9`, `B10`, `B11`, `B12`, `B14`, `B16`):**
   - **B7:** adicionar fase individual por micro-faísca no `STATELESS_SPARK_VS` (ex.: usar `gl_InstanceID` ou empacotar `seed` no canal livre).
   - **B8:** adicionar uniforms `uWaterEnabled`/`uWaterY`/`uSoftScale` em `GPU_SPARK_RENDER_FS` e `RIBBON_FRAGMENT_SHADER`.
   - **B9:** aumentar `speed` (`24–32`), brilho (`1.4–1.75`) e `gravScale` (`0.42`) de `Falling Leaves` com paleta quente/multicolor no modo `authentic` para ler o balanço claramente.
   - **B10:** reduzir opacidade da fumaça central nos primeiros frames (`baseAlpha` de `0.15–0.25` para `0.08–0.14` e puffs `8–10`) para preservar o contraste de `Pistil`, `Heart`, `Ring` e `Brocade`.
   - **B11:** destacar o núcleo "coco" da `Palm` com atraso curto (`0.15s`) ou vida/brilho maiores.
   - **B12:** mover `#debug-overlay` para `bottom:12px; right:12px` (ou `top:12px; right:12px`) para nunca colidir com `#sidebar-toggle`.
   - **B14:** reamostrar a curva do `Heart` por comprimento de arco aproximado (*arc-length*) para densidade uniforme.
   - **B16:** usar `curveId = 0` (cor química pura) na `Peony` quando `shiftTips = false` para diferenciá-la ainda mais do `Chrysanthemum`.

---

## 7. Diferenciação Extra Sugerida para os Pares Próximos
- **`Crackling` vs `Time Rain`:** fazer `Time Rain` em **cortina descendente dourada** (mais `gravScale`, `curveId=1`, menor velocidade horizontal inicial, atraso maior antes do primeiro pop) para parecer realmente "chuva" retardada, enquanto `Crackling` fica como esfera rápida explosiva.
- **`Willow` vs `Kamuro`:** manter `Willow` com carvão âmbar escuro, velocidade média e queda lenta em arcos longos *sem* glitter excessivo; `Kamuro` com expansão inicial rápida (efeito "freio brusco"), champanhe-prata brilhante e nuvem ultra-densa cintilante.

---

## 8. Status de Correção (`specs/002-fix-fireworks-realism`)

**Status:** ✅ **Implementado e verificado em 2026-12-20** (build `tsc && vite build` limpo, `8/8` arquivos / `25/25` testes Vitest aprovados, e verificação frame a frame 4×4 em Brave Headless):

- **`B1` / `B2` / `B8`:** `GpuSparkSystem` compila e executa em `gpu-tf` (`gpu:76..117`, `rib:0`), `uCurlGridSize` alinha escala espacial/temporal com a CPU e `uWaterEnabled`/`uWaterY`/`uSoftScale` sincronizados em todas as camadas.
- **`B5` / `B15` / `B20` / `B21` / `B22`:** fitas lisas removidas de *Willow*, *Palm* e *Kamuro* (rastros 100% granulados densos, `rib:0`, zero despawn súbito em 1 frame).
- **`B3` / `B17`:** *Saturn* exibe anel champanhe + núcleo azul safira, inclinação mínima `>= 0.28 rad` e trilha sutil.
- **`B4` / `B18`:** *Mine* visível acima da água refletida com *Reflexo / Horizonte* ativo, maior elevação e áudio contínuo `onMineLaunch`.
- **`B6`:** *Multi-Break* propaga paleta fixa em todas as quebras, separação vertical clara em escada e clarão único branco-prateado no estágio final.
- **`B7` / `B9` / `B10` / `B11` / `B12` / `B13` / `B14` / `B16` / `B19`:** todos corrigidos e confirmados visualmente/por testes (`stl:0` após expirar, `#debug-overlay` no canto inferior direito, *Heart* uniforme por arco, *Peony* azul pura, *Falling Leaves* mais amplo/brilhante/multicolorido, fumaça sutil revelando *Pistil* e *Palm*, *Time Rain* como cortina dourada descendente retardada).
- **Observação menor de enquadramento:** em cliques muito altos com *Multi-Break* de 3 estágios, o 3º estágio pode tocar o topo da tela (comportamento natural da escada vertical). A *Mine* subiu para ~25% da tela e permanece 100% legível com reflexo de água.
