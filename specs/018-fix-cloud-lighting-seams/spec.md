# Feature Specification: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Feature Branch**: `018-fix-cloud-lighting-seams`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "Vamos preparar um fix definitivo para esse problema" (correção definitiva do bug de iluminação no cenário "Praia à Noite" em que faixas, quadrados/blocos recortados e sombras bugadas piscam sobre as nuvens volumétricas quando múltiplos fogos brilham simultaneamente).

## Clarifications

### Session 2026-12-25

- Q: Além de corrigir o corte de faixas, quadrados e sombras nas nuvens volumétricas da **"Praia à Noite"**, esta correção também deve eliminar eventuais piscadas sutis de brilho causadas por fusão/troca abrupta de luzes em finais muito densos (acima de 20 fogos simultâneos)? → A: **Opção B** — Corrigir integralmente a iluminação e o sombreamento das nuvens volumétricas **e** endurecer a estabilidade temporal da consolidação de luzes em finais densos (20+ fogos), evitando qualquer piscada por fusão ou troca abrupta de fontes em toda a cena.
- Q: Quando múltiplos fogos iluminam a mesma região de nuvens vindos de direções diferentes ou opostas, como o relevo e o auto-sombreamento das nuvens devem se comportar? → A: **Opção A** — Suavização física progressiva: manter relevo e auto-sombreamento direcional nítido quando há um foco luminoso predominante e suavizar gradualmente para iluminação difusa envolvente quando fogos opostos iluminam a mesma nuvem com força equivalente (impedindo inversões bruscas de sombra).
- Q: Em finais extremos (20+ fogos simultâneos) rodando em equipamentos mais modestos, qual deve ser a prioridade caso o sistema precise aliviar carga visual para manter a animação fluida? → A: **Opção A** — Iluminação das nuvens sempre íntegra: preservar integralmente todas as fontes consolidadas e a separação espacial de cores nas nuvens sem reduzir luzes sob carga, mantendo apenas o ajuste automático já existente (detalhamento fino das nuvens e nitidez do reflexo na água) para sustentar a fluidez.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Iluminação contínua das nuvens sem faixas, quadrados ou bordas duras (Priority: P1)

Ao assistir, editar ou pausar um show no cenário **"Praia à Noite"** com múltiplos fogos simultâneos no céu — desde combinações comuns de 3 a 5 fogos (especialmente bicolores ou multicoloridos) até grandes finais com mais de 20 fogos —, a iluminação projetada pelos fogos sobre as nuvens volumétricas aparece de forma completamente contínua, orgânica e suave em toda a extensão visível do céu. Nunca surgem faixas diagonais, bordas retas ou curvas com degrau abrupto de brilho, nem blocos/quadrados recortados dividindo áreas claras e escuras sobre as nuvens.

**Why this priority**: É o defeito visual mais gritante relatado pelo usuário e mostrado nas capturas de tela — faixas e recortes geométricos com borda nítida cortando as nuvens destroem imediatamente o realismo do cenário noturno litorâneo mesmo em cenas com poucos fogos.

**Independent Test**: Abrir o cenário "Praia à Noite" e reproduzir (ou pausar no pico) uma sequência com 4 fogos simultâneos multicoloridos/bicolores distribuídos pela tela e, em seguida, um grande final com 15 a 25 fogos simultâneos; inspecionar toda a área de nuvens iluminadas (tanto em movimento quanto congelada) e confirmar ausência total de faixas, bordas duras, arcos com salto brusco de brilho ou regiões recortadas em blocos.

**Acceptance Scenarios**:

1. **Given** o usuário está no cenário **"Praia à Noite"** com 3 a 6 fogos simultâneos (incluindo fogos multicoloridos ou bicolores como **Pistil**, **Saturn**, **Palm** ou **Peony** multicolorido), **When** as explosões e copas de partículas iluminam o teto de nuvens, **Then** a transição de cor e brilho ao longo de toda a superfície das nuvens é perfeitamente suave e contínua, sem qualquer degrau perceptível de luminosidade em linhas ou curvas.
2. **Given** o usuário reproduz um salvo denso ou grande final (*finale*) com 15 a 25 fogos simultâneos espalhados horizontalmente e em profundidades variadas no cenário **"Praia à Noite"**, **When** as múltiplas zonas de luz se sobrepõem nas nuvens, **Then** as contribuições luminosas somam-se de forma homogênea e natural, sem recortar o céu em faixas paralelas ou quadrados com contrastes artificiais.
3. **Given** o usuário pausa a pré-visualização ou posiciona o cursor manualmente sobre o clímax de uma cena densa no **Planejador**, **When** examina o quadro congelado nas nuvens ao redor e entre os fogos, **Then** não existe nenhuma linha de corte separando regiões adjacentes das nuvens, e as aberturas de céu estrelado entre as nuvens mantêm contorno puramente orgânico.

---

### User Story 2 - Estabilidade temporal da iluminação e das sombras nas nuvens sem piscadas (Priority: P1)

Durante a evolução contínua de um show no cenário **"Praia à Noite"** — enquanto novos fogos detonam com clarão breve intenso, clarões anteriores se extinguem e copas de partículas expandem, caem e apagam —, tanto o brilho colorido quanto o relevo sombreado tridimensional das nuvens variam de forma gradual e fisicamente coerente de quadro a quadro. A entrada ou saída de um fogo em uma extremidade do céu nunca provoca piscadas repentinas, quedas bruscas de brilho nem saltos artificiais na direção das sombras de nuvens iluminadas por outros fogos.

**Why this priority**: Além das bordas recortadas estáticas, o usuário relatou faixas e quadrados **piscando na tela** e **sombras bugadas**. Corrigir a continuidade espacial sem garantir estabilidade temporal e direcional ainda deixaria a iluminação e o sombreamento das nuvens pulsando artificialmente em finais densos.

**Independent Test**: Montar uma sequência cadenciada em "Praia à Noite" onde 6 fogos de longa duração (*Kamuro* / *Willow*) já estão acesos iluminando as nuvens enquanto outros 6 fogos detonam em sequência rápida (`0,15 s` entre disparos) em outra região do céu; assistir em tempo real e quadro a quadro confirmando que as nuvens iluminadas pelos fogos iniciais não sofrem piscadas nem deslocamentos bruscos de sombra quando os novos clarões surgem e apagam.

**Acceptance Scenarios**:

1. **Given** vários fogos de longa duração estão iluminando as nuvens em **"Praia à Noite"**, **When** novos fogos detonam ou seus clarões iniciais se apagam em outra parte do céu, **Then** o brilho nas nuvens da região já iluminada permanece estável e contínuo, sem piscadas abruptas nem cortes repentinos.
2. **Given** múltiplas explosões iluminam simultaneamente nuvens volumétricas em **"Praia à Noite"**, **When** uma copa de partículas se expande, cai ou termina sua queima, **Then** a direção das sombras e o relevo iluminado na face inferior das nuvens mudam de forma contínua e orgânica, sem saltos súbitos de direção de sombra ou manchas escuras piscantes.
3. **Given** o usuário dispara rajadas rápidas e contínuas no **Modo Teste** sobre **"Praia à Noite"**, **When** dezenas de explosões se sobrepõem ao longo de vários segundos, **Then** a iluminação das nuvens responde a cada nova detonação sem criar faixas móveis varrendo o céu nem regiões piscando em blocos.

---

### User Story 3 - Preservação do realismo visual, determinismo e fluidez em todos os modos (Priority: P2)

A eliminação definitiva dos artefatos nas nuvens preserva integralmente o visual fotográfico já calibrado do PyroLab — iluminação em duas fases (clarão inicial + brilho sustentado das partículas), fidelidade de cor de cada fogo, contraste entre estrelas brilhantes e nuvens noturnas, relevo tridimensional iluminado por baixo, silêncio luminoso nas nuvens durante subidas de foguetes e efeitos baixos como *Mine* — funcionando com comportamento idêntico e determinístico no **Planejador** (play, pausa, scrubbing), **Modo Teste**, **Play Show** (com ou sem **Loop**) e **Câmera 3D livre** em qualquer ângulo 360°, sem perda perceptível de fluidez.

