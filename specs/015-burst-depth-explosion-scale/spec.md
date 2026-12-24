# Feature Specification: Profundidade de Explosão Independente e Escala Manual da Explosão

**Feature Branch**: `015-burst-depth-explosion-scale`

> Nota de branch: a feature será desenvolvida em branch própria cortada de `main`. Atualização 2026-12-24: a feature anterior `014-audio-layer` já foi MESCLADA em `main`; o ponto de convergência de UI está resolvido (controles de camada existentes — ver Assunções).

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "Temos mais uma iteração do projeto. Precisamos fazer um ajuste diferente. Devemos poder ajustar o ponto de explosão e o tamanho do fogos total.

Atualmente, podemos definir o ponto de profundidade de inicio dos fogos. Se queremos que eles spawnem mais proximos da tela, ou mais distantes (proximo da praia, em alto mar, atras do horizonte, etc.) Eu quero poder alterar também a profundidade em que o fogos vai explodir. Assim, ele pode nascer bem la tras do horizonte, viajar até mais perto da tela, e explodir mais proximo da tela.

ALém disso, quero também poder mudar o tamanho da explosão e dos fogos no geral. Alguns fogos mais pertos da tela são muito grandes, enquanto os mais distantes, podem acabar ficando muito pequenos. Quero poder ajustar isso.

1 - Para ajustar o ponto de explosão, vamos fazer exatamente da mesma forma que definimos o ponto de partida. Por projeto e por camada. Já temos uma spec que define a criação da profundidade do ponto de partida. Verifique essa spec e como essa feature foi definida para definir da mesma forma. Será uma config a mais no escopo do projeto (default) e uma config a mais por camada (prioridade sobre o default, se definido)

2 - Atualmente, ao selecionarmos um dos elementos (fogos) na timeline, aparece um alvo na tela, que podemos clicar para arrastar o ponto de explosão em 2D pelo cenario. O que eu quero, é um icone de scaling na parte superior direita proxima do alvo, que ao clicar e segurar, será mostrado um circulo que mostra a faixa de explosão (90% do tamanho real considerando todas as particulas. Deve ficar um pouco mais pra dentro e não considerar particulas que viajam muito para fora. COmo um tipo de padding) e ao arrastar o mouse para mais proximo ou mais longe, diminui ou aumenta o tamanho total da explosão dos fogos. Isso não deve mudar o tamanho do foguete, deve apenas afetar a explosão e as particulas"

## Clarifications

### Session 2026-12-23

- Q1 (FR-005): A profundidade de explosão deve incluir também o modo visual de arraste da feature 010 (guia sobre o cenário 3D com recolhimento de HUD), ou apenas as entradas numéricas em `cm`? → A: **Paridade total** — números em `cm` no painel Configurações (projeto) e no controle de cada camada, MAIS o modo visual de arraste com guia flutuante sobre o plano de explosão e recolhimento de HUD durante o arraste (igual à 010).
- Q2 (FR-006): O fator de escala de explosão deve existir apenas por fogo ou também como valor padrão por projeto/camada em cascata? → A: **Apenas por fogo** — cada fogo tem seu próprio fator (padrão 100%), ajustado pelo ícone no alvo; sem cascata projeto/camada para escala.
- Q3 (FR-004): Com planos de partida e explosão em profundidades diferentes, o tempo de subida deve permanecer o de hoje (distância extra em Z percorrida dentro do mesmo tempo) ou aumentar conforme a distância 3D? → A: **Tempo de subida inalterado** — o foguete interpola a profundidade em Z dentro do tempo de subida já definido (`customAscentSec` ou automático); as durações dos blocos na timeline não mudam ao editar profundidades.
- Q4 (FR-009): O fator de escala manual da explosão deve também alterar o som da detonação? → A: **Áudio inalterado nesta iteração** — a escala afeta apenas visuals/partículas; volume e timbre da explosão permanecem os de hoje.
- Q5 (FR-018): Ao mover um fogo para outra camada, a profundidade de explosão deve herdar a da nova camada? → A: **Sim, herda da nova camada** — o fogo sempre respeita a profundidade de explosão efetiva da camada onde está (mesma cascata da partida, paridade com o FR-012 da feature 010).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Profundidade de explosão independente da profundidade de partida, por projeto e por camada (Priority: P1)

