# Feature Specification: Seletor de Cenários, Câmera 3D Livre e Cenário "Praia à Noite"

**Feature Branch**: `009-scenarios-night-beach`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Crie essa spec em uma nova branch. Vamos tentar implementar cenarios no nosso app. Quero um dropdown no nosso navbar superior que permita escolher cenarios. O primeiro que temos, é o fundo preto atual. O segundo cenario será uma praia a noite. Precisamos fazer um cenario 3D, com nuvens volumetricas, shaders, etc. Coloquei uma imagem de referencia."

**Visual Reference**: [night-beach-reference.jpg](./references/night-beach-reference.jpg)

## Clarifications

### Session 2026-12-21

- Q: O cenário escolhido no dropdown deve ficar salvo dentro do arquivo `.fw` do show e ser acessível pelo MCP, ou deve atuar apenas como preferência visual local? → A: Opção A — Salvar o cenário escolhido (e o enquadramento de câmera configurado) no arquivo `.fw` do show com retrocompatibilidade total para arquivos antigos (que continuam abrindo em "Fundo Preto" com câmera padrão) e expor os cenários e controles no MCP para agentes de IA.
- Q: De onde os fogos devem parecer disparados na "Praia à Noite", e como a praia deve se enquadrar quando a timeline do Planejador estiver aberta? → A: Por ser um cenário verdadeiramente 3D, o aplicativo deve oferecer uma ferramenta dedicada de câmera para girar e mover a câmera livremente em todas as dimensões (rotação e deslocamento nos 3 eixos) para que o usuário ajuste o enquadramento desejado, partindo de um enquadramento inicial fiel à referência com fogos lançados sobre a costa/mar e com opção de redefinir para a visão padrão.
- Q: O cenário "Praia à Noite" deve ser puramente visual ou incluir também som ambiente suave de ondas do mar? → A: Puramente visual nesta entrega — deixar sem som ambiente de mar por enquanto (mantendo apenas o áudio existente dos fogos), pois o sistema sonoro de cenários será retrabalhado em uma iteração futura.
- Q: Como o usuário deve controlar o giro e o movimento em 3 dimensões da câmera enquanto a ferramenta de câmera 3D estiver ativa? → A: Opção A — Mouse + Teclado no modo Câmera 3D (botão esquerdo arrastando gira a visão; botão direito ou Shift+arrastar desloca lateral/verticalmente; rodinha avança/recua; teclas WASD + Q/E ou setas movem livremente nos 3 eixos, suspendendo temporariamente os atalhos de fogos Q–U apenas enquanto o modo Câmera 3D estiver ativo).
- Q: Qual deve ser a amplitude de giro e exploração permitida para a câmera 3D dentro do cenário "Praia à Noite"? → A: Opção A — Exploração ampla 360° no volume costeiro (giro horizontal completo de 360°, inclinação vertical livre da areia/ondas até o alto do céu e deslocamento nos 3 eixos sobre a praia e o mar, estendendo areia noturna, mar e abóbada de nuvens volumétricas em toda a volta sem cortes visíveis, mantendo os fogos ancorados no palco sobre a costa/mar).
- Q: Como os marcadores do céu e o ato de soltar/editar fogos devem se comportar enquanto a ferramenta de câmera 3D está ativa e depois que a câmera foi girada em 360°? → A: Opção A — Visão limpa no modo Câmera + proteção fora do palco (oculta os marcadores/guias do céu enquanto a ferramenta de câmera 3D está ativa; ao desativá-la, os marcadores reaparecem projetados na perspectiva 3D atual e soltar fogos projeta no palco sobre o mar, exibindo aviso discreto com atalho para "Redefinir câmera" se o usuário tentar soltar um fogo apontando para fora do palco).
- Q: A ferramenta de câmera 3D deve ficar acessível também no Modo Teste, e o enquadramento personalizado da câmera deve ser mantido ao trocar entre "Fundo Preto" e "Praia à Noite"? → A: Opção A — Acessível no Modo Teste + preservar câmera entre cenários (disponibiliza botão discreto da ferramenta de câmera 3D também no Modo Teste ao lado de "← Voltar ao Planejador" e mantém o enquadramento atual da câmera ao alternar entre "Fundo Preto" e "Praia à Noite", com "Redefinir câmera" sempre disponível em 1 clique).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Escolher cenários pelo dropdown da barra superior (Priority: P1)

