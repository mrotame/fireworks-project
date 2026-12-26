# Feature Specification: Mapa de Calor de Explosões (Burst Heatmap)

**Feature Branch**: `020-burst-heatmap`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Mapa de área de calor. Precisamos de uma feature nova que gere um mapa de calor de onde os fogos mais explodem. Cores do frio ao quente (transparente → azul → roxo → amarelo → laranja → vermelho). Mapa global do início ao fim do show e mapa temporal localizado via seleção de fogos na timeline. Feature completa disponível via MCP."

## Clarifications

### Session 2026-12-26

- Q1 (FR-004): Em qual plano o mapa de calor deve ser projetado? → A: As duas vistas — frontal (largura × altura) e de topo (largura × profundidade) — com alternância na UI.
- Q2 (FR-008): Onde o overlay do mapa de calor deve estar disponível? → A: Somente no Planejador (builder), como toggle discreto sobre o palco.
- Q3 (FR-005): No mapa de calor global, fogos de camadas OCULTAS devem contribuir calor? → A: Por padrão, somente cues de camadas visíveis; com opção extra no modo mapa de calor para alternar entre "somente visíveis" e "todas as camadas" (inclusive ocultas).
- Q4 (FR-009): Qual tempo decide se um fogo participa de um filtro por janela temporal? → A: Tempo de detonação (início do bloco + tempo de subida resolvido) — o calor nasce da explosão.
- Q5 (FR-002): Explosões maiores devem contribuir mais calor? → A: Não — v1 conta 1 ponto por fogo (densidade = número de explosões).
- Q6 (FR-003): Quando todas as explosões visíveis estão isoladas, qual cor o centro de cada explosão deve mostrar? → A: Escala relativa ao máximo atual com piso mínimo — explosões isoladas ficam sempre frias (azul/roxo); só concentrações/sobreposições chegam a amarelo/laranja/vermelho.
- Q7 (FR-004): Como a vista de topo (largura × profundidade) deve ser exibida na tela do Planejador? → A: Painel/minimapa compacto translúcido sobre um canto do palco, com eixos rotulados (largura × profundidade), mantendo o céu visível atrás.
- Q8 (FR-004): Se o usuário girar ou mover a Câmera 3D no Planejador, como o mapa frontal deve se comportar? → A: Fixo no plano canônico de referência do palco (2D largura × altura), independente do giro da Câmera 3D — mantendo paridade exata com os dados do MCP.
- Q9 (FR-003): Rampa "muito fria" — áreas que deveriam ser quentes aparecem azuis (feedback do usuário 2026-12-26)? → A: Curva de sensibilidade SÓ na renderização (`rampIntensity` em `HeatmapOverlay.ts`): t ≤ 0.25 intacto (Q6 preservado — cue isolado segue frio) e acima dela amplificada 1,9×; stops da rampa re-tunados (amarelo desde ~0,42). Dados da grade e payload MCP inalterados (SC-002 intacto).
- Q10 (FR-007): O botão do dropdown desligar o mapa ao fechar? → A: Não — o botão apenas abre/fecha o painel; a ativação é uma linha própria "Mapa: Ativar / Desativar" DENTRO do painel, permitindo fechar o dropdown com o mapa ligado (mutua exclusão com os demais popovers mantida).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ver o mapa de calor global do show (Priority: P1)

O usuário termina de montar um show com dezenas de fogos distribuídos pelo céu e quer entender, num relance, onde as explosões estão concentradas. Ele ativa o toggle do mapa de calor no Planejador e vê uma sobreposição translúcida no palco: regiões onde vários fogos explodem ficam quentes (laranja/vermelho), regiões isoladas ficam frias (azul) e áreas sem nenhuma explosão permanecem transparentes, deixando o céu visível. Ele pode alternar entre a vista frontal (largura × altura, igual ao palco) e a vista de topo (largura × profundidade, mostrando a distribuição horizontal e a diferença de distância entre camadas).

**Why this priority**: É o valor central pedido pelo usuário — a leitura imediata da densidade de explosões do show inteiro. Sem o mapa global a feature não existe.

**Independent Test**: Criar um show com 10+ fogos em posições distintas, ativar o toggle do mapa de calor e verificar que as áreas de maior concentração aparecem em tons quentes e as vazias permanecem transparentes; alternar a vista frontal/topo muda a projeção corretamente.

**Acceptance Scenarios**:

1. **Given** um show com fogos em várias posições, **When** o usuário ativa o mapa de calor global na vista frontal, **Then** cada explosão contribui calor no ponto (largura × altura) onde detonaria e a escala de cores vai do transparente (sem calor) ao azul (frio) → roxo → amarelo → laranja → vermelho (mais quente).
2. **Given** o mesmo show, **When** o usuário alterna para a vista de topo, **Then** o mapa é projezionado em largura × profundidade, refletindo também as diferenças de distância (depth) entre camadas e fogos.
3. **Given** o mapa de calor ativado, **When** o usuário alterna o escopo de visibilidade, **Then** o mapa passa de "somente camadas visíveis" (padrão) para "todas as camadas (inclusive ocultas)" e vice-versa, recalculando a grade.
4. **Given** o mapa de calor ativado, **When** o usuário desativa o toggle, **Then** o palco volta ao estado normal sem nenhum resíduo visual.