Hoje o ponto onde cada fogo explode acontece sempre no mesmo plano de profundidade da linha de disparo. Com esta feature, o autor passa a poder configurar separadamente a **profundidade de explosão** (plano em que o foguete detona) exatamente da mesma forma como a profundidade de partida foi definida na feature 010: uma configuração extra no escopo do **projeto** (valor padrão) e uma configuração extra por **camada** (com prioridade sobre o padrão do projeto quando definida). Um fogo pode nascer bem atrás do horizonte, viajar em 3D até mais perto da tela e explodir próximo ao observador — ou nascer perto e explodir lá atrás. Quando nenhuma profundidade de explosão for configurada (nem no projeto, nem na camada), a explosão continua acontecendo no plano efetivo de partida, preservando 100% do comportamento atual.

**Why this priority**: É o pedido central da iteração e destrava composições cinematográficas impossíveis hoje (lançamento distante + explosão próxima). Reutiliza integralmente o modelo em cascata já validado da feature 010, mantendo retrocompatibilidade total.

**Independent Test**: Configurar a profundidade de explosão do projeto em `cm` (ex.: 660 cm) mantendo a profundidade de partida distante (ex.: 12.000 cm em "Praia à Noite"), disparar um fogo com subida e confirmar que o foguete emerge atrás do horizonte, viaja em direção à câmera durante a subida e detona no plano próximo, visível sob qualquer ângulo da câmera 3D; depois definir um override de explosão em uma camada e confirmar que apenas aquela camada muda de plano. Sem nenhuma configuração, o show deve se comportar exatamente como na versão atual.

**Acceptance Scenarios**:

1. **Given** um projeto com profundidade de partida efetiva distante e profundidade de explosão do projeto configurada em `cm`, **When** o show é reproduzido, **Then** todos os fogos das camadas que herdam do projeto sobem da linha de disparo até o plano de explosão configurado e detonam exatamente nesse plano, com o deslocamento em profundidade perceptível durante a subida.
2. **Given** duas camadas — uma com profundidade de explosão própria e outra herdando a do projeto —, **When** fogos das duas camadas disparam simultaneamente, **Then** os fogos explodem em planos de profundidade distintos enquanto continuam nascendo em seus planos de partida efetivos respectivos.
3. **Given** a profundidade de explosão configurada está além do horizonte curvo do mar em "Praia à Noite", **When** o fogo detona, **Then** a explosão é fisicamente ocluída pela curvatura do oceano (luz e reflexos coerentes com a visibilidade), sem "vazar" visualmente por trás do horizonte.
4. **Given** nenhum valor de profundidade de explosão definido no projeto nem na camada, **When** o show é reproduzido, **Then** a explosão acontece no plano efetivo de partida e o resultado visual é 100% idêntico ao comportamento atual (retrocompatibilidade).
5. **Given** um valor de explosão configurado (projeto ou camada), **When** o usuário aciona "Usar padrão" (no projeto) ou "Herdar do projeto" (na camada), **Then** o valor volta imediatamente para a cascata Camada → Projeto → Padrão automático, com preview atualizado em tempo real.
6. **Given** a profundidade de explosão do projeto é alterada (digitando em `cm`), **When** as camadas herdam, **Then** apenas as camadas que não possuem override acompanham a mudança; camadas com valor próprio o preservam intacto.
7. **Given** o usuário aciona o modo visual de arraste da profundidade de explosão (do projeto ou de uma camada), **When** arrasta o guia flutuante sobre o cenário 3D, **Then** toda a HUD se recolhe temporariamente mantendo apenas o cartão flutuante compacto com a distância ao vivo em `cm`, e ao concluir/cancelar a HUD retorna intacta ao estado anterior (paridade com o modo de arraste da feature 010).
8. **Given** um fogo em uma camada com profundidade de explosão própria, **When** o usuário o move para uma camada sem override (ou vice-versa), **Then** o fogo passa a respeitar a profundidade de explosão efetiva da nova camada, mantendo alvo e demais propriedades autorais (clarify Q5).

