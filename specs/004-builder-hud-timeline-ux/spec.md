# Feature Specification: Ajustes de HUD, Controle de Tempo, Camadas e Responsividade do Planejador

**Feature Branch**: `[004-builder-hud-timeline-ux]`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Temos alguns ajustes para fazer no nosso projeto. 1 - A HUD está muito escura. Utilize cores mais claras para a HUD, como #111111, Use tons diferentes para partes diferentes da HUD para podermos identificar com clareza cada parte. Faça uma analise um pouco mais cuidadosa de UI/UX. 2 - Dependendo de onde eu coloque o pico do fogos para estourar, o foguete sobe muito rapido ou muito lento. Eu quero poder arrastar para os lados a barra (imagem 1), para decidir entre explodir mais cedo ou mais tarde, assim eu consigo controlar se quero que o foguete passe mais tempo subindo, ou mais tempo com as particulas a mostra. ALém disso, quero também poder esticar a barra total, para fazer alguns foguetes que sobem absurdamente devagar, e demoram muito para que todas as particulas se apaguem 3 - O ponto de explosão do fogue fica em tela (imagem 2) para sempre, e acaba acumulando. Em show muito grandes, pontos ficam um por cima do outro, e confundem. Quero que esse ponto só apareça se a barra da timeline está por cima da barra dos fogos (imagem 3). 4 - Sistema real de camadas onde cada camada suporta infinitas faixas (cada elemento ocupa um único espaço exclusivo de uma faixa, sem sobreposição na mesma faixa — ex.: 10 faixas para 10 minas na camada 'minas-start-show' e 4 faixas de Peony na camada 'peony-start-show'), iniciando com 1 camada e 1 faixa inicial, com botões para adicionar e excluir camadas/faixas (mensagem de confirmação para excluir camadas ou faixas que tenham elementos posicionados), barra de rolagem e redimensionamento da altura da barra da timeline arrastando com o mouse (diminuindo o tamanho do preview, como uma janela do Windows). 5 - A UI quebra parcialmente quando eu diminuo ela para ocupar metade da tela. Não precisamos fazer extremamente responsivo, para rodar em celulares por exemplo, mas precisa ter uma certa responsividade para quando ocupando metade da tela de um monitor comum (16:9)."

## Clarifications

### Session 2026-12-20

- Q: Quando você solta um novo fogo na timeline ou clica para selecionar um bloco que não está sob a barra vertical (cursor de tempo), como o ponto de explosão no céu deve se comportar? (FR-011) → A: Regra estrita do cursor: o ponto de explosão só aparece quando o cursor vertical da timeline está sobre o bloco; o cursor nunca se move sozinho ao soltar ou clicar em um bloco.
- Q: Quando você estica bastante a barra de um fogo para deixá-lo bem lento (ex.: 15 a 30 segundos), como o movimento e a queda das partículas após a explosão devem se comportar visualmente? (FR-007) → A: Câmera lenta proporcional: tanto a expansão das faíscas quanto a gravidade desaceleram junto com o tempo de apagamento, mantendo o formato do fogo legível enquanto flutua e se apaga lentamente no céu.
- Q: Como cada faixa aceita apenas um elemento por intervalo de tempo, o que deve acontecer quando você arrasta um bloco já existente para cima de outro bloco na mesma faixa? (FR-016) → A: Bloquear sobreposição ao mover: ao arrastar um bloco existente para cima de outro na mesma faixa, o movimento encosta no limite do bloco vizinho (ou volta à última posição livre se solto em cima); apenas soltar um fogo novo da barra lateral ou duplicar cria/usa outra faixa livre da mesma camada.
- Q: Ao arrastar a borda de um bloco de fogo na timeline para esticar ou comprimir sua duração total, o que esse estiramento deve alterar? (FR-006) → A: Borda direita escala tudo proporcionalmente: esticar/comprimir a borda direita aumenta ou reduz juntos o tempo de subida e o tempo das partículas na mesma proporção; arrastar o marcador do pico ajusta livremente a divisão entre subida e partículas.
- Q: Além de adicionar, renomear, recolher/expandir e excluir, as camadas devem ter um botão para desativar/ocultar temporariamente uma camada (sem apagá-la)? (FR-015) → A: Incluir botão de ocultar/desativar camada (olho): permite desativar temporariamente uma camada inteira para não disparar seus fogos (nem exibir seus pontos no céu) durante `Play Preview` e `Play Show`, mantendo o estado salvo no `.fw`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Controle Direto de Tempo de Subida, Explosão e Duração Total na Timeline (Priority: P1)

Como coreógrafo de shows pirotécnicos, quero arrastar horizontalmente o marcador do pico de explosão dentro do bloco de um fogo na timeline e também esticar ou comprimir o comprimento total desse bloco, para controlar livremente quanto tempo o foguete leva subindo até explodir e quanto tempo suas partículas permanecem visíveis até se apagarem completamente.

