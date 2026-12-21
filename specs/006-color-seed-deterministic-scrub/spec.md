# Feature Specification: Cores Variadas com Seletor Livre, Pausa e Retrocesso Determinísticos e Menu Contextual de Seed na Timeline

**Feature Branch**: `[006-color-seed-deterministic-scrub]`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "No modo de teste (com fogos soltados via click na tela), alguns fogos ficam em apenas uma cor, mesmo eu selecionando \"Automatico\". Ao selecionar uma cor especifica funciona, mas o modo aleatório gera só uma cor para alguns. Para outros, o modo aleatorio funciona, mas fica em apenas 3 ou 4 cores, ignorando outras cores. Seria bom também, ter um color picker (tanto no modo de teste quando no modo planejamento). Outra coisa, ao pausar o preview no meio da execução, o fogos continua subindo e explode sozinho. Ao voltar, o fogos não volta no tempo junto. Precisamos ser capazes de pausar a explosão no meio, e voltar no tempo. Existem algumas cosias aleatorias, e permitir pausar e voltar, eliminaria essa aleatoriedade, deixando tudo deterministico. Para resolver esse problema, podemos fazer com que cada elemento (fogos) colocado na timeline, gere uma seed aleatoria. Essa seed determina o comportamento do fogos, e caso queiramos alterar o comportamento do fogos, podemos só alterar a seed. Podemos fazer que com ao clicar com botão direito em um elemento da timeline (um fogos na timeline) um dropdown apareça com algumas configurações. Entre elas, trocar o tipo do fogos, e trocar a seed. Podemos ter uma barra deslizante que altere o comportamento do fogos na hora, ao deslizarmos a barra, ou ainda, digitar uma seed manualmente."

## Clarifications

### Session 2026-12-20

- Q: Como o modo de cor Automático/Aleatório deve coexistir com a opção atual "Autêntica" da paleta de cores? → A: Manter **"Autêntica"** como padrão (cores tradicionais por tipo) e adicionar **"Aleatório"** (espectro completo para todos os 17 tipos) como opção dedicada na paleta, representada visualmente por uma bolinha com fundo branco e uma interrogação vermelha (`?`).
- Q: No modo Planejamento, quando a imagem congelada dos fogos no céu deve acompanhar o cursor de tempo da timeline? → A: **Sempre sincronizado com o cursor** — tanto com o `Play Preview` pausado quanto parado (editando), mover ou posicionar o cursor na régua exibe imediatamente o quadro exato dos fogos ativos em camadas visíveis naquele instante junto com os marcadores 2D.
- Q: Ao clicar com o botão direito em um fogo da timeline e mexer na barra deslizante de *seed* quando o cursor de tempo está fora daquele bloco, o que deve acontecer na visualização do céu? → A: **Cursor nunca se move + atualização instantânea e salva na hora** — ao deslizar a *seed*, o cursor da timeline permanece exatamente onde está, a nova *seed* é aplicada e salva no estado do show imediatamente (sem botão extra de confirmar) e apenas o fogo em edição é atualizado/pré-visualizado instantaneamente no céu (no instante atual se o cursor já estiver sobre ele, ou em prévia imediata daquele fogo caso o cursor esteja fora, restaurando a cena do cursor ao fechar o menu).
- Q: Além de trocar o tipo de fogo e ajustar a *seed*, quais outras configurações devem aparecer no menu do botão direito sobre um elemento da timeline? → A: **Compacto completo** — Tipo de fogo (17 opções), *Seed* (barra deslizante ao vivo + digitação manual + sortear), Cor (paleta rápida incluindo **Autêntica**, **Aleatório** e *color picker* livre), Duplicar e Excluir.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pausar no Meio da Explosão, Avançar e Voltar no Tempo de Forma Determinística (Priority: P1)

Como criador de shows no modo Planejamento, quero que pausar o `Play Preview` congele instantaneamente toda a cena pirotécnica (foguetes em subida, explosões em andamento, rastros, clarões e fumaça) e que mover o cursor de tempo para trás ou para frente na timeline reconstrua exatamente o estado visual dos fogos naquele instante, usando uma *seed* aleatória atribuída a cada elemento da timeline para que o comportamento de cada fogo seja 100% reproduzível.

