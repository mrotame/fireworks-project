# Feature Specification: Construtor de Shows Pirotécnicos (Show Builder)

**Feature Branch**: `[003-show-builder]`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Nosso MVP foi um sucesso. COnfirmamos a viabilidade do projeto, podemos seguir para a proxima fase. EU gostaria de transformar o projeto em um Software de construção de shows. Ele deve ter uma barra de timeline na parte inferior, para que possamos arrastar (drag) os fogos que queremos para essa barra. Um botão de play-preview no topo que rodará a cena, além de um botão para salvar a cena localmente. Crie um formato proprietario .fw que conterá todos os dados necessarios para carregar a cena completamente exatamente igual ao estado de quando ela foi salva ao abrir o arquivo. Crie um botão também \"play-show\" que rodará a cena em full screen (escondendo toda a HUD), e parará ao apertar ESC duas vees (uma vez o ESC aparece uma mensagem de confirmação na tela, e se apertar ESC novamente nos proximos segundos, o show encerrará, voltando ao HUD de construção do show)"

## Clarifications

### Session 2026-12-20

- Q1: Como o usuário deve definir e editar onde cada fogo da timeline explode no céu? (FR-005) → A: Posição livre 2D editável no céu — ao soltar na timeline, o evento recebe uma posição padrão e, quando selecionado, exibe um marcador arrastável no céu para escolher o ponto exato de detonação (armazenado em coordenadas normalizadas).
- Q2: O que deve acontecer ao final do show no modo `Play Show`? (FR-013) → A: Por padrão, permanecer no céu escuro em tela cheia (sem expor a HUD) até o usuário encerrar manualmente com duplo `ESC`; além disso, incluir uma configuração selecionável pelo usuário para ativar repetição contínua em loop indefinidamente do início ao fim durante `Play Show` (até encerramento por duplo `ESC`), persistida na cena `.fw`.
- Q3: Qual nível de fidelidade o formato `.fw` deve garantir ao recarregar uma cena salva? (FR-016) → A: Restauração integral de todo o estado autoral e de edição da cena (todos os eventos, tempos, tipos, cores, faixas, posições no céu, duração, configurações como *Reflexo / Horizonte*, modo de repetição em loop, áudio e visualização da timeline), mantendo a leve variação orgânica natural das faíscas a cada execução.
- Q: Ao clicar em uma área vazia do céu durante a construção do show (fora do modo `Play Show`), o que deve acontecer? (FR-005) → A: No planejador, desativar disparos manuais ao clicar no céu (o palco serve exclusivamente para visualizar o show e posicionar marcadores dos eventos da timeline); oferecer um botão "Modo Teste" que alterna a tela para o modo livre idêntico ao MVP (disparar fogos clicando/segurando no céu) com botão para retornar ao planejador preservando o show em construção.
- Q: Como o arquivo proprietário `.fw` deve armazenar os dados da cena ao ser salvo localmente? (FR-014) → A: Formato binário proprietário compacto com cabeçalho de assinatura, versão de esquema e verificação de integridade (checksum) para detectar corrupção ou adulteração.
- Q: Quando a opção de repetição em loop está ativada no modo `Play Show`, em qual momento o show deve reiniciar do início (`0,0s`)? (FR-013) → A: Aguardar todas as faíscas e fumaça do último fogo se apagarem completamente no céu, esperar 3 segundos no céu escuro e então reiniciar automaticamente em `0,0s`.
- Q: Na barra de timeline, o instante marcado por um evento (ex.: `5,0s`) deve representar o momento em que o foguete é lançado da base ou o momento em que ele explode no céu? (FR-007) → A: A borda esquerda do bloco representa o início do lançamento, e o bloco é um retângulo cujo comprimento corresponde proporcionalmente à existência inteira do fogo na tela (do lançamento até o apagamento completo, ex.: 5 segundos ocupam 5 segundos na régua); internamente o bloco exibe uma forma de onda sonora/envelope que destaca visualmente o pico exato da explosão (e picos secundários quando houver), com a cor da caixa refletindo a cor do fogo e identificação fácil do tipo (ícone + nome).
- Q: Ao arrastar ou soltar blocos de fogos horizontalmente na timeline, o posicionamento no tempo deve usar encaixe magnético (snap) na grade ou movimentação totalmente livre? (FR-004) → A: Encaixe magnético (snap) na grade com botão para ligar/desligar na timeline e atalho segurando `Alt` para ajuste livre fino temporário ao alinhar picos de explosão.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Construção de Show na Timeline por Arrastar e Soltar (Priority: P1)

