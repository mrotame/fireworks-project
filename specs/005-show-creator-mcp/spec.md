# Feature Specification: Integração MCP para Criação Assistida de Shows Pirotécnicos

**Feature Branch**: `[005-show-creator-mcp]`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Quero que você crie um MCP para nosso projeto, para que uma IA consiga facilmente criar shows de fogos personalizados. Nosso app funciona 100% client side, e quero que continue dessa forma. me pergunte se você tiver alguma duvida"

## Clarifications

### Session 2026-12-20

- Q1: Como o show criado ou editado pela IA deve chegar ao aplicativo PyroLab mantendo o app 100% client-side? (`FR-002`) → A: **Arquivos `.fw` locais + sincronização ao vivo opcional com a aba aberta**: o MCP cria, lê e edita arquivos `.fw` nativos localmente (que podem ser abertos pelo botão "Abrir .fw" ou arrastando o arquivo para a janela do PyroLab) e, adicionalmente, oferece uma conexão local opcional (desativada por padrão) que permite sincronizar alterações da IA em tempo real na aba aberta do planejador — mantendo o aplicativo web 100% client-side, offline e independente quando desconectado.
- Q2: Qual nível de ferramentas de criação deve ser oferecido à IA? (`FR-005`) → A: **Controle granular + catálogo criativo + padrões coreográficos de alto nível**: a IA consulta os 17 tipos de fogos e 9 paletas químicas, manipula camadas, faixas e fogos individualmente ou em lote e dispõe de compositores coreográficos de alto nível (salvas simultâneas, leques, ondas horizontais, pares simétricos, cadências ritmadas e sequências de gran finale).
- Q3: Como deve funcionar o trabalho com shows existentes e a revisão iterativa? (`FR-008`) → A: **Edição completa de arquivos `.fw` existentes + diagnóstico automático de qualidade coreográfica**: a IA cria shows do zero ou abre e edita qualquer `.fw` existente (v1 ou v2) preservando intacto tudo o que não foi alterado, além de contar com um diagnóstico automático não bloqueante que aponta lacunas vazias longas, acúmulo excessivo na mesma região/instante, desequilíbrio espacial no céu, camadas ocultas com fogos e excesso de tempo vazio ao final.
- Q: Onde o MCP deve ter permissão para ler e salvar arquivos `.fw` no seu computador? (`FR-002`) → A: **Qualquer pasta escolhida pelo usuário, restrita à extensão `.fw` e com destino explícito**: o MCP aceita caminhos informados em qualquer pasta do computador apenas para arquivos `.fw`, exige que um caminho de destino seja informado explicitamente (orientando a IA a perguntar ao usuário onde salvar antes de gravar) e bloqueia sobrescrita acidental de arquivos existentes sem confirmação explícita.
- Q: Como você prefere conectar a aba aberta do PyroLab ao MCP local quando quiser usar a sincronização ao vivo? (`FR-014`) → A: **Botão discreto no planejador + código curto de pareamento (ou link pronto de conexão local gerado pela IA)**: a ponte permanece desligada por padrão e restrita à máquina local; ao ativar, exige pareamento por código curto de sessão (informado no controle do planejador ou preenchido por link de conexão local), impedindo que outras abas ou sites acessem o MCP sem autorização.
- Q: Com a sincronização ao vivo ligada, o que deve acontecer se você fizer ajustes manuais no planejador sem salvar e a IA enviar uma atualização do show? (`FR-013`) → A: **Sincronização bidirecional + desfazer rápido**: edições manuais feitas no navegador são espelhadas continuamente para o MCP (garantindo que a IA sempre trabalhe sobre a versão mais recente) e cada atualização aplicada vinda da IA guarda um ponto de restauração rápido ("Desfazer") no planejador caso o usuário queira reverter.
- Q: Quando a aba do PyroLab estiver conectada ao vivo, quais controles de reprodução a IA deve poder acionar automaticamente? (`FR-013`) → A: **Apenas pré-visualização no planejador**: a IA pode mover o cursor de tempo, iniciar/pausar `Play Preview` e ajustar configurações do show (água/reflexo, loop, mudo), mas nunca entra em tela cheia (`Play Show`) nem altera ou interrompe uma apresentação `Play Show` em andamento.
- Q: Como o usuário instala e configura o MCP em seu agente de IA mantendo o site 100% client-side e estático? (`FR-015`, `FR-016`) → A: **Auto-instalação assistida por prompt/link a partir do próprio site estático**: o site distribui um pacote autossuficiente do MCP e um guia de instalação estático; no controle discreto do MCP no planejador, o usuário copia em 1 clique um prompt pronto (com o link das instruções) e cola no seu agente de IA para que o próprio agente baixe, configure e valide o MCP localmente — suportando tanto conexão direta por processo local quanto endereço local opcional, além de fallback manual simples.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Criação Completa de um Show Personalizado por IA em Arquivo `.fw` (Priority: P1)

