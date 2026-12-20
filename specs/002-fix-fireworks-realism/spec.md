# Feature Specification: Correção de Bugs, Realismo Visual e Diferenciação dos Fogos

**Feature Branch**: `[002-fix-fireworks-realism]`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "Correção dos bugs críticos, regressões visuais, problemas de despawn súbito de fitas lisas e baixa diferenciação entre efeitos identificados na análise profunda de todos os 17 fogos (02-relatorio_analise_fogos.md, B1–B22)."

## Clarifications

### Session 2026-12-20

- Q: Qual estilo visual de rastro deve ser usado em *Willow*, *Palm* e *Kamuro* para eliminar o aspecto de "bastões lisos" e o desaparecimento súbito em um único quadro? (FR-003) → A: Voltar a rastros 100% granulados de faíscas em *Willow*, *Palm* e *Kamuro*, sem fitas contínuas.
- Q: Qual nível de diferenciação visual deve ser aplicado aos pares mais próximos (*Crackling* vs. *Time Rain* e *Willow* vs. *Kamuro*) nesta correção? (FR-017) → A: Diferenciar fortemente — *Time Rain* como cortina dourada descendente mais lenta e retardada (vs. *Crackling* esférico rápido); *Willow* em carvão âmbar escuro com queda lenta e sem cintilação (vs. *Kamuro* champanhe-prata ultra-denso e cintilante com expansão inicial rápida).
- Q: Quando o usuário escolhe uma cor fixa (como Vermelho ou Azul) e dispara *Multi-Break*, como deve ficar a cor das estrelas na quebra final (salute)? (FR-008) → A: Todas as estrelas de todas as quebras usam a cor escolhida pelo usuário, com apenas um único clarão central breve branco-prateado na quebra final (sem duplicar flashes).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Simulação Completa em Aceleração Gráfica Consistente (Priority: P1)

Como usuário explorando o simulador em qualquer navegador moderno compatível, quero que o motor acelerado por hardware inicie sem falhas silenciosas e mantenha o mesmo comportamento físico orgânico do vento e turbulência em todos os modos de execução, para obter máxima fluidez e densidade realistas de faíscas sem travamentos ou movimentos erráticos.

**Why this priority**: Sem a correção da inicialização do modo acelerado (B1) e da escala de turbulência (B2), toda a capacidade visual de alta densidade prometida pela evolução permanece desativada e cai silenciosamente em modo de menor desempenho.

**Independent Test**: Abrir o aplicativo com o painel de diagnóstico (`?debug=1`) em um navegador moderno e disparar *Chrysanthemum*, *Brocade* e rajadas contínuas. Verificar ausência de avisos de falha na inicialização gráfica, exibição do modo acelerado ativo, densidade alta de faíscas e movimento suave idêntico ao modo de compatibilidade (`?cpu=1`).

**Acceptance Scenarios**:

1. **Given** o aplicativo é aberto em um navegador compatível sem forçar o modo de compatibilidade, **When** a cena termina de carregar, **Then** o modo acelerado inicia sem erros nem avisos e o diagnóstico reporta execução acelerada ativa com geração visível de partículas de rastro.
2. **Given** o mesmo tipo de fogo é disparado no modo acelerado e no modo de compatibilidade (`?cpu=1`), **When** as partículas se expandem e derivam no vento, **Then** a escala espacial e temporal da turbulência é visualmente equivalente entre os dois modos, sem trepidação anormal nem ruído excessivo.
3. **Given** o modo *Reflexo / Horizonte* está ativado, **When** fogos são disparados próximos à linha d'água em qualquer modo de execução, **Then** todas as partículas (principais e de rastro) respeitam a mesma transição suave de recorte junto ao horizonte.

---

### User Story 2 - Eliminação de Despawn Súbito e Realismo Orgânico em *Willow*, *Palm* e *Kamuro* (Priority: P1)

