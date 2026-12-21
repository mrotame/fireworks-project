# Feature Specification: Carregamento Instantâneo, Posicionamento no Céu e Controle de Trajetória dos Fogos

**Feature Branch**: `008-rocket-trajectory-sky-drop`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Temos alguns bugs para corrigir. 1 - Ao abrir o site, por cerca de 1 a 3 segundos, ele fica uma tela branca de HTML sem CSS, parecendo aqueles sites que o CDN sai fora do ar, e só carregam o esqueleto. Precisamos corrigir isso. Ao abrir o site, tudo vem carregado o mais rapido possivel, instantaneamente. 2 - Atualmente, só é possivel movimentar a posição do estouro de um dos fogos ao ter a barra da timelapse em cima dela. Quero alterar isso para mostrar o pontinho também ao clicarmos em um elemento (fogos) da timeline. 2 - Quero poder alterar também o angulo em que o fogos seguirá. Ponto de partida, ponto da explosão, e angulo em que o foguete fará até sua explosão. Ao arrastar um fogos novo para a tela, tudo isso deve ser aleatorio de acordo com a seed, mas ao alterar manualmente, a seed deve ser ignorada, e essas caracteristicas devem ser fixas. 3 - Quero poder soltar os fogos na tela, e não apenas na barra de timeline. Ao soltar na tela, o ponto onde eu soltar deverá ser o ponto de explosão, e o elemento deve ser colocado automaticamente na barra, a partir do ponto atual onde a barra do timelapse está. Se ele não couber na primeira faixa, ele desce até uma faixa livre. 4 - Além do angulo do trajeto, quero também definir o quanto o foguete se balança para os lados. Hoje, esse balanço é fixo, e não pode ser alterado. Quero poder definir se o foguete seguirá reto, sem nenhum balanço para os lados, ou se terá balanço. Assim como o angulo, ele deve ser aleatorio ao posicionar, e definido de forma fixa quando mudado pelo usuario. 5 - Todas essas features devem ser adicionadas ao MCP, para que a IA também consiga alterar tudo isso."

## Clarifications

### Session 2026-12-21

- Q: Como o ângulo do foguete se relaciona com o ponto de partida e o ponto de explosão? → A: Opção B — Ponto de partida na linha da base e ponto de explosão no céu são independentes, e o ângulo define separadamente a direção inicial de lançamento / curvatura do arco no ar até o foguete alcançar o ponto de explosão definido (com 3 controles editáveis: origem na base, ponto de explosão e ângulo/curvatura de saída).
- Q: Como o controle numérico (na interface e no MCP) do ângulo de saída/curvatura do foguete deve ser medido e interpretado? → A: Ângulo de disparo em graus em relação à vertical (`-60°` esquerda a `+60°` direita; `0°` = disparo vertical para cima que curva até o ponto de explosão).
- Q: Ao soltar um fogo diretamente no céu quando todas as faixas da primeira camada já estão ocupadas no instante do cursor, como o sistema deve escolher a próxima faixa livre? → A: Procurar faixa livre apenas dentro da primeira camada visível; se todas as faixas dela estiverem ocupadas, criar automaticamente uma nova faixa nessa mesma camada (sem pular para outras camadas).
- Q: Quando um fogo novo é criado no modo automático (guiado pela seed), qual deve ser a amplitude da variação aleatória do ponto de partida, do ângulo de disparo e do balanço lateral? → A: Seed sorteia dentro de faixas realistas moderadas (origem próxima abaixo do alvo, inclinação natural moderada e balanço natural), enquanto o modo manual/MCP libera a faixa completa (base inteira, `-60°` a `+60°` e balanço de `0%` totalmente reto até `100%` acentuado).
- Q: Ao clicar na timeline em um bloco de fogo que pertence a uma camada oculta (olho desligado), o marcador dele deve aparecer no palco do céu para edição? → A: Sim — exibir o marcador e a curva guia do bloco selecionado em estilo visual esmaecido com rótulo discreto "Camada oculta", permitindo movê-lo normalmente sem dispará-lo na reprodução.
- Q: Quando a IA enviar via MCP parâmetros exclusivos de subida (ponto de partida na base, ângulo de disparo ou balanço lateral) para um efeito sem fase de subida (como `mine`), como o MCP deve reagir? → A: Ignorar os parâmetros exclusivos de subida para efeitos sem voo e retornar um aviso explicativo na resposta sem abortar a operação.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Abertura instantânea da interface sem tela branca sem formatação (Priority: P1)

