# Feature Specification: Camadas como Faixas com Miniatura Visual e Seleção Explícita para Cópia

**Feature Branch**: `013-layer-snapshot-selection` (criada a partir de `012-clipboard-layer-tabs` em 2026-12-23 — a 012 ainda não foi mesclada em `main` e esta feature retrabalha diretamente seus artefatos: a barra de camadas e o gatilho do `Ctrl+C` de camada inteira)

**Instrução de Branch**: TODO o desenvolvimento desta feature DEVE acontecer na branch `013-layer-snapshot-selection`. Não implementar nem commitar código da feature diretamente na `main`; esta spec e seus artefatos derivados (plano, tarefas, checklists, contratos) pertencem a essa branch.

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "Temos uma mudança a fazer. 1 - O modo de cabadas está funcionando como abas. Mas não era no sentido literal. Eu queria que as camadas fossem visualmente igual as faixas. Com um quadradinho que serve como um snapshot visual da timeline para identificação rapida entre as camadas. Com isso, o ctrl+c da camada toda não serviria quando nenhum elemento estivesse selecionado, mas sim quando a camada estivesse selecioanda (ultimo click tivesse sido na camada, ela fica destacada. Clicou em outro lugar ou selecionou outro elemento, a camada desseleciona, a borda dela fica mais opaca e o ctrl+c não copia mais a camada. Seria como se clicar na camada fosse igual a clicar em uma pasta no windows. Se eu clico em outro arquivo ou em uma parte vazia da tela, a pasta não está mais selecionada pelo windows e o ctrl+c não afeta mais ela)"

## Clarifications

### Session 2026-12-23

- Q1 (FR-006, FR-009): Quando o usuário clica no tab de uma camada tendo elementos já selecionados na timeline, a seleção de elementos deve ser limpa para que o Ctrl+C seguinte copie a camada (analogia pasta do Windows)? → A: Sim — clicar na camada é exclusivo: limpa a seleção de elementos, destaca a camada e o Ctrl+C seguinte copia a camada inteira.
- Q2 (FR-002): Ao mudar a duração total do show (configurações do projeto), as miniaturas das camadas devem reescalar imediatamente para o novo eixo de tempo global? → A: Sim — a miniatura reflete sempre o eixo global vigente e reescala quando a duração do show muda.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Identificação rápida de camadas por miniatura visual (Priority: P1)

O usuário trabalha em um show com várias camadas na barra do Planejador (construída pela 012). Hoje cada camada é representada apenas por um item de texto (aba); para saber o conteúdo de uma camada ele precisa ativá-la e ler a timeline. Com esta feature, cada camada passa a ser representada visualmente como uma faixa: um item compacto contendo o nome da camada e um "quadradinho" — uma miniatura (snapshot) do conteúdo temporal dessa camada, com os elementos posicionados proporcionalmente no tempo e na cor correspondente. O usuário identifica "qual camada é qual" pelo desenho da miniatura (ex.: uma camada densa concentrada no fim, uma camada rasteira no início, uma camada esparsa) sem precisar ativar cada uma. A miniatura acompanha edições em tempo real: criar, mover, redimensionar, excluir, colar, desfazer — o snapshot da camada afetada reflete a mudança imediatamente.

**Why this priority**: é a dor declarada do usuário ("não era no sentido literal" das abas): com dezenas de camadas, a identificação só por nome/texto obriga ativar uma a uma para conferir conteúdo; a miniatura dá identificação instantânea, que é o objetivo explícito do pedido.

**Independent Test**: montar um show com 5+ camadas de conteúdos distintos (densa, rasteira, finale no fim, esparsa etc.); confirmar que cada item da barra exibe nome + miniatura coerente com seu conteúdo; editar elementos (mover/criar/excluir/desfazer) e confirmar a atualização imediata da miniatura correspondente; confirmar que camada vazia e camada oculta renderizam estados discretos próprios — tudo sem precisar abrir o plano de outra camada.