Ao planejar ou visualizar um show no PyroLab, o usuário encontra um menu suspenso (dropdown) discreto na barra superior exibindo o cenário ativo e permitindo alternar instantaneamente entre os cenários disponíveis: inicialmente **"Fundo Preto"** (o ambiente minimalista padrão atual) e **"Praia à Noite"** (novo cenário 3D litorâneo noturno).

**Why this priority**: É o ponto de entrada principal para a funcionalidade de cenários e estabelece a base extensível para que novos ambientes possam ser adicionados no futuro sem alterar a navegação do aplicativo.

**Independent Test**: Abrir o Planejador, abrir o dropdown de cenários na barra superior, alternar entre "Fundo Preto" e "Praia à Noite" (com e sem fogos na timeline) e confirmar troca visual imediata sem perda de estado do show.

**Acceptance Scenarios**:

1. **Given** o usuário abre o PyroLab em um novo show, **When** observa a barra superior, **Then** vê o dropdown de cenários indicando **"Fundo Preto"** como opção ativa e o palco exibindo o céu preto tradicional.
2. **Given** o usuário possui um show em edição com camadas, faixas, fogos e cursor posicionado em um instante específico, **When** abre o dropdown de cenários e seleciona **"Praia à Noite"**, **Then** o ambiente do palco muda imediatamente para a praia noturna em 3D preservando 100% do título, camadas, faixas, fogos, seleção e posição do cursor.
3. **Given** o usuário está visualizando o cenário **"Praia à Noite"**, **When** abre o dropdown e volta para **"Fundo Preto"**, **Then** o céu retorna imediatamente ao fundo preto puro sem resíduos visuais do cenário anterior e sem sobrecarga de processamento.
4. **Given** o dropdown de cenários está aberto, **When** o usuário navega pelas opções usando o teclado, confirma com Enter ou fecha com Escape/clique fora, **Then** o menu responde com acessibilidade completa sem acionar atalhos indesejados do editor.

---

### User Story 2 - Vivenciar o cenário 3D "Praia à Noite" fiel à referência visual (Priority: P1)

Ao selecionar **"Praia à Noite"**, o usuário visualiza um ambiente 3D noturno litorâneo coerente com a imagem de referência ([night-beach-reference.jpg](./references/night-beach-reference.jpg)): céu escuro com nuvens volumétricas densas em movimento suave, horizonte marítimo nítido, oceano escuro com múltiplas linhas de ondas quebrando com espuma rendada em direção à costa e faixa de areia úmida em primeiro plano — construído com profundidade tridimensional real para sustentar diferentes ângulos e posições de câmera, mantendo atmosfera escura o suficiente para os fogos brilharem com máximo contraste.

**Why this priority**: Entrega o valor visual central pedido pelo usuário — transformar o céu vazio em um palco noturno 3D realista e atmosférico que eleva a imersão dos shows pirotécnicos.

**Independent Test**: Selecionar "Praia à Noite" sem nenhum fogo ativo e observar a cena em diferentes enquadramentos (padrão, elevado, lateral e aproximado), verificando presença contínua de nuvens volumétricas em deriva, horizonte limpo, ondas quebrando com espuma e areia úmida em tonalidade noturna fiel à referência, sem dependência de conexão com a internet.

**Acceptance Scenarios**:

1. **Given** o usuário seleciona **"Praia à Noite"** no enquadramento padrão, **When** observa o ambiente em repouso (sem fogos), **Then** visualiza claramente quatro planos tridimensionais integrados: areia úmida escura em primeiro plano, múltiplas linhas de ondas quebrando com cristas brancas e espuma rendada sobre água escura, horizonte marítimo limpo e céu noturno coberto por nuvens volumétricas em camadas.
2. **Given** o cenário **"Praia à Noite"** está ativo durante alguns segundos, **When** o usuário observa o céu e o mar, **Then** percebe movimento orgânico contínuo — nuvens derivando suavemente e ondas avançando, quebrando, formando espuma e espraiando sobre a areia úmida em ritmo natural.
3. **Given** o usuário dispara ou reproduz qualquer um dos 17 tipos de fogos em qualquer paleta de cores sobre **"Praia à Noite"**, **When** os fogos sobem e explodem, **Then** a luminosidade noturna do cenário permanece escura e equilibrada, garantindo que núcleos incandescentes, rastros, fumaça e cores químicas dos fogos continuem nítidos e dominantes na cena, sem nenhum som ambiente extra nesta entrega.
4. **Given** o aplicativo está sendo utilizado totalmente offline, **When** o usuário ativa **"Praia à Noite"**, **Then** todo o cenário carrega e anima normalmente sem falhas ou elementos ausentes.