Ao abrir o PyroLab no navegador, o usuário vê imediatamente o céu escuro e a interface já organizada e estilizada, sem passar por um intervalo de 1 a 3 segundos exibindo tela branca e conteúdo cru sem aparência visual.

**Why this priority**: É a primeira impressão ao acessar o aplicativo; uma tela branca sem formatação por vários segundos passa sensação de falha grave de carregamento.

**Independent Test**: Abrir ou recarregar o aplicativo em uma janela limpa (incluindo com simulação de conexão mais lenta) e observar os primeiros quadros exibidos na tela até a interface estar pronta para interação.

**Acceptance Scenarios**:

1. **Given** o usuário acessa ou recarrega o PyroLab, **When** a página começa a ser exibida pelo navegador, **Then** o fundo escuro e a estrutura visual já aparecem estilizados desde o primeiro quadro visível, sem nenhum flash de tela branca ou elementos crus sem formatação.
2. **Given** o aplicativo está abrindo em ambiente local ou após publicação, **When** a interface conclui sua inicialização, **Then** não há salto brusco de aparência entre conteúdo sem estilo e conteúdo estilizado, e o aplicativo fica pronto para uso no menor tempo possível.

---

### User Story 2 - Exibir e mover marcador de explosão ao selecionar um fogo na timeline (Priority: P1)

Ao clicar em qualquer bloco de fogo na timeline, mesmo quando o cursor de tempo está posicionado em outro segundo do show, o marcador correspondente aparece imediatamente no palco do céu para que o usuário veja onde aquele fogo vai explodir e possa arrastá-lo para reposicioná-lo.

**Why this priority**: Corrige um bloqueio diário de edição: antes, o usuário era obrigado a mover o cursor de tempo até cima de cada bloco só para conseguir ver e reposicionar seu ponto no céu.

**Independent Test**: Criar um fogo no segundo 10, manter o cursor de tempo no segundo 0, clicar no bloco da timeline e arrastar o marcador que aparece no céu para uma nova posição.

**Acceptance Scenarios**:

1. **Given** um show com um fogo posicionado no segundo 10 e o cursor de tempo no segundo 0, **When** o usuário clica nesse bloco na timeline, **Then** o marcador de explosão desse fogo (com destaque de seleção) aparece imediatamente no céu.
2. **Given** o marcador de um fogo selecionado está visível no céu com o cursor de tempo em outro instante, **When** o usuário arrasta o marcador para outro ponto do céu, **Then** a posição de explosão do fogo é atualizada imediatamente em tempo real.
3. **Given** o usuário tem um fogo selecionado na timeline e depois clica em uma área vazia do céu ou desmarca a seleção, **When** o cursor de tempo não está sobre aquele fogo, **Then** o marcador deixa de ser exibido no céu.
4. **Given** o cursor de tempo está posicionado sobre vários fogos ativos em camadas visíveis, **When** nenhum ou apenas um deles está selecionado, **Then** todos os fogos sob o cursor em camadas visíveis continuam aparecendo normalmente, além do fogo atualmente selecionado.

---

### User Story 3 - Arrastar e soltar fogos diretamente no céu com encaixe automático na timeline (Priority: P1)

Ao planejar um show, o usuário arrasta um tipo de fogo da biblioteca lateral e o solta diretamente sobre o palco do céu. O ponto exato onde soltou se torna o ponto de explosão desse fogo, e o bloco correspondente é inserido automaticamente na timeline começando no instante atual do cursor de tempo — usando a primeira faixa disponível de cima para baixo e descendo automaticamente para uma faixa livre caso a anterior esteja ocupada naquele intervalo.

**Why this priority**: Torna a autoria espacial muito mais direta e intuitiva, permitindo compor desenhos no céu sem precisar alternar entre arrastar na timeline e depois reposicionar no palco.