**Why this priority**: Controlar a cadência de subida e a permanência das partículas é essencial para criar dramatismo, sincronismo musical e efeitos visualmente marcantes — eliminando a limitação atual em que a velocidade de subida depende apenas da altura escolhida no céu.

**Independent Test**: Adicionar um fogo com subida (ex.: *Chrysanthemum*) na timeline, arrastar seu pico de explosão para a direita (subida mais lenta, cauda mais curta) e depois para a esquerda (subida mais rápida, cauda mais longa), e esticar a borda do bloco até mais que o dobro da duração original. Executar `Play Preview` após cada ajuste e verificar que o tempo real de subida e o tempo de permanência das partículas acompanham exatamente o que está representado no bloco da timeline; salvar e reabrir em `.fw` confirmando que os ajustes permanecem intactos.

**Acceptance Scenarios**:

1. **Given** um bloco de fogo com fase de subida (ex.: *Chrysanthemum*) está posicionado na timeline exibindo sua forma de onda interna com o marcador de pico de explosão, **When** o usuário arrasta o marcador de pico para a direita dentro do bloco, **Then** a duração de subida aumenta e a duração pós-explosão diminui mantendo o comprimento total do bloco, a forma de onda se redesenha instantaneamente refletindo o novo ponto de explosão e, ao reproduzir o show, o foguete sobe visivelmente mais devagar até detonar no novo instante.
2. **Given** um bloco de fogo com fase de subida está na timeline, **When** o usuário arrasta o marcador de pico para a esquerda dentro do bloco, **Then** a explosão ocorre mais cedo (foguete sobe mais rápido) e as partículas permanecem visíveis por mais tempo após a explosão, tanto na representação visual da timeline quanto na simulação durante `Play Preview` e `Play Show`.
3. **Given** qualquer bloco de fogo está na timeline, **When** o usuário arrasta a borda de redimensionamento horizontal do bloco para esticá-lo (por exemplo, de `4,1s` para `12,0s`), **Then** o comprimento total do bloco aumenta proporcionalmente mantendo a proporção entre subida e partículas, o rótulo de duração do bloco e a duração total da timeline (se ultrapassada) são atualizados automaticamente e, ao reproduzir, o foguete sobe de forma bem mais lenta e suas partículas levam muito mais tempo para se apagar.
4. **Given** o usuário esticou um bloco de fogo para uma duração longa e ajustou seu pico de explosão, **When** o usuário comprime a borda do bloco novamente para deixá-lo mais curto, **Then** a subida e o tempo de apagamento das partículas aceleram de maneira correspondente sem distorcer ou quebrar a simulação.
5. **Given** um bloco de fogo teve seu pico e/ou duração total customizados, **When** o usuário salva o show em arquivo `.fw` e o reabre em seguida, **Then** a duração total e a posição do pico de explosão são restauradas com exatidão idêntica ao momento do salvamento.

---

### User Story 2 - Sistema Real de Camadas com Faixas Ilimitadas, Gestão e Redimensionamento da Timeline (Priority: P1)

Como criador de shows complexos, quero um sistema real de camadas na timeline onde posso criar quantas camadas desejar (ex.: `"minas-start-show"`, `"peony-start-show"`) e cada camada suporta quantas faixas eu precisar (ex.: 10 faixas para 10 *Mines* simultâneas dentro de `"minas-start-show"` e 4 faixas de *Peony* dentro de `"peony-start-show"`), garantindo que cada fogo ocupe um espaço exclusivo em sua faixa sem sobreposição, iniciando o show com apenas 1 camada e 1 faixa, com controles para adicionar/renomear/excluir camadas e faixas (com confirmação quando contiverem elementos), rolagem fluida e redimensionamento vertical da timeline arrastando sua borda superior com o mouse.

**Why this priority**: Separar claramente Camadas (agrupamento lógico/temático) de Faixas (linhas exclusivas sem sobreposição de elementos) torna shows grandes muito mais organizados, previsíveis e fáceis de editar, enquanto o redimensionamento vertical e a rolagem dão espaço confortável para trabalhar com dezenas de faixas.

**Independent Test**: Criar um novo show e confirmar que existe exatamente 1 camada (`Camada 1`) com 1 faixa (`Faixa 1`). Renomear a camada para `"minas-start-show"`, adicionar faixas adicionais dentro dela (ou soltar 5 *Mines* no mesmo instante `1,0s` dentro dessa camada) e verificar que cada *Mine* ocupa uma faixa própria exclusiva dentro de `"minas-start-show"` sem sobreposição. Criar uma segunda camada `"peony-start-show"` com 2 faixas de *Peony*, recolher/expandir a primeira camada, excluir uma faixa vazia imediatamente, tentar excluir uma faixa populada e uma camada populada verificando a exibição da mensagem de confirmação antes da exclusão. Arrastar a borda superior da timeline para cima e para baixo confirmando o redimensionamento em tempo real e testar a barra de rolagem vertical.