Como entusiasta ou coreógrafo do PyroLab, quero pedir a um assistente de IA conectado via MCP que crie um show de fogos personalizado (por exemplo, *"crie um show de 45 segundos em dourado e azul com abertura de minas em leque, meio calmo com salgueiros em câmera lenta e um gran finale intenso"*), para receber um arquivo `.fw` pronto e fiel ao meu pedido que possa ser aberto (via botão "Abrir .fw" ou arrastando o arquivo para a janela) e reproduzido imediatamente no PyroLab sem que o aplicativo perca sua operação 100% client-side.

**Why this priority**: É o objetivo central e o fluxo universal que funciona em qualquer ambiente, navegador ou hospedagem estática, garantindo que o PyroLab permaneça 100% client-side e autônomo.

**Independent Test**: Conectar um cliente de IA compatível com MCP, solicitar a criação de um show temático de 30 a 60 segundos com múltiplas fases e paletas de cores, salvar o arquivo `.fw` resultante, abri-lo no PyroLab (tanto pelo botão "Abrir .fw" quanto arrastando o arquivo para a janela do planejador) e executá-lo em `Play Preview` e `Play Show`. Confirmar que o show abre sem erros, exibe todas as camadas, faixas, posições no céu, cores e tempos personalizados na timeline e reproduz a coreografia exatamente como planejado, enquanto o PyroLab opera sem servidor remoto.

**Acceptance Scenarios**:

1. **Given** um assistente de IA conectado ao MCP do PyroLab, **When** o usuário descreve um show com tema, duração aproximada, cores e ritmo desejados, **Then** a IA consulta o catálogo disponível do PyroLab, organiza o show em camadas temáticas com faixas sem sobreposição e salva um arquivo válido no formato nativo `.fw`.
2. **Given** o show gerado pela IA contém fogos simultâneos em diferentes posições do céu (ex.: 6 *Mines* disparando juntas na abertura), **When** o show é carregado no planejador do PyroLab, **Then** cada fogo simultâneo ocupa sua própria faixa exclusiva dentro da respectiva camada sem conflito de sobreposição, com coordenadas válidas dentro da área visível do céu.
3. **Given** o usuário pediu efeitos específicos de dramatismo (ex.: subida muito lenta ou partículas com apagamento prolongado), **When** o show é aberto no PyroLab, **Then** os tempos personalizados de subida e de permanência das partículas são preservados e refletidos tanto na forma de onda da timeline quanto na simulação visual.
4. **Given** o usuário possui um arquivo `.fw` gerado pela IA em seu computador e está com o PyroLab aberto no navegador (sem nenhum servidor remoto), **When** arrasta o arquivo `.fw` para a janela do planejador ou usa "Abrir .fw", **Then** o carregamento, a edição e a apresentação em tela cheia ocorrem 100% no lado do cliente.

---

### User Story 2 - Consulta Guiada do Catálogo Pirotécnico e Regras do PyroLab pela IA (Priority: P1)

Como assistente de IA construindo uma coreografia, quero consultar de forma estruturada e clara todos os 17 tipos de fogos, as 9 paletas químicas, os limites de coordenadas no céu, os tempos padrão de subida e duração de cada efeito e as regras de organização de camadas e faixas do PyroLab, para tomar decisões artísticas coerentes sem inventar tipos inválidos nem errar no posicionamento ou no ritmo.

**Why this priority**: Sem conhecimento preciso das capacidades e limites reais do PyroLab, uma IA tende a gerar nomes de fogos inexistentes, coordenadas fora do enquadramento, tempos incompatíveis ou combinações visualmente pobres.

**Independent Test**: Em uma sessão nova de IA sem contexto prévio sobre o código do projeto, consultar apenas os recursos/ferramentas de referência expostos pelo MCP e verificar que a IA consegue listar corretamente os 17 tipos de fogos, distinguir quais possuem subida de foguete vs. disparo instantâneo de solo (*Mine*), identificar as 9 paletas químicas e respeitar os limites de área do céu e duração.

**Acceptance Scenarios**:

1. **Given** uma IA sem conhecimento prévio da estrutura interna do PyroLab, **When** ela consulta o catálogo do MCP, **Then** recebe a lista completa dos 17 tipos de fogos (com descrição visual/sonora, existência ou não de subida, duração padrão de subida e permanência das partículas), das 9 paletas químicas e dos limites válidos de coordenadas, duração e quantidade de eventos.
2. **Given** a IA planeja sincronizar a explosão de um fogo com um instante exato do show (ex.: detonar exatamente em `10,0s`), **When** consulta as regras de tempo de subida fornecidas pelo MCP, **Then** consegue calcular ou ajustar o instante de disparo e o tempo de subida para que o pico da explosão ocorra no momento pretendido.
3. **Given** a IA tenta informar um tipo de fogo inexistente, paleta inválida ou coordenada fora dos limites seguros do céu, **When** aciona uma operação do MCP, **Then** o sistema rejeita com mensagem clara e acionável indicando os valores válidos esperados, evitando a geração de shows corrompidos.

---

### User Story 3 - Composição Coreográfica de Alto Nível, Inspeção e Diagnóstico de Qualidade (Priority: P2)

Como usuário que deseja shows sofisticados e bem ritmados sem esperar dezenas de ajustes manuais, quero que a IA disponha de compositores coreográficos práticos (como salvas simultâneas, leques, ondas horizontais, pares simétricos, cadências ritmadas e gran finale), de uma inspeção estrutural resumida e de um diagnóstico automático de qualidade coreográfica, para criar espetáculos expressivos rapidamente e corrigir problemas de ritmo ou distribuição antes de finalizar.

**Why this priority**: Montar dezenas de fogos um a um torna a conversa lenta e propensa a erros de simetria e ritmo; somar padrões coreográficos e checagem automática de qualidade eleva drasticamente o nível artístico dos shows criados por IA sem complexidade excessiva.

**Independent Test**: Pedir à IA que monte um show com abertura em leque, onda da esquerda para a direita, pares simétricos e gran finale, e executar a inspeção e o diagnóstico de qualidade. Verificar que os fogos foram distribuídos conforme os padrões escolhidos sem sobreposição de faixas, e introduzir propositalmente uma lacuna vazia de 10 segundos, uma camada oculta com fogos e um acúmulo concentrado no mesmo ponto para confirmar que o diagnóstico identifica e reporta cada alerta de forma clara e não bloqueante.

**Acceptance Scenarios**:

1. **Given** um show em construção no MCP, **When** a IA solicita um padrão coreográfico (salva simultânea, leque de posições, onda horizontal cadenciada, par simétrico, cadência ritmada ou sequência de gran finale), **Then** todos os fogos do padrão são gerados com coordenadas e tempos coerentes dentro dos limites seguros do céu e alocados automaticamente em faixas livres sem sobreposição dentro da camada indicada.
2. **Given** um show possui múltiplas camadas e dezenas de fogos, **When** a IA solicita uma inspeção resumida do show, **Then** recebe uma visão clara contendo título, duração total, configurações ativas (água/reflexo, loop, mudo), lista de camadas (com visibilidade e estado recolhido), contagem de faixas e distribuição temporal de fogos.
3. **Given** um show recém-composto ou editado pela IA, **When** a IA executa o diagnóstico automático de qualidade coreográfica, **Then** o sistema avalia e reporta alertas não bloqueantes sobre lacunas prolongadas de céu escuro, acúmulo excessivo de explosões simultâneas na mesma região do céu, desequilíbrio acentuado de ocupação horizontal, camadas ocultas contendo fogos e tempo vazio excessivo após o último fogo.
4. **Given** o diagnóstico aponta um alerta (por exemplo, uma pausa intencional de 6 segundos escolhida pelo usuário), **When** a IA decide manter a escolha artística e salvar o show, **Then** o salvamento ocorre normalmente sem bloqueio.

---

### User Story 4 - Refinamento Iterativo e Edição Completa de Shows `.fw` Existentes (Priority: P2)

Como criador de shows no PyroLab, quero poder pedir à IA ajustes em um show já criado (seja recém-gerado pela própria IA ou previamente salvo por mim no planejador do PyroLab), como alterar cores de uma camada inteira, ajustar a velocidade de subida de determinados fogos, adicionar uma nova seção ou ativar o reflexo na água e o modo loop, preservando intactas todas as partes que não pedi para mudar.

**Why this priority**: A criação de shows é naturalmente iterativa; permitir abrir, inspecionar e modificar seletivamente qualquer `.fw` existente transforma a IA em uma parceira contínua de edição.

**Independent Test**: Salvar um show manualmente no PyroLab contendo camadas renomeadas, uma camada oculta, fogos com tempos personalizados e configurações específicas; pedir à IA para abrir esse show, alterar a paleta de uma camada específica, adicionar uma camada de encerramento e ativar o modo loop; reabrir o show resultante no PyroLab e confirmar que todas as camadas originais, visibilidade, estado recolhido, tempos personalizados e posições foram preservados integralmente junto com as novas alterações.

**Acceptance Scenarios**:

1. **Given** um arquivo `.fw` existente (v1 ou v2) criado no PyroLab ou em sessão anterior, **When** a IA carrega o show para edição, **Then** todo o estado autoral (título, duração, configurações, camadas, estado recolhido/visível, faixas, fogos, coordenadas e tempos personalizados) é preservado fielmente.
2. **Given** um show carregado em edição, **When** o usuário pede para modificar apenas uma camada, um intervalo de tempo ou atributos específicos de fogos (tipo, cor, posição, tempo de início, tempo de subida ou permanência), **Then** somente os elementos alvo são alterados enquanto o restante do show permanece inalterado.
3. **Given** o usuário solicita remover uma camada, faixa ou conjunto de fogos, **When** a operação é executada, **Then** o show continua respeitando as regras estruturais mínimas do PyroLab (ao menos 1 camada e ao menos 1 faixa por camada).

---

### User Story 5 - Sincronização ao Vivo Opcional com a Aba Aberta do PyroLab (Priority: P2)

Como usuário trabalhando com o PyroLab aberto lado a lado com meu assistente de IA local, quero poder ativar opcionalmente uma conexão local na aba do planejador para que o show criado ou editado pela IA apareça imediatamente na minha tela em tempo real — e para que a IA também consiga ler o show que estou editando no momento ou acionar uma prévia — mantendo o aplicativo 100% client-side e completamente funcional mesmo quando essa conexão estiver desligada.

**Why this priority**: Elimina o atrito de salvar e reabrir arquivos manualmente durante sessões iterativas de criação ao vivo, ao mesmo tempo em que é estritamente opcional e desativada por padrão para preservar intacta a arquitetura 100% client-side do PyroLab.

**Independent Test**: Abrir o PyroLab no navegador e verificar que a sincronização ao vivo inicia desligada sem realizar nenhuma tentativa de conexão nem afetar o funcionamento offline. Em seguida, ativar o controle discreto de conexão local no planejador com o MCP local em execução, pedir à IA para criar ou ajustar um show e verificar que a timeline e os marcadores no céu se atualizam ao vivo na aba aberta; pedir à IA para posicionar o cursor ou iniciar `Play Preview` e observar o comportamento; desconectar a ponte ou encerrar o MCP e confirmar que o show permanece intacto no planejador e continua editável e salvável normalmente em `.fw`.

**Acceptance Scenarios**:

1. **Given** o PyroLab é aberto normalmente no navegador (com ou sem MCP em execução), **When** o usuário não ativou a sincronização ao vivo, **Then** nenhuma tentativa de conexão externa é feita e o aplicativo funciona 100% client-side e offline exatamente como hoje.
2. **Given** o usuário ativou o controle opcional de conexão local na aba aberta do planejador usando o código de pareamento da sessão (ou abriu o link de conexão local fornecido pela IA) com o MCP local ativo na mesma máquina, **When** a IA cria ou modifica o show no MCP e envia a atualização para a aba conectada, **Then** o planejador atualiza a timeline, as camadas, os fogos e as configurações ao vivo em menos de 1 segundo, exibindo feedback discreto de sincronização.
3. **Given** a aba do planejador está conectada ao MCP local e o usuário editou manualmente o show no navegador, **When** o usuário pede à IA *"ajuste o final do show que está aberto agora"*, **Then** as edições manuais do navegador já foram espelhadas para o MCP, a IA aplica os ajustes preservando as edições manuais do usuário, devolve o show atualizado ao vivo e o planejador disponibiliza uma ação discreta de "Desfazer" para reverter a última atualização recebida da IA caso o usuário deseje.
4. **Given** a aba do planejador está conectada ao MCP local e o usuário está no modo planejador, **When** a IA solicita mover o cursor de tempo ou iniciar/pausar `Play Preview` para demonstrar um trecho ao usuário, **Then** o planejador obedece ao comando respeitando o estado de áudio do navegador (exibindo orientação discreta caso o navegador exija um clique inicial para liberar o áudio).
5. **Given** a aba do planejador tem alterações manuais não salvas e está conectada ao MCP, **When** a conexão com o MCP é encerrada ou cai inesperadamente, **Then** o planejador exibe um aviso discreto de desconexão, preserva 100% do show atualmente carregado na tela e permite ao usuário continuar editando ou salvar em `.fw` normalmente.
6. **Given** o usuário está em modo de apresentação em tela cheia (`Play Show`), **When** uma atualização externa chega pelo MCP, **Then** a apresentação em andamento não é interrompida abruptamente; a sincronização respeita a proteção da apresentação ou informa à IA que o modo `Play Show` está ativo.

---

### User Story 6 - Auto-Instalação Assistida do MCP por Prompt/Link a partir do Site Estático (Priority: P2)