**Why this priority**: É a dor central do fluxo de autoria coreográfica — sem congelar a simulação ao pausar e sem conseguir retroceder/avançar na explosão de forma reproduzível, o criador não consegue inspecionar com precisão sincronizações, alturas, aberturas e encontros entre múltiplos fogos.

**Independent Test**: Adicionar 3 fogos em instantes sobrepostos na timeline, iniciar o `Play Preview`, pausar exatamente durante a abertura de uma explosão e confirmar que todos os foguetes e partículas congelam imediatamente no lugar. Em seguida, arrastar o cursor de tempo para trás (até a fase de subida) e para frente (até o apagamento das brasas), verificando que a cena acompanha o cursor de forma suave e fiel, e que repetir o mesmo instante exibe exatamente a mesma formação visual.

**Acceptance Scenarios**:

1. **Given** um show no modo Planejamento com fogos posicionados na timeline e o `Play Preview` em execução durante a subida de um foguete e a explosão de outro, **When** o usuário aciona Pausar, **Then** tanto a linha do tempo quanto todos os elementos visuais no céu (foguetes em subida, partículas, rastros, clarões e fumaça) congelam exatamente naquele instante, sem que nenhum foguete continue subindo ou explodindo sozinho.
2. **Given** o `Play Preview` pausado no meio de uma explosão, **When** o usuário aciona Retomar (`Play Preview`), **Then** a execução continua suavemente exatamente a partir daquele quadro congelado, disparando normalmente os eventos subsequentes.
3. **Given** o modo Planejamento (com o `Play Preview` pausado, parado em edição ou em execução), **When** o usuário arrasta ou clica na régua para posicionar o cursor de tempo antes da explosão (fase de subida) ou em qualquer instante intermediário da explosão, **Then** o céu exibe imediatamente o estado visual exato de todos os fogos ativos em camadas visíveis correspondente àquele instante, convivendo com os marcadores 2D arrastáveis no céu.
4. **Given** um fogo adicionado à timeline, **When** ele é reproduzido repetidamente ou inspecionado várias vezes no mesmo instante de tempo (inclusive após salvar e reabrir o arquivo `.fw`), **Then** sua *seed* produz exatamente o mesmo comportamento visual (direção/orientação, espalhamento das partículas, sequência de quebras secundárias, trajetória de subida e cor sorteada quando no modo **Aleatório** ou **Autêntica**).
5. **Given** um show com múltiplas camadas onde uma camada está oculta (ícone de olho desligado), **When** o usuário pausa ou desliza o cursor de tempo sobre blocos da timeline, **Then** apenas os fogos pertencentes a camadas visíveis aparecem reconstruídos no céu.

---

### User Story 2 - Modo de Cor Aleatório com Espectro Completo em Todos os Tipos de Fogos (Priority: P1)

Como usuário do PyroLab tanto no modo Teste (cliques livres no céu) quanto no modo Planejamento, quero uma opção dedicada de cor **Aleatório** na paleta (representada por uma bolinha com fundo branco e uma interrogação vermelha `?`), mantendo **Autêntica** como padrão tradicional por tipo, para que ao escolher **Aleatório** todos os 17 tipos de fogos gerem cores verdadeiramente variadas ao longo de todo o espectro cromático, sem prender nenhum tipo a uma única cor fixa nem restringir outros a apenas 3 ou 4 cores.

**Why this priority**: Resolve diretamente a frustração de fogos ficarem presos em uma cor ou em pouquíssimas cores quando o usuário deseja aleatoriedade total, ao mesmo tempo em que preserva o comportamento tradicional da paleta "Autêntica" como padrão.