---

### User Story 3 - Ferramenta de câmera 3D para girar e mover o enquadramento em todas as dimensões (Priority: P1)

Por se tratar de um espaço 3D, o usuário conta com uma ferramenta dedicada de controle de câmera na interface que permite **girar** (olhar/rotacionar livremente horizontal e verticalmente) e **mover** a câmera em todas as três dimensões espaciais (esquerda/direita, cima/baixo e frente/trás) para compor o enquadramento desejado — seja aproximando da linha das ondas, subindo para uma vista panorâmica da praia e do céu, ou ajustando o ponto de vista acima da timeline — com uma ação rápida para restaurar a câmera ao enquadramento padrão.

**Why this priority**: Permite explorar de verdade a tridimensionalidade do cenário "Praia à Noite" (e dos fogos em 3D) e resolve naturalmente diferentes preferências de enquadramento no Planejador e no Play Show.

**Independent Test**: Ativar a ferramenta de câmera 3D na barra superior, girar a visão para esquerda/direita e cima/baixo, deslocar a câmera lateralmente, verticalmente e para frente/trás (aproximando/afastando da praia), desativar a ferramenta para editar fogos normalmente sem mover a câmera por engano e acionar "Redefinir câmera" para voltar exatamente à vista inicial.

**Acceptance Scenarios**:

1. **Given** o usuário está no Planejador em qualquer cenário, **When** ativa a ferramenta de câmera 3D, **Then** consegue girar a visão arrastando com o botão esquerdo, deslocar lateral/verticalmente arrastando com o botão direito (ou `Shift` + arrastar), avançar/recuar com a rodinha do mouse e mover livremente nas três dimensões com `WASD` + `Q/E` (ou setas) com resposta suave e imediata.
2. **Given** a ferramenta de câmera 3D está ativa no cenário **"Praia à Noite"**, **When** o usuário move e gira a câmera para vistas mais altas, laterais ou próximas da areia/ondas, **Then** o céu com nuvens volumétricas, o oceano, a linha do horizonte, a praia e os fogos mantêm coerência tridimensional contínua sem revelar cortes bruscos, fendas ou "paredes falsas", e a câmera é impedida de atravessar para baixo da areia ou da superfície do mar.
3. **Given** o usuário ajustou a câmera para um enquadramento personalizado (com os marcadores temporariamente ocultos durante o modo Câmera), **When** desativa a ferramenta de câmera para voltar à edição normal do show, **Then** o novo enquadramento permanece aplicado, os marcadores e guias reaparecem projetados na perspectiva 3D atual e clicar/arrastar marcadores ou soltar fogos no céu funciona normalmente sem mover a câmera acidentalmente (avisando discretamente se o usuário tentar soltar um fogo apontando para fora da área do palco).
4. **Given** o usuário alterou a posição e o ângulo da câmera, **When** aciona a opção de **Redefinir câmera**, **Then** a câmera retorna imediatamente ao enquadramento frontal padrão do cenário.
5. **Given** o usuário definiu um enquadramento personalizado no Planejador, **When** entra em **Play Show** ou **Modo Teste**, **Then** o enquadramento escolhido é preservado fielmente na apresentação e no disparo livre.

---

### User Story 4 - Iluminação dinâmica e reflexos dos fogos sobre nuvens, mar e areia (Priority: P2)

Quando fogos de artifício sobem e explodem no cenário **"Praia à Noite"**, o ambiente responde organicamente à luz de cada efeito: as nuvens volumétricas são iluminadas na cor das explosões, a superfície escura do mar e a espuma das ondas refletem os clarões e as cores dos fogos, e a areia úmida na linha d'água recebe um leve brilho refletido — mantendo coerência luminosa a partir de qualquer ângulo da câmera 3D.

**Why this priority**: É o que integra fisicamente os fogos ao ambiente 3D — sem reação luminosa nas nuvens, na água e na areia, os fogos pareceriam sobrepostos a um plano de fundo estático.

**Independent Test**: Com "Praia à Noite" ativo, disparar fogos de cores distintas (ex.: vermelho, azul, dourado) em pontos diferentes do céu (tanto no enquadramento padrão quanto com a câmera reposicionada) e confirmar que nuvens próximas, água abaixo e areia úmida refletem a cor e a posição de cada explosão, escurecendo suavemente quando o fogo se apaga.