---

### User Story 2 - Mapa temporal localizado via seleção na timeline (Priority: P1)

O usuário quer analisar apenas um trecho do show. Na timeline, ele arrasta o mouse sobre vários blocos de fogos em uma faixa (seleção múltipla já existente) e o mapa de calor passa a exibir somente as explosões dos fogos selecionados — permitindo ver, por exemplo, se todos os fogos de um mesmo momento caem na mesma região do céu ou se estão bem espalhados. Sem seleção ativa (ou com o toggle desligado), o mapa permanece no modo global.

**Why this priority**: É o segundo modo pedido explicitamente pelo usuário e usa a interação de seleção que já existe na timeline; entrega valor autônomo sobre o mapa global.

**Independent Test**: Selecionar 3 fogos próximos na timeline com o toggle ativo e verificar que o mapa exibe apenas 3 pontos de calor; limpar a seleção e verificar que volta ao modo global.

**Acceptance Scenarios**:

1. **Given** o toggle do mapa de calor ativo e vários blocos selecionados na timeline (marquee ou cliques), **When** a seleção muda, **Then** o mapa é recalculado para refletir apenas os fogos selecionados, na vista atualmente escolhida.
2. **Given** fogos selecionados, **When** o usuário limpa a seleção (clique fora / ESC), **Then** o mapa retorna ao comportamento global.
3. **Given** uma seleção que inclui blocos de camadas ocultas, **When** o mapa é exibido, **Then** os fogos selecionados continuam contribuindo calor (a seleção é explícita do usuário).

---

### User Story 3 - Consumo programático via MCP (Priority: P2)

Um agente integrador (via servidor MCP local do PyroLab) precisa da mesma informação visual em forma de dados: pedir o mapa de calor global do show, ou restrito a um conjunto de fogos/janela temporal, e receber a matriz de calor junto com metadados (resolução, escala, vista). Isso permite análises automatizadas (ex.: detectar regiões superlotadas) sem abrir o navegador.

**Why this priority**: Paridade declarada como requisito pelo usuário ("a feature completa precisa estar disponível via MCP"), mas depende do cálculo base das histórias 1 e 2.

**Independent Test**: Com o servidor MCP em execução, chamar a ferramenta de mapa de calor para um show de teste e validar que os dados retornados batem com o cálculo exibido no navegador para o mesmo show e seleção.

**Acceptance Scenarios**:

1. **Given** um show carregado na sessão MCP, **When** o agente solicita o mapa de calor global (ou restrito a ids de cue / janela de tempo), **Then** recebe a grade de calor com os mesmos parâmetros de cálculo que o app web usa.
2. **Given** uma solicitação MCP em vista inexistente ou parâmetros inválidos, **When** a ferramenta é chamada, **Then** retorna erro acionável indicando os valores aceitos.

---

### Edge Cases