Como usuário do PyroLab que deseja usar meu agente de IA pessoal sem clonar repositório nem configurar arquivos manualmente, quero clicar no controle discreto de MCP no planejador e copiar em 1 clique um prompt de instalação pronto (ou o link das instruções servido pelo próprio site estático) para colar no meu agente de IA e deixar que ele próprio baixe o pacote autossuficiente do MCP, configure a integração localmente e confirme que está pronto para uso — mantendo o site do PyroLab 100% estático e client-side.

**Why this priority**: Remove a barreira técnica de instalação e configuração manual de clientes MCP, entregando experiência quase instantânea para agentes autônomos sem introduzir nenhum servidor backend no aplicativo web.

**Independent Test**: Abrir o PyroLab servido estaticamente, clicar no botão discreto do MCP na barra superior, acionar **"Copiar prompt para IA"** e verificar que o texto copiado referencia o endereço atual do site com o link das instruções de instalação e do pacote autossuficiente do MCP. Acessar o link das instruções estáticas e o pacote autossuficiente diretamente pelo site estático, executá-lo fora da pasta do projeto (sem nenhuma dependência instalada ao lado) e confirmar que ele inicia corretamente tanto no modo padrão de processo local quanto no modo de endereço local opcional, respondendo ao catálogo do PyroLab.

**Acceptance Scenarios**:

1. **Given** o usuário está no planejador do PyroLab, **When** abre o controle discreto de MCP na barra superior, **Then** visualiza uma seção clara de instalação contendo um botão de 1 clique **"Copiar prompt para IA"**, o link direto para o guia de instalação estático e a opção de download manual do pacote autossuficiente.
2. **Given** o usuário copia o prompt de instalação e cola em um agente de IA local com acesso a comandos/arquivos, **When** o agente segue o link de instruções servido pelo site, **Then** encontra instruções objetivas passo a passo para baixar o único pacote autossuficiente do MCP, salvá-lo em uma pasta local dedicada do usuário, registrá-lo na configuração do agente (em modo processo local ou endereço local opcional) e validar a instalação consultando o catálogo do PyroLab.
3. **Given** o pacote autossuficiente do MCP foi baixado isoladamente fora do repositório do projeto, **When** é executado pelo agente de IA no computador do usuário, **Then** funciona integralmente sem exigir clone do projeto nem instalação manual de dependências adicionais.
4. **Given** o agente de IA do usuário não possui permissão de terminal para se autoconfigurar, **When** lê o guia de instalação estático, **Then** consegue apresentar ao usuário um fallback manual curto com o comando pronto e o trecho de configuração para copiar e colar.

---

### Edge Cases