Como criador de espetáculos pirotécnicos, quero arrastar qualquer fogo da biblioteca lateral para uma barra de timeline na parte inferior e ajustar seu momento, cor, faixa e posição, para coreografar uma sequência personalizada de fogos de artifício de forma visual e intuitiva.

**Why this priority**: A barra de timeline com arrastar e soltar é o núcleo da transformação do simulador interativo em um software de construção de shows. Sem ela, o usuário não consegue compor nenhuma cena programada.

**Independent Test**: Abrir o aplicativo, arrastar pelo menos 3 tipos diferentes de fogos da barra lateral para instantes distintos e simultâneos da timeline inferior, reposicionar um deles na linha do tempo, alterar sua cor e remover outro. Verificar que todos os eventos aparecem ordenados no tempo correto, com indicação visual clara de tipo e cor.

**Acceptance Scenarios**:

1. **Given** o construtor de shows está aberto com uma timeline vazia e a paleta de cor "Vermelho" selecionada na barra lateral, **When** o usuário arrasta o fogo *Chrysanthemum* da barra lateral e solta sobre a marca de `2,0s` na timeline inferior, **Then** um novo bloco retangular de *Chrysanthemum* na cor "Vermelho" é criado iniciando em `2,0s`, com comprimento proporcional à duração completa do efeito na tela, forma de onda interna marcando claramente o instante da explosão e identificação visível do tipo (ícone e nome).
2. **Given** já existe um evento na marca de `2,0s` na primeira faixa da timeline, **When** o usuário arrasta outro fogo (ex.: *Willow*) para o mesmo instante `2,0s`, **Then** o novo evento é acomodado em uma faixa separada no mesmo instante `2,0s`, permitindo disparos simultâneos sem ocultar ou sobrescrever o evento existente.
3. **Given** um evento está presente na timeline, **When** o usuário o arrasta horizontalmente ao longo da timeline para `5,5s`, **Then** o instante de disparo do evento é atualizado em tempo real para `5,5s`.
4. **Given** um evento está selecionado na timeline, **When** o usuário altera sua cor química, arrasta seu marcador de alvo no céu para outra posição 2D ou solicita sua duplicação ou remoção, **Then** a alteração reflete imediatamente no evento selecionado sem afetar os demais eventos do show.
5. **Given** o usuário inicia o arraste de um fogo da barra lateral, **When** solta o ponteiro fora da área útil da timeline, **Then** o arraste é cancelado silenciosamente sem adicionar nenhum evento indevido.
6. **Given** o usuário está no planejador de shows com eventos na timeline, **When** aciona o botão "Modo Teste", **Then** a tela alterna para o modo livre idêntico ao MVP (permitindo clicar e segurar no céu para testar fogos e cores livremente) e exibe um botão para voltar ao planejador restaurando intacto o show em construção.

---

### User Story 2 - Pré-visualização da Cena no Editor (`Play Preview`) (Priority: P1)

Como criador de shows, quero clicar em um botão `Play Preview` na barra superior para assistir à cena programada rodando no céu enquanto acompanho o avanço na timeline, para validar ritmo, sincronismo e impacto visual durante a construção.

**Why this priority**: Construir um show sem poder pré-visualizá-lo dentro do próprio editor inviabiliza o ciclo criativo de ajuste e refinamento.

**Independent Test**: Com pelo menos 3 fogos posicionados em tempos distintos (ex.: `0,5s`, `2,0s` e `2,0s` simultâneos), clicar em `Play Preview`, observar o cursor percorrer a timeline disparando cada fogo no tempo exato com som e visual corretos, pausar no meio, mover o cursor para `1,5s` e retomar a pré-visualização.

**Acceptance Scenarios**:

1. **Given** existem fogos programados em `1,0s`, `2,5s` e `4,0s` e o cursor está em `0,0s`, **When** o usuário clica em `Play Preview` na barra superior, **Then** o cursor avança em tempo real pela timeline e cada fogo é disparado com seu tipo, cor e alvo correspondentes no instante exato programado, mantendo a HUD de construção visível.
2. **Given** o `Play Preview` está em andamento, **When** o usuário clica em pausar ou parar, **Then** a reprodução é interrompida conforme o comando (pausar congela o cursor no instante atual; parar interrompe a sequência e retorna o cursor ao ponto de partida).
3. **Given** a reprodução está parada ou pausada, **When** o usuário clica em `2,0s` na régua da timeline e inicia `Play Preview`, **Then** a cena começa a ser reproduzida a partir de `2,0s`, disparando apenas os eventos iguais ou posteriores a esse instante.
4. **Given** a timeline não possui nenhum evento programado, **When** o usuário clica em `Play Preview`, **Then** o sistema exibe um aviso claro informando que é necessário adicionar ao menos um fogo na timeline antes de pré-visualizar.

---

### User Story 3 - Salvar e Carregar Shows no Formato Proprietário `.fw` (Priority: P1)

Como criador de shows, quero salvar minha cena localmente em um arquivo proprietário `.fw` e poder abri-lo posteriormente para recuperar exatamente o mesmo estado em que o projeto estava quando foi salvo, para guardar, versionar e compartilhar meus espetáculos com segurança.

**Why this priority**: Sem persistência fiel e reutilizável, todo o esforço de coreografar um show se perde ao fechar o aplicativo, impedindo o uso real como software de criação.

**Independent Test**: Montar um show completo com múltiplos fogos, cores variadas, faixas simultâneas, configurações de ambiente (como *Reflexo / Horizonte* ligado) e nome definido; clicar em Salvar para baixar o arquivo `.fw`; recarregar a página ou limpar o projeto; abrir o arquivo `.fw` salvo e comprovar que todos os eventos, configurações e estado do editor retornam idênticos ao momento do salvamento.

**Acceptance Scenarios**:

1. **Given** o usuário criou um show com vários eventos em múltiplas faixas, cores distintas, posições personalizadas no céu, título definido, *Reflexo / Horizonte* ativado e opção de repetição em loop configurada, **When** clica no botão de salvar na barra superior, **Then** um arquivo local com extensão `.fw` é gerado e salvo contendo integralmente todos os dados necessários da cena.
2. **Given** o aplicativo está aberto em um estado limpo ou com outro show, **When** o usuário abre o arquivo `.fw` salvo anteriormente, **Then** todos os eventos (tipo, cor, instante, faixa e posição espacial no céu), a duração, o título do show, as configurações de cena (*Reflexo / Horizonte*, repetição em loop, estado de áudio) e o estado de visualização da timeline são restaurados exatamente iguais ao momento em que o arquivo foi salvo.
3. **Given** o usuário está editando um show com alterações ainda não salvas, **When** tenta abrir outro arquivo `.fw` ou iniciar um novo show em branco, **Then** o sistema solicita confirmação antes de descartar as alterações pendentes.
4. **Given** o usuário tenta abrir um arquivo corrompido, adulterado ou que não segue o formato `.fw`, **When** o carregamento é processado, **Then** o sistema recusa o arquivo, exibe uma mensagem de erro clara em português explicando que o arquivo não é um show `.fw` válido e mantém intacto o show atual no editor.

---

### User Story 4 - Apresentação em Tela Cheia (`Play Show`) com Saída Protegida por Duplo ESC (Priority: P2)

Como apresentador de um espetáculo pirotécnico, quero clicar em `Play Show` para executar a cena em tela cheia sem nenhum elemento de interface visível e só sair do show mediante confirmação por duplo pressionamento de `ESC`, para proporcionar uma experiência limpa e imersiva sem risco de interrupção acidental.

**Why this priority**: Este modo entrega a finalidade final do show construído — apresentá-lo com acabamento profissional em tela cheia, protegido contra toques acidentais no teclado.

**Independent Test**: Com um show montado na timeline, clicar em `Play Show`. Confirmar entrada em tela cheia com ocultação total da HUD. Pressionar `ESC` uma vez e confirmar que o show continua tocando com a mensagem de confirmação na tela. Aguardar a mensagem sumir (sem segundo `ESC`) e confirmar continuidade. Pressionar `ESC` duas vezes dentro de 3 segundos e confirmar encerramento imediato do show com retorno ao HUD de construção.

**Acceptance Scenarios**:

1. **Given** existe ao menos um fogo programado na timeline, **When** o usuário clica no botão `Play Show` na barra superior, **Then** o aplicativo entra em tela cheia, oculta completamente toda a HUD (barra superior, barra lateral, timeline, cursores/marcadores de edição e dicas) e reproduz a cena do início (`0,0s`) com áudio e visuais completos.
2. **Given** o modo `Play Show` está em execução, **When** o usuário pressiona `ESC` uma primeira vez, **Then** o show não é encerrado e uma mensagem discreta de confirmação aparece na tela instruindo a pressionar `ESC` novamente nos próximos 3 segundos para encerrar o show.
3. **Given** a mensagem de confirmação de saída está visível após o primeiro `ESC`, **When** o usuário pressiona `ESC` novamente dentro da janela de 3 segundos, **Then** o show é encerrado imediatamente, a tela cheia é finalizada e toda a HUD de construção do show é restaurada exatamente no estado anterior à apresentação.
4. **Given** a mensagem de confirmação de saída está visível após o primeiro `ESC`, **When** o usuário não pressiona `ESC` novamente dentro de 3 segundos, **Then** a mensagem desaparece automaticamente e o show segue em execução sem exibir a HUD de construção.
5. **Given** o modo `Play Show` está em execução com a opção de repetição em loop desativada (padrão), **When** todos os fogos e efeitos programados terminam, **Then** a tela permanece no céu escuro em tela cheia sem exibir a HUD até o usuário encerrar com duplo `ESC`.
6. **Given** o modo `Play Show` está em execução com a opção de repetição em loop ativada pelo usuário, **When** todos os eventos programados já foram disparados e a última faísca e fumaça se apagam completamente no céu, **Then** após uma pausa de 3 segundos no céu escuro o espetáculo reinicia automaticamente a partir de `0,0s` indefinidamente, sem exibir a HUD, até o usuário encerrar com duplo `ESC`.
7. **Given** a timeline está vazia, **When** o usuário clica em `Play Show`, **Then** o aplicativo não entra em tela cheia e informa que não há fogos programados para apresentar.

---

### User Story 5 - Ergonomia de Edição e Navegação em Shows Longos (Priority: P3)

Como criador de espetáculos mais elaborados, quero nomear meu show, dar zoom e rolar ao longo da linha do tempo e ajustar facilmente a duração do espetáculo, para compor desde vinhetas curtas de 15 segundos até apresentações de vários minutos com precisão.

**Why this priority**: Garante escalabilidade de uso quando os shows crescem além de poucos segundos, sem bloquear a entrega do fluxo central de criação, pré-visualização, salvamento e apresentação.

**Independent Test**: Criar um show com duração de 2 minutos, aplicar zoom para posicionar fogos com precisão de décimos de segundo no início, rolar até o minuto `1:45` para adicionar o grand finale, dar zoom out para ver o show inteiro na barra inferior e salvar em `.fw`.

**Acceptance Scenarios**:

1. **Given** o usuário está construindo um show, **When** aplica zoom in ou zoom out na barra de timeline, **Then** a escala temporal se expande (permitindo posicionamento mais fino) ou se contrai (permitindo visão geral do show) mantendo a legibilidade da régua e dos blocos de fogos.
2. **Given** o usuário arrasta um fogo para além do final atual da timeline, **When** o evento é solto, **Then** a duração da timeline expande-se automaticamente para acomodar o novo evento sem truncá-lo.
3. **Given** o usuário edita o nome do show na barra superior, **When** salva o arquivo `.fw`, **Then** o nome sugerido do arquivo e os metadados internos refletem o título definido pelo usuário.

---

### Edge Cases