**Acceptance Scenarios**:

1. **Given** o aplicativo é aberto ou o usuário inicia um novo show em branco, **When** o planejador é exibido, **Then** a timeline inicia com exatamente 1 camada inicial (`Camada 1`) contendo exatamente 1 faixa inicial (`Faixa 1`), acompanhada de botões claros para adicionar novas camadas e novas faixas dentro de cada camada.
2. **Given** o usuário cria duas camadas (`"minas-start-show"` e `"peony-start-show"`), **When** adiciona 10 faixas dentro de `"minas-start-show"` (cada uma recebendo 1 *Mine* no mesmo instante `2,0s`) e 4 faixas dentro de `"peony-start-show"` (cada uma recebendo 1 *Peony*), **Then** todas as 10 faixas permanecem visualmente agrupadas sob `"minas-start-show"`, as 4 faixas permanecem agrupadas sob `"peony-start-show"` e nenhum fogo sobrepõe outro dentro da mesma faixa.
3. **Given** uma faixa já possui um bloco de fogo ocupando o intervalo `2,0s–6,0s`, **When** o usuário solta um novo fogo (ou duplica um fogo existente) nesse mesmo instante dentro da mesma camada, **Then** o elemento não se sobrepõe ao bloco existente naquela faixa — sendo alocado em outra faixa livre dentro da **mesma camada** (ou criando automaticamente uma nova faixa dentro daquela camada se todas estiverem ocupadas naquele instante), preservando a exclusividade de espaço por faixa e o isolamento da camada.
4. **Given** existem múltiplas camadas e faixas, **When** o usuário exclui uma faixa vazia (havendo outra faixa na mesma camada) ou exclui uma camada vazia (havendo outra camada no show), **Then** a exclusão ocorre imediatamente sem diálogo desnecessário.
5. **Given** uma faixa possui 1 ou mais fogos posicionados (ou uma camada possui 1 ou mais fogos em suas faixas), **When** o usuário aciona o botão de excluir dessa faixa ou camada, **Then** o sistema exibe uma mensagem de confirmação informando claramente o nome da faixa/camada e a quantidade de elementos que serão removidos; ao cancelar nada muda, e ao confirmar a remoção é executada integralmente.
6. **Given** existem muitas camadas e faixas que excedem a altura visível da área da timeline, **When** o usuário utiliza a barra de rolagem vertical (ou roda do mouse) e/ou recolhe/expande camadas, **Then** cabeçalhos de camadas, rótulos de faixas e trilhas rolam de forma sincronizada mantendo alinhamento exato entre cada faixa e seus blocos.
7. **Given** o usuário está no planejador, **When** posiciona o cursor sobre a borda superior da área da timeline e arrasta para cima ou para baixo com o mouse, **Then** o cursor indica redimensionamento vertical e a altura da timeline aumenta ou diminui em tempo real (reduzindo ou expandindo proporcionalmente a área visível do preview do céu acima dela), respeitando limites mínimos e máximos seguros.

---

### User Story 3 - Visibilidade Contextual dos Pontos de Explosão no Céu (Priority: P1)

Como criador de shows grandes, quero que os pontos de explosão dos fogos no céu apareçam somente quando a barra vertical da timeline (cursor de tempo) estiver sobre o bloco daquele fogo, para eliminar o acúmulo permanente de pontos sobrepostos na tela e enxergar com clareza apenas os alvos ativos no instante que estou editando.

**Why this priority**: Em shows com dezenas ou centenas de fogos, exibir permanentemente todos os pontos de explosão polui o palco e torna praticamente impossível distinguir ou arrastar o alvo correto.

**Independent Test**: Adicionar 4 fogos em intervalos diferentes (ex.: `0,0s`, `6,0s`, `6,5s` e `14,0s`). Posicionar o cursor vertical da timeline em `7,0s` (cruzando apenas os blocos de `6,0s` e `6,5s`) e verificar que exatamente 2 pontos de explosão aparecem no céu; mover o cursor para `12,0s` (sem cruzar nenhum bloco) e verificar que 0 pontos aparecem no céu; arrastar um dos pontos visíveis em `7,0s` e confirmar que sua posição no céu é atualizada normalmente.

**Acceptance Scenarios**:

1. **Given** existem fogos distribuídos ao longo da timeline (ex.: em `0,0s`, `6,0s` e `15,0s`), **When** o cursor vertical da timeline está em um instante que não cruza nenhum bloco de fogo (ex.: `11,0s`), **Then** nenhum ponto de explosão é exibido sobre o céu.
2. **Given** o cursor vertical da timeline cruza simultaneamente 3 blocos de fogos (como no momento em que *Chrysanthemum*, *Palm* e *Brocade Crown* estão ativos ao mesmo tempo), **When** o usuário observa o céu, **Then** exatamente os pontos de explosão desses 3 fogos são exibidos no céu, enquanto todos os demais fogos fora do alcance do cursor permanecem ocultos.
3. **Given** um ponto de explosão está visível no céu porque o cursor da timeline está sobre o seu bloco, **When** o usuário clica ou arrasta esse ponto no céu, **Then** o evento correspondente é selecionado e sua posição 2D de explosão é atualizada normalmente.
4. **Given** o usuário arrasta o cursor pela régua da timeline ou executa `Play Preview`, **When** o cursor entra e sai de cada bloco de fogo, **Then** os pontos de explosão correspondentes surgem e desaparecem dinamicamente em sincronia imediata com a interseção do cursor.

---

### User Story 4 - Paleta Mais Clara, Hierarquia de Superfícies e Refinamento de UI/UX da HUD (Priority: P2)

Como usuário do planejador, quero que a HUD utilize tons escuros mais claros e diferenciados entre si (tendo `#111111` como referência de base e variações graduais de elevação para cada área), mantendo o céu puro em preto absoluto, para identificar com clareza onde começa e termina cada painel, controle e faixa sem forçar a vista.

**Why this priority**: Atualmente a interface se funde excessivamente com o céu preto, reduzindo a legibilidade de bordas, botões, faixas e divisões funcionais e prejudicando a ergonomia em sessões longas de edição.

**Independent Test**: Abrir o planejador em tela cheia e em meia tela e inspecionar visualmente todas as zonas da HUD (barra superior, barra lateral de biblioteca, barra de ferramentas/inspetor da timeline, coluna de cabeçalhos de faixas, régua de tempo, trilhas de faixas, blocos de fogos, controles ativos/hover e diálogos de confirmação), verificando clara separação tonal entre o céu preto (`#000000`) e cada componente da HUD, além de contraste confortável em todos os textos e controles.

**Acceptance Scenarios**:

1. **Given** o usuário abre o planejador de shows, **When** observa a interface sobre o céu preto (`#000000`), **Then** o palco do céu permanece preto puro enquanto os painéis da HUD exibem superfícies mais claras (a partir de tons próximos a `#111111` e níveis superiores de elevação), com distinção visual clara entre barra superior, barra lateral, cabeçalho da timeline, coluna de faixas, régua e área de trilhas.
2. **Given** o usuário interage com controles da barra superior, biblioteca lateral e timeline, **When** passa o ponteiro, foca, seleciona ou alterna botões e abas, **Then** todos os estados interativos (normal, hover, ativo/selecionado, desabilitado e perigo/exclusão) apresentam contraste nítido e hierarquia visual clara entre ações primárias (como `Play Show` e `Salvar .fw`) e controles secundários.
3. **Given** o usuário manipula elementos arrastáveis (alça de pico de explosão, borda de estiramento do bloco, borda superior de redimensionamento da timeline e botões de faixa), **When** aproxima o ponteiro dessas áreas, **Then** há pistas visuais claras (alças discretas, destaque no hover e cursor adequado) indicando imediatamente que o elemento pode ser arrastado ou redimensionado.
4. **Given** o usuário entra no modo `Play Show`, **When** a apresentação inicia em tela cheia, **Then** 100% da HUD continua oculta e apenas o céu preto absoluto com os fogos permanece visível.

---

### User Story 5 - Responsividade para Janela em Metade de Monitor Desktop 16:9 (Priority: P2)

Como usuário que trabalha com o PyroLab lado a lado com outra janela (como reprodutor de música, roteiro ou navegador) ocupando metade de um monitor 16:9 comum, quero que toda a interface se adapte de forma limpa e utilizável nessa largura reduzida, sem botões quebrados, sobrepostos ou cortados.

**Why this priority**: Trabalhar em tela dividida (*split-screen*) em monitores desktop 16:9 é um fluxo muito comum ao coreografar shows acompanhando referências externas; quebras de layout nesse cenário impedem o acesso a ações críticas.

**Independent Test**: Redimensionar a janela do navegador para a metade da largura de monitores 16:9 comuns (ex.: `960px` de largura representando metade de 1920×1080, e `800px` representando metade de 1600×900 ou 1920×1080 com escala de 120%) e testar todos os fluxos principais: editar título, acionar `Play Preview`, `Play Show`, `Loop`, `Modo Teste`, `Novo`, `Abrir .fw`, `Salvar .fw`, expandir/recolher barra lateral, arrastar fogos para a timeline, editar no inspetor e redimensionar a timeline — verificando zero sobreposição, zero corte de botões essenciais e palco utilizável.

**Acceptance Scenarios**:

1. **Given** a janela do navegador ocupa metade de um monitor desktop 16:9 (larguras entre `768px` e `960px`), **When** o usuário visualiza a barra superior, **Then** todos os grupos de controles (título do show, controles de reprodução/apresentação e ações de modo/arquivo) permanecem acessíveis, legíveis e sem sobreposição ou corte fora da tela.
2. **Given** a janela está em meia tela desktop, **When** o usuário usa a barra de ferramentas e o inspetor da timeline com um fogo selecionado, **Then** os controles de faixa, duração, snap, zoom e edição do fogo selecionado reorganizam-se ou compactam-se de forma limpa sem esmagar campos numéricos nem ocultar ações como cor, duplicar ou excluir.
3. **Given** a janela está em meia tela desktop, **When** o usuário abre ou recolhe a barra lateral de fogos e redimensiona a altura da timeline, **Then** a barra lateral, o palco do céu e a timeline coexistem sem invadir uns aos outros nem deixar controles inalcançáveis.

---

### Edge Cases

- **Fogos lançados diretamente da base sem subida (ex.: *Mine*)**: Como não possuem fase de subida de foguete, não devem exibir uma alça enganosa para atrasar a subida antes da explosão; o usuário ainda pode esticar ou comprimir o comprimento total da barra para controlar o tempo em que as partículas ficam visíveis e se apagam.
- **Limites extremos ao arrastar o pico ou esticar a barra**: O sistema deve impedir que o pico seja arrastado para fora dos limites seguros do bloco (garantindo tempo mínimo perceptível de subida e tempo mínimo de exibição das partículas) e limitar o estiramento total a um teto amplo e estável (ex.: até `30s`), expandindo automaticamente a duração total da timeline quando um bloco esticado ultrapassar o fim atual do show.
- **Tentativa de excluir a única camada do show ou a única faixa de uma camada**: Quando o show possui apenas 1 camada, a exclusão dessa última camada deve ser bloqueada; igualmente, quando uma camada possui apenas 1 faixa, a exclusão dessa última faixa deve ser bloqueada para que toda camada sempre tenha ao menos 1 faixa utilizável.
- **Exclusão confirmada de camada ou faixa contendo o fogo selecionado**: Ao confirmar a remoção de uma faixa populada ou de uma camada inteira contendo o evento selecionado, a seleção no inspetor e quaisquer marcadores associados no céu devem ser limpos imediatamente, sem erros ou marcadores órfãos.
- **Tentativa de sobrepor elementos na mesma faixa (arraste ou estiramento)**: Ao mover um bloco existente em direção a um intervalo já ocupado na mesma faixa, o movimento encosta no limite do bloco vizinho sem sobrepor (ou retorna à última posição livre válida caso solto sobre outro bloco); ao esticar a borda de um bloco em direção a outro bloco vizinho na mesma faixa, o estiramento é limitado até encostar no bloco vizinho para manter a regra de espaço exclusivo por faixa. Apenas ao soltar um novo fogo da barra lateral ou duplicar um bloco em instante ocupado o sistema aloca outra faixa livre (ou cria uma nova faixa) dentro da mesma camada.
- **Camada recolhida vs. camada desativada/oculta**: Recolher visualmente uma camada oculta apenas suas linhas na lista da timeline para economizar espaço vertical, mantendo seus fogos ativos na reprodução; já desativar/ocultar uma camada pelo botão de visibilidade (olho) impede que todos os seus fogos disparem durante `Play Preview` e `Play Show` e oculta seus pontos de explosão no céu até que a camada seja reativada.
- **Arrastar bloco ou adicionar fogo longe do cursor de tempo**: Ao soltar um novo fogo ou arrastar um fogo existente para um instante que não está sob o cursor vertical da timeline, o ponto de explosão dele permanece oculto no céu até que o cursor seja movido sobre o bloco, evitando poluição visual no palco.
- **Redimensionamento da timeline combinado com redimensionamento da janela**: Se o usuário aumentar a timeline para uma altura grande e depois reduzir a altura da janela do navegador, a altura da timeline deve se reajustar automaticamente para preservar uma área mínima útil para o preview do céu e a barra superior.
- **Compatibilidade com arquivos `.fw` salvos anteriormente**: Ao abrir um arquivo `.fw` criado antes desta atualização (que possuía apenas faixas planas sem camadas e sem tempos customizados), o sistema deve carregá-lo integralmente sem erro, agrupando automaticamente suas faixas existentes em uma camada padrão (`Camada 1`) e utilizando os tempos padrão de subida e pós-explosão para cada fogo.
- **Duplicação de fogo dentro de uma camada**: Ao duplicar um fogo em uma faixa de determinada camada, a cópia deve permanecer dentro da mesma camada (em espaço livre da mesma faixa ou em outra faixa daquela camada), sem vazar para outra camada.

## Requirements *(mandatory)*

### Functional Requirements

#### Paleta, Contraste e UI/UX da HUD