---

### User Story 2 - Ajuste manual do tamanho da explosão por fogo, com ícone de escala no alvo selecionado (Priority: P1)

Ao selecionar um fogo na timeline, o alvo já aparece no céu para arraste em 2D. Esta feature acrescenta junto a esse alvo um **ícone de escala** em seta diagonal dupla (`↗↙`, SVG discreto com cursor `nesw-resize` e área clicável confortável) na região superior direita do marcador. Ao clicar e segurar o ícone, é exibido um **círculo-guia** representando a faixa da explosão — cerca de 90% da extensão real considerando todas as partículas, um pouco para dentro, ignorando partículas que viajam muito para fora (como um padding) — junto com o percentual de escala ao vivo. Arrastar o mouse para mais longe do centro do fogo aumenta o tamanho total da explosão; arrastar para mais perto diminui. O ajuste afeta **apenas a explosão e suas partículas** — nunca o foguete em subida, o ponto de partida, o rastro de lançamento ou o clarão de boca de morteiro. Cada fogo guarda seu próprio fator de escala (padrão 100%), com restauro em 1 clique.

**Why this priority**: É o segundo pedido central da iteração e resolve diretamente a queixa relatada ("fogos perto da tela muito grandes, distantes muito pequenos") dando controle artístico por fogo, sem depender apenas da compensação automática por distância.

**Independent Test**: Selecionar um fogo na timeline, localizar o ícone de escala junto ao alvo no céu, clicar e segurar para exibir o círculo-guia (~90% da extensão das partículas com padding interno), arrastar para aumentar e reduzir o tamanho da explosão com feedback ao vivo, soltar para confirmar e usar o Desfazer para restaurar o tamanho anterior — confirmando em todos os passos que o foguete em subida permanece do mesmo tamanho.

**Acceptance Scenarios**:

1. **Given** um fogo selecionado no Planejador, **When** o usuário observa o alvo no céu, **Then** vê o ícone de escala (seta diagonal dupla `↗↙` com cursor `nesw-resize` e área clicável de ~24–28 px) na região superior direita do marcador, além das alças existentes (ponto de partida, ângulo).
2. **Given** o usuário clica e segura o ícone de escala, **When** mantém o pressionamento, **Then** um círculo-guia aparece mostrando a faixa da explosão (~90% da extensão real considerando todas as partículas, com padding que exclui partículas muito dispersas) junto com o percentual de escala ao vivo, e ao arrastar o cursor para mais longe do centro a explosão cresce ao vivo, enquanto arrastar para mais perto a reduz.
3. **Given** o usuário solta o arraste, **When** o valor é confirmado, **Then** o fogo passa a explodir com o novo tamanho em todas as reproduções (preview, Play Show e reconstrução por scrub), e a ação pode ser desfeita pela pilha de undo global.
4. **Given** um fogo com fator de escala reduzido ou ampliado, **When** o fogo é disparado, **Then** o foguete em subida, o ponto de partida, a trajetória e o rastro de lançamento permanecem visualmente idênticos aos de um fogo com escala 100%; apenas a detonação (partículas, clarão da explosão, fumaça, luz e reflexos gerados pela explosão) muda de tamanho.
5. **Given** dois fogos do mesmo tipo, mesma seed e mesma posição, um com escala 100% e outro com 200%, **When** ambos disparam, **Then** as subidas são indistinguíveis e as explosões mantêm a proporção configurada de forma determinística em qualquer instante reconstruído.
6. **Given** o usuário inicia o Play Show, **When** o show é apresentado, **Then** nenhum ícone, círculo-guia ou elemento de edição aparece — a apresentação permanece 100% limpa.

---

### User Story 3 - Persistência em `.fw`, paridade MCP, Modo Teste e determinismo (Priority: P2)

A profundidade de explosão do projeto e por camada, e o fator de escala de cada fogo, são salvos e restaurados fielmente no arquivo `.fw` (próxima versão do formato, com retrocompatibilidade integral das versões anteriores), expostos pelas ferramentas MCP com paridade total à interface visual (limites, valores efetivos e modos em cascata), respeitados no Modo Teste e determinísticos na reconstrução por scrub/pausa.