- O que acontece quando a IA tenta posicionar dois fogos sobrepostos na mesma faixa? O sistema deve alocar automaticamente uma faixa livre dentro da mesma camada (ou criar uma nova faixa naquela camada), nunca produzindo um show com sobreposição inválida na mesma faixa.
- O que acontece quando a IA informa uma duração de subida customizada para um fogo do tipo *Mine* (que dispara instantaneamente do solo sem fase de subida)? O sistema deve rejeitar ou normalizar explicitamente com aviso claro de que *Mine* não possui fase de subida, aceitando apenas ajuste de duração pós-disparo.
- O que acontece quando a IA adiciona fogos além da duração atual do show? A duração total do show deve expandir automaticamente até o limite máximo permitido (`3600s`) para acomodar completamente o término visual de todos os fogos.
- O que acontece quando o número de fogos ultrapassa o limite suportado pelo PyroLab (`2000` fogos) ou um texto excede o limite de caracteres (título até `120`, camada/faixa até `40`)? O sistema deve impedir a violação e devolver uma mensagem clara com o limite exato.
- O que acontece quando a IA tenta salvar um arquivo sem extensão `.fw` ou sobre um arquivo `.fw` que já existe? O sistema deve restringir toda leitura e gravação em disco estritamente a arquivos com extensão `.fw`, exigir caminho de destino explícito (instruindo a IA a perguntar ao usuário onde salvar quando não informado) e recusar a sobrescrita de um arquivo `.fw` existente a menos que a substituição seja autorizada explicitamente.
- O que acontece quando a IA tenta abrir um arquivo `.fw` corrompido, truncado ou de formato inválido? O sistema deve reportar o erro de integridade de forma amigável sem corromper o arquivo original nem travar a sessão.
- O que acontece quando o usuário tenta ativar a sincronização ao vivo no navegador, mas o MCP local não está em execução ou o ambiente bloqueia conexões locais? O planejador deve exibir um aviso claro e discreto informando que não encontrou o MCP local e orientando que o fluxo por arquivo `.fw` (abrir/arrastar) continua totalmente disponível, sem prejudicar o show aberto.
- O que acontece quando o usuário faz edições manuais no planejador conectado ao vivo e a IA envia uma atualização em seguida? Como a sincronização é bidirecional, as edições manuais são espelhadas automaticamente para o MCP para evitar conflitos, e o planejador armazena um ponto de restauração antes de aplicar cada atualização da IA oferecendo opção rápida de "Desfazer".
- O que acontece quando a IA tenta enviar uma atualização ao vivo mas nenhuma aba do PyroLab está conectada? O MCP deve informar claramente que nenhuma aba está conectada no momento, preservando o show no rascunho/arquivo `.fw` para que o usuário possa abri-lo normalmente ou conectar a aba.
- O que acontece quando o usuário arrasta um arquivo não-`.fw` ou corrompido sobre a janela do PyroLab? O planejador deve rejeitar com mensagem discreta de formato inválido preservando intacto o show atual.
- O que acontece quando o aplicativo web PyroLab é utilizado completamente desconectado do MCP (inclusive hospedado estaticamente na web ou offline)? O aplicativo deve continuar funcionando 100% client-side com todas as suas funcionalidades intactas, sem depender do MCP estar instalado ou em execução.
- O que acontece quando o agente de IA do usuário não possui acesso a terminal/arquivos para executar a auto-instalação sozinho? O guia estático de instalação deve fornecer um fallback manual claro (comando curto + download direto do pacote autossuficiente + exemplo de configuração) para o usuário concluir em poucos passos.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST disponibilizar uma integração compatível com o protocolo MCP que permita a assistentes de IA criar, inspecionar, diagnosticar, editar e salvar shows pirotécnicos personalizados totalmente compatíveis com o PyroLab.
- **FR-002**: O aplicativo web PyroLab MUST permanecer 100% client-side (sem qualquer dependência de servidor remoto para simulação, edição, salvamento ou reprodução), integrando-se ao MCP por dois caminhos complementares:
  - **Caminho principal universal (arquivos `.fw`)**: o MCP cria, lê e salva arquivos `.fw` nativos em qualquer pasta escolhida pelo usuário no computador (restrito estritamente à extensão `.fw`, exigindo caminho de destino explícito para que a IA pergunte onde salvar antes de gravar, e exigindo autorização explícita para sobrescrever arquivos existentes); o PyroLab permite abri-los tanto pelo botão "Abrir .fw" quanto arrastando e soltando o arquivo `.fw` sobre a janela do planejador.
  - **Caminho opcional ao vivo (sincronização local)**: o planejador oferece um controle discreto (desligado por padrão) para conectar a aba aberta ao MCP rodando localmente na máquina do usuário, permitindo sincronização em tempo real do show entre a IA e o navegador sem exigir conexão externa quando desativado.
- **FR-003**: O MCP MUST expor um catálogo completo e consultável pela IA contendo todos os 17 tipos de fogos suportados pelo PyroLab (identificador, nome, assinatura visual/sonora, indicação se possui fase de subida, durações padrão de subida e pós-explosão), as 9 paletas químicas de cores, os limites de coordenadas no céu, os limites de duração/quantidade e orientações práticas de composição coreográfica.
- **FR-004**: O MCP MUST permitir criar novos projetos de show e configurar seus atributos globais: título, duração total (`5s` a `3600s`) e configurações de apresentação (reflexo na água, loop contínuo do show e áudio mudo).
- **FR-005**: O MCP MUST oferecer controle granular completo (criar, listar, editar, mover e remover camadas, faixas e fogos individualmente ou em lote) combinado com compositores coreográficos de alto nível que geram automaticamente distribuições coordenadas e livres de sobreposição para padrões comuns: salvas simultâneas, leques de abertura/fechamento, ondas horizontais cadenciadas, pares simétricos, cadências ritmadas e sequências crescentes de gran finale.
- **FR-006**: O MCP MUST suportar a hierarquia completa **Camada → Faixa → Fogo (Cue)** do PyroLab, permitindo criar, renomear, alternar visibilidade/recolhimento e remover camadas e faixas respeitando sempre a regra de no mínimo 1 camada no show e no mínimo 1 faixa por camada.
- **FR-007**: O MCP MUST garantir ocupação exclusiva por faixa (sem sobreposição de blocos na mesma faixa), alocando automaticamente em uma faixa livre da mesma camada ou criando uma nova faixa dentro daquela camada quando fogos simultâneos forem adicionados.
- **FR-008**: O MCP MUST suportar criação do zero e edição iterativa completa de arquivos `.fw` existentes (leitura retrocompatível de v1 e v2, modificação seletiva preservando intactos os dados não alterados e salvamento em `.fw` v2), além de disponibilizar um diagnóstico automático não bloqueante de qualidade coreográfica que analisa o show e reporta alertas acionáveis sobre:
  - Lacunas prolongadas sem nenhum fogo ativo durante o show;
  - Acúmulo excessivo de explosões simultâneas na mesma região do céu ou sobrecarga simultânea de disparos;
  - Desequilíbrio espacial acentuado (fogos concentrados apenas em um lado ou faixa estreita do céu);
  - Camadas ocultas (`visible = false`) que contenham fogos;
  - Tempo vazio excessivo após o término do último fogo em relação à duração total do show.