- **FR-001**: O sistema MUST manter o fundo do palco do céu em preto puro (`#000000`) e atualizar todas as superfícies da HUD para tons escuros mais claros e legíveis, tomando `#111111` como referência de superfície base e aplicando diferentes níveis tonais entre áreas funcionais distintas (barra superior, barra lateral, barra de ferramentas da timeline, cabeçalhos de camadas, coluna de faixas, régua de tempo, área de trilhas, blocos de fogos e diálogos modais) para clara identificação visual de cada parte.
- **FR-002**: A HUD MUST apresentar separação visual nítida (bordas perceptíveis, contraste adequado em textos primários, secundários e rótulos auxiliares) e diferenciação clara entre ações primárias, ações secundárias, estados ativos/selecionados, estados desabilitados e ações destrutivas (exclusão).
- **FR-003**: Todos os controles de manipulação direta recém-introduzidos (alça de pico de explosão, bordas de estiramento do bloco e divisor de redimensionamento vertical da timeline) MUST oferecer feedback visual claro no repouso/hover e cursores apropriados indicando a direção de interação.
- **FR-004**: O modo de apresentação em tela cheia (`Play Show`) MUST continuar ocultando 100% da HUD sobre o céu preto absoluto, sem vazamento de bordas, alças ou indicadores.

#### Controle Direto de Pico de Explosão e Estiramento da Barra

- **FR-005**: Cada bloco de fogo na timeline que possua fase de subida de foguete MUST permitir arrastar horizontalmente o marcador visual do pico de explosão dentro do próprio bloco para definir se a detonação ocorre mais cedo (subida mais rápida, partículas visíveis por mais tempo) ou mais tarde (subida mais lenta, partículas visíveis por menos tempo), atualizando a forma de onda interna em tempo real.
- **FR-006**: Cada bloco de fogo na timeline MUST permitir esticar ou comprimir sua duração total arrastando sua borda direita de redimensionamento horizontal, escalando proporcionalmente juntos o tempo de subida (quando aplicável) e o tempo de permanência/apagamento das partículas mantendo a fração relativa do pico (enquanto o marcador interno de pico ajusta livremente essa divisão), e atualizando o valor de duração exibido no bloco e no inspetor.
- **FR-007**: A simulação física e sonora de cada fogo durante `Play Preview` e `Play Show` MUST obedecer aos tempos customizados de subida e de duração das partículas definidos no bloco da timeline — resolvendo a subida do foguete para atingir exatamente o ponto de explosão no instante configurado e escalando proporcionalmente (efeito de câmera lenta ou aceleração proporcional) a expansão, gravidade e apagamento das partículas pós-explosão para preservar o formato visual de todos os 17 tipos de fogos em qualquer duração.
- **FR-008**: Para fogos lançados diretamente da base sem subida de foguete (ex.: *Mine*), o bloco MUST permitir esticar ou comprimir sua duração total para controlar o tempo de exibição e apagamento das partículas, sem permitir deslocar um pico de subida inexistente.
- **FR-009**: Quando o estiramento de um bloco de fogo ultrapassar a duração total atual da timeline, o sistema MUST expandir automaticamente a duração total do show para comportar o bloco integralmente (respeitando o limite máximo do show).
- **FR-010**: Os tempos customizados de cada evento (duração de subida e duração total/pós-explosão) MUST ser persistidos ao salvar o show em `.fw` e restaurados fielmente ao reabrir o arquivo, preservando compatibilidade total de leitura com arquivos `.fw` salvos em versões anteriores.

#### Visibilidade Contextual dos Pontos de Explosão no Céu

- **FR-011**: Um ponto de explosão no céu MUST ser exibido estritamente quando a barra vertical da timeline (cursor de tempo) estiver posicionada sobre o intervalo ativo do bloco daquele fogo (do seu instante inicial até o seu instante final) e a camada do fogo estiver ativa/visível; soltar um novo fogo ou clicar para selecionar um bloco fora do cursor MUST NOT mover o cursor automaticamente nem exibir seu marcador no céu.
- **FR-012**: Ao mover o cursor da timeline (por clique/arraste na régua ou durante a execução do `Play Preview`), o sistema MUST atualizar em tempo real quais pontos de explosão estão visíveis no céu, exibindo exclusivamente os fogos interceptados pelo cursor e ocultando imediatamente os demais.
- **FR-013**: Todos os pontos de explosão atualmente visíveis (interceptados pelo cursor) MUST permanecer interativos para seleção e reposicionamento 2D arrastável no céu; arrastar o ponto de explosão de um fogo não deve alterar indevidamente a duração customizada definida manualmente pelo usuário no bloco.

#### Sistema Real de Camadas e Faixas, Gestão, Rolagem e Redimensionamento da Timeline