**Independent Test**: Abrir o modo Teste, selecionar o botão **Aleatório** (bolinha branca com `?` vermelho) na paleta de cores e disparar repetidamente (pelo menos 12 cliques) em tipos tradicionalmente monocromáticos (como Salgueiro, Coroa de Brocado, Kamuro, Palmeira, Coração, Anel, Saturno e Chuva com Retardo) e em tipos antes limitados (como Estrobo, Folhas Cadentes e Pistilo). Confirmar que todos apresentam ampla variedade de cores cobrindo todo o espectro disponível sem ficar preso a 1 cor nem limitado a apenas 3–4 tons, enquanto selecionar **Autêntica** preserva as cores tradicionais características de cada tipo.

**Acceptance Scenarios**:

1. **Given** a paleta de cores visível no modo Teste ou no modo Planejamento, **When** o usuário observa as opções disponíveis, **Then** **Autêntica** permanece selecionada como padrão e o botão **Aleatório** aparece claramente identificado como uma bolinha com fundo branco e uma interrogação vermelha (`?`).
2. **Given** o modo Teste ativo com a opção **Aleatório** selecionada, **When** o usuário dispara consecutivamente qualquer um dos 17 tipos de fogos clicando no céu, **Then** os lançamentos apresentam cores variadas distribuídas por todo o espectro de cores disponível, sem que nenhum tipo fique travado em apenas uma cor.
3. **Given** o modo Teste ativo com a opção **Aleatório** selecionada, **When** o usuário realiza uma sequência de disparos do mesmo tipo de fogo (ex.: 10 disparos seguidos de Estrobo, Folhas Cadentes, Pistilo ou Peônia), **Then** surgem pelo menos 6 cores distintas ao longo da sequência e dois disparos consecutivos evitam repetir identicamente a mesma cor base.
4. **Given** fogos compostos ou com rastros característicos (como Salgueiro, Coroa de Brocado, Kamuro, Palmeira, Pistilo e Saturno), **When** disparados no modo **Aleatório** ou com cor específica/personalizada escolhida, **Then** a cor sorteada ou escolhida permanece claramente perceptível no efeito principal, preservando a identidade visual do tipo de fogo sem anular a cor em um tom único fixo.
5. **Given** o modo Planejamento com fogos configurados no modo **Aleatório**, **When** o usuário posiciona vários fogos na timeline, **Then** cada fogo recebe sua própria *seed* aleatória e consequentemente varia sua cor ao longo do espectro completo, mantendo sempre a mesma cor a cada reprodução ou retrocesso enquanto sua *seed* não for alterada.

---

### User Story 3 - Seletor de Cor Livre (Color Picker) no Modo de Teste e no Modo Planejamento (Priority: P2)

Como usuário do PyroLab, quero dispor de um seletor de cor livre (*color picker*) tanto no modo Teste quanto no modo Planejamento para escolher exatamente qualquer cor personalizada além das cores predefinidas, tanto para novos disparos quanto para fogos já posicionados na timeline.

**Why this priority**: Amplia significativamente a liberdade criativa para combinar paletas de marcas, temas de eventos ou nuances exatas que não existem nos botões fixos da paleta.

**Independent Test**: No modo Teste, abrir o seletor de cor livre, escolher uma cor personalizada específica (ex.: turquesa claro `#00f5d4` ou magenta neon `#ff1493`), clicar no céu e confirmar que os fogos disparam naquela cor exata. Alternar para o modo Planejamento, adicionar um fogo com cor personalizada à timeline, editar a cor personalizada de um fogo existente, salvar o arquivo `.fw`, reabri-lo e confirmar que a cor personalizada exata foi mantida.

**Acceptance Scenarios**:

1. **Given** o usuário está no modo Teste, **When** seleciona uma cor qualquer pelo seletor de cor livre na paleta lateral e clica no céu, **Then** o fogo disparado utiliza a cor escolhida em todos os tipos de fogos compatíveis e o controle exibe visualmente a cor ativa selecionada.
2. **Given** o usuário está no modo Planejamento, **When** escolhe uma cor personalizada no seletor de cor livre da barra lateral e arrasta um fogo para a timeline, **Then** o novo elemento na timeline é criado com aquela cor personalizada, refletida no bloco da timeline, no marcador do céu e na renderização da explosão.
3. **Given** um fogo já posicionado na timeline no modo Planejamento, **When** o usuário altera sua cor usando o seletor de cor livre (pelo inspetor ou pelo menu contextual do elemento), **Then** o bloco na timeline e o fogo renderizado no céu atualizam imediatamente para a nova cor escolhida.
4. **Given** um show contendo fogos com cores personalizadas, **When** o usuário salva o show em arquivo `.fw` e o reabre posteriormente, **Then** todas as cores personalizadas exatas são restauradas integralmente.

