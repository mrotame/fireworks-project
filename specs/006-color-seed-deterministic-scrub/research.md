# Phase 0 Research: Cores Variadas com Seletor Livre, Pausa e Retrocesso Determinísticos e Menu Contextual de Seed

**Feature**: `006-color-seed-deterministic-scrub` | **Date**: 2026-12-20

---

## R1. Determinismo Completo por Cue (PRNG Semeado + Passo Fixo)

- **Decision**: Adotar um gerador pseudoaleatório determinístico leve e zero-GC (**Mulberry32**, estado inteiro de 32 bits) com isolamento por *cue* e por partícula (`SparkPool.rngState: Uint32Array`, `Rocket.rngState: number`), combinado com simulação em passo temporal fixo (`FIXED_STEP_SEC = 1 / 60`, `16.6667 ms`) e `lodScale = 1.0` travado durante simulação determinística de timeline (`builder` e `play-show`).
- **Rationale**:
  1. **Isolamento total entre fogos**: Se todos os fogos compartilhassem um único PRNG global, ocultar uma camada, editar a *seed* do fogo A ou fazer scrub para um ponto em que o fogo A já expirou mudaria os números sorteados do fogo B. Armazenar `rngState` por foguete e por estrela-mãe no `SparkPool` (array flat `Uint32Array`, remoção O(1) *swap-remove*, zero alocações no loop) garante que cada fogo dependa **exclusivamente** de `(cue.seed, cue.type, cue.colorPalette, cue.customColorHex, cue.x, cue.y, cue.startTime, customTiming)` e do tempo global determinístico `t`.
  2. **Independência de taxa de atualização (60Hz/120Hz/144Hz)**: Integrar física em passos fixos de `1/60s` assegura que reproduzir em tempo real (`Play Preview` / `Play Show`) e reconstruir um quadro arbitrário durante o *scrubbing* percorram exatamente a mesma sequência de integrações numéricas.
  3. **`CurlField3D` já é analítico e determinístico**: Como `CurlField3D` calcula derivadas analíticas de senos/cossenos sem aleatoriedade e recebe `elapsedTime`, sincronizar `engine.elapsedTime = timelineSec` torna turbulência, vento, *flutter* e cintilação no shader 100% reprodutíveis.
  4. **Eliminação de variação por `AdaptiveLOD`**: `AdaptiveLOD` varia `scaleCount` conforme `emaDt` (tempo real do frame). Em modo determinístico de timeline, manter `lodScale = 1.0` impede que a carga momentânea da CPU altere a contagem de estrelas de um mesmo show.
- **Alternatives considered**:
  - *Snapshots periódicos de todo o pool de partículas em RAM*: Alto consumo de memória (~8 MB por snapshot × dezenas de checkpoints) e invalidação complexa quando o usuário edita qualquer propriedade ou desliza a *seed*.
  - *Avaliação puramente analítica (closed-form) de todas as partículas*: Incompatível com a física real do PyroLab (arrasto quadrático com perda de massa, `CurlField3D` 3D, *flutter* de Falling Leaves e quebras secundárias encadeadas de Crossette, Crackling, Multi-Break e Time Rain) sem degradar o realismo já consolidado.

---

## R2. Arquitetura de Pausa Real, Retrocesso e Sincronização Permanente (`< 100ms`)