**Acceptance Scenarios**:

1. **Given** um show com 5 camadas de conteúdos visivelmente distintos, **When** o usuário observa a barra de camadas sem clicar em nada, **Then** cada camada exibe nome + miniatura refletindo seu conteúdo temporal (posição e cor dos elementos), permitindo identificá-las sem ativá-las.
2. **Given** elementos distribuídos entre 0s e 60s de um show, **When** a miniatura de uma camada é renderizada, **Then** cada elemento aparece como uma marca posicionada proporcionalmente no eixo de tempo global do show (mesma correspondência horizontal da timeline) e com largura proporcional à sua duração.
3. **Given** a camada ativa "Final", **When** o usuário move/cria/exclui um elemento ou desfaz a ação, **Then** a miniatura de "Final" reflete o novo estado imediatamente após a ação concluir (nenhum snapshot desatualizado).
4. **Given** uma camada sem elementos, **When** renderizada na barra, **Then** sua miniatura exibe um estado vazio discreto (sem marcas), distinguível de uma camada com conteúdo.
5. **Given** uma camada oculta (olhinho desligado), **When** renderizada na barra, **Then** a miniatura segue o esmaecimento e o badge já existentes para camadas ocultas (convenção da 012 preservada).
6. **Given** edições vindas de outro meio (colagem em lote, coreografia, ponte MCP/bridge, abertura de `.fw`), **When** concluídas, **Then** as miniaturas das camadas afetadas também refletem o estado novo.
7. **Given** um show com duração total de 60s e camadas com miniaturas renderizadas, **When** o usuário altera a duração total do show nas configurações do projeto (ex.: para 120s), **Then** as miniaturas de todas as camadas reescalam imediatamente para o novo eixo global (as marcas mantêm a posição temporal real dos elementos).

---

### User Story 2 - Seleção explícita de camada no Ctrl+C, no modelo de pasta do Windows (Priority: P1)

Hoje (012), com nenhum elemento selecionado, o `Ctrl+C` copia a camada ativa inteira — o usuário pode copiar uma camada sem perceber. Com esta feature, a cópia de camada inteira passa a exigir seleção explícita da camada, como selecionar uma pasta no Windows: o último clique ter sido na camada. Clicar em uma camada a destaca (seleciona e a torna ativa). Clicar em outro lugar (área vazia da timeline, céu/palco, qualquer outro ponto da interface) ou selecionar um elemento (bloco) desseleciona a camada — o item perde o destaque e a borda volta ao aspecto discreto — e o `Ctrl+C` deixa de copiá-la. Com nada selecionado (nem elemento, nem camada), o `Ctrl+C` não copia nada e dá um retorno discreto de que não há conteúdo para copiar. A seleção de camada é sempre no máximo uma e implica camada ativa; a navegação por teclado (`‹` `›`, `Ctrl+PageUp/PageDown`, `Alt+1..9`) e a criação de nova camada também selecionam a camada de destino. O conteúdo da cópia de camada inteira e o comportamento do `Ctrl+V` permanecem exatamente como na 012 (nova camada criada após a ativa, identificadores regenerados etc.) — muda apenas o gatilho.

**Why this priority**: é a correção comportamental pedida ("o ctrl+c da camada toda não serviria quando nenhum elemento estivesse selecionado, mas sim quando a camada estivesse selecionada"): elimina a cópia acidental/inesperada de camada inteira e torna o alvo do `Ctrl+C` explícito e previsível, seguindo a analogia direta do usuário (pasta no Windows).

**Independent Test**: com um show de várias camadas: (a) clicar numa camada → destaque; `Ctrl+C` sem seleção de elementos → cópia da camada inteira (toast como na 012); `Ctrl+V` → nova camada idêntica após a ativa. (b) clicar em área vazia → camada desseleciona (borda discreta), permanece ativa; `Ctrl+C` → nada copiado + feedback discreto. (c) clicar num bloco → elemento selecionado, camada desselecionada; `Ctrl+C` → copia o(s) elemento(s). (d) `Esc`/clique fora → limpa seleção; abrir `.fw` → nada selecionado.