---

### User Story 4 - Menu Contextual (Botão Direito) em Elementos da Timeline com Troca de Tipo e Controle Ao Vivo de Seed (Priority: P2)

Como criador de shows no modo Planejamento, quero clicar com o botão direito em qualquer bloco de fogo na timeline para abrir um menu suspenso com configurações rápidas do elemento — incluindo trocar o tipo de fogo e alterar sua *seed* por meio de uma barra deslizante com atualização imediata na tela ou por digitação manual — para refinar o visual de cada explosão sem precisar apagar e recriar o elemento.

**Why this priority**: Torna o determinismo por *seed* realmente explorável e prazeroso na prática, permitindo experimentar variações de uma explosão em tempo real e trocar o tipo de fogo sem perder tempo, posição no céu ou organização de faixas.

**Independent Test**: Na timeline do modo Planejamento, clicar com o botão direito sobre um bloco de fogo. Verificar que o menu contextual abre com as opções de tipo de fogo, controle de *seed* (barra deslizante, campo de entrada manual e sorteio rápido) e cor. Com o cursor de tempo sobre a explosão, arrastar a barra deslizante de *seed* e observar o padrão/comportamento da explosão mudar instantaneamente na tela em tempo real; digitar um número específico no campo de *seed* e confirmar que o padrão volta exatamente ao estado daquela *seed*; trocar o tipo de fogo no menu e confirmar a atualização na timeline e na cena.

**Acceptance Scenarios**:

1. **Given** um bloco de fogo na timeline no modo Planejamento, **When** o usuário clica com o botão direito sobre esse bloco, **Then** o menu padrão do navegador é suprimido, o bloco é selecionado e um menu suspenso contextual aparece ancorado próximo ao clique dentro dos limites visíveis da janela.
2. **Given** o menu contextual aberto para um fogo na timeline, **When** o usuário escolhe outro tipo de fogo na lista de todos os 17 tipos, **Then** o elemento mantém sua camada, faixa, instante inicial e posição no céu, atualiza seu tipo, forma de onda, duração válida (respeitando a regra de não sobreposição na faixa e ausência de subida para Mina de Solo) e atualiza imediatamente o visual no céu.
3. **Given** o menu contextual aberto e o cursor de tempo posicionado durante a janela ativa daquele fogo (por exemplo, pausado no meio da explosão), **When** o usuário arrasta a barra deslizante de *seed*, **Then** o comportamento visual do fogo no céu se atualiza instantaneamente a cada movimento da barra, permitindo escolher visualmente a variação desejada em tempo real.
4. **Given** o menu contextual aberto com o cursor de tempo fora da janela ativa daquele fogo, **When** o usuário ajusta a barra deslizante ou o campo de *seed*, **Then** o cursor da timeline permanece exatamente na mesma posição, a nova *seed* é aplicada e salva no show imediatamente e o céu exibe na hora uma prévia instantânea apenas daquele fogo mudando conforme o ajuste (restaurando a cena do cursor atual ao fechar o menu).
5. **Given** o menu contextual aberto, **When** o usuário digita uma *seed* específica manualmente (ex.: `42019`) no campo numérico, **Then** o fogo assume exatamente aquela *seed* e reproduz o mesmo comportamento sempre que aquela *seed* for inserida novamente no mesmo tipo de fogo.
6. **Given** o menu contextual aberto, **When** o usuário clica fora do menu ou pressiona `Escape`, **Then** o menu fecha sem perder as alterações já aplicadas.

---

### Edge Cases