**Why this priority**: Garante que o trabalho autoral não se perca entre sessões e que editores/assistentes via MCP tenham o mesmo controle dos usuários visuais, sem quebrar nenhum show existente.

**Independent Test**: Configurar profundidades de explosão (projeto + camada) e escalas de vários fogos; salvar em `.fw`, fechar e reabrir conferindo restauração exata; abrir um `.fw` antigo (pré-feature) confirmando carregamento sem erros em modo automático; ler/alterar os mesmos valores pelas ferramentas MCP (incluindo sync ao vivo com o navegador); disparar no Modo Teste confirindo o uso da profundidade de explosão efetiva do projeto.

**Acceptance Scenarios**:

1. **Given** um show com profundidade de explosão configurada no projeto e em uma camada, e fogos com escalas variadas, **When** salvo e reaberto via `.fw`, **Then** todos os valores são restaurados exatamente como salvos (incluindo modos automático/fixo/herdar).
2. **Given** um arquivo `.fw` criado em versão anterior desta feature, **When** aberto, **Then** o arquivo abre sem erros, com profundidade de explosão em modo automático (explosão no plano de partida) e todos os fogos com escala 100%, preservando 100% da aparência original.
3. **Given** um assistente conectado via MCP, **When** consulta catálogo, cria/atualiza configurações do show, gerencia camadas, adiciona/atualiza fogos ou inspeciona o show, **Then** consegue ler e definir a profundidade de explosão (projeto/camada, com limites em `cm` e modos) e o fator de escala por fogo, com valores efetivos refletidos imediatamente e sincronizados com o navegador conectado.
4. **Given** o usuário alterna para o Modo Teste e clica no céu, **When** os fogos disparam, **Then** respeitam a profundidade de explosão efetiva do projeto sobre a profundidade de partida efetiva, com escala padrão de 100% nos disparos livres.
5. **Given** um fogo duplicado (via menu contextual, duplicação de camada ou cola), **When** a cópia é criada, **Then** preserva o fator de escala do original; camadas duplicadas preservam seu override de profundidade de explosão.

---

### Edge Cases