**Independent Test**: Posicionar o cursor de tempo em 2,0 s, arrastar dois fogos consecutivos da biblioteca diretamente para pontos diferentes no céu e verificar que o primeiro ocupa a faixa 1 a partir de 2,0 s com explosão no ponto solto, e o segundo desce automaticamente para a faixa 2 a partir de 2,0 s no segundo ponto solto.

**Acceptance Scenarios**:

1. **Given** o planejador aberto com o cursor de tempo em 4,0 s e a primeira faixa vazia nesse trecho, **When** o usuário arrasta um fogo da biblioteca e o solta no canto superior direito do céu, **Then** um novo bloco é criado na primeira faixa começando em 4,0 s com o ponto de explosão exatamente onde o usuário soltou, usando a paleta de cor ativa na biblioteca e uma nova seed aleatória.
2. **Given** a primeira faixa da primeira camada visível já está ocupada em 4,0 s, **When** o usuário arrasta outro fogo da biblioteca e o solta sobre o céu, **Then** o sistema desce automaticamente pelas faixas seguintes da primeira camada visível até encontrar a primeira faixa sem colisão naquele intervalo e insere o bloco ali a partir de 4,0 s.
3. **Given** todas as faixas da primeira camada visível já estão ocupadas no instante do cursor de tempo, **When** o usuário solta mais um fogo sobre o céu, **Then** o sistema cria automaticamente uma nova faixa livre nessa mesma camada (sem mover o fogo para outra camada) e posiciona o bloco nela a partir do instante atual do cursor, sem recusar nem perder a ação do usuário.
4. **Given** o usuário está arrastando um fogo da biblioteca sobre o palco do céu, **When** move o ponteiro pelo céu antes de soltar, **Then** recebe um retorno visual claro indicando onde o fogo irá explodir e que o céu aceita o soltar.
5. **Given** o usuário arrasta um fogo da biblioteca e o solta sobre a timeline inferior (fluxo já existente), **When** conclui o soltar na timeline, **Then** o comportamento anterior de posicionamento direto na faixa e instante da timeline continua funcionando normalmente.

---

### User Story 4 - Controle de ponto de partida, ponto de explosão e ângulo/curvatura da trajetória (Priority: P2)

Ao editar um fogo no planejador, o usuário pode visualizar e controlar de forma independente o ponto de partida na linha da base, o ponto de explosão no céu e o ângulo de saída (curvatura do arco) que o foguete percorre no ar até explodir no ponto de destino — permitindo desde disparos retos até arcos inclinados que saem para um lado e curvam até o ponto de explosão. Quando um fogo novo é criado, ponto de partida e ângulo/curvatura de saída são definidos aleatoriamente a partir da seed do bloco; porém, assim que o usuário altera manualmente qualquer um desses parâmetros, a seed deixa de governar aquele parâmetro e o valor permanece fixo — mesmo que a seed seja alterada depois.

**Why this priority**: Permite coreografias precisas como leques simétricos, cruzamentos em X, arcos curvos coreografados e disparos verticais perfeitos, algo impossível quando a trajetória depende sempre de sorteio.

**Independent Test**: Adicionar um fogo, verificar que mudar a seed varia o ponto de partida na base e o ângulo/curvatura de subida; em seguida ajustar manualmente o ponto de partida na base e o ângulo de saída (criando um arco visível até o ponto de explosão), alterar a seed novamente e confirmar que o padrão da explosão muda mas o trajeto curvo do foguete permanece exatamente no valor manual definido.

**Acceptance Scenarios**:

1. **Given** um fogo recém-criado no show (pela timeline ou solto no céu), **When** o usuário ainda não editou manualmente sua trajetória, **Then** o ponto de partida na base e o ângulo/curvatura de saída são derivados deterministicamente da seed daquele bloco, e trocar a seed atualiza esse trajeto de forma reproduzível.
2. **Given** um fogo selecionado no planejador, **When** o usuário visualiza o palco do céu e os controles de edição do bloco, **Then** consegue ver a curva guia de trajetória conectando o ponto de partida na base ao ponto de explosão, com alças editáveis para ponto de partida na base, ponto de explosão e curvatura/ângulo de saída, além dos controles correspondentes no bloco.
3. **Given** um fogo selecionado com ponto de partida e ângulo ainda controlados pela seed, **When** o usuário altera manualmente o ponto de partida na base ou o ângulo/curvatura de saída (arrastando no céu ou ajustando nos controles do bloco), **Then** o parâmetro alterado passa ao modo fixo/manual, a prévia e a reprodução seguem exatamente o arco definido até o ponto de explosão, e trocar a seed posteriormente não altera mais os valores fixados.
4. **Given** um fogo com ponto de partida ou ângulo/curvatura fixados manualmente, **When** o usuário deseja retornar ao comportamento automático guiado pela seed, **Then** existe uma ação clara para restaurar a trajetória (ponto de partida e/ou ângulo) para o modo automático (seed).

---

### User Story 5 - Controle da oscilação (balanço lateral) do foguete durante a subida (Priority: P2)

O usuário pode controlar o quanto cada foguete balança para os lados durante sua subida — desde uma subida completamente reta (balanço zero) até um balanço lateral pronunciado. Assim como a trajetória, ao criar um novo fogo esse balanço é definido automaticamente pela seed, e ao ser ajustado manualmente passa a ser fixo e ignorar futuras mudanças de seed.

**Why this priority**: Complementa o controle de trajetória: disparos retos e geométricos exigem poder zerar o balanço lateral, enquanto fogos orgânicos se beneficiam de oscilação ajustável.

**Independent Test**: Selecionar um fogo, definir o balanço lateral como zero (reto), reproduzir o show ou avançar o cursor durante a subida e confirmar que o foguete sobe sem desvio oscilatório lateral; depois trocar a seed e confirmar que o balanço continua zero.

**Acceptance Scenarios**:

1. **Given** um fogo recém-criado sem edição manual de balanço, **When** o usuário reproduz a subida ou altera a seed do bloco, **Then** a intensidade do balanço lateral é definida deterministicamente pela seed (variando de subida quase reta a balanço acentuado conforme a seed).
2. **Given** um fogo selecionado, **When** o usuário define o balanço lateral para zero ("Reto"), **Then** o foguete sobe seguindo a trajetória limpa sem qualquer oscilação lateral perceptível.
3. **Given** um fogo selecionado, **When** o usuário ajusta o balanço lateral para um valor intermediário ou máximo, **Then** o foguete exibe oscilação lateral proporcional ao nível escolhido durante a subida, mantendo a detonação exata no ponto de explosão definido.
4. **Given** um fogo cujo balanço lateral foi ajustado manualmente, **When** o usuário altera a seed do bloco posteriormente, **Then** o balanço lateral configurado permanece inalterado (fixo), podendo ser devolvido ao modo automático (seed) quando desejado.

---

### User Story 6 - Suporte completo no MCP para trajetória, balanço e posicionamento automático (Priority: P3)

Um assistente de IA conectado via MCP consegue consultar as novas capacidades no catálogo, criar e atualizar fogos definindo ponto de partida, ângulo da trajetória e balanço lateral (ou deixando-os automáticos pela seed), restaurar qualquer um desses atributos para o modo automático pela seed, inspecionar os valores configurados no show e posicionar fogos automaticamente em uma faixa livre a partir de um instante desejado.

**Why this priority**: Garante paridade total entre a edição humana na interface e a autoria assistida por IA via MCP.

**Independent Test**: Usar as ferramentas do MCP para criar um fogo com ângulo fixo e balanço zero, outro automático por seed, um terceiro com posicionamento automático em faixa livre a partir do mesmo instante, inspecionar o show resultante e salvar/reabrir o arquivo `.fw` verificando fidelidade total.

**Acceptance Scenarios**:

1. **Given** uma IA consultando o catálogo e a inspeção do show pelo MCP, **When** lê os metadados e os fogos existentes, **Then** vê os limites válidos e o estado atual (automático pela seed vs valor fixo) do ponto de partida, ângulo da trajetória e balanço lateral de cada fogo.
2. **Given** uma IA criando ou atualizando fogos pelo MCP, **When** informa valores explícitos para ponto de partida, ângulo da trajetória e/ou balanço lateral, **Then** esses atributos são gravados como valores fixos (independentes da seed) e refletidos imediatamente na sessão e na ponte ao vivo do navegador.
3. **Given** uma IA editando um fogo que tinha trajetória ou balanço fixos pelo MCP, **When** solicita restaurar esses campos para o modo automático (pela seed), **Then** o fogo volta a derivar trajetória e/ou balanço a partir da sua seed.
4. **Given** uma IA criando fogos pelo MCP sem fixar uma faixa específica (ou solicitando encaixe automático a partir de um instante), **When** a primeira faixa já está ocupada naquele horário, **Then** o sistema posiciona o fogo automaticamente na primeira faixa livre abaixo (criando uma nova faixa se necessário), seguindo a mesma regra do soltar no céu.

---

### Edge Cases

- **Efeito sem fase de subida (ex.: Mine):** como dispara direto da base sem voo de foguete, não possui trajetória aérea de subida nem balanço lateral de foguete; os controles de trajetória de subida e balanço aparecem como não aplicáveis ou desabilitados para esse tipo na interface, e o MCP ignora parâmetros exclusivos de subida recebidos para esse tipo retornando um aviso explicativo na resposta sem abortar a operação (especialmente em criações/atualizações em lote).
- **Alterar o ponto de explosão após fixar o ponto de partida ou o ângulo/curvatura:** mover o ponto de explosão mantém o ponto de partida na base e o ângulo/curvatura fixados exatamente nos valores escolhidos pelo usuário, recalculando o arco de ligação até o novo ponto de explosão sem reverter para o modo aleatório da seed.
- **Limites extremos nas bordas do céu:** ao arrastar o ponto de explosão ou o ponto de partida muito perto das bordas esquerda/direita ou da base, os valores são limitados à área válida do palco para que o foguete permaneça visível e alcançável.
- **Camada oculta ao clicar em um bloco na timeline:** se o usuário selecionar explicitamente um bloco que pertence a uma camada oculta (olho desligado), o marcador e a curva guia do bloco selecionado são exibidos no palco em estilo visual esmaecido com o rótulo discreto "Camada oculta", permitindo editar sua posição e trajetória normalmente enquanto a reprodução continua respeitando a camada oculta (sem disparar o fogo).
- **Soltar fogo no céu fora da área válida (ex.: sobre a barra superior ou sidebar):** soltar sobre painéis da interface que não são o céu nem a timeline cancela a operação sem criar fogo acidental.
- **Soltar fogo no céu com a primeira camada recolhida:** mesmo que a primeira camada visível esteja recolhida visualmente na timeline, o encaixe automático continua buscando uma faixa livre dentro dela (ou criando nova faixa nessa mesma camada) sem pular para outras camadas e sem perda; caso todas as camadas estejam ocultas, usa a primeira camada existente e notifica de forma discreta.
- **Soltar fogo no céu perto do fim da duração atual do show:** se o fogo inserido a partir do cursor de tempo ultrapassar a duração total atual do show, a duração do show se expande automaticamente para acomodá-lo (mantendo o comportamento já existente ao adicionar blocos na timeline).
- **Retrocompatibilidade de arquivos `.fw` antigos (v1, v2 e v3):** abrir shows salvos anteriormente sem campos de trajetória ou balanço preserva exatamente o comportamento determinístico original guiado pela seed, sem quebrar arquivos antigos.
- **Salvamento e reabertura de shows com valores fixos:** salvar um arquivo `.fw` contendo fogos com ponto de partida/ângulo e balanço fixos (incluindo balanço exatamente `0`) e reabri-lo restaura exatamente quais propriedades eram manuais e quais eram automáticas pela seed.
- **Recarregamento em modo Teste ou com parâmetros na URL:** a correção do carregamento instantâneo sem tela branca deve valer igualmente independentemente de parâmetros na URL ou estado inicial do navegador.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Ao abrir ou recarregar o aplicativo, o sistema MUST apresentar fundo escuro e estilização visual desde o primeiro quadro renderizado pelo navegador, eliminando qualquer exibição temporária de tela branca ou elementos sem formatação visual.
- **FR-002**: O carregamento inicial MUST priorizar a exibição imediata da interface pronta, evitando bloqueios visíveis de 1 a 3 segundos entre a abertura da página e a apresentação da aparência final do aplicativo.
- **FR-003**: No modo planejador, clicar ou selecionar um bloco de fogo na timeline MUST exibir imediatamente o marcador de posição de explosão (e sua guia de trajetória) no palco do céu, independentemente de onde esteja o cursor de tempo da timeline; caso o bloco pertença a uma camada oculta, o marcador selecionado MUST ser exibido em estilo esmaecido com o rótulo discreto "Camada oculta".
- **FR-004**: Com um bloco selecionado na timeline (mesmo com o cursor de tempo fora dele), o usuário MUST poder arrastar seu marcador no céu para reposicionar o ponto de explosão com atualização imediata.
- **FR-005**: Quando nenhum bloco estiver selecionado ou após desselecionar clicando fora, marcadores de fogos fora do cursor de tempo MUST deixar de ser exibidos, mantendo visíveis todos os fogos em camadas ativas intersectados pelo cursor de tempo.
- **FR-006**: No modo planejador, o usuário MUST poder arrastar qualquer tipo de fogo da biblioteca lateral e soltá-lo diretamente sobre o palco do céu.
- **FR-007**: Ao soltar um fogo sobre o palco do céu, o ponto onde o usuário soltou MUST definir o ponto de explosão desse fogo, respeitando os limites válidos da área do céu e utilizando a paleta de cor selecionada na biblioteca e uma nova seed aleatória.
- **FR-008**: Ao soltar um fogo sobre o palco do céu, o sistema MUST inseri-lo automaticamente na timeline iniciando no instante atual do cursor de tempo (respeitando o ajuste de grade/snap quando ativado), buscando de cima para baixo a primeira faixa sem colisão dentro da primeira camada visível; se todas as faixas dessa camada estiverem ocupadas naquele intervalo, o sistema MUST criar automaticamente uma nova faixa livre nessa mesma camada (sem pular para outras camadas) e posicionar o fogo nela.
- **FR-009**: Durante o arraste de um fogo da biblioteca sobre o palco do céu, o sistema MUST exibir feedback visual claro no ponto de soltura indicando que o palco aceita o posicionamento e qual será o local da explosão.
- **FR-010**: Cada fogo com fase de subida MUST possuir três controles independentes de trajetória: posição horizontal do ponto de partida na linha da base, posição do ponto de explosão no céu e ângulo de disparo em graus em relação à vertical (`-60°` para a esquerda até `+60°` para a direita, onde `0°` representa disparo vertical para cima), definindo a direção inicial de saída a partir da base e curvando o arco no ar até atingir exatamente o ponto de explosão definido.
- **FR-011**: Ao criar um novo fogo (seja soltando no céu, arrastando na timeline ou criando sem valores explícitos), o ponto de partida na base e o ângulo de disparo MUST ser gerados aleatoriamente de forma determinística a partir da seed dentro de faixas realistas moderadas (origem próxima abaixo do ponto de explosão e inclinação natural moderada), enquanto o modo manual e o MCP liberam a faixa completa (toda a largura válida da base e ângulo de `-60°` a `+60°`).
- **FR-012**: Enquanto o ponto de partida ou o ângulo de disparo de um fogo estiver no modo automático (seed), alterar a seed do bloco MUST recalcular de forma reproduzível o(s) parâmetro(s) em modo automático.
- **FR-013**: Assim que o usuário alterar manualmente o ponto de partida na base ou o ângulo de disparo, o sistema MUST fixar o parâmetro alterado em modo manual e ignorar a seed para esse parâmetro daquele bloco, inclusive quando a seed for alterada posteriormente.
- **FR-014**: Para o fogo selecionado no planejador, o sistema MUST exibir no palco do céu a curva guia da trajetória ligando o ponto de partida na base ao ponto de explosão, com 3 alças interativas (ponto de partida na base, ponto de explosão no céu e controle do ângulo de disparo), além de controles dedicados no bloco e opção clara para restaurar ponto de partida e/ou ângulo de disparo ao modo automático pela seed.
- **FR-015**: A simulação visual e a busca instantânea por cursor de tempo (scrubbing) MUST reproduzir fielmente o arco configurado (tanto no modo automático por seed quanto no modo fixo manual), garantindo que o foguete saia do ponto de partida na base com o ângulo de disparo definido e exploda exatamente no ponto de explosão configurado.
- **FR-016**: Cada fogo com fase de subida MUST possuir um parâmetro configurável de intensidade do balanço lateral (oscilação durante a subida) na faixa manual completa de `0%` (totalmente reto, zero balanço) até `100%` (balanço lateral acentuado).
- **FR-017**: Ao criar um novo fogo sem valor explícito de balanço lateral, a intensidade do balanço MUST ser definida aleatoriamente de forma determinística a partir da seed do bloco dentro de uma faixa realista moderada (entre quase reto e oscilação natural); alterar a seed enquanto estiver no modo automático MUST atualizar esse balanço de forma reproduzível.
- **FR-018**: Assim que o usuário alterar manualmente o balanço lateral (incluindo defini-lo como zero/reto), o sistema MUST fixar esse valor e ignorar a seed para o balanço daquele bloco, inclusive se a seed for alterada depois, oferecendo também opção para restaurá-lo ao modo automático pela seed.
- **FR-019**: A simulação física da subida MUST respeitar exatamente o nível de balanço lateral definido: em zero, o foguete não apresenta oscilação lateral alguma; em valores maiores, apresenta oscilação proporcional mantendo a chegada exata ao ponto de explosão.
- **FR-020**: O catálogo e as ferramentas de inspeção do MCP MUST expor os parâmetros, limites, valores atuais e o indicador de modo (automático por seed vs fixo manual) para trajetória (ponto de partida, ponto de explosão, ângulo) e balanço lateral de cada fogo.
- **FR-021**: As ferramentas de criação e atualização de fogos do MCP MUST permitir definir explicitamente trajetória (ponto de partida na base e/ou ângulo de disparo) e balanço lateral como valores fixos, bem como limpar/restaurar individualmente qualquer um desses campos para o modo automático guiado pela seed; ao receber parâmetros exclusivos de subida para efeitos sem fase de subida (como `mine`), o MCP MUST ignorá-los e incluir um aviso explicativo na resposta sem abortar a operação.
- **FR-022**: O MCP MUST suportar a inserção de fogos com escolha automática da primeira faixa livre a partir de um instante informado (buscando de cima para baixo dentro da camada alvo — ou primeira camada visível por padrão — e criando nova faixa nessa mesma camada se todas estiverem ocupadas), reproduzindo a mesma semântica do posicionamento pelo céu.
- **FR-023**: As alterações de trajetória, balanço e posicionamento automático feitas pelo MCP MUST sincronizar corretamente com a visualização ao vivo do planejador quando a ponte local estiver conectada.
- **FR-024**: O formato de arquivo de show `.fw` MUST persistir integralmente os parâmetros manuais de trajetória e balanço lateral (distinguindo valor fixo — inclusive zero — de modo automático pela seed), preservando 100% de compatibilidade na leitura de arquivos `.fw` criados em versões anteriores.