- **Múltiplos fogos simultâneos ao pausar ou retroceder**: Quando vários fogos de camadas e faixas diferentes estão ativos simultaneamente em estágios distintos (um subindo, outro explodindo, outro apagando), pausar e arrastar o cursor de tempo deve sincronizar todos os fogos visíveis de maneira coerente para aquele instante exato, sem deixar partículas fantasmas de instantes anteriores.
- **Retrocesso ou salto para região vazia da timeline**: Ao mover o cursor para antes do primeiro fogo ou após todos os fogos terem se apagado completamente, o céu deve ficar limpo e escuro, sem resíduos visuais nem luzes presas.
- **Sincronização de áudio ao pausar e arrastar o cursor**: Ao pausar, o áudio de pré-visualização interrompe novos disparos sem gerar ruídos presos; ao deslizar o cursor rapidamente para frente ou para trás (*scrubbing*), não deve ocorrer uma cascata caótica de dezenas de estouros sonoros acumulados; ao retomar o `Play Preview`, o áudio volta normalmente apenas para os eventos a partir do instante retomado.
- **Troca de tipo de fogo próximo a outro bloco na mesma faixa**: Ao trocar via menu contextual um fogo mais curto por um mais longo quando há outro fogo logo após na mesma faixa, o sistema deve manter a regra de ocupação exclusiva da faixa (ajustando/limitando a duração ao espaço livre disponível ou bloqueando com aviso claro caso o espaço seja menor que o mínimo permitido), além de remover o tempo de subida ao converter para *Mina de Solo* e restaurar subida padrão ao converter de *Mina de Solo* para um tipo com foguete.
- **Entrada inválida no campo manual de seed**: Se o usuário digitar texto não numérico, campo vazio, números negativos ou valores fora do limite aceito, o controle deve normalizar ou reverter para um valor inteiro válido de *seed* sem causar travamento nem estado corrompido.
- **Compatibilidade com arquivos `.fw` antigos**: Ao abrir arquivos `.fw` salvos em versões anteriores (que não contêm *seed* nem cor personalizada), o aplicativo deve carregá-los sem erros atribuindo automaticamente uma *seed* determinística estável a cada elemento, preservando integralmente o show existente.
- **Menu contextual próximo às bordas da tela**: Clicar com o botão direito em um bloco no canto inferior, esquerdo ou direito da timeline deve reposicionar o menu dentro da área visível da janela para que todos os controles permaneçam acessíveis sem cortes.
- **Apresentação em tela cheia (`Play Show`)**: A apresentação em tela cheia deve reproduzir exatamente o mesmo comportamento determinístico definido pelas *seeds* e cores personalizadas da timeline (sem exibir menus contextuais nem ser afetada por edições acidentais).
- **Cores muito escuras escolhidas no seletor livre**: Caso o usuário escolha no *color picker* uma cor quase preta/muito escura, o fogo ainda deve manter visibilidade mínima legível sobre o céu preto (com brilho incandescente coerente) em vez de desaparecer completamente de forma silenciosa.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (Modo Aleatório dedicado mantendo Autêntica como padrão)**: O sistema MUST manter **Autêntica** como opção padrão da paleta de cores (preservando as cores tradicionais por tipo) e adicionar a opção dedicada **Aleatório**, exibida visualmente como uma bolinha com fundo branco e uma interrogação vermelha (`?`), que gera cores variadas ao longo de todo o espectro cromático disponível para **todos os 17 tipos de fogos**, sem travamentos em cor única nem restrições a apenas 3 ou 4 cores.
- **FR-002 (Variedade real em disparos consecutivos no modo Teste)**: No modo Teste com a opção **Aleatório** selecionada, o sistema MUST distribuir os lançamentos consecutivos por todo o espectro de cores disponíveis e evitar a repetição imediata da mesma cor base em disparos seguidos, garantindo percepção imediata de aleatoriedade rica.
- **FR-003 (Fidelidade de cor nos efeitos compostos)**: Para fogos com efeitos metálicos, rastros ou duas camadas de cor (como Salgueiro, Coroa de Brocado, Kamuro, Palmeira, Pistilo e Saturno), o sistema MUST garantir que tanto a cor sorteada no modo **Aleatório** quanto uma cor específica ou personalizada escolhida pelo usuário se manifestem de forma claramente visível na explosão, preservando o caráter visual de cada tipo de fogo.
- **FR-004 (Seletor de cor livre no modo Teste e no modo Planejamento)**: O sistema MUST disponibilizar um seletor de cor livre (*color picker*) acessível tanto no modo Teste quanto no modo Planejamento, permitindo escolher qualquer cor personalizada (além das opções predefinidas, de **Autêntica** e de **Aleatório**) para novos lançamentos no modo Teste, novos fogos arrastados para a timeline e edição de fogos já existentes na timeline.
- **FR-005 (Indicação visual da cor personalizada)**: Sempre que uma cor personalizada estiver selecionada na paleta lateral ou aplicada a um elemento da timeline, o sistema MUST exibir visualmente essa cor no controle seletor, no bloco da timeline, no marcador do céu e na renderização da explosão.
- **FR-006 (Geração automática de seed por elemento na timeline)**: Cada elemento de fogo adicionado à timeline MUST receber automaticamente uma *seed* inteira aleatória dentro de um intervalo bem definido, armazenada como propriedade do elemento.
- **FR-007 (Comportamento 100% determinístico guiado pela seed)**: A *seed* de cada elemento MUST determinar de forma reproduzível todos os fatores aleatórios de seu comportamento visual (incluindo cor sorteada nos modos **Aleatório**, **Autêntica** ou **Show Multi**, orientação/inclinação da explosão, distribuição e velocidades das estrelas, oscilações de trajetória de subida e instantes/direções de quebras secundárias).
- **FR-008 (Congelamento real ao pausar o preview)**: Ao pausar o `Play Preview`, o sistema MUST congelar instantaneamente tanto o cursor de tempo quanto todo o estado visual da simulação (foguetes em subida, explosões, faíscas, rastros, clarões e fumaça), impedindo que qualquer elemento continue avançando ou explodindo enquanto pausado; ao retomar, a reprodução MUST continuar exatamente daquele ponto.
- **FR-009 (Sincronização permanente com o cursor na timeline — scrubbing determinístico)**: No modo Planejamento — esteja o `Play Preview` pausado, em execução ou parado em modo de edição —, ao mover ou posicionar o cursor de tempo na régua da timeline (ou alterar propriedades de um fogo sob o cursor), o sistema MUST atualizar imediatamente o céu para exibir o estado visual exato correspondente ao instante do cursor para todos os fogos ativos em camadas visíveis (convivendo com os marcadores 2D de alvo no céu), permitindo voltar ou avançar no meio de qualquer subida ou explosão com fidelidade determinística.
- **FR-010 (Comportamento de áudio durante pausa e scrubbing)**: Ao pausar o `Play Preview`, o sistema MUST silenciar/interromper a emissão de novos sons até a retomada; durante o arrasto livre do cursor de tempo (*scrubbing*), o sistema MUST evitar o disparo caótico de múltiplos estouros sonoros acumulados.
- **FR-011 (Menu contextual ao clicar com botão direito em elemento da timeline)**: Ao clicar com o botão direito sobre qualquer bloco de fogo na timeline, o sistema MUST abrir um menu suspenso contextual posicionado dentro da área visível da janela (suprimindo o menu nativo do navegador) com acesso direto às configurações daquele elemento.
- **FR-012 (Troca do tipo de fogo pelo menu contextual)**: O menu contextual MUST permitir trocar o tipo de fogo do elemento entre todos os 17 tipos disponíveis, preservando sua camada, faixa, instante de início, posição no céu e *seed*, ajustando adequadamente o comportamento de subida (ex.: zero subida para *Mina de Solo*) e respeitando a regra de ocupação exclusiva da faixa sem criar sobreposições.
- **FR-013 (Controle de seed por barra deslizante ao vivo e entrada manual)**: O menu contextual MUST oferecer, para o elemento selecionado:
  - uma barra deslizante (*slider*) que altera a *seed* e atualiza o comportamento visual do fogo no céu imediatamente em tempo real enquanto é deslizada;
  - um campo de entrada manual para digitar diretamente um valor numérico de *seed*;
  - uma ação rápida para sortear uma nova *seed* aleatória.