**Why this priority**: Uma correção definitiva não pode resolver os recortes sacrificando o realismo de iluminação conquistado anteriormente, quebrando o determinismo do editor ou tornando cenas densas lentas.

**Independent Test**: Verificar em "Praia à Noite" que: (1) foguetes subindo, *Mine* e disparos atrás do horizonte curvo continuam sem acender as nuvens; (2) girar a Câmera 3D livre em 360° durante um salvo denso mantém iluminação contínua sem cortes nas bordas da tela; (3) retornar duas vezes ao mesmo segundo via scrubbing manual produz exatamente a mesma iluminação; (4) o cenário "Fundo Preto" permanece visualmente inalterado; e (5) um finale com 20+ fogos mantém reprodução fluida.

**Acceptance Scenarios**:

1. **Given** o usuário gira ou desloca a **Câmera 3D livre** em qualquer direção (360°, vista inclinada para cima ou lateral) durante um show denso em **"Praia à Noite"**, **When** observa as nuvens volumétricas iluminadas pelos fogos, **Then** não aparecem faixas, quadrados nem saltos de iluminação conforme fogos entram ou saem do campo de visão.
2. **Given** um foguete está subindo, um efeito **Mine** dispara na base ou um fogo é disparado abaixo da linha visual do horizonte curvo em **"Praia à Noite"**, **When** o usuário observa as nuvens altas, **Then** esses eventos continuam sem iluminar indevidamente as nuvens volumétricas.
3. **Given** o usuário arrasta o cursor da timeline para frente e para trás sobre um trecho denso no **Planejador**, **When** retorna exatamente ao mesmo instante de tempo, **Then** a iluminação e o sombreamento das nuvens são reproduzidos de forma determinística e consistente.
4. **Given** o usuário alterna para o cenário **"Fundo Preto"** ou executa **Play Show** com **Loop** em **"Praia à Noite"**, **When** o show termina e todos os fogos se apagam, **Then** o **"Fundo Preto"** permanece inalterado e em **"Praia à Noite"** as nuvens retornam ao estado noturno natural permitindo o reinício normal do **Loop**.

---

### Edge Cases