- **Primeiro `ESC` interceptado pelo navegador em tela cheia**: Em navegadores modernos, o primeiro `ESC` pode encerrar a tela cheia nativa do sistema antes mesmo de acionar a segunda confirmação. Mesmo nessa situação, o aplicativo MUST manter a HUD completamente oculta, continuar reproduzindo o show sem interrupção e exibir a mensagem de confirmação de saída; somente o segundo `ESC` dentro dos 3 segundos encerra o show e restaura a HUD de construção.
- **Múltiplos fogos no mesmo instante**: Disparar 5 ou mais fogos simultaneamente na mesma marca temporal deve manter todos os eventos legíveis em faixas separadas na timeline e disparar todos sem perda de eventos.
- **Abertura em tela de resolução ou proporção diferente**: Um arquivo `.fw` criado em monitor ultrawide e aberto em tela menor (ou vice-versa) deve manter as posições relativas dos fogos dentro dos limites visíveis do céu.
- **Alteração da duração ou exclusão do último evento**: Se o cursor de reprodução estiver posicionado além do fim após redução da timeline, ele deve se ajustar automaticamente dentro do intervalo válido.
- **Atalhos de teclado durante digitação ou `Play Show`**: Teclas de atalho existentes (`1`–`0`, `Q`–`U`, `Tab`, `M`) não devem disparar trocas de tipo/barra lateral enquanto o usuário digita o nome do show ou durante `Play Show`.
- **Arquivo `.fw` inválido, truncado ou de versão futura incompatível**: Deve ser rejeitado com mensagem amigável em português, preservando o estado atual do editor sem corrupção.
- **Cliques acidentais ou tentativa de edição durante `Play Show`**: Cliques no céu ou teclas comuns durante `Play Show` não devem disparar fogos extras não programados nem exibir controles do editor.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O aplicativo MUST apresentar uma interface de construção de shows composta por: barra superior de ações (`Play Preview`, `Play Show`, `Modo Teste`, `Salvar`, `Abrir` e título do show), biblioteca lateral de tipos de fogos e cores químicas, palco central de visualização do céu e barra de timeline fixa na parte inferior.
- **FR-002**: O sistema MUST permitir que o usuário arraste qualquer um dos 17 tipos de fogos da biblioteca lateral diretamente para a barra de timeline inferior, criando um evento pirotécnico no instante correspondente ao ponto de soltura com a paleta de cores atualmente selecionada.
- **FR-003**: A barra de timeline MUST exibir uma régua de tempo legível, um cursor visual de reprodução (playhead) e suporte a múltiplas faixas simultâneas para organizar fogos que disparam no mesmo instante ou em sobreposição.
- **FR-004**: O sistema MUST permitir selecionar qualquer evento na timeline para mover seu instante de início/lançamento (via arraste horizontal na timeline ou ajuste direto), trocar sua faixa, alterar sua paleta de cor, duplicá-lo ou excluí-lo; o arraste horizontal MUST oferecer encaixe magnético (snap) na grade temporal com botão para ligar/desligar na barra de timeline e desativação temporária ao segurar `Alt` para ajuste livre fino.
- **FR-005**: Cada evento programado na timeline MUST possuir uma posição espacial 2D livre no céu (armazenada em coordenadas normalizadas); ao ser solto na timeline, o evento recebe uma posição padrão válida no céu e, sempre que selecionado, exibe um marcador visual arrastável diretamente sobre a área do céu para ajustar com precisão seu ponto de detonação. No modo planejador, cliques diretos em áreas vazias do céu NÃO disparam fogos manualmente.
- **FR-006**: A barra de timeline MUST suportar posicionamento manual do cursor (scrubbing) clicando ou arrastando sobre a régua de tempo, além de controles de zoom horizontal e rolagem temporal.
- **FR-007**: O botão `Play Preview` na barra superior MUST reproduzir a cena dentro do editor (mantendo a HUD visível) a partir da posição atual do cursor, avançando o cursor em sincronia com o tempo real e disparando cada evento no instante exato programado com visual e áudio completos.
- **FR-008**: Durante `Play Preview`, o sistema MUST oferecer controles claros para pausar, retomar e parar a reprodução, restaurando o controle de edição ao encerrar; quando o cursor atinge o final da duração configurada do show durante `Play Preview`, a reprodução MUST encerrar automaticamente e reposicionar o cursor ao ponto de partida do preview (deixando as faíscas finais apagarem naturalmente no céu).
- **FR-009**: O botão `Play Show` na barra superior MUST iniciar a apresentação do show a partir do instante `0,0s` em modo tela cheia, ocultando 100% da HUD (barra superior, barra lateral, timeline, marcadores de edição e dicas visuais).
- **FR-010**: Durante `Play Show`, ao pressionar a tecla `ESC` uma primeira vez, o sistema MUST manter o show em andamento sem restaurar a HUD e exibir uma mensagem discreta de confirmação na tela informando para pressionar `ESC` novamente nos próximos 3 segundos para encerrar o show.
- **FR-011**: Durante `Play Show`, ao pressionar `ESC` uma segunda vez dentro da janela de confirmação de 3 segundos, o sistema MUST encerrar imediatamente o show, sair da tela cheia e retornar ao HUD completo de construção exatamente no estado anterior ao início da apresentação.
- **FR-012**: Durante `Play Show`, caso a janela de 3 segundos após o primeiro `ESC` expire sem um segundo pressionamento, a mensagem de confirmação MUST desaparecer automaticamente e o show MUST continuar normalmente sem exibir a HUD.
- **FR-013**: O sistema MUST disponibilizar uma configuração selecionável pelo usuário para ativar ou desativar a repetição contínua em loop do show no modo `Play Show` (desativada por padrão): quando desativada, ao término de todos os fogos e efeitos a tela permanece no céu escuro em tela cheia sem expor a HUD até o duplo `ESC`; quando ativada, após todos os eventos serem disparados e a última faísca e fumaça se apagarem completamente no céu, o sistema aguarda 3 segundos no céu escuro e reinicia automaticamente do instante `0,0s` indefinidamente até o encerramento por duplo `ESC`.
- **FR-014**: O sistema MUST definir um formato binário proprietário compacto com extensão `.fw`, composto por cabeçalho de assinatura própria, versão de esquema, verificação de integridade (checksum) e carga de dados estruturada capaz de detectar imediatamente corrupção ou adulteração.
- **FR-015**: Ao acionar o botão de salvar na barra superior, o sistema MUST exportar localmente um arquivo `.fw` contendo todos os dados necessários para restaurar integralmente a cena ao estado exato do momento do salvamento: metadados (título, datas/versão), duração, configurações globais da cena (*Reflexo / Horizonte*, repetição em loop do show, estado de áudio/mudo), lista completa de faixas e eventos (tipo de fogo, cor, instante, faixa, posição espacial 2D normalizada) e estado de edição da timeline (zoom, estado do snap, posição do cursor e evento selecionado).
- **FR-016**: Ao abrir um arquivo `.fw`, o sistema MUST restaurar integralmente todo o estado autoral e de edição da cena exatamente como estava no momento do salvamento (eventos, tempos, tipos, cores, faixas, posições no céu, duração, configurações ambientais, loop e estado da timeline), preservando a leve variação orgânica natural das faíscas a cada execução.
- **FR-017**: O sistema MUST permitir abrir/carregar um arquivo `.fw` local, validando sua assinatura, versão e estrutura antes de substituir a cena atual e restaurando todos os elementos e configurações exatamente como salvos.
- **FR-018**: Caso um arquivo `.fw` selecionado seja inválido, corrompido ou de versão incompatível, o sistema MUST recusar o carregamento, exibir mensagem clara de erro em português e preservar inalterada a cena aberta no editor.
- **FR-019**: As coordenadas espaciais dos eventos armazenadas no formato `.fw` MUST ser independentes da resolução ou tamanho da janela, assegurando composição proporcional equivalente ao abrir o mesmo arquivo em telas diferentes.
- **FR-020**: O sistema MUST indicar visualmente quando há modificações não salvas no show e solicitar confirmação antes de sobrescrever a cena atual ao carregar outro arquivo `.fw` ou criar um novo show.
- **FR-021**: O sistema MUST desativar atalhos globais de edição enquanto o usuário digita em campos de texto e bloquear disparos manuais ou atalhos de edição durante o modo `Play Show`.
- **FR-022**: O sistema MUST exibir feedback claro ao usuário caso tente acionar `Play Preview` ou `Play Show` com a timeline vazia.
- **FR-023**: O sistema MUST oferecer um modo "Teste" acessível pela barra superior do planejador que oculta os controles da timeline e exibe uma experiência idêntica ao simulador livre do MVP (disparo manual de fogos e rajadas ao clicar/segurar no céu usando a barra lateral de tipos e cores), contendo um botão visível para retornar ao planejador preservando integralmente o show em edição.
- **FR-024**: Cada evento na timeline MUST ser representado visualmente como um bloco retangular cuja borda esquerda marca o instante de início/lançamento e cujo comprimento na régua representa proporcionalmente toda a duração de existência daquele fogo na tela (do lançamento até o apagamento das faíscas). O bloco MUST exibir internamente uma forma de onda sonora (waveform) que destaca com clareza o pico do momento da explosão (além de picos secundários em efeitos como *Multi-Break*, *Crossette* ou *Crackling*), ter sua cor/borda vinculada à cor química escolhida para o fogo e apresentar identificação imediata do tipo de fogo (ícone e rótulo legível).