- **FR-014 (Visualização instantânea e gravação imediata sem mover o cursor)**: Ao alterar a *seed* via barra deslizante, digitação manual ou sorteio rápido no menu contextual, o sistema MUST aplicar e salvar a nova *seed* no estado do show imediatamente (sem exigir botão de confirmação) e manter o cursor da timeline exatamente na mesma posição, atualizando instantaneamente o fogo em edição no céu (no instante atual do cursor se este já estiver sobre o bloco, ou exibindo prévia instantânea daquele fogo no céu enquanto o menu permanecer aberto caso o cursor esteja fora, restaurando a cena do cursor ao fechar o menu).
- **FR-015 (Escopo compacto completo do menu contextual)**: Além de Tipo de fogo (17 opções) e *Seed* (barra deslizante ao vivo + campo manual + botão sortear), o menu contextual MUST incluir exclusivamente seleção de Cor (paleta rápida com **Autêntica**, **Aleatório**, cores predefinidas, **Show Multi** e o *color picker* livre) e as ações rápidas Duplicar (preservando tipo, cor e tempos com uma nova *seed* aleatória sem sobreposição na faixa) e Excluir — mantendo o menu compacto sem controles numéricos extras de tempo ou posição X/Y.
- **FR-016 (Persistência no formato `.fw` e retrocompatibilidade)**: O formato de arquivo `.fw` MUST persistir a *seed* e a cor personalizada (quando utilizada) de cada elemento da timeline, garantindo que salvar e reabrir um show reproduza fielmente as mesmas cores e os mesmos comportamentos determinísticos, mantendo compatibilidade total de leitura para arquivos `.fw` anteriores (que recebem *seeds* determinísticas padrão ao serem abertos).
- **FR-017 (Consistência entre Preview e Play Show)**: A execução do show em tela cheia (`Play Show`, incluindo o modo Loop) MUST respeitar as *seeds* e cores personalizadas de cada elemento, garantindo que o espetáculo apresentado seja visualmente fiel ao que foi validado durante o `Play Preview`.