- **FR-009**: O MCP MUST permitir configurar para cada fogo o tipo (entre os 17 suportados), a paleta de cores (entre as 9 suportadas), o instante de início (ou opcionalmente o instante desejado de explosão, ajustando automaticamente o início conforme a subida), a posição normalizada no céu (X entre `0,04` e `0,96`; Y entre `0,06` e `0,82`) e, opcionalmente, tempos personalizados de subida e de duração pós-explosão dentro dos limites aceitos pelo PyroLab (`0,6s` a `30,0s` no total).
- **FR-010**: Todo show gerado ou salvo pelo MCP MUST respeitar integralmente o formato nativo `.fw` (v2) do PyroLab com verificação de integridade, de modo que qualquer show produzido pelo MCP abra sem erros no planejador e seja reproduzido de maneira idêntica a um show montado manualmente.
- **FR-011**: O MCP MUST validar todas as entradas recebidas da IA e retornar mensagens de erro claras, específicas e orientadas à correção quando parâmetros estiverem fora dos limites, referenciarem identificadores inexistentes ou violarem regras de domínio do PyroLab.
- **FR-012**: O MCP MUST fornecer um mecanismo de inspeção resumida do show (estrutura de camadas, faixas, contagem de eventos, duração efetiva e linha do tempo resumida por janela de tempo) para que a IA consiga revisar o resultado sem depender de renderização visual 3D.
- **FR-013**: Quando a sincronização ao vivo opcional estiver conectada pelo usuário na aba aberta do PyroLab, o sistema MUST oferecer sincronização bidirecional (espelhando edições manuais do navegador para o MCP para que a IA sempre atue sobre o estado mais recente), guardar um ponto de restauração rápido ("Desfazer") no planejador antes de aplicar cada atualização vinda da IA, permitir consultar o estado de conexão/modo da aba e restringir os comandos remotos de reprodução estritamente à pré-visualização no planejador (posicionar cursor de tempo, iniciar/pausar `Play Preview` e atualizar configurações do show), proibindo entrar automaticamente em tela cheia (`Play Show`) ou interromper uma apresentação `Play Show` ativa.
- **FR-014**: A conexão de sincronização ao vivo MUST ser restrita exclusivamente ao computador local do usuário (sem exposição pública em rede), permanecer desligada por padrão até ativação explícita pelo usuário no controle discreto da barra superior do planejador e exigir autorização por código curto de pareamento de sessão (que a IA pode exibir ao usuário ou incluir em um link de conexão local) para impedir acesso não autorizado por outras abas ou sites, preservando intacto o show aberto em caso de desconexão.
- **FR-015**: O site estático do PyroLab MUST distribuir o pacote autossuficiente do MCP (executável isoladamente sem exigir clone do repositório nem instalação manual de dependências) e um guia de instalação legível por agentes de IA e humanos como arquivos estáticos, oferecendo no controle discreto do MCP na barra superior do planejador um botão de 1 clique para copiar um prompt pronto de auto-instalação (apontando para a origem atual do site), o link para as instruções e o download manual direto como fallback.
- **FR-016**: O pacote autossuficiente do MCP MUST suportar tanto o modo padrão de conexão direta por processo local quanto um modo opcional de endereço local restrito ao computador do usuário (atendendo agentes de IA que se conectam por comando local ou por URL local), mantendo documentação de uso clara em português (`pt-BR`).

### Key Entities *(include if feature involves data)*

