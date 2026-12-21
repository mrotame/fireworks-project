# Feature Specification: Vidro Fumê v2 e Correção de Bugs de UI

**Feature Branch**: `007-smoked-glass-ui-bugfixes`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Corrigir a UI com base em SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md (revisão): calibrar o tema Smoked Glass Pro v2 (painéis realmente translúcidos, sem 'borrão preto' na paleta de cores) e corrigir 5 bugs funcionais (A–E) do planejador."

> Documento de referência do revisor: [SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md](../../SPEC_UI_E_BUGFIXES_SMOKED_GLASS_V2.md). Ele contém a calibração numérica sugerida e as correções propostas; esta spec descreve o **comportamento esperado** e serve de base para o plano técnico.

## Clarifications

### Session 2026-12-21

- Q: Ao soltar um clipe sobre camada recolhida, ele fica na faixa atual com o novo horário, o movimento é cancelado, ou a camada expande? → A: Permanece na faixa atual e o horário acompanha o ponteiro normalmente.
- Q: Clicar no seletor de cor livre do inspetor muda o bloco na hora ou só após escolher cor? → A: Muda na hora para cor livre com o valor atual do seletor, mesmo se fechar sem escolher.
- Q: Início colidente no inspetor: reverter em silêncio, avisar ou ajustar? → A: Reverter o campo e mostrar toast discreto explicando a recusa.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Painéis de vidro fumê translúcido legível (Priority: P1)

Ao montar um show, o usuário vê a barra superior, a biblioteca lateral e a timeline como painéis de vidro fosco escuro e translúcido, através dos quais se percebe o brilho e a cor das explosões atrás deles, com borda e reflexo superior sutis mas nítidos. A seção de seleção de cores deixa de parecer um bloco preto opaco e passa a ser uma superfície clara e translúcida.

**Why this priority**: É o problema mais visível: a HUD hoje parece quase preta sólida, perdendo a identidade de vidro e o contraste entre camadas de interface.

**Independent Test**: Abrir o planejador com fogos ativos no céu e verificar visualmente os três painéis e a paleta de cores, sem depender dos demais bugs.

**Acceptance Scenarios**:

1. **Given** o planejador aberto com explosões coloridas atrás dos painéis, **When** o usuário observa a barra superior, a biblioteca e a timeline, **Then** a luz/cor das explosões é perceptível de forma difusa através deles e cada painel tem borda e reflexo superior visíveis.
2. **Given** a biblioteca lateral aberta, **When** o usuário olha a seção de cores, **Then** ela aparece como superfície translúcida clara com borda definida, e não como bloco preto.
3. **Given** a timeline aberta, **When** o usuário observa o corpo das faixas, **Then** a opacidade efetiva do conjunto painel+faixas não é substancialmente maior que a do restante da HUD (sem empilhamento opaco).
4. **Given** o cursor sobre um item da lista de fogos, **When** ocorre o hover, **Then** o item ganha apenas realce de fundo, sem moldura/caixa aninhada.
5. **Given** a telemetria de depuração ativa, **When** exibida, **Then** seu visual é coerente com o tema neutro translúcido.

---

### User Story 2 - Seleção correta de cor livre (Priority: P1)

O usuário escolhe "cor livre" tanto na biblioteca lateral quanto no inspetor de um bloco da timeline. Clicar no seletor de cor livre ativa o modo livre sem corromper a cor atual do bloco ou do estado global.

**Why this priority**: Hoje o clique no inspetor pode gravar uma cor inválida no bloco (corrupção de dado autoral, inclusive persistida no `.fw`).

**Independent Test**: Selecionar um bloco, clicar no seletor de cor livre do inspetor, fechar sem alterar; repetir na sidebar.

**Acceptance Scenarios**:

1. **Given** um bloco selecionado com cor química, **When** o usuário clica no seletor de cor livre do inspetor (mesmo sem mudar o valor), **Then** o bloco passa a usar o modo de cor livre com o valor exibido, e a cor nunca fica indefinida/inválida.
2. **Given** a biblioteca lateral, **When** o usuário abre e fecha o seletor de cor livre sem alterar o valor, **Then** o modo "cor livre" fica selecionado.
3. **Given** um bloco no inspetor, **When** o usuário clica em uma cor da paleta, **Then** a cor do bloco muda para ela normalmente.

---

### User Story 3 - Arrastar clipes sem entrar em camada recolhida (Priority: P2)

Ao arrastar um clipe verticalmente sobre uma camada recolhida, o clipe não é movido para uma faixa oculta.

**Why this priority**: Evita "sumiço" aparente de fogos para dentro de áreas invisíveis.

**Independent Test**: Recolher uma camada, arrastar um clipe de outra camada sobre seu cabeçalho e soltar.

**Acceptance Scenarios**:

1. **Given** uma camada recolhida, **When** o usuário arrasta um clipe sobre ela e solta, **Then** o clipe permanece em sua faixa atual e seu horário acompanha a posição horizontal do ponteiro normalmente (sem cancelar o movimento nem expandir a camada).
2. **Given** uma camada expandida, **When** o usuário arrasta um clipe sobre uma de suas faixas, **Then** o clipe é movido para aquela faixa como antes.

---

### User Story 4 - Estiramento reversível do clipe (Priority: P2)

Ao comprimir um clipe até o mínimo (0,6 s) e esticá-lo de volta na mesma operação de arraste, a proporção original entre subida e explosão/partículas é restaurada.

**Why this priority**: Evita perda silenciosa da proporção autoral do pico durante edição contínua.

**Independent Test**: Arrastar a borda direita de um clipe com subida até o mínimo e de volta ao tamanho inicial; comparar pico antes/depois.

**Acceptance Scenarios**:

1. **Given** um clipe com subida, **When** o usuário comprime até 0,6 s e estica de volta ao tamanho original sem soltar o mouse, **Then** subida e partículas voltam às durações originais (tolerância de arredondamento de 0,01 s).
2. **Given** qualquer clipe, **When** redimensionado por outras vias (inspetor, MCP), **Then** o comportamento atual é preservado.

---

### User Story 5 - Campo de início do inspetor reflete valor válido (Priority: P3)

Se o usuário digita no inspetor um tempo de início que colide com outro clipe da mesma faixa, o campo volta a exibir o tempo válido atual.

**Why this priority**: Evita confusão entre o que o campo mostra e o que está de fato no show.

**Independent Test**: Digitar um início colidente no campo e confirmar.

**Acceptance Scenarios**:

1. **Given** um clipe selecionado, **When** o usuário digita um início que colide e confirma, **Then** o clipe não se move, o campo mostra o início real atual e um toast discreto informa que o horário está ocupado por outro bloco na faixa.
2. **Given** um início válido, **When** confirmado, **Then** o clipe se move e o campo mostra o novo valor.

---

### Edge Cases