- **FR-014**: Todo novo show criado (ao iniciar o aplicativo ou acionar `Novo`) MUST começar com exatamente 1 camada inicial (`Camada 1`) contendo exatamente 1 faixa inicial (`Faixa 1`).
- **FR-015**: O sistema MUST suportar criação ilimitada de camadas e criação ilimitada de faixas dentro de cada camada (sujeito apenas aos recursos do navegador, sem teto artificial restritivo de camadas ou faixas), com cada camada agrupando visualmente suas faixas e suportando renomeação (ex.: `"minas-start-show"`, `"peony-start-show"`), recolher/expandir e alternância de visibilidade/ativação (botão de olho para desativar temporariamente a camada, impedindo o disparo de seus fogos em `Play Preview` e `Play Show` e ocultando seus pontos no céu).
- **FR-016**: Cada faixa MUST impor ocupação exclusiva no tempo (nenhum bloco de fogo pode sobrepor outro bloco na mesma faixa): ao arrastar um bloco existente contra outro bloco na mesma faixa, o movimento MUST respeitar o limite do vizinho (ou retornar à última posição livre válida); ao esticar um bloco em direção a um vizinho na mesma faixa, MUST limitar o estiramento até o limite do vizinho; e ao soltar um novo fogo da barra lateral ou duplicar um fogo em um instante já ocupado, o sistema MUST mantê-lo dentro da **mesma camada**, alocando-o em outra faixa livre daquela camada (ou criando automaticamente uma nova faixa dentro daquela camada quando necessário).
- **FR-017**: A timeline MUST fornecer controles claros para adicionar novas camadas, adicionar novas faixas dentro de qualquer camada específica, renomear camadas e faixas, recolher/expandir e ativar/desativar camadas (botão de olho), excluir qualquer camada quando houver mais de 1 camada no show e excluir qualquer faixa quando houver mais de 1 faixa em sua camada.
- **FR-018**: Ao acionar a exclusão de uma faixa que possua um ou mais fogos posicionados, ou de uma camada que possua um ou mais fogos distribuídos em suas faixas, o sistema MUST exibir um diálogo de confirmação informando o nome da camada/faixa e a quantidade de elementos afetados antes de remover; camadas vazias e faixas vazias podem ser excluídas imediatamente sem confirmação.
- **FR-019**: A área de camadas e faixas da timeline MUST oferecer barra de rolagem vertical (além da rolagem horizontal de tempo) sempre que o conjunto de camadas e faixas exceder a altura visível, mantendo os cabeçalhos de camadas e rótulos de faixas sincronizados verticalmente com suas respectivas trilhas e a régua de tempo sempre visível no topo da área rolável.
- **FR-020**: A borda superior da barra de timeline MUST funcionar como uma alça de redimensionamento vertical arrastável com o mouse (à semelhança da borda de uma janela de sistema desktop), permitindo aumentar ou diminuir a altura da timeline em tempo real e ajustando proporcionalmente o espaço disponível para o preview do céu e a barra lateral, dentro de limites mínimos e máximos que preservem a usabilidade de ambas as áreas.
- **FR-021**: A estrutura completa de camadas (nomes, ordem, estado recolhido/expandido, estado ativo/oculto e associação de cada faixa à sua camada) MUST ser persistida ao salvar o show em `.fw` e restaurada integralmente ao reabrir o arquivo, mantendo compatibilidade de leitura com arquivos `.fw` anteriores (cujas faixas planas são importadas automaticamente dentro de uma camada padrão ativa).

#### Responsividade para Meia Tela Desktop 16:9

- **FR-022**: A interface do planejador e do modo teste MUST adaptar-se de forma íntegra para larguras equivalentes à metade de monitores desktop 16:9 comuns (cobrindo pelo menos a faixa de `768px` a `1024px` de largura e alturas desktop a partir de `720px`), sem sobreposição de botões, corte horizontal de ações principais ou quebra estrutural da barra superior, barra lateral, palco e timeline.
- **FR-023**: Em larguras de meia tela, a barra superior e a barra de ferramentas/inspetor da timeline MUST compactar espaçamentos, rótulos secundários ou organizar controles de forma limpa garantindo acesso completo a todas as funcionalidades (`Play Preview`, `Play Show`, `Loop`, `Modo Teste`, `Novo`, `Abrir .fw`, `Salvar .fw`, edição de título, controles de camadas/faixas da timeline e propriedades do fogo selecionado).

### Key Entities *(include if feature involves data)*