- **Show (Projeto Pirotécnico)**: Unidade completa de uma apresentação, composta por título, datas de criação/atualização, duração total, configurações globais (água/reflexo, loop, mudo), lista ordenada de camadas, faixas, eventos de fogos e estado da visualização da timeline.
- **Camada (Layer)**: Agrupamento lógico e temático dentro da timeline (ex.: `"abertura-minas"`, `"salgueiros-lentos"`, `"gran-finale"`), com nome, estado de visibilidade (se dispara ou não no show) e estado visual (recolhida ou expandida).
- **Faixa (Track)**: Linha temporal pertencente a uma única camada, na qual os eventos de fogos ocupam intervalos exclusivos sem sobreposição.
- **Evento de Fogo (Cue)**: Um disparo individual posicionado em uma faixa e instante de início, contendo tipo de fogo (1 dentre 17), paleta química (1 dentre 9), coordenada 2D normalizada no céu e tempos opcionais customizados de subida e permanência pós-explosão.
- **Catálogo Pirotécnico**: Conjunto somente leitura de metadados descritivos dos 17 tipos de fogos, 9 paletas químicas, perfis temporais padrão e limites do sistema usados pela IA para projetar coreografias fiéis ao comportamento real do simulador.
- **Padrão Coreográfico**: Especificação de alto nível (como leque, onda horizontal, salva simultânea, par simétrico, cadência ritmada ou gran finale) que se expande em múltiplos eventos de fogos coordenados e alocados sem sobreposição.
- **Relatório de Diagnóstico Coreográfico**: Resultado estruturado e não bloqueante de checagens de qualidade sobre o show (severidade, categoria, instante/região afetada e sugestão prática de melhoria).
- **Sessão de Sincronização Local**: Vínculo opcional e estritamente local entre a aba aberta do PyroLab e o MCP em execução na máquina do usuário para troca em tempo real do show e controle seguro de pré-visualização.
- **Arquivo de Show (`.fw`)**: Contêiner portátil de intercâmbio e persistência do PyroLab que preserva 100% do estado autoral do show com garantia de integridade.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um usuário consegue solicitar a um assistente de IA conectado via MCP um show personalizado de 30 a 60 segundos (com pelo menos 3 camadas temáticas e 20 fogos) e vê-lo pronto para reprodução no PyroLab em menos de 2 minutos de ponta a ponta.
- **SC-002**: 100% dos shows gerados pelo MCP abrem no planejador do PyroLab sem erros de formato, integridade, validação ou sobreposição de faixas, reproduzindo fielmente todas as camadas, posições, cores e tempos personalizados.
- **SC-003**: Uma IA operando apenas com o catálogo, padrões coreográficos e ferramentas expostas pelo MCP consegue criar um show válido na primeira tentativa em pelo menos 95% dos pedidos, sem precisar consultar o código-fonte do projeto.
- **SC-004**: Ao editar um show `.fw` existente via MCP (ou lido da aba conectada), 100% dos atributos não modificados (camadas, nomes, visibilidade, estado recolhido, faixas, tempos customizados e configurações globais) são preservados sem perda de dados.
- **SC-005**: Com a sincronização ao vivo opcional ativada pelo usuário, atualizações enviadas pela IA refletem na aba aberta do planejador em menos de 1 segundo, e desconectar a ponte preserva 100% do show carregado sem perda de trabalho.
- **SC-006**: O diagnóstico automático de qualidade coreográfica identifica corretamente 100% dos casos de teste controlados para lacunas vazias longas, acúmulo localizado excessivo, desequilíbrio espacial, camadas ocultas com fogos e excesso de tempo vazio final, sem nunca impedir o salvamento de escolhas artísticas válidas.
- **SC-007**: O aplicativo web PyroLab mantém 100% de sua funcionalidade em execução puramente client-side e offline, realizando zero requisições de rede quando a sincronização ao vivo opcional está desligada.
- **SC-008**: Um usuário sem acesso ao código-fonte do repositório consegue copiar o prompt de instalação no planejador do PyroLab, colar no seu agente de IA local e concluir a instalação e primeira consulta ao catálogo do PyroLab em menos de 2 minutos usando apenas os arquivos estáticos servidos pelo próprio site.

## Assumptions

- O público-alvo inicial são usuários do PyroLab que utilizam clientes de IA compatíveis com o padrão MCP em seus computadores pessoais (como assistentes de desktop ou editores com suporte a MCP).
- Os 17 tipos de fogos, 9 paletas químicas, limites de coordenadas/tempos e o formato `.fw` v2 atuais do PyroLab permanecem como a fonte única de verdade de domínio — o MCP reutiliza integralmente essas regras em vez de criar um formato paralelo incompatível.
- A visualização 3D, a simulação física e a síntese sonora continuam ocorrendo exclusivamente no navegador do usuário dentro do PyroLab; o MCP não precisa renderizar gráficos 3D nem áudio para compor, inspecionar ou diagnosticar shows.
- Em cenários onde políticas específicas do navegador impeçam uma página hospedada remotamente de se conectar à máquina local, o fluxo principal por arquivos `.fw` (abrir ou arrastar para a janela) garante funcionamento universal sem restrições.
- Idioma padrão de mensagens voltadas ao usuário final e documentação segue o padrão do projeto (português `pt-BR`), enquanto identificadores técnicos dos tipos de fogos e paletas permanecem alinhados aos identificadores canônicos do PyroLab.