- **Efeito sem subida (`Mine`)**: o jato continua nascendo e agindo na base, ignorando a profundidade de explosão configurada (não há plano de detonação aérea); o fator de escala de explosão, quando aplicado a efeitos de solo, afeta apenas o jato/partículas, nunca a origem.
- **Multi-Break**: todos os estágios verticais do efeito detonam no mesmo plano de profundidade de explosão efetivo da camada.
- **Explosão configurada além do horizonte curvo**: em "Praia à Noite", detonações atrás da curvatura do oceano ficam fisicamente ocluídas; luz dinâmica, reflexos e fumaça seguem as mesmas regras de visibilidade já existentes para profundidades distantes.
- **Plano de explosão mais perto que o de partida vs. mais distante**: ambos os sentidos são suportados; a subida interpola a profundidade de forma contínua e determinística entre os dois planos, sem saltos.
- **Múltiplos fogos selecionados na timeline**: o ícone de escala e o arraste atuam apenas no fogo cujo marcador está sendo manipulado (seleção primária / sob o cursor); os demais selecionados permanecem inalterados.
- **Arrastar o ícone de escala até os limites da tela ou além**: o fator de escala é travado na faixa segura (clamp), sem travar a interface nem perder o valor confirmado no `pointerup`.
- **Combinção extrema (partida em alto-mar + explosão colada na tela, e vice-versa)**: a trajetória 3D permanece legível; guia de trajetória, alvo e círculo-guia acompanham em tempo real movimento/rotação da câmera 3D.
- **Troca entre "Fundo Preto" e "Praia à Noite"**: valores de explosão configurados explicitamente pelo usuário são preservados até que sejam alterados ou redefinidos; no modo automático, a explosão segue o plano de partida efetivo do cenário (comportamento clássico).
- **Camadas de áudio**: camadas do tipo áudio ignoram profundidade de explosão e escala de explosão (assim como já ignoram a profundidade de partida); os controles não aparecem para esse tipo de camada.
- **Desfazer/Refazer**: tanto a profundidade de explosão (projeto/camada) quanto o fator de escala por fogo participam da pilha global de undo com snapshot estrutural pré-mutação; o valor de visualização transitório (arraste ao vivo) não polui o histórico.
- **Soltar novo fogo da biblioteca diretamente no céu**: o ponto de explosão é projetado no plano de explosão efetivo da camada de destino, garantindo correspondência imediata entre o local do drop e o local da detonação.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST permitir configurar a **profundidade de explosão padrão do projeto** em centímetros (`cm`), na mesma escala 1:10 e mesma faixa válida da profundidade de partida (250–100.000 cm), com restauração em 1 clique para o modo automático ("Usar padrão").
- **FR-002**: Cada **camada** MUST oferecer uma **profundidade de explosão própria opcional** (override), com prioridade sobre a do projeto quando definida, seguindo a cascata Camada → Projeto → Padrão automático; "Herdar do projeto" restaura o modo inherit em 1 clique. Camadas do tipo áudio MUST ignorar essa configuração.
- **FR-003**: Quando nenhum valor de profundidade de explosão estiver definido (nem no projeto, nem na camada), a detonação MUST acontecer no plano efetivo de partida da camada, preservando 100% do comportamento visual atual (retrocompatibilidade).
- **FR-004**: Cada fogo MUST voar em 3D entre o plano de partida efetivo e o plano de explosão efetivo: a subida interpola continuamente a profundidade entre os dois planos e a detonação acontece exatamente no ponto configurado (alvo `x`/`y` projetado no plano de explosão). No modo fixo, MUST não haver variação de profundidade por seed entre morteiros; no modo automático, a pequena variação natural atual MUST ser preservada. O tempo de subida NÃO é alterado pela distância adicional em Z (clarify Q3): a interpolação de profundidade acontece dentro do tempo de subida efetivo (`customAscentSec` ou automático), e as durações dos blocos na timeline não mudam ao editar profundidades de partida/explosão.
- **FR-005**: Os controles de profundidade de explosão do projeto e de cada camada MUST seguir a mesma mecânica da profundidade de partida da feature 010 (clarify Q1 — paridade total): entrada numérica em `cm` com passos e marcadores de referência no painel de Configurações (projeto, com "Usar padrão") e no controle de cada camada (com "Herdar do projeto"), MAIS um **modo visual de arraste** sobre o cenário 3D com guia flutuante apoiado no plano de explosão efetivo (adaptação da barra tracejada da 010, que fica no plano do ar em vez da superfície), recolhimento temporário de toda a HUD durante o arraste, cartão flutuante compacto (alvo em edição, distância ao vivo em `cm`, `Cancelar`/`Esc` e `Concluir`/`Enter`) e exclusividade mútua com o Modo Câmera 3D.
- **FR-006**: Cada fogo MUST ter um **fator de escala de explosão** próprio, com padrão 100%, faixa segura de valores (proposta: 25%–400%) e restauro em 1 clique para o padrão. NÃO existe cascata de escala por projeto/camada (clarify Q2): cada fogo é independente. O fator MUST compor de forma multiplicativa com a compensação visual automática por profundidade já existente.
- **FR-007**: No Planejador, ao selecionar um fogo, o sistema MUST exibir um **ícone de escala** em forma de **seta diagonal dupla (`↗↙`)** na região superior direita do marcador/alvo no céu (SVG nítido seguindo a cor do marcador ou acabamento escuro translúcido com realce sutil no hover, cursor `nesw-resize` e área clicável confortável de ~24–28 px). Ao clicar e segurar o ícone, MUST ser exibido um **círculo-guia** representando a faixa da explosão — cerca de 90% da extensão real considerando todas as partículas, com padding interno que exclui partículas que viajam muito para fora — acompanhado da leitura numérica do percentual ao vivo durante o arraste.
- **FR-008**: Arrastar o ícone de escala MUST ajustar o tamanho total da explosão ao vivo: mover o cursor para mais longe do centro do fogo aumenta o fator; mover para mais perto diminui. O valor solto (pointerup) MUST ser confirmado como propriedade do fogo e participar da pilha global de undo; durante o arraste, o valor é apenas visualização transitória. Duplo clique no ícone MUST restaurar o fator para `100%` (além do restauro em 1 clique nos controles do fogo).
- **FR-009**: O fator de escala MUST afetar apenas a explosão e suas consequências visuais — partículas da detonação, clarão da explosão, plumas de fumaça da explosão, luz dinâmica e reflexos gerados pela detonação — e NUNCA o foguete em subida, o ponto de partida, a trajetória, o rastro de lançamento, o clarão de boca de morteiro nem os efeitos de solo em origem. O áudio da detonação (volume e timbre) NÃO é alterado pelo fator de escala nesta iteração (clarify Q4).
- **FR-010**: Efeitos sem subida (`Mine`) MUST ignorar a profundidade de explosão (mantendo o jato na base); no Multi-Break, TODOS os estágios MUST detonar no mesmo plano de explosão efetivo da camada.
- **FR-011**: Os controles visuais do Planejador (guia de trajetória, alvo, marcadores e projeção de drop no céu) MUST refletir o plano de explosão efetivo em tempo real, acompanhando câmera 3D e alterações de profundidade; soltar um fogo da biblioteca diretamente no céu MUST projetar o ponto de explosão no plano de explosão efetivo da camada de destino.
- **FR-012**: No **Play Show** e em qualquer modo de apresentação, NENHUM ícone de escala, círculo-guia, barra tracejada ou elemento de edição MUST aparecer; a apresentação permanece 100% limpa.
- **FR-013**: A profundidade de explosão do projeto e por camada (com modos automático/fixo/herdar) e o fator de escala de cada fogo MUST ser salvo e restaurado fielmente na próxima versão do formato `.fw`, garantindo retrocompatibilidade integral na leitura de arquivos das versões anteriores (que abrem com explosão no plano de partida e escala 100%).
- **FR-014**: As ferramentas MCP (catálogo, criação/atualização de configurações do show, gerenciamento de camadas, adição/atualização de fogos, duplicação de camada, inspeção e ponte ao vivo) MUST expor os limites válidos em `cm`, os modos em cascata, os valores efetivos e o fator de escala por fogo, permitindo consultar, definir e restaurar com paridade total em relação à interface visual.
- **FR-015**: No **Modo Teste**, os disparos MUST respeitar a profundidade de partida e a profundidade de explosão efetivas do projeto, com fator de escala padrão de 100% nos disparos livres.
- **FR-016**: A simulação MUST permanecer determinística: mesma seed + mesmas configurações MUST reconstruir qualquer instante (scrub, pausa, retomada) com trajetória 3D, profundidade de explosão e escala de explosão idênticas, mantendo o orçamento de reconstrução vigente.
- **FR-017**: Toda mutação de profundidade de explosão (projeto/camada) e de fator de escala (fogo) MUST ser registrada na pilha global de undo com snapshot estrutural pré-mutação, permitindo Desfazer/Refazer atômico.
- **FR-018**: Ao mover um fogo para outra faixa pertencente a uma camada diferente (arrastar entre faixas, colar ou duplicar em outra camada), o fogo MUST herdar automaticamente a profundidade de explosão efetiva da nova camada — assim como já herda a profundidade de partida (paridade com o FR-012 da feature 010) — sem perder sua posição nem demais propriedades autorais (clarify Q5).