**Acceptance Scenarios**:

1. **Given** o cenário **"Praia à Noite"** está ativo, **When** um fogo de cor vibrante explode no céu, **Then** as nuvens volumétricas próximas ao ponto da explosão se iluminam temporariamente com a tonalidade do fogo e retornam suavemente ao azul-grafite noturno quando o clarão se dissipa.
2. **Given** foguetes sobem e explodem sobre o oceano noturno, **When** a luz atinge a água e a costa, **Then** reflexos dinâmicos ondulados da cor dos fogos aparecem na superfície do mar, a espuma das ondas ganha realce luminoso colorido e a areia úmida reflete suavemente a claridade do céu.
3. **Given** o usuário está no Planejador e pausa a pré-visualização ou arrasta manualmente o cursor de tempo até o meio de uma explosão, **When** os fogos ficam congelados naquele instante, **Then** a iluminação das nuvens e os reflexos no mar correspondem exatamente aos fogos visíveis naquele quadro congelado.

---

### User Story 5 - Consistência entre Planejador, Modo Teste, Play Show e controle "Reflexo / Horizonte" (Priority: P2)

O cenário selecionado e o enquadramento de câmera acompanham o usuário de forma coerente em todos os modos do aplicativo (**Planejador**, **Modo Teste** e **Apresentação / Play Show**), sem conflitar com o botão legado "Reflexo / Horizonte" nem interferir no encerramento automático do modo Loop.

**Why this priority**: Garante que a experiência de cenários funcione perfeitamente tanto na criação quanto na apresentação final em tela cheia e no disparo livre do Modo Teste.

**Independent Test**: Selecionar "Praia à Noite", ajustar a câmera, entrar no Modo Teste e disparar rajadas de fogos; voltar ao Planejador e executar Play Show com Loop ativado; verificar o comportamento do controle "Reflexo / Horizonte" ao alternar entre "Praia à Noite" e "Fundo Preto".

**Acceptance Scenarios**:

1. **Given** o usuário selecionou **"Praia à Noite"** no Planejador, **When** alterna para o **Modo Teste**, **Then** o cenário da praia noturna e o enquadramento de câmera ativo permanecem preservados, o usuário pode disparar fogos livremente com iluminação nas nuvens e reflexos no mar e também pode acionar o botão discreto da ferramenta de câmera 3D (ao lado de "← Voltar ao Planejador") para explorar outros ângulos.
2. **Given** o usuário selecionou **"Praia à Noite"** e ativa **Play Show**, **When** a apresentação inicia em tela cheia, **Then** 100% da interface (incluindo o dropdown de cenários e a ferramenta de câmera) fica oculta, exibindo apenas o cenário 3D noturno no enquadramento escolhido e os fogos, mantendo saída protegida por duplo ESC.
3. **Given** o modo **Play Show** com **Loop** ativado está rodando no cenário **"Praia à Noite"**, **When** o último fogo do show termina e todas as faíscas e fumaças desaparecem, **Then** o sistema aguarda os 3 segundos de céu sem fogos (com nuvens e ondas continuando animadas naturalmente) e reinicia o show em 0,0s sem travar.
4. **Given** o usuário tinha **"Reflexo / Horizonte"** ativado em **"Fundo Preto"**, **When** troca para **"Praia à Noite"**, **Then** o oceano 3D próprio da praia substitui automaticamente o plano simples de reflexo (sem sobreposição dupla de água), o controle na barra lateral informa claramente que o cenário atual já inclui mar e reflexos e, ao voltar para **"Fundo Preto"**, a preferência anterior de "Reflexo / Horizonte" é restaurada.

---

### User Story 6 - Persistência no arquivo `.fw` e suporte completo no MCP (Priority: P3)

O cenário selecionado e o enquadramento personalizado da câmera 3D fazem parte do projeto de show: são salvos e restaurados fielmente nos arquivos `.fw` (com retrocompatibilidade total para arquivos antigos) e ficam disponíveis para consulta e edição por assistentes de IA conectados via MCP.

**Why this priority**: Mantém paridade completa entre autoria manual, salvamento de projetos e automação via MCP, preservando 100% dos shows criados em versões anteriores.