- Show vazio (nenhum fogo): o toggle pode ficar disponível, mas o mapa permanece 100% transparente; nenhuma mensagem de erro é necessária além de um indicador discreto de "sem dados".
- Todos os fogos no mesmo ponto: a célula passa diretamente do azul ao topo da escala (vermelho), sem estouro de faixa.
- Seleção contendo apenas `Mine` (que explode na base) e outros fogos: o Mine conta no ponto do jato, na altura base.
- Camadas de áudio: blocos de áudio nunca contribuem calor (não são explosões).
- Fogos com `explosionScalePct` muito diferentes: cada cue contribui um ponto de calor; diferenças de escala NÃO alteram o peso da célula (decisão registrada em Assumptions — refinamento de ponderação fica fora do escopo v1 se o usuário não pedir).
- Janela temporal sem nenhum fogo dentro dela (modo por janela): mapa transparente, sem erro.
- Mapa ativado durante reprodução (Play Preview no Planejador): o cálculo é determinístico a partir da autoria (posição de detonação), não das partículas em voo — o overlay permanece estável e não pisca com o frame atual.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST calcular, para cada fogo do show, o ponto de detonação efetivo (posições horizontal, vertical e de profundidade resolvidas deterministicamente a partir da autoria: `launchX`, trajetória/balanço, seed e profundidades de projeto/camada), sem depender da simulação em tempo real.
- **FR-002**: O sistema MUST acumular calor em uma grade espacial 2D a partir dos pontos de detonação, com peso igual por foguete (1 por cue) na versão v1 — `explosionScalePct` e tipo de fogo NÃO ponderam o calor.
- **FR-003**: O sistema MUST mapear a intensidade da grade para a escala de cores fixa: transparente (zero calor) → azul (frio) → roxo → amarelo → laranja → vermelho (mais quente), na ordem informada pelo usuário, usando normalização relativa ao máximo atual com piso mínimo explícito (`normMax = max(maxHeat, 4 × picoDeUmCueIsolado)`, de forma que uma explosão isolada fique em `≤ 0,25`, no trecho frio azul/roxo, e apenas concentrações/sobreposições equivalentes a ~3–4+ fogos atinjam laranja/vermelho).
- **FR-004**: O sistema MUST oferecer duas vistas com alternância na UI: frontal (largura × altura, sobreposta ao palco do Planejador e sempre fixada no plano canônico de referência 2D, independente da posição/ângulo da Câmera 3D, garantindo paridade com o MCP) e de topo (largura × profundidade, exibida como painel/minimapa compacto translúcido em um canto do palco com eixos rotulados, mantendo o céu visível atrás).
- **FR-005**: O sistema MUST gerar o mapa global cobrindo do início ao fim do show, com escopo padrão "somente camadas visíveis" e uma opção extra no modo mapa de calor para alternar entre "somente visíveis" e "todas as camadas (inclusive ocultas)" — essa opção vale para as duas vistas e tem paridade no MCP.
- **FR-006**: O sistema MUST gerar um mapa temporal localizado restrito aos fogos atualmente selecionados na timeline (seleção múltipla existente); quando não houver seleção, o mapa opera no modo global.
- **FR-007**: O sistema MUST recalcular o mapa de forma determinística e responsiva whenever a autoria muda (adicionar/mover/excluir fogos), a seleção muda ou a vista é alternada.
- **FR-008**: O overlay do mapa de calor MUST estar disponível somente no Planejador (builder), como toggle discreto que não polui a interface minimalista; Modo Teste e Apresentação não exibem o mapa.
- **FR-009**: O sistema MUST expor a funcionalidade completa via servidor MCP local: solicitação do mapa de calor global e restrito (por ids de cue e/ou janela temporal — filtro pela detonação: início do bloco + subida resolvida, Q4), retornando grade + metadados (resolução, escala normalizada, vista, escopo de visibilidade) com paridade de cálculo com o app web; erros devem ser acionáveis.
- **FR-010**: Blocos de camadas de áudio MUST ser ignorados por todos os modos do mapa de calor.
- **FR-011**: O toggle e o estado da vista ativa MUST respeitar o recolhimento padrão da HUD (drag da barra tracejada / Câmera 3D) — sem controles flutuantes residuais nesses modos.

### Key Entities

- **Ponto de Detonação (Burst Point)**: posição efetiva de explosão de um cue (horizontal, altura, profundidade), derivada deterministicamente da autoria; a unidade de entrada do mapa.
- **Grade de Calor (Heatmap Grid)**: matriz 2D de intensidades acumuladas por célula, com resolução e extensão definidas pelo cálculo (não persistida no projeto).
- **Vista (View Mode)**: enum frontal/topo que define o plano de projeção (largura × altura vs largura × profundidade).
- **Escopo (Scope)**: global (show inteiro) ou seleção (conjunto explícito de cues da timeline / janela temporal via MCP).
- **Escala de Cores**: rampa fixa transparente → azul → roxo → amarelo → laranja → vermelho ligada à intensidade normalizada.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com um show de 200 fogos, o mapa global (qualquer vista) é exibido em menos de 100 ms após ativar o toggle ou alterar seleção/vista — sem frame perdido perceptível na edição.
- **SC-002**: Para o mesmo show e mesmo escopo, os dados obtidos via MCP correspondem bit a bit à grade calculada pelo app web (paridade total de cálculo).
- **SC-003**: 100% das áreas sem explosão permanecem transparentes em todas as vistas (o céu e o palco permanecem legíveis sob o overlay).
- **SC-004**: O usuário identifica corretamente, em teste prático com 5 usuários, a região de maior concentração de fogos olhando apenas o mapa global, em menos de 5 segundos por pessoa.
- **SC-005**: Alternar seleção/vista/toggle 20 vezes seguidas não produz vazamento visual (nenhum resíduo do overlay após desligar) nem degradação mensurável de FPS no Planejador.

## Assumptions

- Cada foguete contribui peso 1 à célula; `explosionScalePct`, tipo de fogo e quantidade de partículas NÃO ponderam o calor na v1 (decisão Q5 — refinamento de ponderação é extensão futura).
- Escopo padrão do mapa global é "somente camadas visíveis", com opção de alternar para "todas as camadas" (decisão Q3); a seleção explícita na timeline também ignora visibilidade de camada (cenário US2).
- A resolução da grade e o tamanho de célula são decisão de implementação (Phase 0), fixos por vista, sem configuração pelo usuário na v1.
- O overlay é 100% visual de autoria: não entra na simulação, no áudio, no `.fw` nem em undo/redo (estado efêmero de UI, fora do histórico).
- O toggle vive junto aos controles existentes do Planejador (barra superior / controles de palco), seguindo o estilo minimalista e discreto do app; a localização exata é decisão de plano.
- Paridade MCP exige que o cálculo puro do mapa more na camada de domínio compartilhada (`src/show/`), testável em Vitest, sem DOM nem Three.js — convenção estabelecida do repositório.
- A feature não cria ferramenta nova além da necessária (contagem atual de tools MCP: 19); se uma tool for acrescida, a contagem e os gates do repo são atualizados no mesmo lote.