Como usuário assistindo aos fogos dourados clássicos (*Willow*, *Palm* e *Kamuro*), quero que seus rastros tenham textura orgânica e granulada de brasas incandescentes — nunca "bastões/lasers lisos" — e que desapareçam gradualmente do início ao fim, sem segmentos inteiros sumindo subitamente em um único quadro.

**Why this priority**: Os três fogos dourados mais emblemáticos apresentam hoje a pior regressão visual em relação à versão inicial (aspecto artificial e desaparecimento abrupto do rastro antes do apagamento natural — B5, B15, B20, B21, B22).

**Independent Test**: Disparar *Willow*, *Palm* e *Kamuro* individualmente e em rajada (5 disparos seguidos), observando quadro a quadro desde a detonação até o último instante visível. Confirmar ausência de sumiço abrupto de rastros, ausência de aparência de varetas rígidas paralelas na *Palm*, comprimento consistente de cauda em diferentes taxas de quadros e comportamento uniforme mesmo em rajadas.

**Acceptance Scenarios**:

1. **Given** uma bomba *Willow*, *Palm* ou *Kamuro* explode no céu, **When** seus ramos e arcos se aproximam do final da vida útil, **Then** cada rastro granulado de brasas perde brilho e se apaga gradual e individualmente, sem nenhum segmento desaparecer instantaneamente em um único quadro.
2. **Given** o usuário dispara uma *Palm*, **When** os 10 ramos se curvam para baixo, **Then** cada ramo é percebido como um feixe orgânico de brasas cintilantes, e não como 6 linhas sólidas e paralelas.
3. **Given** o simulador roda em taxa de quadros reduzida (ex.: 20 fps) ou elevada (ex.: 60+ fps), **When** um fogo de longa duração (*Willow* ou *Kamuro*) é disparado, **Then** o comprimento visual e a duração aparente das caudas permanecem equivalentes em tempo real.
4. **Given** o usuário dispara uma rajada rápida de 5 ou mais *Kamuro* consecutivos, **When** todas as bombas estão ativas simultaneamente, **Then** nenhuma estrela apresenta perda abrupta ou ausência inconsistente de rastro dentro da mesma explosão.
5. **Given** o usuário seleciona *Kamuro* em paleta autêntica ou colorida, **When** os fios dourados resfriam ao longo da queda, **Then** a cabeça da estrela e seu rastro seguem uma curva de cor harmônica sem transições destoantes.

---

### User Story 3 - Fidelidade de Cores, Escala e Estrutura dos Novos Efeitos (Priority: P1)

Como usuário experimentando os novos efeitos (*Saturn*, *Multi-Break*, *Mine*, *Falling Leaves*, *Heart*, *Ring* e *Time Rain*), quero que cada um entregue exatamente a assinatura visual prometida — cores corretas respeitando minha paleta escolhida, proporção adequada no céu, compatibilidade total com *Reflexo / Horizonte* e estágios bem separados.

**Why this priority**: Quatro dos sete novos fogos apresentam defeitos objetivos visíveis logo no primeiro disparo: *Saturn* sem contraste azul (B3), *Mine* invisível na base com água ligada e curta demais (B4, B18), *Multi-Break* ignorando a paleta do usuário e sobrepondo quebras com clarão duplo (B6) e *Falling Leaves* pequeno e apagado demais (B9).

**Independent Test**: Disparar individualmente *Saturn* (autêntico), *Multi-Break* (em Vermelho), *Mine* (com e sem *Reflexo / Horizonte*), *Falling Leaves* (autêntico) e *Heart* (autêntico), verificando cada um quadro a quadro do início ao fim.

**Acceptance Scenarios**:

1. **Given** a paleta *Autêntica* está selecionada, **When** o usuário dispara *Saturn*, **Then** o anel aparece dourado champanhe e o núcleo central aparece claramente em cor complementar azul, sempre em inclinação legível (nunca como uma linha reta vista exatamente de lado) e com leve poeira de rastro orgânica.
2. **Given** o usuário seleciona uma cor fixa (ex.: Vermelho) e dispara *Multi-Break*, **When** as 2 ou 3 quebras acontecem em sequência, **Then** todas as estrelas de todas as quebras respeitam a cor selecionada (com apenas um único clarão central breve branco-prateado na quebra final), ocorrem claramente separadas verticalmente no céu sem se sobrepor no núcleo da anterior e sem clarão duplicado.
3. **Given** o modo *Reflexo / Horizonte* está desligado, **When** o usuário dispara *Mine*, **Then** o jato cônico sobe a partir da base atingindo entre 30% e 50% da altura da tela com presença visual marcante e sonoridade coerente com ejeção contínua de solo (não apenas um estouro seco aéreo).
4. **Given** o modo *Reflexo / Horizonte* está ligado, **When** o usuário dispara *Mine*, **Then** toda a base e o corpo do jato cônico permanecem visíveis a partir da linha do horizonte, sem corte horizontal abrupto nem apagamento inicial.
5. **Given** o usuário dispara *Falling Leaves* no modo *Autêntico*, **When** o efeito se abre no céu, **Then** as folhas luminosas se espalham em área comparável a outros efeitos médios, com brilho legível e movimento lateral oscilatório claramente perceptível durante a queda lenta.
6. **Given** o usuário dispara *Heart*, **When** o coração se expande e começa a esmaecer, **Then** os pontos luminosos são distribuídos de forma aproximadamente uniforme ao longo de todo o contorno, sem acúmulo exagerado na ponta inferior nem lacunas nas laterais.

---

### User Story 4 - Nitidez de Efeitos Secundários, Contraste da Fumaça e Diferenciação (Priority: P2)

Como usuário explorando todos os 17 fogos lado a lado, quero perceber cada efeito com personalidade visual própria, cintilação natural nos estalos e fumaça delicada que valoriza o clarão sem encobrir núcleos ou silhuetas.

**Why this priority**: Melhora substancialmente o realismo fotográfico e evita confusão visual entre pares próximos (*Peony* vs. *Chrysanthemum*, *Crackling* vs. *Time Rain*, *Willow* vs. *Kamuro*) e cintilação artificialmente sincronizada em estalos (B7, B10, B11, B16).

**Independent Test**: Disparar em sequência *Crackling*, *Time Rain*, *Pistil*, *Heart*, *Ring*, *Palm*, *Peony* e *Chrysanthemum*, inspecionando quadros consecutivos após a detonação.

**Acceptance Scenarios**:

1. **Given** uma estrela de *Crackling* ou *Time Rain* estoura em micro-faíscas, **When** as micro-faíscas piscam durante sua vida curta, **Then** cada micro-faísca apresenta fase de cintilação independente (nunca todas piscando juntas em uníssono).
2. **Given** *Pistil*, *Heart*, *Ring* ou *Brocade Crown* explodem, **When** a fumaça central é iluminada nos primeiros 1–2 segundos, **Then** ela permanece translúcida e sutil, sem formar uma bola cinza opaca que lave o contraste do núcleo da *Pistil* ou o interior do *Heart*/*Ring*.
3. **Given** uma *Palm* explode, **When** o clarão inicial cede, **Then** o núcleo contrastante ("coco") é claramente perceptível no centro dos ramos antes de apagar.
4. **Given** o usuário dispara *Peony* em cor fria (ex.: azul ou verde) sem troca de pontas, **When** as estrelas se apagam, **Then** elas preservam a pureza cromática química original sem derivar para dourado como acontece no *Chrysanthemum*.
5. **Given** o usuário compara *Crackling* e *Time Rain* ou *Willow* e *Kamuro*, **When** assiste do início ao fim, **Then** cada fogo exibe assinatura visual e rítmica claramente distinguível sem depender apenas do áudio.

---

### User Story 5 - Diagnóstico Limpo e Proteção Contra Regressões Futuras (Priority: P3)

Como desenvolvedor ou testador mantendo o simulador, quero que a telemetria opcional (`?debug=1`) seja totalmente legível sem sobrepor controles da interface, reflita fielmente o número de partículas vivas e seja apoiada por verificações automatizadas capazes de detectar falhas de compilação gráfica antes da entrega.

**Why this priority**: Corrige a usabilidade do modo de diagnóstico (B12, B13) e evita que bugs silenciosos como B1 e B2 voltem a passar despercebidos (B19).

**Independent Test**: Abrir `/?debug=1`, recolher e expandir a barra lateral, disparar *Crackling*/*Time Rain* e aguardar o esmaecimento completo; executar a suíte de testes automatizados.