**Independent Test**: Criar um show em "Praia à Noite" com câmera personalizada, salvar em `.fw`, abrir um show antigo (confirmando que carrega em "Fundo Preto" com câmera padrão), reabrir o novo `.fw` (confirmando restauração exata de cenário e câmera) e validar consulta/alteração de cenário e câmera pelas ferramentas do MCP.

**Acceptance Scenarios**:

1. **Given** um usuário configurou o cenário **"Praia à Noite"** e ajustou um enquadramento personalizado de câmera 3D, **When** salva o arquivo `.fw` e o reabre depois (ou por arrastar e soltar na janela), **Then** o show restaura exatamente o cenário **"Praia à Noite"** e o mesmo enquadramento de câmera salvo.
2. **Given** um arquivo de show `.fw` criado antes desta funcionalidade (versões anteriores do formato), **When** o usuário abre esse arquivo no PyroLab, **Then** o show carrega sem erros com o cenário **"Fundo Preto"** e enquadramento de câmera padrão, preservando 100% do comportamento anterior.
3. **Given** o usuário altera o cenário ou a câmera em um show já salvo, **When** verifica o indicador de estado na barra superior, **Then** o show passa a indicar alterações não salvas até ser salvo novamente; ao clicar em **"Novo"**, o show em branco inicia em **"Fundo Preto"** com câmera padrão.
4. **Given** um agente de IA conectado via MCP consulta o catálogo e inspeciona o show atual, **When** lê as opções disponíveis e solicita alterar o cenário ou o enquadramento de câmera (ou restaurar a câmera para o padrão), **Then** o MCP expõe a lista de cenários e os limites de câmera, aplica a mudança imediatamente na sessão (e na ponte ao vivo do navegador, se conectada) e persiste o resultado ao salvar `.fw`.

---

### Edge Cases

- **Limites físicos da câmera 3D**: Ao movimentar a câmera para baixo, para os lados ou para longe, limites seguros impedem que a câmera atravesse abaixo da superfície da areia/oceano ou saia da área válida do cenário, garantindo que o usuário nunca fique "preso no vazio" (e o botão Redefinir câmera restaura imediatamente a vista padrão em qualquer situação).
- **Conflito entre ferramenta de câmera e edição no céu**: Enquanto a ferramenta de câmera estiver desativada, arrastar no palco continua reservado à edição de marcadores/trajetórias (Planejador) ou ao disparo de fogos (Modo Teste); enquanto a ferramenta de câmera estiver ativa, gestos de movimentação/rotação movem a câmera sem disparar fogos nem deslocar marcadores acidentalmente.
- **Posicionamento de fogos após mover/girar a câmera**: Quando o usuário altera o enquadramento da câmera e volta para editar marcadores ou soltar fogos da biblioteca sobre o céu, o ponto onde ele clica/solta continua correspondendo visualmente ao local do palco 3D sob o ponteiro na visão atual; se a câmera estiver apontada para fora da área válida do palco (por exemplo, olhando de costas para o mar), o sistema evita criar um fogo fora da cena e exibe um aviso discreto com atalho para redefinir a câmera.
- **Troca de cenário durante reprodução ativa (`Play Preview`)**: A pré-visualização continua fluindo sem reiniciar o tempo; fogos já no ar passam imediatamente a iluminar nuvens/ondas ao mudar para "Praia à Noite" ou voltam ao céu preto limpo ao retornar para "Fundo Preto".
- **Redimensionamento da janela e diferentes proporções de tela (tela cheia, ultrawide, meia-tela 16:9)**: A barra superior acomoda o dropdown de cenários e o acionador da ferramenta de câmera sem sobrepor outros controles; o horizonte, as ondas, a praia e as nuvens se adaptam à proporção da janela sem faixas vazias, cortes abruptos ou distorção excessiva.
- **Sobreposição de menus na barra superior**: Abrir o dropdown de cenários fecha automaticamente outros popovers abertos na barra superior (como o popover MCP), e vice-versa.
- **Marcadores e curvas de trajetória no Planejador**: Os marcadores de explosão, alças de lançamento e guias de trajetória sobre o palco permanecem legíveis sobre as nuvens escuras e sobre o mar da "Praia à Noite" em qualquer enquadramento de câmera.
- **Muitos fogos simultâneos (rajadas/finale)**: Mesmo durante clímax densos com múltiplos clarões simultâneos, a iluminação acumulada sobre nuvens, mar e areia permanece controlada sem "estourar" a tela inteira para branco nem derrubar drasticamente a fluidez visual.
- **Hardware gráfico mais modesto**: Em dispositivos com menor capacidade gráfica, o cenário "Praia à Noite" mantém operação estável sem congelar a aba do navegador, mantendo "Fundo Preto" sempre acessível como alternativa de menor consumo.
- **Carregamento inicial sem tela branca**: A adição do seletor de cenários, da ferramenta de câmera e do cenário 3D preserva a abertura instantânea em fundo escuro sem qualquer flash de tela branca sem formatação.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema DEVE exibir um seletor suspenso (dropdown) na barra superior do Planejador apresentando o cenário ativo e permitindo ao usuário escolher entre os cenários disponíveis no catálogo.
- **FR-002**: O catálogo de cenários DEVE incluir inicialmente duas opções — **"Fundo Preto"** (opção padrão) e **"Praia à Noite"** — estruturado de maneira extensível para permitir a adição futura de novos cenários sem reestruturar a interface de seleção.
- **FR-003**: Ao selecionar um novo cenário no dropdown, o sistema DEVE aplicar a troca imediatamente no palco preservando o enquadramento atual da câmera 3D e sem descartar, reiniciar ou modificar os elementos do show em construção (título, camadas, faixas, fogos, seleção atual ou posição do cursor de tempo).
- **FR-004**: Quando **"Fundo Preto"** estiver selecionado, o sistema DEVE manter integralmente o visual atual de céu totalmente preto, o funcionamento existente do botão **"Reflexo / Horizonte"** e o desempenho original sem manter processamento residual do cenário 3D da praia.
- **FR-005**: Quando **"Praia à Noite"** estiver selecionado, o sistema DEVE exibir um cenário 3D noturno litorâneo coerente com a imagem de referência (`references/night-beach-reference.jpg`), contínuo em 360° ao redor do observador e composto por:
  - abóbada de céu noturno escuro com nuvens volumétricas em camadas, profundidade tridimensional real e deriva contínua suave em toda a volta;
  - horizonte oceânico contínuo e nítido em toda a amplitude voltada ao mar;
  - oceano 3D animado com múltiplas linhas de ondas quebrando em direção à praia, cristas espumosas orgânicas e rastros rendados de espuma sobre água escura;
  - faixa de areia úmida costeira com extensão contínua lateral e traseira (evitando cortes ou bordas vazias ao girar em 360°) e zona natural de espraiamento onde a água avança e recua, mantendo coerência visual quando observado de qualquer posição e ângulo da câmera.