- Cor livre clicada em bloco que já é "livre": mantém o valor atual, sem alterações indevidas.
- Arraste de clipe sobre área fora de qualquer linha: comportamento atual preservado (primeira faixa).
- Estiramento em clipe sem fase de subida (ex.: Mine): proporção não se aplica; comportamento atual.
- Compressão até 0,6 s e soltura ali: duração final respeita mínimo; reabrir arraste usa nova proporção a partir do estado soltado.
- Valor não numérico ou vazio no campo de início: o campo reverte ao valor atual.
- Modos Teste e Apresentação: visibilidade e estrutura de HUD inalteradas.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Os painéis da HUD (barra superior, biblioteca, timeline, popovers) MUST ser apresentados como vidro fumê escuro translúcido, com borda e reflexo superior perceptíveis e transparência suficiente para ver o brilho do céu atrás.
- **FR-002**: O corpo das faixas da timeline MUST NOT acrescentar camada que torne o painel substancialmente mais opaco que os demais.
- **FR-003**: A seção de cores da biblioteca MUST ter superfície translúcida clara com borda definida, sem aspecto de bloco preto.
- **FR-004**: O hover de itens da lista de fogos MUST realçar apenas o fundo, sem alterar a borda.
- **FR-005**: Cores de destaque residuais (marca, badges, ícones, ghosts de arraste) MUST usar a cor de destaque única do tema.
- **FR-006**: A telemetria de depuração MUST adotar visual neutro translúcido e continuar posicionada acima da timeline.
- **FR-007**: Clicar no seletor de cor livre do inspetor MUST mudar imediatamente o bloco para o modo livre com o valor atual do seletor (mesmo se fechado sem escolher nova cor) e MUST NOT gravar cor indefinida.
- **FR-008**: Clicar no seletor de cor livre da biblioteca MUST selecionar o modo "cor livre", mesmo sem alterar o valor.
- **FR-009**: Clicar em cores da paleta do inspetor MUST continuar alterando a cor do bloco.
- **FR-010**: Arrastar um clipe sobre uma camada recolhida MUST manter o clipe em sua faixa atual, aplicando normalmente a mudança de horário; a camada NÃO é expandida automaticamente.
- **FR-011**: Durante um arraste contínuo de estiramento, a proporção subida/partículas MUST ser calculada a partir do estado no início do arraste, tornando compressão e estiramento reversíveis.
- **FR-012**: Redimensionamentos fora do arraste da borda (inspetor, MCP, testes) MUST manter o comportamento atual.
- **FR-013**: O campo de início do inspetor MUST refletir sempre o início real do clipe após confirmar, revertendo em caso de colisão e exibindo um toast discreto explicando a recusa (ex.: "Horário ocupado por outro bloco nesta faixa").
- **FR-014**: A mudança MUST preservar dimensões estruturais, posicionamento dos painéis, regras de visibilidade por modo, identificadores/classes do DOM e MUST NOT alterar engine, áudio ou servidor MCP.
- **FR-015**: A mudança MUST NOT adicionar fontes ou bibliotecas externas e MUST manter o app 100% offline.

### Key Entities

- **Tema visual (Vidro Fumê)**: conjunto de tokens de superfície, borda, sombra e desfoque que define a aparência dos painéis.
- **Bloco (cue)**: fogo na timeline com cor (química ou livre), início, duração e proporção subida/partículas.
- **Camada recolhida**: camada cujas faixas estão ocultas e não aceitam clipes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em revisão visual com fogos ativos, 100% dos painéis principais mostram luz do céu através deles, sem nenhum bloco interno percebido como preto sólido.
- **SC-002**: 0 casos em que clicar no seletor de cor livre resulta em cor de bloco inválida (verificado em 20 cliques consecutivos nos dois locais).
- **SC-003**: 0 clipes movidos para camada recolhida em 10 tentativas de arraste sobre ela.
- **SC-004**: Comprimir até 0,6 s e esticar de volta restaura subida e partículas com diferença ≤ 0,01 s.
- **SC-005**: Em 100% das tentativas de início colidente, o campo mostra o início real após confirmar.
- **SC-006**: Build e suíte de testes existentes concluem sem erros e sem regressão em modos Teste e Apresentação.

## Assumptions

- Os valores numéricos de calibração e as correções do documento do revisor são a referência de aceitação visual/comportamental; detalhes de implementação ficam para `/speckit-plan`.
- Não há mudança no formato `.fw` nem em ferramentas MCP; a assinatura de redimensionamento ganha apenas um parâmetro opcional compatível.
- Layout responsivo e dimensões estruturais atuais permanecem inalterados.
- "Verificação visual" é feita por inspeção humana em navegador desktop moderno.
- Idioma da interface permanece pt-BR.