### Key Entities *(include if feature involves data)*

- **Elemento de Fogo na Timeline**: Representa um fogo agendado em uma faixa da timeline. Passa a incluir, além de tipo, instante inicial, posição no céu e tempos customizados:
  - **Seed**: valor numérico inteiro determinístico que governa toda a variação aleatória daquele fogo (padrão de abertura, trajetória, quebras secundárias e cor sorteada no modo **Aleatório** ou **Autêntica**).
  - **Seleção de Cor**: modo de cor escolhido — podendo ser **Autêntica** (padrão), **Aleatório** (espectro completo, ícone de bolinha branca com `?` vermelho), uma cor química predefinida, **Show Multi** ou uma **Cor Personalizada** definida livremente pelo usuário no *color picker*.
- **Paleta / Modo de Cor Ativo**: Estado de seleção de cor usado tanto no modo Teste quanto para criação de novos elementos no modo Planejamento, contendo o modo ativo (**Autêntica**, **Aleatório**, predefinição ou cor personalizada) e o valor de cor personalizada escolhido no *color picker*.
- **Instante Determinístico de Pré-visualização**: Estado visual reconstruído da cena em um instante exato da timeline, determinado exclusivamente pelo conjunto de fogos ativos em camadas visíveis, suas propriedades (incluindo *seed*, cor e tempos) e o tempo do cursor.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (Diversidade de cores em 100% dos tipos no modo Aleatório)**: Em 100% dos 17 tipos de fogos, disparar 12 vezes seguidas no modo Teste com a opção **Aleatório** (bolinha branca com `?` vermelho) selecionada produz pelo menos 6 cores visualmente distintas cobrindo diferentes regiões do espectro (vermelho, laranja/ouro, verde, azul/ciano, violeta/magenta), com 0 tipos presos em cor única e 0 tipos limitados a 3 ou 4 cores, mantendo **Autêntica** com suas cores tradicionais características.
- **SC-002 (Acesso e funcionamento do Color Picker nos dois modos)**: Usuários conseguem escolher qualquer cor livre no seletor de cores e vê-la aplicada em menos de 3 cliques tanto no modo Teste quanto no modo Planejamento (na criação de novos elementos e na edição de elementos existentes), com 100% de fidelidade após salvar e reabrir o arquivo `.fw`.
- **SC-003 (Congelamento exato ao pausar)**: Em 100% das pausas realizadas durante a subida ou durante a explosão no `Play Preview`, o movimento visual dos fogos cessa imediatamente (0 foguetes continuam subindo ou detonando após o comando de pausa), e a retomada prossegue do mesmo ponto sem saltos visuais.
- **SC-004 (Reprodutibilidade determinística ao retroceder e avançar)**: Ao pausar, voltar o cursor de tempo e retornar ao mesmo instante exato (ou reabrir o mesmo arquivo `.fw`), o estado visual de cada fogo com a mesma *seed* é visualmente idêntico em 100% das repetições, respondendo em menos de 100 milissegundos durante o arrasto interativo do cursor na timeline para shows típicos (até 20 fogos simultâneos).
- **SC-005 (Edição em tempo real pelo menu contextual)**: Ao clicar com o botão direito em qualquer elemento da timeline, o usuário consegue trocar o tipo de fogo ou ajustar a *seed* (pela barra deslizante ou digitação manual) em menos de 5 segundos, visualizando a alteração do comportamento do fogo no céu instantaneamente durante o deslize da barra deslizante.
- **SC-006 (Compatibilidade total com shows legados)**: 100% dos arquivos `.fw` existentes (criados antes desta funcionalidade) continuam abrindo sem erros e passam a suportar pausa, retrocesso determinístico e edição via menu contextual imediatamente após carregados.