**Acceptance Scenarios**:

1. **Given** o usuário abre o app com `?debug=1`, **When** a barra lateral está recolhida ou expandida, **Then** o painel de telemetria nunca é coberto pelo botão de alternância nem pelos demais controles.
2. **Given** o usuário dispara *Crackling* ou *Time Rain* com `?debug=1`, **When** todas as micro-faíscas terminam de apagar e a tela fica vazia, **Then** a contagem reportada de micro-faíscas retorna a zero (ou a um valor fiel de partículas ainda vivas) em vez de permanecer travada no pico histórico.
3. **Given** a suíte de testes automatizados é executada, **When** houver erro de declaração obrigatória ou incompatibilidade conhecida nos programas gráficos ou na lógica de cores complementares, **Then** os testes falham imediatamente apontando o problema.

---

### Edge Cases

- **Rajadas prolongadas de fogos de longa duração** (*Kamuro*, *Willow*, *Palm*): nenhuma estrela deve perder seu rastro abruptamente nem gerar artefatos visuais cruzando o céu.
- **Alternância do modo *Reflexo / Horizonte* em tempo real** enquanto uma *Mine* ou outros fogos ainda estão ativos na tela: não devem ocorrer cortes bruscos nem travamentos.
- **Taxa de quadros baixa (15–25 fps)** ou alternância de aba durante um disparo: o tempo de vida, a duração aparente dos rastros e o posicionamento das quebras secundárias devem continuar coerentes sem esticar rastros indefinidamente.
- **Paletas frias e neutras** (Azul, Verde, Violeta, Prata) em *Saturn*, *Peony*, *Multi-Break*, *Falling Leaves* e *Palm*: nenhuma combinação deve cair em cor de fallback dourada inesperada.
- **Inclinação extrema de *Saturn***: valores aleatórios próximos de zero não devem transformar o anel em uma linha horizontal irreconhecível.
- **Disparo de *Mine* bem próximo à borda lateral ou inferior** com e sem barra lateral aberta: o cone deve continuar bem enquadrado e visível.
- **Fallback automático ou manual (`?cpu=1`)**: caso o navegador não suporte o modo acelerado, todos os 17 fogos devem continuar operando com aparência consistente e zero erros não tratados.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST inicializar corretamente o modo de simulação acelerada em navegadores modernos compatíveis, sem erros de compilação nem queda silenciosa para o modo de compatibilidade (cobre B1).
- **FR-002**: O sistema MUST aplicar escala espacial e temporal de turbulência equivalente entre o modo acelerado e o modo de compatibilidade, produzindo deriva orgânica consistente (cobre B2).
- **FR-003**: O sistema MUST renderizar *Willow*, *Palm* e *Kamuro* exclusivamente com rastros 100% granulados de faíscas incandescentes densas (sem fitas contínuas), eliminando o aspecto de bastões lisos e garantindo coerência cromática entre cabeça e cauda em *Kamuro* (cobre B5, B15).
- **FR-004**: O sistema MUST garantir que nenhuma cauda ou rastro de *Willow*, *Palm* ou *Kamuro* desapareça instantaneamente em um único quadro; todas as partículas de rastro devem nascer, esfriar e apagar de forma independente e suave (cobre B20).
- **FR-005**: O sistema MUST manter a duração visual e densidade aparente dos rastros de *Willow*, *Palm* e *Kamuro* consistentes entre diferentes taxas de quadros (incluindo abaixo de 40 fps) e em rajadas intensas de até 6 bombas *Kamuro* simultâneas, sem estrelas visivelmente desprovidas de rastro dentro da mesma explosão (cobre B21, B22).
- **FR-006**: O efeito *Saturn* no modo *Autêntico* MUST exibir anel dourado champanhe com núcleo complementar azul claramente contrastante, garantir ângulo mínimo de inclinação para leitura da forma e incluir poeira sutil de rastro (cobre B3, B17).
- **FR-007**: A determinação de cor complementar MUST cobrir corretamente tons dourados claros (incluindo *champagne*) sem retornar o fallback dourado incorreto (cobre B3).
- **FR-008**: O efeito *Multi-Break* MUST propagar a paleta de cor selecionada pelo usuário para todas as estrelas de todas as quebras (2ª e 3ª), adicionando apenas um único clarão central breve branco-prateado na quebra final (sem flash duplicado), e MUST separar verticalmente cada estágio de forma claramente legível no céu (cobre B6).
- **FR-009**: O efeito *Mine* MUST permanecer visível desde sua base tanto com *Reflexo / Horizonte* desligado quanto ligado (sem corte horizontal nem apagamento inicial), alcançar entre 30% e 50% da altura visível da tela e reproduzir sonoridade coerente com ejeção contínua de solo (cobre B4, B18).
- **FR-010**: Todos os modos de renderização de faíscas (incluindo o modo acelerado) e quaisquer camadas auxiliares ativas MUST respeitar uniformemente o estado e a linha do horizonte do modo *Reflexo / Horizonte* (cobre B8).
- **FR-011**: As micro-faíscas de estalos secundários (*Crackling* e *Time Rain*) MUST cintilar com fase individual independente entre partículas originadas do mesmo estalo (cobre B7).
- **FR-012**: O efeito *Falling Leaves* MUST expandir para um raio comparável aos demais efeitos médios, exibir brilho claro e movimento lateral oscilatório claramente legível, utilizando paleta variada/quente no modo *Autêntico* (cobre B9).
- **FR-013**: A fumaça central iluminada logo após a detonação MUST ser calibrada com transparência suficiente para preservar o contraste de núcleos internos (*Pistil*, *Palm*) e do interior de silhuetas (*Heart*, *Ring*) (cobre B10).
- **FR-014**: O núcleo contrastante ("coco") da *Palm* MUST permanecer visível após o clarão inicial antes de se extinguir (cobre B11).
- **FR-015**: O contorno do *Heart* MUST distribuir os pontos luminosos com densidade aproximadamente uniforme ao longo de todo o perímetro, evitando aglomeração excessiva na ponta inferior (cobre B14).
- **FR-016**: A *Peony* sem troca complementar de pontas MUST manter pureza cromática química até o apagamento, diferenciando-se mais claramente do *Chrysanthemum* (cobre B16).
- **FR-017**: O sistema MUST diferenciar fortemente os pares próximos: *Time Rain* MUST atuar como cortina dourada descendente mais lenta e retardada (distinta da esfera rápida e explosiva de *Crackling*), e *Willow* MUST manter tom carvão âmbar escuro com queda lenta em arcos longos e sem cintilação (distinto do *Kamuro* champanhe-prata de expansão inicial rápida, frenagem forte e nuvem ultra-densa cintilante).
- **FR-018**: O painel opcional de diagnóstico (`?debug=1`) MUST ficar posicionado sem colisão visual com o botão da barra lateral em ambos os estados (aberta e recolhida) e MUST reportar contagens fiéis de partículas ativas após o esmaecimento completo (cobre B12, B13).
- **FR-019**: O conjunto de verificações automatizadas do projeto MUST detectar falhas estáticas de precisão/declaração obrigatória em programas gráficos e regressões de cor complementar e de escala espacial de turbulência (cobre B19).