- **Superlotação de luzes aéreas em grandes finais (20–30+ fogos simultâneos)**: Quando o número de fontes luminosas aéreas no céu excede a capacidade simultânea de avaliação direta, a consolidação de fontes excedentes deve preservar energia, posição média e continuidade suave em toda a tela, sem jamais criar fronteiras espaciais onde uma região do céu escolhe um conjunto de luzes diferente da região vizinha.
- **Múltiplos sub-grupos luminosos originados do mesmo fogo**: Fogos bicolores (*Pistil*, *Saturn*, *Palm*) e multicoloridos (*Multicolor*, *Falling Leaves*) cujas partes coloridas se afastam no ar e projetam áreas amplas sobre o teto de nuvens não devem causar disputas abruptas por iluminação nem recortes entre cores vizinhas.
- **Fogos em profundidades extremas (`250 cm` próximo à praia até `100.000 cm` em alto-mar)**: Explosões muito próximas e explosões muito distantes ocorrendo juntas devem se combinar suavemente nas nuvens respeitando a atenuação natural pela distância, sem que uma luz distante de contribuição quase nula interfira na iluminação de uma explosão próxima.
- **Variação rápida de raio e intensidade (clarões de `0,3 s`, *Strobe*, *Crackling*, *Time Rain*, *Multi-Break*)**: Expansões rápidas de copa e pulsos cintilantes não podem provocar saltos geométricos nas bordas de influência de luz nas nuvens nem fazer sombras oscilar de forma descontínua.
- **Fogos posicionados fora ou na borda do enquadramento da câmera**: Um fogo logo fora da margem esquerda/direita/superior da tela ainda ilumina suavemente as nuvens visíveis próximas a essa margem, sem aparecer ou desaparecer em degrau quando a câmera gira levemente.
- **Fogos simultâneos em lados opostos da mesma nuvem**: Quando explosões de intensidade comparável ocorrem em lados opostos de uma mesma massa de nuvens, a direção dominante de luz não pode inverter bruscamente nem gerar sombras tremendo; o sombreamento direcional deve se diluir suavemente em iluminação difusa envolvente conforme a luz chega balanceada de múltiplas direções.
- **Nuvens espessas vs. nuvens finas e aberturas de céu estrelado**: Tanto nas franjas finas das nuvens quanto no interior denso sujeito a auto-sombreamento, a iluminação deve decair suavemente até desaparecer nas aberturas de céu limpo, sem revelar contornos geométricos artificiais.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: No cenário **"Praia à Noite"**, a iluminação projetada pelos fogos sobre as nuvens volumétricas MUST ser espacialmente contínua em todo o hemisfério do céu, eliminando integralmente faixas, blocos/quadrados recortados, arcos com salto brusco de brilho e qualquer descontinuidade visível entre regiões adjacentes das nuvens.
- **FR-002**: A seleção e consolidação das fontes luminosas que iluminam as nuvens volumétricas MUST ser espacialmente uniforme em toda a tela para um dado instante, de modo que nenhuma fonte luminosa distante ou fraca possa expulsar, deslocar ou alterar abruptamente a contribuição de outra fonte luminosa em função da posição observada na tela.
- **FR-003**: Quando a cena contiver mais fontes luminosas aéreas simultâneas do que a capacidade de avaliação individual (incluindo fogos bicolores/multicoloridos e grandes finais com 20+ fogos), o sistema MUST consolidar fontes próximas de forma coerente, determinística e temporalmente suave — tanto nas nuvens volumétricas quanto na consolidação de luzes compartilhada pela cena — preservando equilíbrio de energia sem descartes bruscos, fusões em degrau nem saltos de posição de luz.
- **FR-004**: O cálculo de relevo e auto-sombreamento volumétrico das nuvens iluminadas pelos fogos MUST responder de maneira espacial e temporalmente contínua às variações de brilho, posição e número de fogos ativos: quando houver uma direção luminosa predominante, as nuvens exibem relevo e auto-sombreamento direcional nítido; quando fogos em direções opostas iluminarem a mesma região com força semelhante, o contraste direcional MUST suavizar progressivamente para uma iluminação difusa envolvente, eliminando saltos abruptos de direção de sombra, inversões súbitas ou manchas escuras piscantes.
- **FR-005**: A entrada de novos clarões de detonação, o encerramento de clarões anteriores, a expansão ou extinção gradual de copas de partículas e a fusão/reorganização de luzes em finais densos (20+ fogos) MUST produzir variações suaves de iluminação em toda a cena, sem causar piscadas artificiais em regiões iluminadas por outros fogos ainda ativos.
- **FR-006**: A correção MUST preservar integralmente o equilíbrio luminoso existente nas nuvens de **"Praia à Noite"**: iluminação em duas fases (pico inicial breve na detonação + brilho sustentado suave das partículas vivas), fidelidade de cor química de cada fogo, manutenção das estrelas dos fogos sempre mais brilhantes que as nuvens iluminadas ao fundo e ausência de saturação para branco chapado em finais densos.
- **FR-007**: A correção MUST preservar integralmente as regras de isolamento luminoso existentes: foguetes em subida, clarões de lançamento na superfície, efeitos baixos de solo (**Mine**) e fogos ocultos abaixo da linha visual do horizonte curvo MUST continuar sem iluminar as nuvens altas.
- **FR-008**: A iluminação das nuvens MUST permanecer coerente em qualquer ângulo ou posição da **Câmera 3D livre** (rotação 360°, deslocamento e inclinação), inclusive quando fogos que iluminam nuvens visíveis estiverem parcialmente ou totalmente fora do enquadramento direto.
- **FR-009**: A iluminação das nuvens MUST manter determinismo completo no **Planejador** (reprodução, pausa, scrubbing manual e prévia isolada), garantindo o mesmo resultado visual sempre que o usuário retornar ao mesmo instante de tempo sem alterar o show.
- **FR-010**: A correção MUST operar de forma 100% automática e transparente ao usuário, sem adicionar controles manuais na interface, sem alterar formatos de arquivo salvos (`.fw` / `.fwc`), sem afetar o comportamento visual do cenário **"Fundo Preto"** e sem exigir mudanças no fluxo de integração MCP.
- **FR-011**: Sob carga visual elevada em equipamentos mais modestos, o sistema MUST manter íntegras todas as fontes luminosas consolidadas e a separação de cores nas nuvens volumétricas, delegando o alívio automático de carga exclusivamente aos ajustes já existentes de detalhamento fino das nuvens e nitidez do reflexo na água.