### Key Entities

- **Bloco de Fogo (Show Cue)**: Unidade autoral posicionada em uma faixa e instante de início no show, agora composta além de tipo, cor, seed, tempos e ponto de explosão por:
  - **Configuração de Trajetória**: Estado independente para ponto de partida na linha da base e ângulo de disparo em graus em relação à vertical (`-60°` a `+60°`, onde `0°` é vertical para cima) — cada um podendo estar em modo automático derivado da seed ou fixo manual — combinados ao ponto de explosão no céu para definir o arco exato percorrido pelo foguete.
  - **Configuração de Balanço Lateral**: Estado que indica se a oscilação lateral na subida é automática (derivada da seed) ou fixa (definida manualmente, de reto/zero até balanço máximo).
- **Marcador e Guia de Trajetória no Palco**: Representação visual interativa no céu exibida para os fogos sob o cursor de tempo em camadas visíveis e sempre para o fogo atualmente selecionado na timeline, exibindo a curva do arco e as três alças editáveis (ponto de partida na base, ponto de explosão e ângulo/curvatura de saída).
- **Alocador Automático de Faixa Livre**: Regra determinística que, dado um instante de início, a duração do fogo e a camada alvo (por padrão, a primeira camada visível), busca de cima para baixo a primeira faixa livre sem sobreposição dentro dessa camada e cria uma nova faixa nessa mesma camada quando todas as suas faixas estiverem ocupadas naquele intervalo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% das aberturas ou recarregamentos do site, o primeiro quadro exibido ao usuário já apresenta o fundo escuro e a interface estilizada, com 0 ms de tela branca ou elementos sem formatação visível.
- **SC-002**: Ao clicar em qualquer bloco da timeline (com o cursor de tempo em qualquer outro segundo), o marcador no céu aparece em menos de 100 ms e permite reposicionamento imediato por arraste em 100% dos casos.
- **SC-003**: Arrastar e soltar um fogo da biblioteca sobre o céu cria o bloco exatamente no instante do cursor de tempo com o ponto de explosão correspondente ao ponto solto e sem sobreposição em faixa ocupada em 100% das tentativas, inclusive ao soltar 5 ou mais fogos consecutivos no mesmo instante.
- **SC-004**: Um fogo recém-criado apresenta variação de trajetória ao trocar sua seed; após edição manual da trajetória, alterar a seed 10 vezes consecutivas produz 0% de desvio no ponto de partida e no ângulo configurados.
- **SC-005**: Um fogo configurado manualmente com balanço lateral zero sobe sem nenhum deslocamento oscilatório lateral perceptível durante todo o trajeto até a explosão, independentemente da seed atribuída ao bloco.
- **SC-006**: Salvar um show contendo mistura de fogos automáticos (por seed) e fogos com trajetória/balanço fixos (incluindo balanço zero) e reabrir o arquivo `.fw` preserva 100% dos valores e modos originais, e shows salvos em versões anteriores abrem sem erros nem alterações de comportamento.
- **SC-007**: Todas as novas operações (consultar catálogo, criar/atualizar trajetória e balanço fixos, restaurar para automático por seed, inspecionar estado e alocar faixa livre automaticamente) funcionam integralmente via MCP com 100% de paridade funcional em relação à interface gráfica.