### Key Entities

- **Bomba Pirotécnica (Firework Preset)**: definição de um dos 17 tipos de fogos, contendo assinatura de subida, densidade, velocidade, vida útil, curva térmica, comportamento secundário e estilo de rastro.
- **Estrela / Partícula Principal**: elemento luminoso lançado na detonação ou ejeção que possui posição, velocidade, idade, tempo de vida, cor, curva de resfriamento e possível vínculo com rastro contínuo.
- **Rastro de Brasas (Trail Sparks)**: conjunto denso de faíscas secundárias granuladas emitidas continuamente por uma estrela principal (especialmente em *Willow*, *Palm* e *Kamuro*), cada uma com esmaecimento e resfriamento próprios.
- **Micro-faísca de Estalo**: partícula curta gerada em rajadas secundárias (*Crackling* e *Time Rain*), com trajetória rápida e fase individual de cintilação.
- **Paleta Química**: seleção de cores feita pelo usuário (*Autêntica*, cores fixas de sais químicos ou multicolorido) e suas cores complementares derivadas.
- **Plano de Horizonte / Reflexo**: camada visual opcional ativada pelo usuário que define o recorte suave inferior e os reflexos luminosos sobre a água noturna.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: **0 erros e 0 avisos** de compilação de gráficos ou inicialização em execução limpa nos navegadores modernos compatíveis, com o diagnóstico `?debug=1` confirmando o modo acelerado ativo.
- **SC-002**: **0 desaparecimentos instantâneos** de rastros em inspeção quadro a quadro (do lançamento ao apagamento total) em *Willow*, *Palm* e *Kamuro*, inclusive em rajada de 5+ bombas simultâneas.
- **SC-003**: **100% de fidelidade de cor** nos testes diretos: *Saturn* exibe anel dourado + núcleo azul em 100% dos disparos no modo *Autêntico*; *Multi-Break* mantém a cor escolhida em 100% das quebras em paletas fixas; *Peony* fria não deriva para dourado.
- **SC-004**: **100% de visibilidade da base da *Mine*** com *Reflexo / Horizonte* ligado e desligado, alcançando entre **30% e 50% da altura da janela** no pico do jato.
- **SC-005**: Separação vertical entre quebras consecutivas do *Multi-Break* claramente legível a olho nu (mínimo de ~60% do raio da primeira esfera entre centros das explosões consecutivas) e zero clarões duplicados no estágio final.
- **SC-006**: Diferenciação visual inequívoca entre todos os 17 fogos em comparação quadro a quadro — nenhum par de efeitos percebido como ≥ 90% idêntico na fase principal de exibição.
- **SC-007**: Painel `?debug=1` 100% legível (0 pixels de sobreposição com controles) e reportando `0` micro-faíscas ativas quando a tela estiver completamente limpa após *Crackling* ou *Time Rain*.
- **SC-008**: A suíte completa de build e testes automatizados conclui com **100% de aprovação**, cobrindo as verificações de segurança adicionadas para B1, B2, B3 e B20/B21.

## Assumptions

- Todos os 17 tipos de fogos existentes, seus atalhos (`1–0`, `Q–U`, `M`, `Tab`), o comportamento padrão de *Reflexo / Horizonte* desligado ao carregar e o suporte às flags `?debug=1` e `?cpu=1` permanecem preservados.
- O áudio procedural existente para os demais efeitos será mantido, alterando-se apenas a sonoridade da *Mine* (FR-009) e removendo efeitos indesejados como o clarão/estouro duplicado no *Multi-Break*.
- A verificação visual final será feita por captura quadro a quadro cobrindo o ciclo completo de cada fogo afetado (incluindo *Mine* com água ligada, *Multi-Break* com paleta fixa, *Saturn* em modo autêntico e rajada de *Kamuro*).
- Não serão adicionadas novas dependências externas de tempo de execução nem assets externos (mantendo o princípio zero-assets do projeto).