- **Decision**: No modo determinístico de timeline (`builder` e `play-show`), rotear todas as faíscas (estrelas-mãe e partículas de rastro/foguete) para o `SparkPool` CPU flat SoA (`MAX_SPARKS = 55000`), mantendo o `GpuSparkSystem` (Transform Feedback de 200k vértices) restrito ao modo Teste (`sandbox`) livre. Para reconstruir qualquer instante `targetSec` da timeline:
  1. Selecionar apenas os *cues* de camadas visíveis cuja janela visual `[cue.startTime, cue.startTime + getVisualWindowSec(cue)]` intercepta `targetSec` (onde `getVisualWindowSec = totalDurationSec + 5.0` cobre fumaça/brasas residuais).
  2. Se nenhum *cue* estiver ativo, limpar pools instantaneamente (`< 0.05ms`) e atualizar `elapsedTime = targetSec`.
  3. **Fast-path incremental**: se o estado atual da simulação já representa a mesma revisão do show e `targetSec > currentSimTime` por um delta curto (ex.: `<= 0.5s`, caso típico de arrastar o cursor suavemente para frente), avançar incrementalmente em passos fixos até `targetSec` (`< 1ms`).
  4. **Reconstrução por janela ativa**: ao retroceder, saltar longe ou após qualquer edição de *cue*/*seed*, resetar apenas os pools em memória (`count = 0`, zero upload de 38 MB na GPU) e simular em passos fixos (`1/60s`) a partir de `windowStart = min(activeCue.startTime)` até `targetSec`, disparando os *cues* ativos silenciosamente (`audio = undefined`) e chamando `writeGpuBuffers()` **uma única vez** ao final.
  5. **Pausa verdadeira**: ao pausar o `Play Preview` (ou permanecer parado em edição no `builder`), o loop `animate()` **não** avança `engine.update(dt)`; apenas mantém `sceneRenderer.render()` com o `elapsedTime` congelado, congelando foguetes, partículas, fumaça, clarões, luzes, *stateless sparks* e cintilação (`uTime`).
- **Rationale**:
  - Resetar `GpuSparkSystem` faz `bufferSubData` de `2 × 200_000 × 96 bytes ≈ 38.4 MB` e cada passo executa Transform Feedback em 200k vértices — inviável para 180 passos em `< 100ms` durante scrubbing ou arrasto da barra de *seed*.
  - Já no `SparkPool(55000)` CPU flat SoA, resetar custa `< 0.05ms`, simular 180 passos de 1–20 fogos sem upload intermediário custa ~3ms–35ms em V8 JIT (confortavelmente abaixo de `100ms`, atendendo `SC-004`), e 20 fogos simultâneos cabem dentro do pool de 55.000 partículas.
  - Manter `stateless` micro-sparks funciona perfeitamente no scrub porque o vertex shader `STATELESS_SPARK_VS` já calcula a posição analiticamente a partir de `uTime - aTiming.x`!
- **Alternatives considered**:
  - *Rodar Transform Feedback da GPU durante o scrub*: Descartado pelo gargalo severo de banda PCIe/WebGL2 (38 MB por reset + 180 passes de 200k vértices).
  - *Re-simular sempre desde `t = 0.0s`*: Em shows de 10–60 minutos, re-simular desde zero seria lento e desnecessário; a janela ativa garante custo O(fogos ativos no instante), independente da duração total do show.

---

## R3. Espectro Completo no Modo `Aleatório`, Preservação de `Autêntica` e Color Picker Livre

- **Decision**:
  1. Manter `'authentic'` (**Autêntica**) como opção padrão (índice `0`), preservando integralmente o estilo tradicional por tipo (Salgueiro/Kamuro/Brocado/Palmeira dourados, Coração rosa, Anel turquesa, Saturno dourado+azul) e a fidelidade de arquivos `.fw` legados.
  2. Adicionar `'random'` (**Aleatório**, índice `9` em `COLOR_PALETTE_ORDER`, exibida na UI como 2ª opção logo após **Autêntica** em formato de **bolinha branca com interrogação vermelha `?`**).
  3. Criar uma roda cromática pirotécnica de **12 cores vivas equilibradas** (`FULL_SPECTRUM_COLORS`) cobrindo os 360° do matiz (vermelho carmesim, laranja tangerina, ouro quente, amarelo limão, verde lima, verde esmeralda, turquesa água, azul celeste, azul safira, índigo elétrico, violeta vívido, magenta rosa).
  4. Quando `palette === 'random'`, **todos os 17 tipos de fogos** sorteiam sua cor primária de `FULL_SPECTRUM_COLORS` e uma cor secundária contrastante (+4 a +8 posições na roda) de forma determinística via `rng` do *cue*. No modo Teste (`sandbox`), um rastreador *shuffle-bag* / anti-repetição impede que disparos consecutivos repitam o mesmo matiz e garante cobertura de pelo menos 6–12 cores distintas em 12 cliques (`SC-001`).
  5. Para fogos com assinatura metálica (`willow`, `brocade`, `kamuro`, `palm`, `timerain`): quando `palette === 'authentic'`, mantêm suas curvas térmicas douradas clássicas (`curveId = 1` ou `3`); quando `palette === 'random'`, `'custom'` ou qualquer cor sólida não-dourada, utilizam `curveId = 0` (cor química pura, ou `6` para prata) e predominância da cor escolhida/sorteada (≥85%) para que a cor não seja anulada para âmbar/ouro pelo LUT térmico no fragment shader.
  6. Adicionar `'custom'` (**Cor livre**, índice `10` em `COLOR_PALETTE_ORDER`) acompanhada de `customColorHex?: string` (`#rrggbb`), selecionável via **Color Picker** na barra lateral (modo Teste e Planejamento), no inspetor da timeline e no menu contextual do botão direito. Cores muito escuras escolhidas no picker (`max(r, g, b) < 0.28`) passam por elevação suave de luminância preservando o matiz (`normalizeCustomFireworkRgb`) para permanecerem legíveis sobre o céu `#000000`.
- **Rationale**: Atende exatamente a clarificação Q1 (Autêntica padrão + Aleatório bolinha branca com `?` vermelho), corrige a causa raiz descoberta na análise do shader (`lut.a` sobrescrevendo azul/verde com dourado em `curveId = 1/3`) e mantém total retrocompatibilidade binária (índices `0..8` inalterados).
- **Alternatives considered**:
  - *Sobrescrever `authentic` para ser aleatório*: Rejeitado pelo usuário na Q1 — preserva shows legados e o visual tradicional quando desejado.
  - *Misturar 50% dourado em Willow/Kamuro mesmo com cor escolhida*: Rejeitado porque dilui azuis/verdes/violetas escolhidos no color picker ou sorteados no modo Aleatório.

---

## R4. Formato Binário `.fw` v3 com Retrocompatibilidade Total v1/v2

- **Decision**: Evoluir o formato proprietário `.fw` para **`FORMAT_VERSION_V3 = 3`** mantendo os decodificadores `decodePayloadV1` e `decodePayloadV2` intactos:
  - Em `encodeFwFile`: grava versão `3`, escreve `seed: uint32` em cada *cue*, suporta `colorCode` em `0..10` (`9 = 'random'`, `10 = 'custom'`) e adiciona a flag `CUE_FLAG_CUSTOM_COLOR = 0x04` seguida de 3 bytes `r, g, b` (`uint8`) quando `colorPalette === 'custom'`.
  - Em `decodePayloadV1` e `decodePayloadV2`: cada *cue* carregado recebe automaticamente `seed: deriveLegacyCueSeed(cueId, index)` (hash determinístico FNV-1a mapeado para `[1, 999999]`), assegurando comportamento estável e idêntico a cada reabertura de arquivos antigos (`SC-006`).
- **Rationale**: Mantém o contêiner compacto little-endian com CRC-32 IEEE 802.3 e sentinela `FWEN`, zero quebra em arquivos `.fw` existentes e round-trip exato de `seed` e `customColorHex`.
- **Alternatives considered**:
  - *Reutilizar versão `2` com flag opcional*: Impossibilitaria distinguir semanticamente arquivos v2 legados de v2 estendidos em validadores estritos; incrementar para v3 segue o mesmo padrão já adotado na evolução v1 → v2 do repositório.

---

## R5. Menu Contextual (Botão Direito) e Prévia Isolada Ao Vivo Sem Mover o Cursor

- **Decision**: Criar um componente dedicado `src/ui/CueContextMenu.ts` acionado pelo evento `contextmenu` sobre blocos `.tl-clip` na `TimelineView`:
  - Suprime o menu nativo do navegador, seleciona o bloco clicado e posiciona o popover compacto próximo ao ponteiro com *clamping* automático dentro dos limites da viewport.
  - **Escopo compacto completo (Q4=A)**:
    1. Seletor de **Tipo de Fogo** (17 tipos com ícone/nome).
    2. Seção **Seed**: barra deslizante (`input[type="range"]`, `1..999999`) + campo numérico manual (`input[type="number"]`, sanitizado em `[1, 999999]`) + botão rápido de sortear nova *seed*.
    3. Seção **Cor**: paleta compacta (`Autêntica`, `Aleatório` bolinha branca `?` vermelha, 7 cores químicas, `Show Multi`, e *Color Picker* livre com preview da cor).
    4. Rodapé de ações rápidas: **Duplicar** (gera nova *seed* aleatória) e **Excluir**.
  - **Prévia instantânea sem mover o cursor (Q3)**:
    - Cada movimento do slider, digitação válida ou troca de cor/tipo chama `store.updateCue(...)` imediatamente (salvo no estado do show na hora, sem botão "Aplicar").
    - O cursor `playheadSec` **nunca** é alterado.
    - Se `playheadSec` já estiver dentro da janela ativa do *cue*, o motor re-renderiza a cena completa em `playheadSec` na hora (mostrando o fogo em edição mudar no contexto do show).
    - Se `playheadSec` estiver **fora** da janela ativa do *cue*, o orquestrador ativa um modo de prévia isolada temporária (`previewOverrideCueId`) renderizando apenas aquele *cue* em um instante representativo de sua explosão (`cue.startTime + resolved.ascentSec + Math.min(0.45, resolved.afterglowSec * 0.25)`), mantendo o cursor da timeline intocado; ao fechar o menu contextual (clique fora ou `Escape`), o override é encerrado e o céu volta instantaneamente à cena exata do `playheadSec` atual.
- **Rationale**: Satisfaz literalmente a resposta do usuário na Q3 e Q4, mantendo o menu discreto, responsivo e alinhado à estética dark neutra do PyroLab.
- **Alternatives considered**:
  - *Mover o playhead ao abrir/deslizar*: Explicitamente rejeitado pelo usuário na Q3 ("o cursor da timeline continua exatamente no mesmo lugar").
  - *Exigir botão "Salvar" dentro do dropdown*: Explicitamente rejeitado pelo usuário na Q3 ("e salva na mesma hora").

---

## R6. Troca de Tipo com Segurança de Faixa e Compatibilidade com MCP

- **Decision**:
  1. Ao trocar `cue.type` via `ShowStore.updateCue(cueId, { type: nextType })`:
     - Preserva `trackId`, `startTime`, `x`, `y`, `seed`, `colorPalette` e `customColorHex`.
     - Se `nextType === 'mine'`, remove `customAscentSec` (pois Mina de Solo tem subida `0s`).
     - Se o tipo anterior era `'mine'` e `nextType` possui foguete, remove `customAscentSec` para usar a subida padrão do novo tipo.
     - Recalcula a duração resultante; se colidir com o próximo bloco na mesma faixa (`findNextCueOnTrack`), ajusta automaticamente `customAfterglowSec` (e `customAscentSec` se necessário) para caber no espaço livre até o próximo bloco (desde que o espaço seja `>= MIN_CUE_DURATION_SEC`), ou recusa com retorno `null` + toast claro se não houver espaço mínimo na faixa — preservando 100% o invariante de ocupação exclusiva por faixa.
  2. Estender a camada compartilhada `src/show/` e `src/mcp/` (`ShowSession`, `createMcpServer`, `FireworkCatalog`) para reconhecer `seed`, `customColorHex` e as novas paletas `'random'` e `'custom'`, mantendo 100% compatibilidade com chamadas MCP existentes (onde `seed` e `customColorHex` são opcionais).
- **Rationale**: Evita regressões em todos os testes unitários e ferramentas MCP já existentes e garante consistência total entre edição manual, `.fw` e sincronização ao vivo do MCP.