### Key Entities *(include if feature involves data)*

- **Show (Cena)**: Entidade raiz que representa um espetáculo pirotécnico completo, contendo título, duração total, configurações de ambiente e apresentação (*Reflexo / Horizonte*, repetição em loop no `Play Show`, estado de áudio), coleção de faixas, coleção de eventos pirotécnicos e estado de visualização da timeline (posição do cursor, nível de zoom e estado do snap na grade).
- **Faixa da Timeline (Track)**: Camada horizontal na barra de timeline utilizada para organizar e visualizar múltiplos eventos simultâneos ou agrupados tematicamente sem sobreposição visual.
- **Evento Pirotécnico (Cue)**: Elemento agendado na timeline contendo identificador único, tipo de fogo (um dos 17 tipos disponíveis), paleta de cor química, instante de início/lançamento em segundos, duração total estimada na tela com perfil de pico(s) de explosão para exibição da forma de onda no bloco, referência à faixa e coordenadas espaciais normalizadas do alvo no céu.
- **Arquivo de Show (`.fw`)**: Documento binário proprietário compacto e portátil salvo localmente, contendo cabeçalho de assinatura, versão do formato, soma de verificação de integridade (checksum) e representação completa e autossuficiente de um Show.
- **Sessão de Reprodução**: Estado efêmero de execução durante `Play Preview` ou `Play Show`, mantendo modo ativo, tempo decorrido, fila de eventos pendentes, estado de pausa e temporizador de confirmação do duplo `ESC`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um usuário consegue montar um show com pelo menos 5 fogos (incluindo ao menos 2 disparos simultâneos) arrastando-os da biblioteca lateral para a timeline e iniciar o `Play Preview` em menos de 60 segundos na primeira tentativa.
- **SC-002**: 100% dos eventos programados na timeline são disparados dentro de uma tolerância de até 50 ms em relação ao instante agendado tanto em `Play Preview` quanto em `Play Show`.
- **SC-003**: Salvar qualquer show em arquivo `.fw`, reiniciar completamente o aplicativo e reabrir o arquivo restaura 100% dos eventos, atributos, posições espaciais, configurações de ambiente e estado do editor sem nenhuma diferença em relação ao estado salvo.
- **SC-004**: 100% das tentativas de carregar arquivos inválidos, adulterados ou de formato incorreto exibem mensagem de erro clara em português e preservam intacto o projeto aberto.
- **SC-005**: Durante `Play Show`, 0 elementos da HUD ficam visíveis; 100% dos primeiros pressionamentos de `ESC` exibem a confirmação sem interromper o show, e 100% dos segundos pressionamentos dentro de 3 segundos encerram o show e restauram a HUD completa em menos de 500 ms.
- **SC-006**: O construtor mantém interação fluida ao arrastar, editar e reproduzir shows com pelo menos 100 eventos programados distribuídos em múltiplas faixas.

## Assumptions

- Todos os 17 tipos de fogos e 9 paletas químicas já existentes no MVP continuam integralmente disponíveis no construtor de shows.
- O salvamento e o carregamento de arquivos `.fw` ocorrem 100% localmente no dispositivo do usuário, sem dependência de servidor, conta ou armazenamento em nuvem.
- O público-alvo desta fase utiliza computador desktop ou notebook com mouse/trackpad e teclado físico (incluindo a tecla `ESC`).
- Importação de trilha sonora externa (ex.: sincronização com música MP3/WAV) está fora do escopo desta fase; o som do show é gerado pelos efeitos sonoros pirotécnicos do próprio aplicativo.
- A janela padrão para confirmação do segundo `ESC` no modo `Play Show` é de 3 segundos.
- O instante marcado na timeline para cada evento corresponde ao momento de disparo/lançamento do fogo (mantendo a física natural de subida até a explosão ou disparo instantâneo no caso de *Mine*).