- **FR-006**: O cenário **"Praia à Noite"** DEVE manter luminosidade ambiente noturna baixa e natural em todos os planos (nuvens, água, espuma e areia), garantindo alto contraste e nitidez para todos os 17 tipos de fogos de artifício, seus rastros, fumaça e paletas de cor.
- **FR-007**: O cenário **"Praia à Noite"** DEVE reagir dinamicamente em tempo real à luz dos fogos ativos no céu, iluminando as nuvens volumétricas conforme a posição e a cor de cada explosão/clarão, projetando reflexos coloridos dinâmicos na superfície do mar e realçando suavemente a espuma das ondas e a areia úmida, com retorno gradual ao estado noturno quando os fogos se apagam.
- **FR-008**: Todos os elementos visuais do cenário **"Praia à Noite"** DEVEM ser gerados localmente em tempo real sem depender de conexão externa ou carregamento de imagens, texturas ou vídeos de terceiros.
- **FR-009**: O cenário selecionado e o enquadramento de câmera ativo DEVEM permanecer consistentes nos modos **Planejador**, **Modo Teste** e **Play Show**; no **Modo Teste** o botão discreto da ferramenta de câmera 3D permanece acessível ao lado de "← Voltar ao Planejador", enquanto no **Play Show** 100% dos controles de interface (incluindo o dropdown de cenários e a ferramenta de câmera) permanecem ocultos.
- **FR-010**: Quando **"Praia à Noite"** estiver ativo, o sistema DEVE suprimir o plano simples do controle **"Reflexo / Horizonte"** para evitar dupla superfície de água, sinalizar claramente no controle lateral que o cenário atual já inclui mar e reflexos e restaurar o estado anterior de "Reflexo / Horizonte" caso o usuário retorne para **"Fundo Preto"**.
- **FR-011**: Durante o modo **Play Show** com **Loop** ativado, a verificação de céu limpo antes da contagem de 3 segundos DEVE considerar exclusivamente a dissipação das partículas e fumaça dos fogos de artifício, nunca sendo bloqueada pela animação contínua das nuvens ou das ondas do cenário.
- **FR-012**: O sistema DEVE persistir o cenário selecionado e o enquadramento personalizado de câmera 3D dentro do arquivo `.fw` do show, marcando o show como alterado quando modificados, restaurando-os fielmente ao reabrir o arquivo e garantindo retrocompatibilidade total para arquivos `.fw` anteriores (que DEVEM abrir em **"Fundo Preto"** com enquadramento de câmera padrão).
- **FR-013**: O sistema DEVE disponibilizar uma **ferramenta dedicada de câmera 3D** acessível na barra superior do Planejador e de forma discreta no Modo Teste (ao lado de "← Voltar ao Planejador") que permita, enquanto ativa:
  - girar livremente a câmera em 360° horizontais e inclinação vertical livre (da areia/ondas até o alto do céu) arrastando com o botão esquerdo do mouse;
  - deslocar a câmera lateral e verticalmente arrastando com o botão direito do mouse (ou `Shift` + botão esquerdo) e avançar/recuar com a rodinha do mouse;
  - movimentar a câmera continuamente em todas as três dimensões espaciais (esquerda/direita, frente/trás e cima/baixo — tanto sobre a praia quanto sobre o mar) usando as teclas `WASD` + `Q/E` (ou setas direcionais);
  - aplicar limites seguros no volume costeiro que impeçam a câmera de atravessar para baixo do solo/areia ou da superfície da água, ou de sair da região válida do cenário;
  - oferecer uma ação de **Redefinir câmera** em 1 clique para retornar imediatamente ao enquadramento inicial padrão (fiel à proporção da imagem de referência na "Praia à Noite").