### Key Entities *(include if feature involves data)*

- **Profundidade de Explosão do Projeto**: configuração opcional do show em `cm` (escala 1:10, mesma faixa da partida) que define o plano padrão de detonação para todas as camadas herdadoras; quando ausente, modo automático (explosão no plano de partida efetivo).
- **Profundidade de Explosão da Camada**: override opcional por camada com prioridade sobre o projeto; quando ausente, herda (modo `inherit`); ignorado por camadas de áudio.
- **Plano de Explosão Efetivo**: resultado da cascata Camada → Projeto → Padrão automático por fogo; determina onde a detonação acontece, como o alvo é projetado e como a subida interpola a profundidade em 3D.
- **Fator de Escala de Explosão (por Fogo)**: multiplicador autor por fogo (padrão 100%, faixa segura com clamp), aplicado sobre a compensação visual automática por profundidade; afeta somente detonação e partículas.
- **Círculo-Guia de Faixa de Explosão**: representação visual transitória (~90% da extensão real das partículas com padding interno) exibida durante o arraste do ícone de escala no Planejador.
- **Trajetória 3D Resolvida**: curva de subida entre o plano de partida efetivo e o plano de explosão efetivo (profundidade interpolada), determinística por seed e configuração.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: O usuário configura a profundidade de explosão do projeto ou de uma camada e vê o preview atualizado em menos de 5 segundos, com resposta visual imediata nos guias e na pré-visualização.
- **SC-002**: Em um show com partida distante (além do horizonte) e explosão configurada próxima à tela, 100% dos fogos com subida detonam exatamente no plano de explosão configurado, sob qualquer ângulo da câmera 3D, com o deslocamento em profundidade perceptível durante a subida.
- **SC-003**: O usuário ajusta o tamanho da explosão de um fogo (ícone + arraste) em menos de 3 segundos por fogo, com círculo-guia visível durante todo o arraste e feedback ao vivo do tamanho.
- **SC-004**: A subida de um foguete (tamanho, trajetória, ponto de partida, rastro e clarão de lançamento) permanece 100% idêntica antes e depois de qualquer alteração do fator de escala de explosão.
- **SC-005**: Um show sem nenhuma configuração nova preserva exatamente o comportamento atual (0 diferenças visuais), e 100% dos arquivos `.fw` de versões anteriores continuam abrindo sem erros e com aparência idêntica; arquivos novos restauram fielmente profundidades de explosão e escalas.
- **SC-006**: As ferramentas MCP expõem e alteram ambos os ajustes (profundidade de explosão projeto/camada e escala por fogo) com paridade total à interface visual, incluindo valores efetivos, modos em cascata e sync ao vivo com o navegador.
- **SC-007**: Reproduzir shows com múltiplas camadas em planos de explosão distintos e escalas variadas mantém a mesma fluidez de simulação e navegação da câmera observada antes da feature (sem degradação de framerate percebida).