**Acceptance Scenarios**:

1. **Given** nenhum elemento selecionado, **When** o usuário clica na camada "Final" da barra, **Then** "Final" torna-se a camada ativa e fica visualmente destacada (selecionada), e um `Ctrl+C` em seguida copia a camada inteira com o toast existente ("Camada 'Final' copiada.").
2. **Given** a camada "Final" selecionada (e ativa), **When** o usuário clica em uma área vazia da timeline (ou em qualquer outro lugar fora da barra de camadas), **Then** a camada é desselecionada — o item perde o destaque e volta à borda discreta — mas permanece como camada ativa (sua timeline continua exibida), e um `Ctrl+C` em seguida não copia nada, exibindo feedback discreto.
3. **Given** a camada selecionada, **When** o usuário clica em um bloco (elemento), **Then** o bloco torna-se selecionado como elemento (comportamento 012), a camada é desselecionada, e o `Ctrl+C` passa a copiar o(s) elemento(s) selecionado(s) — nunca a camada.
4. **Given** nada selecionado (sem elementos e sem camada), **When** o usuário pressiona `Ctrl+C`, **Then** nada é gravado na área de transferência e um aviso discreto (não bloqueante) informa que não há conteúdo selecionado para copiar.
5. **Given** a camada "Abertura" ativa e selecionada, **When** o usuário pressiona `Ctrl+PageDown` (ou clica em `›`), **Then** a próxima camada torna-se ativa E selecionada (o destaque acompanha a navegação).
6. **Given** uma camada selecionada, **When** o usuário pressiona `Esc`, **Then** a seleção de camada é limpa (juntamente com qualquer seleção de elementos, conforme 012), e o `Ctrl+C` volta ao caso "nada selecionado".
7. **Given** uma camada foi copiada (cenário 1), **When** o usuário cola com `Ctrl+V`, **Then** o resultado é o mesmo da 012: nova camada independente criada após a camada ativa, com todas as faixas, elementos e configurações (nome, visibilidade, profundidade própria) e identificadores regenerados; a camada de origem permanece intacta.
8. **Given** elementos selecionados na timeline de uma camada, **When** o usuário clica no tab de uma camada (a ativa ou outra), **Then** a seleção de elementos é limpa, a camada clicada torna-se ativa E destacada (selecionada), e um `Ctrl+C` em seguida copia a camada inteira — não os elementos antes selecionados.

---

### Edge Cases