- **FR-014**: O modo de controle da ferramenta de câmera 3D DEVE ser claramente indicado quando ativo (incluindo legenda discreta dos controles) e isolado das ações de edição de fogos: enquanto ativo, oculta temporariamente os marcadores e guias do céu para enquadramento limpo, suspende os atalhos de seleção de fogos que conflitam com a navegação (`Q–U`) e não dispara fogos acidentalmente; ao ser desativado, restaura integralmente os atalhos e reexibe os marcadores/guias projetados na perspectiva 3D atual, recusando com aviso discreto (e atalho para **Redefinir câmera**) qualquer tentativa de soltar um fogo fora da área válida do palco.
- **FR-015**: O cenário **"Praia à Noite"** DEVE ser puramente visual nesta entrega, sem adicionar som ambiente de mar ou vento e mantendo intacto o comportamento atual de áudio dos fogos de artifício.
- **FR-016**: As ferramentas de integração externa (MCP) DEVEM expor o catálogo de cenários disponíveis e os limites de enquadramento de câmera, incluir o cenário ativo e o estado da câmera na inspeção do show e permitir alterar o cenário e ajustar ou redefinir o enquadramento de câmera na sessão (com sincronização imediata quando a ponte ao vivo estiver conectada).
- **FR-017**: Ao pausar ou movimentar manualmente o cursor de tempo no Planejador, a iluminação das nuvens e os reflexos do oceano em **"Praia à Noite"** DEVEM refletir com fidelidade os fogos visíveis naquele instante congelado, preservando a legibilidade dos marcadores e guias de trajetória do editor a partir do ponto de vista atual da câmera.
- **FR-018**: O dropdown de cenários e os controles da ferramenta de câmera na barra superior DEVEM ser operáveis por mouse e teclado (abrir, navegar, selecionar, fechar com `Esc` ou clique fora), fechar popovers concorrentes da barra superior ao abrir e manter layout limpo em janelas largas e reduzidas (meia-tela 16:9).

### Key Entities *(include if feature involves data)*