## Assumptions

- **Coexistência de Autêntica e Aleatório**: A opção **Autêntica** permanece como padrão da paleta (preservando o comportamento clássico por tipo e a aparência original de shows `.fw` antigos), enquanto a nova opção **Aleatório** (bolinha com fundo branco e interrogação vermelha `?`) oferece sorteio amplo por todo o espectro para todos os 17 tipos de fogos.
- **Faixa de valores de Seed**: A *seed* de cada elemento será um número inteiro amigável ao usuário entre `1` e `999999` para leitura e digitação fácil no campo manual, enquanto a barra deslizante permite navegar rapidamente por variações dentro dessa faixa com resposta visual imediata.
- **Duplicação de elemento na timeline**: Ao duplicar um elemento (pelo inspetor ou pelo menu contextual), a cópia preservará tipo, cor (incluindo cor personalizada) e tempos customizados e receberá automaticamente uma nova *seed* aleatória para evitar clones idênticos por padrão; quando o usuário quiser uma cópia visualmente idêntica, basta digitar a mesma *seed* no campo manual.
- **Modo Teste permanece livre e espontâneo**: No modo Teste (cliques livres no céu), cada clique gera uma nova *seed* aleatória (com proteção anti-repetição de cor no modo **Aleatório**), mantendo a sensação espontânea de teste livre sem necessidade de controle manual de *seed*.
- **Escopo do menu contextual**: O menu contextual do botão direito aplica-se aos blocos de fogos na timeline do modo Planejamento e coexiste harmoniosamente com o inspetor já existente na barra da timeline (que continua funcional para seleção com clique esquerdo).
- **Integração com o ecossistema existente (MCP e `.fw`)**: Como o projeto possui leitura/escrita de `.fw` e integração local opcional via MCP compartilhando a mesma camada de modelo do show, as novas propriedades de elemento (*seed* e cor personalizada) serão integradas de forma compatível com o modelo do show e com o formato `.fw`, sem quebrar ferramentas existentes.