- **Excluir a camada selecionada** (menu contextual 012): a seleção é limpa — não fica "seleção órfã"; a camada ativa passa a seguir a convenção existente da 012 para exclusão da camada ativa.
- **Renomear a camada selecionada** (duplo clique, 012): a seleção é mantida durante e depois do rename; o nome no item atualiza.
- **Reordenar camadas arrastando** (012 FR-026): a seleção acompanha a identidade da camada arrastada para a nova posição; um arrasto cancelado (`Esc`/drop fora) mantém o estado anterior.
- **Clique direito em um item de camada**: abre o menu contextual (012) E seleciona a camada (na analogia Windows, o clique droite em pasta não selecionada a seleciona).
- **Camada oculta (olhinho desligado)**: pode ser selecionada e copiada normalmente; a miniatura segue o esmaecimento/badge existentes.
- **Mostrar/ocultar via menu durante a seleção**: a seleção é mantida.
- **Camada com centenas de elementos ou show de vários minutos**: a miniatura permanece utilizável para identificação (marcas com visibilidade mínima); o tratamento visual de densidade extrema é decisão de design do plano, não da spec.
- **Desfazer (`Ctrl+Z`)**: a seleção de camada não entra no histórico de undo (estado de visão fora do histórico, convenção 012) — `Ctrl+Z` não restaura nem limpa seleção por si só; porém se o undo excluir a camada selecionada, aplica-se o primeiro caso órfão acima.
- **Abrir/criar show** (`.fw` v1–v7 ou novo): nenhuma camada vem selecionada; a aba ativa segue a convenção existente (aba ativa persistida pela 012).
- **Modo Teste e Apresentação (play-show)**: a barra de camadas está recolhida nesses modos; entrar neles envolve clique fora da barra → desseleciona; ao voltar ao Planejador, nenhuma camada vem selecionada.
- **Mais camadas do que a largura permite**: o scroll horizontal com rótulos completos e o auto-scroll até a camada ativa/selecionada (012 FR-024) permanecem válidos para os itens no novo formato.
- **Clique em outro elemento da interface** (barra superior, sidebar, céu/palco 3D, inspetor): desseleciona a camada ("clicou em outro lugar"), sem disparar outras ações além das já existentes para cada alvo de clique.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A barra de camadas do Planejador (012) MUST representar cada camada visualmente como uma faixa: um item compacto contendo o nome da camada e uma miniatura ("quadradinho") com o snapshot do conteúdo temporal dessa camada.
- **FR-002**: A miniatura MUST retratar os elementos da camada como marcas posicionadas proporcionalmente no eixo de tempo global do show (mesma correspondência horizontal da timeline), com largura proporcional à duração de cada elemento e cor representativa da cor efetiva do elemento (paleta escolhida/cor customizada). A miniatura MUST refletir sempre o eixo global vigente: ao mudar a duração total do show, as miniaturas de todas as camadas MUST reescalar imediatamente.
- **FR-003**: A miniatura de uma camada MUST ser recalculada e exibida imediatamente após qualquer alteração do conteúdo dessa camada por qualquer meio: criação, movimentação, redimensionamento, exclusão, cópia/colagem, duplicação, coreografias, edições via ponte MCP/bridge, desfazer/refazer e abertura de show (`.fw`).
- **FR-004**: Camada sem elementos MUST exibir miniatura em estado vazio discreto (sem marcas); camada oculta (olhinho desligado) MUST manter o esmaecimento e o badge já existentes na barra, aplicados também à miniatura (convenção 012).
- **FR-005**: A barra MUST preservar integralmente as funcionalidades da 012: navegação `‹` `›` e atalhos (`Ctrl+PageUp/PageDown`, `Alt+1..9`), botão "+", scroll horizontal com rótulos completos e auto-scroll até a camada ativa (FR-024 da 012), reordenação por arrasto com indicador de inserção (FR-026), renomear com duplo clique e menu contextual (renomear/mostrar-ocultar/duplicar/excluir). As convenções de acessibilidade e foco de teclado já existentes na barra são preservadas.
- **FR-006**: Clicar em um item de camada MUST ativá-la E selecioná-la, exibindo um destaque visual persistente enquanto selecionada, claramente distinguível do estado não selecionado (borda/aspecto discreto). A seleção de camada é exclusiva: clicar em um item de camada MUST também limpar qualquer seleção de elementos pré-existente (analogia Windows — pasta e arquivo não permanecem selecionados simultaneamente).
- **FR-007**: A seleção de camada MUST ser limpa (o item perde o destaque e volta ao aspecto discreto) quando o usuário: (a) clicar fora da barra de camadas — área vazia da timeline, céu/palco ou qualquer outro ponto da interface; (b) selecionar um elemento (bloco) na timeline; ou (c) pressionar `Esc`. A camada desselecionada MUST permanecer ativa (continua sendo a exibida na timeline), salvo se outra camada foi ativada no mesmo gesto.
- **FR-008**: Sem seleção de elementos, o `Ctrl+C` MUST copiar a camada inteira SOMENTE quando houver camada selecionada; caso contrário MUST NOT copiar nada e MUST exibir feedback discreto não bloqueante informando que não há conteúdo selecionado para copiar. Esta regra refina o gatilho da 012 FR-018: de "sem seleção de elementos" para "camada selecionada".
- **FR-009**: Com seleção de elementos, o `Ctrl+C` MUST manter o comportamento da 012 (copiar os elementos selecionados); a seleção de elementos tem precedência sobre a seleção de camada, e selecionar um elemento desseleciona a camada (FR-007). As duas seleções são mutuamente exclusivas nos dois sentidos: clicar em camada limpa a seleção de elementos (FR-006) e selecionar elemento limpa a seleção de camada.
- **FR-010**: O conteúdo da cópia de camada inteira (nome, visibilidade, profundidade própria, faixas, estrutura elemento→faixa) e o comportamento do `Ctrl+V` (nova camada independente criada após a camada ativa, identificadores regenerados, tempos absolutos preservados) MUST permanecem exatamente como definidos na 012 (FR-018/FR-019) — esta feature altera apenas o gatilho de cópia.
- **FR-011**: Gestos que ativam uma camada por intenção direta do usuário MUST também selecioná-la: navegação `‹` `›`, `Ctrl+PageUp/PageDown`, `Alt+1..9`; botão "+" (nova camada); colagem de cópia de camada inteira quando resultar em camada ativa; e clique direito em um item de camada (além de abrir o menu contextual da 012).
- **FR-012**: A seleção de camada é um estado de visão transitório: no máximo uma camada selecionada por vez, sempre a camada ativa (invariante "selecionada ⇒ ativa"). Ela não é persistida em `.fw` (o formato permanece v7, sem campos novos) nem integra o histórico de undo (estado de visão fora do histórico, convenção 012). Ao abrir ou criar um show, nenhuma camada vem selecionada.
- **FR-013**: As miniaturas MUST ser derivadas exclusivamente dos dados existentes do show (elementos, tempos, durações e cores): nenhum dado novo é gravado no `.fw` e nenhuma ferramenta MCP nova é introduzida; o contrato da ponte local (bridge) não muda, e a seleção de camada não é exposta pelo `inspect_show` nem replicada via MCP/bridge.