- **Cenário (`Scenario`)**: Entrada do catálogo de ambientes do aplicativo, composta por identificador único estável, rótulo em português para exibição no dropdown, descrição curta e atributos de comportamento (como indicar se o cenário substitui o plano simples de reflexo/horizonte).
- **Enquadramento de Câmera 3D (`CameraView`)**: Estado espacial da câmera do palco, composto pela posição nos três eixos (horizontal, altura e profundidade) e pela orientação/direção de visualização, distinguindo entre enquadramento padrão do palco e enquadramento personalizado pelo usuário.
- **Configuração Ambiental do Show**: Parte persistida no projeto de show contendo o identificador do cenário ativo (padrão: **"Fundo Preto"**) e o estado de enquadramento de câmera opcional (padrão quando omitido), sincronizada entre interface, arquivos `.fw` e MCP.
- **Composição Ambiental "Praia à Noite"**: Conjunto dos planos visuais tridimensionais integrados (nuvens volumétricas noturnas, horizonte, oceano com ondas quebrando e espuma, e faixa de areia úmida) acoplado às fontes de luz dinâmicas produzidas pelos fogos ativos em cena.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: O usuário consegue localizar o dropdown de cenários na barra superior e alternar entre "Fundo Preto" e "Praia à Noite" em no máximo 2 cliques (menos de 3 segundos), sem perder nenhum dado do show em andamento.
- **SC-002**: A troca entre qualquer cenário do catálogo torna-se visível no palco em menos de 300 milissegundos, sem recarregamento de página nem congelamento perceptível da interface.
- **SC-003**: Em um computador doméstico moderno em tela 1080p com pelo menos 10 fogos ativos simultaneamente sobre o cenário "Praia à Noite", a cena mantém animação contínua e fluida igual ou superior a 30 quadros por segundo (com meta de 60 quadros por segundo em equipamentos com aceleração gráfica dedicada).
- **SC-004**: Em verificação visual comparativa com a referência fornecida ([night-beach-reference.jpg](./references/night-beach-reference.jpg)), o cenário "Praia à Noite" exibe de forma claramente reconhecível os 4 elementos principais (nuvens noturnas volumétricas em camadas, horizonte marítimo limpo, múltiplas ondas quebrando com espuma rendada e areia úmida em primeiro plano), mantendo 100% dos 17 tipos de fogos e marcadores do editor nítidos e legíveis tanto no enquadramento padrão quanto após reposicionar a câmera.
- **SC-005**: Um usuário consegue ativar a ferramenta de câmera 3D, girar a visão e deslocar a câmera nas 3 dimensões (esquerda/direita, cima/baixo e frente/trás) sem conflito com a edição de fogos e retornar ao enquadramento padrão em 1 clique, sem nunca atravessar abaixo da areia ou do mar.
- **SC-006**: Em 100% das reproduções em modo **Play Show** com **Loop** ativado no cenário "Praia à Noite", o show encerra o ciclo após a dissipação das faíscas e fumaça e reinicia automaticamente após os 3 segundos regulamentares sem bloqueio.
- **SC-007**: 100% dos shows salvos em `.fw` com cenário e câmera personalizados restauram o mesmo cenário e enquadramento ao serem reabertos, e 100% dos arquivos `.fw` criados antes desta funcionalidade abrem sem erros em **"Fundo Preto"** com câmera padrão e sem regressão visual ou funcional.
- **SC-008**: 100% das operações de consulta e alteração de cenário e câmera disponíveis ao usuário na interface também funcionam de forma equivalente via MCP, incluindo sincronização ao vivo quando conectada.

## Assumptions

- O catálogo de cenários começa com 2 cenários ("Fundo Preto" e "Praia à Noite"), mas é concebido desde o início para permitir que novos cenários (ex.: montanhas, cidade à noite, lago) sejam acrescentados no futuro usando o mesmo seletor da barra superior.
- O público-alvo utiliza navegadores desktop modernos com aceleração gráfica 3D ativa, mantendo o mesmo perfil de compatibilidade já exigido pelo PyroLab.
- Todo o cenário "Praia à Noite" é gerado localmente em tempo real sem depender de arquivos de imagem ou vídeo externos, preservando o funcionamento 100% offline e autossuficiente do aplicativo.
- O som ambiente de ondas/praia fica explicitamente fora de escopo nesta entrega e será trabalhado em uma iteração futura dedicada ao sistema sonoro.
- No enquadramento inicial padrão de "Praia à Noite", a câmera parte de uma vista frontal sobre a faixa de areia olhando para o oceano e o céu (proporção inspirada na imagem de referência), com os fogos sendo lançados a partir da região da linha costeira/mar em direção ao céu noturno; o usuário pode então usar a ferramenta de câmera 3D para alterar livremente ângulo, altura, lateralidade e aproximação conforme preferir.
- No Modo Teste (em que a barra superior do Planejador fica oculta), o cenário escolhido anteriormente permanece ativo automaticamente (trocado pela barra superior do Planejador), enquanto a ferramenta de câmera 3D continua acessível de forma discreta ao lado do botão "← Voltar ao Planejador".