## Assumptions

- **Início ao soltar no céu**: "a partir do ponto atual onde a barra do timelapse está" significa que o início do bloco (momento do disparo/início da subida) é posicionado no instante atual do cursor de tempo (obedecendo ao snap da timeline quando habilitado).
- **Criação automática de faixa quando todas estão cheias**: quando todas as faixas existentes estiverem ocupadas no instante do cursor ao soltar um fogo no céu, criar automaticamente uma nova faixa livre na camada ativa (primeira camada visível, ou primeira camada caso todas estejam ocultas) é preferível a bloquear ou rejeitar o soltar.
- **Escopo da seed ao fixar parâmetros manualmente**: cada um dos três parâmetros autônomos de subida — ponto de partida na base, ângulo/curvatura de saída e balanço lateral — possui seu próprio estado automático (seed) vs fixo (manual). Alterar manualmente apenas um deles fixa somente aquele parâmetro enquanto os demais permanecem guiados pela seed; e a seed continua sempre governando o padrão de explosão/faíscas e qualquer atributo que permaneça no modo automático.
- **Modo Teste (Sandbox)**: o modo de disparo livre para testes continua funcionando como hoje; as novas ferramentas autorais de trajetória, balanço e soltar no céu pertencem ao modo Planejador e ao MCP (e são refletidas na reprodução Preview e Play Show).
- **Efeitos sem subida (Mine)**: por dispararem instantaneamente da base, não têm fase de voo de foguete e portanto não aplicam balanço lateral nem trajeto aéreo de foguete, mantendo posicionamento horizontal no céu e encaixe automático ao soltar no céu normalmente.