### Key Entities *(include if feature involves data)*

- **Camada (layer)**: entidade existente da 012; passa a ter dois estados visuais ortogonais — *ativa* (a que exibe faixas na timeline) e *selecionada* (destacada, alvo do `Ctrl+C` de camada inteira). Toda camada selecionada é ativa; nem toda camada ativa está selecionada.
- **Miniatura (snapshot) da camada**: representação visual derivada do conteúdo temporal da camada — marcas posicionadas no eixo de tempo global, largura proporcional à duração e cor efetiva de cada elemento. Recalculada a cada alteração de conteúdo ou da duração total do show; não é persistida.
- **Seleção de camada**: estado de visão transitório (0 ou 1 camada; implica ativa); limpa por clique fora, seleção de elemento, `Esc` ou exclusão da camada; fora do histórico de undo e fora do `.fw`.
- **Seleção de elementos (012)**: seleção de blocos na timeline; tem precedência sobre a seleção de camada para o `Ctrl+C`; as duas seleções são mutuamente exclusivas — selecionar um elemento desseleciona a camada e clicar em um item de camada limpa a seleção de elementos.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com 10+ camadas de conteúdos distintos no show, o usuário identifica e clica na camada pretendida em até 3 segundos usando apenas nome + miniatura, sem precisar ativá-las uma a uma para conferir conteúdo.
- **SC-002**: Em 100% das validações, toda alteração de conteúdo (criar/mover/redimensionar/excluir/colar/duplicar/coreografia/ponte `.fw`/desfazer-refazer) é refletida na miniatura da camada afetada imediatamente após a ação concluir — nenhum snapshot desatualizado observado.
- **SC-003**: Em testes do fluxo de cópia: 0 ocorrências de `Ctrl+C` gravando camada inteira na área de transferência sem que haja camada selecionada (alvo explícito), e 100% dos ciclos "clicar na camada → `Ctrl+C` → `Ctrl+V`" produzem a nova camada idêntica esperada pela 012.
- **SC-004**: O usuário completa o ciclo de cópia e colagem de uma camada inteira (clicar na camada, `Ctrl+C`, colar com `Ctrl+V`) em menos de 5 segundos, sem passos ou confirmações adicionais.
- **SC-005**: Todas as funcionalidades da barra de camadas construídas pela 012 (reordenar, renomear, mostrar/ocultar, duplicar, excluir, scroll, auto-scroll, atalhos de navegação) continuam operacionais após a mudança, com zero regressões na suíte de verificação do projeto.
- **SC-006**: Após salvar e reabrir um `.fw`, o conteúdo do show é 100% preservado e nenhuma camada vem selecionada (estado transitório novo), com a aba ativa seguindo a convenção existente.