- **Camada**: Agrupamento lógico isolado na timeline identificado por nome editável (ex.: `"minas-start-show"`, `"peony-start-show"`), contendo um conjunto ordenado e ilimitado de faixas pertencentes a ela, estado visual de expansão/recolhimento e estado de visibilidade/ativação (ativo ou desativado/oculto).
- **Faixa**: Linha horizontal pertencente a uma única camada na qual eventos de fogo são posicionados com ocupação exclusiva no tempo (sem sobreposição de blocos na mesma faixa).
- **Evento de Fogo**: Representa um fogo programado em uma faixa específica, agora enriquecido com controles opcionais de tempo customizado (duração customizada de subida até a detonação e duração customizada total ou pós-explosão das partículas), além de tipo, paleta de cores, instante de início, faixa pertencente e posição 2D normalizada no céu.
- **Estado de Visualização do Planejador**: Estado de trabalho da interface de edição, incluindo posição do cursor de tempo (que determina quais pontos de explosão aparecem no céu), nível de zoom, estado do encaixe magnético (snap), evento selecionado e altura ajustável do painel da timeline.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em inspeção visual das zonas da HUD (barra superior, barra lateral, toolbar/inspetor da timeline, cabeçalhos de camadas, coluna de faixas, régua e trilhas), 100% das áreas apresentam separação tonal perceptível em relação ao céu preto (`#000000`) e entre si, com todos os textos e controles principais atingindo legibilidade confortável (contraste mínimo AA de 4,5:1 para textos primários e 3:1 para elementos interativos/bordas-chave).
- **SC-002**: Usuários conseguem ajustar o momento do pico de explosão e esticar a duração total de um fogo diretamente no bloco da timeline em menos de 5 segundos, e a diferença entre o instante de detonação/apagamento exibido na timeline e o observado na reprodução do show permanece fiel (dentro de tolerância imperceptível de ±0,15s para o instante de explosão).
- **SC-003**: Em um show com 50 fogos distribuídos ao longo de 30 segundos, ao posicionar o cursor da timeline sobre um instante que cruza apenas 3 blocos, exatamente 3 pontos de explosão (0 pontos excedentes) são exibidos no céu, eliminando 100% do acúmulo de marcadores fora do instante atual.
- **SC-004**: Usuários conseguem organizar um show com múltiplas camadas nomeadas contendo dezenas de faixas no total (ex.: 10 faixas simultâneas de *Mine* na camada `"minas-start-show"` e 4 faixas de *Peony* na camada `"peony-start-show"`), com zero sobreposição de elementos na mesma faixa, exclusão de camadas/faixas populadas protegida por confirmação explícita, rolagem vertical sincronizada e redimensionamento fluido da altura da timeline.
- **SC-005**: Ao redimensionar a janela para meia tela de monitores 16:9 comuns (`960×1040`, `800×900` e `768×720`), 100% dos controles principais da barra superior, barra lateral, palco e timeline permanecem visíveis, clicáveis e livres de sobreposição ou corte fora da área visível.
- **SC-006**: 100% dos arquivos `.fw` salvos antes desta atualização abrem sem erros (com suas faixas agrupadas em uma camada padrão) e 100% dos novos parâmetros de tempo customizado, camadas e faixas sobrevivem intactos a um ciclo completo de salvar e reabrir `.fw`.

## Assumptions

- **Limites de tempo customizado por fogo**: Como padrão razoável para suportar desde fogos bem ágeis até foguetes "absurdamente lentos", o estiramento total de um bloco aceita desde um mínimo seguro (ex.: `0,6s` ou `35%` da duração padrão, o que for maior) até `30,0s`, com limites internos garantindo ao menos `0,25s` de subida (para fogos com foguete) e ao menos `0,35s` de exibição de partículas após a explosão.
- **Comportamento ao esticar a barra total**: Esticar ou comprimir a borda direita de um bloco escala proporcionalmente a fase de subida e a fase pós-explosão (mantendo a fração relativa do pico), enquanto arrastar o marcador do pico move exclusivamente a divisão entre subida e pós-explosão dentro da duração total atual.
- **Regra estrita de visibilidade do ponto de explosão**: Os pontos de explosão no céu aparecem exclusivamente quando o cursor vertical da timeline intercepta o bloco do fogo (`início <= cursor <= fim`), garantindo céu 100% limpo fora do instante atual mesmo quando um bloco distante esteja selecionado na timeline.
- **Limites de redimensionamento da timeline**: A altura ajustável da timeline é limitada entre um mínimo funcional (suficiente para manter visíveis a barra de ferramentas, a régua de tempo e ao menos uma faixa) e um máximo proporcional à altura da janela (até cerca de `65%` da altura útil disponível), preservando sempre área visível para o preview do céu.
- **Escopo de responsividade**: O foco é uso em computadores desktop/notebook em tela cheia ou janela dividida (metade de monitor 16:9, a partir de `768px` de largura). Dispositivos móveis, telas estreitas de smartphone e interação puramente por toque estão explicitamente fora de escopo.
- **Compatibilidade e persistência**: A altura personalizada da timeline pode ser mantida durante a sessão (e opcionalmente lembrada no navegador ou no estado de visualização do projeto) sem quebrar a abertura de arquivos `.fw` anteriores.