## Assumptions

- **Padrão automático = plano de partida**: quando nem o projeto nem a camada definem profundidade de explosão, a detonação acontece no plano efetivo de partida — decisão que garante retrocompatibilidade visual 100% com a feature 010 e com todos os shows existentes.
- A profundidade de explosão reutiliza a mesma escala 1:10 em `cm` e a mesma faixa válida (250–100.000 cm) da profundidade de partida, incluindo marcadores de referência (areia, linha d'água, horizonte etc.) e as regras de oclusão pela curvatura do mar já vigentes.
- A faixa segura proposta para o fator de escala de explosão é 25%–400% (valores ajustáveis durante o planejamento sem impactar a arquitetura); o arraste usa clamp nas bordas.
- O fator de escala manual compõe MULTIPLICATIVAMENTE com a compensação visual automática por profundidade da feature 010 (ajuste artístico por cima do equilíbrio cinematográfico existente), e não a substitui.
- O áudio (volume/timbre das explosões) NÃO é alterado pelo fator de escala nesta iteração — o ajuste é puramente visual e de partículas, conforme descrito pelo usuário ("apenas afetar a explosão e as particulas") e confirmado via clarify Q4.
- A semântica do arraste do ícone é radial em tela: cursor mais longe do centro do fogo = escala maior; mais perto = menor (leitura direta da descrição do usuário).
- Ícone de escala, círculo-guia e alças existem apenas no Planejador; Play Show e Modo Teste não exibem elementos de edição.
- Camadas de áudio (feature 014) ignoram ambos os ajustes, assim como já ignoram a profundidade de partida.
- **Ponto de convergência com a 014-audio-layer (RESOLVIDO — 014 mesclada em `main`)**: o controle de profundidade de explosão por camada anexa-se aos controles de camada já existentes em `main` (chip `.tl-layer-depth-btn` + popover `.layer-depth-popover` em `src/ui/TimelineView.ts`, gate de camadas de áudio em L1673–L1681), com comportamento idêntico ao descrito nesta spec.
- A branch `015-burst-depth-explosion-scale` será cortada de `main` (que já contém a 014 mesclada) quando a feature for iniciada (T001).