## Assumptions

- **Interpretação do pedido** ("camadas visualmente iguais às faixas"): os itens da barra de camadas existente (canto inferior direito, construída pela 012) são reformulados para o formato de mini-faixa com miniatura; as camadas NÃO migram para dentro do dock da timeline e o modelo "uma camada ativa por vez" da 012 é preservado. O nível de detalhe da miniatura (faixa única compacta vs. linhas por faixa) e o estilo visual exato são decisões de design para o `/speckit-plan`; o requisito inegociável é a identificação rápida pelo conteúdo temporal.
- A miniatura usa o eixo de tempo global do show (mesma correspondência horizontal da timeline), para que a posição na miniatura coincida com a posição real dos elementos; as cores refletem a cor efetiva de cada elemento (paleta/cor customizada).
- Clique em camada = ativar + selecionar (sem separação Windows entre "selecionar com clique simples" e "abrir com clique duplo"); o duplo clique permanece renomear (012). Navegação por teclado, botões `‹` `›`, botão "+" e clique direito também selecionam a camada de destino.
- `Ctrl+C` sem nada selecionado recebe feedback discreto (aviso não bloqueante), alinhado à filosofia da 012 de evitar "cópia silenciosa equivocada" (FR-003 da 012) — no Windows Explorer o atalho falha em silêncio, mas aqui o histórico recente de cópias torna o silêncio ambíguo.
- Prioridade do `Ctrl+C`: seleção de elementos > camada selecionada > nada (feedback). Operações sobre elementos (criar/mover/colar/duplicar) não alteram a seleção de camada por implicação — exceto selecionar um elemento, que desseleciona a camada.
- A seleção de camada NÃO é persistida em `.fw` (formato permanece v7) nem entra no undo; abrir/criar show ⇒ nada selecionado. Entrar no Modo Teste/Apresentação envolve clique fora da barra → desseleciona; ao voltar ao Planejador, nada vem selecionado.
- **Impacto MCP/.fw (explícito, nas duas superfícies)**: nenhuma ferramenta MCP nova, nenhum campo novo no `.fw` v7, nenhuma mudança no contrato da ponte local; `inspect_show` não expõe a seleção de camada (estado transitório de UI). As miniaturas são derivadas dos dados existentes. A cópia/cola e duplicação de camada inteira via MCP (`duplicate_layer` etc.) permanecem intactas — a seleção explícita vale apenas para o atalho da UI web.
- **Fora de escopo**: seleção múltipla de camadas; `Delete`/`Ctrl+D` agindo sobre a camada selecionada (seguem limitados à seleção de elementos, 012 FR-023 — no Windows Explorer o `Delete` apagaria a pasta, mas aqui a exclusão de camada inteira permanece via menu contextual/convenções existentes da 012); novas métricas ou inspeção de miniaturas via MCP; mudanças no formato `.fw`.
- **Base/empilhamento**: esta feature é incrementação direta da 012 (ainda não mesclada em `main`); a branch `013-layer-snapshot-selection` foi cortada de `012-clipboard-layer-tabs`. Os FRs da 012 referenciados (FR-003, FR-008, FR-018, FR-019, FR-024, FR-026) permanecem válidos, exceto o gatilho de cópia de camada inteira, aqui refinado (FR-008).