### Key Entities

- **Fonte Luminosa de Nuvem**: Representação consolidada de uma região luminosa aérea projetada sobre a camada de nuvens volumétricas, definida por sua posição efetiva sob a base das nuvens, alcance espacial de difusão, cor e intensidade filtrada (excluindo fontes de superfície, subida e abaixo do horizonte).
- **Campo de Iluminação e Sombreamento Volumétrico das Nuvens**: Distribuição contínua de luz colorida e direção dominante de incidência recebida por cada ponto da camada de nuvens a partir do conjunto uniforme de fontes luminosas de nuvem ativas no instante atual.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em cenários de teste no **"Praia à Noite"** com 4, 10 e 25 fogos simultâneos (incluindo fogos multicoloridos, bicolores e de longa duração), 0% dos quadros analisados apresentam faixas, quadrados recortados ou degraus abruptos de brilho entre regiões adjacentes das nuvens iluminadas.
- **SC-002**: Durante a detonação e o encerramento de novos fogos em salvos densos (15+ fogos simultâneos), a variação de brilho e de sombra em nuvens iluminadas por fogos vizinhos ainda ativos ocorre sem piscadas abruptas ou saltos visíveis de direção de sombra observáveis em reprodução normal ou passo a passo.
- **SC-003**: Em 100% dos testes de rotação 360° da **Câmera 3D livre** durante um salvo denso em **"Praia à Noite"**, a iluminação das nuvens mantém continuidade visual sem surgimento de recortes geométricos ou desaparecimento abrupto de luz nas bordas da tela.
- **SC-004**: Em 100% dos testes de scrubbing repetido no **Planejador** retornando ao mesmo instante de um show denso em **"Praia à Noite"**, o quadro renderizado reproduz iluminação e sombreamento idênticos nas nuvens.
- **SC-005**: Todas as regras de regressão visual existentes permanecem 100% intactas: 0 iluminação indevida nas nuvens durante subidas de foguetes, efeitos **Mine** ou fogos ocultos atrás do horizonte curvo, e nenhuma alteração visual no cenário **"Fundo Preto"**.
- **SC-006**: A reprodução de um grande final com 20+ fogos simultâneos em **"Praia à Noite"** mantém fluidez visual equivalente ou superior à versão anterior, preservando integralmente todas as fontes luminosas consolidadas e a separação de cores nas nuvens mesmo quando o ajuste automático de detalhamento fino das nuvens e nitidez do reflexo na água estiver ativo.

## Assumptions

- O defeito de faixas, quadrados recortados e sombras bugadas manifesta-se na camada de nuvens volumétricas do cenário **"Praia à Noite"**; além de eliminar integralmente esse defeito nas nuvens, a consolidação de fontes luminosas compartilhada em finais densos (20+ fogos) será endurecida para estabilidade temporal em toda a cena, preservando a estética já calibrada de água, espuma, areia, fumaça local e partículas individuais.
- A correção é puramente interna ao comportamento visual do cenário **"Praia à Noite"**, não requerendo novos parâmetros na interface, novas opções de configuração do projeto, migração de arquivos `.fw`/`.fwc` nem novas ferramentas MCP.
- O limite de contraste fotográfico já estabelecido na especificação de iluminação realista (estrelas dos fogos sempre mais brilhantes que nuvens iluminadas, e brilho sustentado proporcional de ~25%–40% em relação ao clarão inicial) continua sendo o padrão visual desejado.
- O funcionamento offline e 100% procedural (zero assets externos) do PyroLab permanece inalterado.
