# Feature Specification: Desempenho e Fluidez da Interface do Planejador

**Feature Branch**: `022-ui-responsiveness-perf`

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "A UI inteira do app está meio travada (10 FPS percebidos, quedas para <0.5 FPS ao clicar em botões), enquanto o show 3D mantém FPS normal. Diagnóstico confirmou: (1) todo clique/mutação de estado dispara rebuild completo e síncrono de toda a interface (timeline, régua, todos os clips, inspetor, abas, overlay de céu, modal de configurações, heatmap e reconstrução do céu na engine), mesmo para mudanças puramente visuais como seleção; (2) gestos contínuos (scrub do playhead, arrasto de blocos, marquee) disparam esse rebuild a cada movimento do ponteiro sem agrupamento por quadro; (3) régua e blocos da timeline recriam todos os elementos mesmo fora da área visível; (4) salvamento automático local roda codificação síncrona no primeiro clique após inatividade (travando com áudios grandes); (5) superfícies translúcidas com desfoque intenso sobre o canvas animado sobrecarregam o compositor em todos os quadros."

## Clarifications

### Session 2026-12-27

- Q: Até que ponto você aceita reduzir o desfoque visual (`blur`) dos painéis translúcidos sobre o canvas 3D para aliviar o custo contínuo de renderização da interface? (FR-009) → A: Separar o canvas 3D dos painéis da UI em áreas independentes de layout (barra superior/timeline e barra lateral permanecem nos mesmos lugares, e o canvas ocupa apenas o espaço restante do palco no modo planejador, em vez de ficar atrás da UI).
- Q: Como você prefere evitar que o salvamento automático trave o primeiro clique após 2 segundos de pausa em shows com áudios grandes? (FR-007) → A: Manter o gatilho imediato após 2 segundos de inatividade, porém executando a codificação e gravação fora da thread principal da interface (em segundo plano), preservando a proteção contra F5 imediato sem congelar o clique.
- Q: Como o palco 3D separado dos painéis deve se comportar quando a área restante da janela não tiver exatamente a proporção 16:9? (FR-009) → A: Preencher todo o espaço restante livre entre os painéis (sem barras pretas fixas), ajustando câmera e marcadores diretamente às dimensões da área do palco.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Cliques e seleções instantâneos sem travamentos (Priority: P1)

Ao clicar em blocos de fogos, selecionar múltiplos elementos, alternar visibilidade, abrir/editar o modal de configurações ou usar botões da interface em shows grandes (com centenas ou milhares de fogos e várias camadas), o usuário vê a resposta visual imediatamente, sem congelamentos perceptíveis e sem reconstruir o céu 3D ou seções inteiras da tela que não mudaram.

**Why this priority**: É a causa direta das quedas abaixo de 0,5 FPS ao clicar em botões e elementos. Resolver isso entrega o maior ganho percebido de responsividade em qualquer projeto grande.

**Independent Test**: Abrir um show com 2.000 fogos distribuídos em múltiplas camadas; clicar para selecionar blocos diferentes, limpar seleção e clicar em controles do modal de configurações; verificar que o estado visual atualiza de forma imediata e que nenhuma alteração puramente visual (seleção, foco, abertura de painel) força reconstrução completa da timeline ou do céu 3D.

**Acceptance Scenarios**:

1. **Given** um show com 2.000 fogos carregado no planejador, **When** o usuário clica em um bloco para selecioná-lo ou troca a seleção para outro bloco, **Then** apenas o destaque de seleção e o inspetor são atualizados, mantendo o restante da timeline e o céu 3D intactos sem congelamento perceptível.
2. **Given** um show com 2.000 fogos e o modal de configurações aberto, **When** o usuário altera a seleção na timeline ou move o cursor de tempo, **Then** o modal de configurações não é reconstruído desnecessariamente e mantém rolagem, foco e fluidez.
3. **Given** uma alteração puramente de visualização (seleção, aba ativa ou posição do cursor de tempo), **When** o usuário interage com a interface, **Then** o estado da cena 3D não é recalculado por completo quando os dados autorais dos fogos não mudaram (exceto quando o próprio cursor de tempo é movido para um novo instante).
4. **Given** um usuário clicando rapidamente em botões ou blocos em sequência, **When** os cliques ocorrem dentro do mesmo intervalo de quadro visual, **Then** a interface responde prontamente sem acumular travamentos em fila.

---

### User Story 2 - Gestos contínuos suaves na timeline (Priority: P2)

Ao arrastar o cursor de tempo (scrub), mover um bloco ou grupo de blocos, ajustar pico/estiramento, arrastar a seleção em caixa (marquee) ou redimensionar a área da timeline em shows longos e cheios, o usuário acompanha o movimento de forma fluida e contínua, alinhada à taxa de atualização da tela, sem sensação de engasgo a ~10 FPS.

**Why this priority**: Elimina o principal sintoma de "10 FPS durante uso ativo", transformando interações de edição contínuas em gestos responsivos em shows de qualquer duração.

**Independent Test**: Em um show de 10 minutos com centenas de fogos e zoom alto, arrastar o cursor de tempo de ponta a ponta e mover um bloco horizontalmente; verificar que o feedback visual acompanha o ponteiro continuamente sem múltiplos reprocessamentos redundantes no mesmo quadro.

**Acceptance Scenarios**:

1. **Given** um show longo (ex.: 700 segundos) com zoom alto, **When** o usuário arrasta o cursor de tempo continuamente pela régua, **Then** o cursor e a prévia respondem no máximo uma vez por quadro visual, sem reconstruir a lista de blocos ou os marcadores da régua durante o arrasto.
2. **Given** um usuário arrastando um bloco ou grupo de blocos na timeline, **When** o ponteiro se move rapidamente, **Then** os deslocamentos visuais são agrupados por quadro e o estado definitivo só é consolidado com registro de desfazer ao finalizar o gesto.
3. **Given** o término de um gesto contínuo (soltar o ponteiro), **When** o arrasto é concluído, **Then** a posição final, os limites de colisão e o céu 3D refletem exatamente o instante ou local onde o usuário soltou o ponteiro.

---

### User Story 3 - Timeline escalável para shows longos e densos (Priority: P3)

Ao trabalhar em shows extensos (vários minutos de duração) ou com muitos fogos concentrados e zoom elevado, a timeline exibe e mantém apenas o que é necessário para a janela visível, garantindo rolagem horizontal/vertical, zoom e cliques leves independentemente do tamanho total do show.

**Why this priority**: Impede que o custo de desenho e atualização da régua e dos blocos cresça linearmente com a duração total e a quantidade total de fogos do show, mantendo o desempenho estável conforme projetos crescem.

**Independent Test**: Carregar um show de 10+ minutos com 2.000 fogos e ajustar o zoom para o máximo; rolar horizontalmente e verificar que a quantidade de marcações da régua e blocos presentes na tela permanece proporcional à largura visível e a interação continua fluida.

**Acceptance Scenarios**:

1. **Given** um show longo com zoom elevado (onde a régua inteira teria mais de 1.000 marcações), **When** o usuário visualiza ou rola a timeline, **Then** apenas as marcações dentro da área visível (com pequena margem para rolagem suave) são mantidas na interface.
2. **Given** uma camada com centenas de blocos distribuídos ao longo do show, **When** o usuário rola horizontalmente ou edita um bloco visível, **Then** blocos distantes fora da janela visível não são recriados desnecessariamente e a rolagem mantém estabilidade visual.
3. **Given** uma mudança de seleção em uma camada com muitos blocos, **When** apenas um ou poucos blocos mudam de estado selecionado/foco, **Then** o destaque é aplicado diretamente nos elementos afetados sem recriar todos os demais blocos da camada.

---

### User Story 4 - Salvamento automático sem travar o clique (Priority: P4)

Ao editar um show — especialmente shows com músicas embutidas grandes (dezenas de megabytes) — após um período de inatividade, o primeiro clique de edição não sofre um congelamento extra causado pelo salvamento automático local em segundo plano. A proteção contra perda de trabalho (como recarregar a página logo após editar) permanece preservada.

**Why this priority**: Remove os engasgos esporádicos e severos que ocorrem justamente no primeiro clique após uma pausa, em especial em projetos com trilhas de áudio embutidas.

**Independent Test**: Carregar um show com áudio embutido grande (10–30 MB), aguardar mais de 2 segundos sem editar e realizar uma edição simples; verificar que a resposta visual ao clique ocorre imediatamente, sem esperar a conclusão da serialização do backup local, e que recarregar a página após a gravação restaura a alteração.

**Acceptance Scenarios**:

1. **Given** um show com áudio embutido grande e mais de 2 segundos sem edições, **When** o usuário realiza uma alteração autoral, **Then** a interface responde imediatamente ao clique sem aguardar o empacotamento completo do backup local.
2. **Given** várias edições rápidas consecutivas, **When** o usuário continua editando, **Then** o salvamento automático agrupa as alterações pendentes e persiste sempre a versão mais recente sem disparar múltiplas gravações simultâneas.
3. **Given** uma alteração autoral recém-feita, **When** o usuário solicita salvamento manual explícito ou fecha/recarrega a aba após o término da gravação pendente, **Then** o arquivo salvo e a restauração de sessão contêm 100% das alterações mais recentes sem perda de dados.

---

### User Story 5 - Palco 3D separado da interface no modo planejador (Priority: P5)

No modo planejador, o palco 3D ocupa exclusivamente a área livre entre os painéis (barra lateral, barra superior e timeline), sem ficar posicionado atrás da interface. Como a barra superior, a biblioteca lateral e a timeline deixam de ficar sobrepostas ao canvas animado em tempo real, o compositor não precisa recalcular efeitos de vidro a cada quadro sobre os painéis, mantendo a aparência escura elegante e a posição atual de todos os elementos.

**Why this priority**: Elimina pela raiz o custo contínuo de composição gráfica sobre o canvas animado que gera a sensação persistente de interface "pesada" (~10 FPS de fundo) e reduz a área de renderização do palco no modo de edição.

**Independent Test**: Abrir o planejador com o palco 3D animando continuamente e redimensionar a timeline ou recolher a sidebar; verificar que o canvas 3D acompanha exatamente o espaço restante sem ficar atrás dos painéis, que no modo apresentação em tela cheia ele volta a ocupar 100% da janela e que a interface mantém fluidez ao interagir com menus, hover e rolagem.

**Acceptance Scenarios**:

1. **Given** o modo planejador aberto com o palco 3D animando continuamente, **When** o usuário navega por menus, passa o ponteiro sobre botões e rola a biblioteca ou timeline, **Then** os painéis não estão sobrepostos ao canvas animado e a interface mantém sensação responsiva e leve.
2. **Given** o usuário redimensionando a altura da timeline ou recolhendo/expandindo a barra lateral, **When** a geometria da área restante muda, **Then** o palco 3D se reajusta corretamente ao espaço livre mantendo proporção, marcadores alinhados e enquadramento íntegro.
3. **Given** o usuário entrando no modo apresentação em tela cheia (`Play Show`) ou saindo dele, **When** a transição ocorre, **Then** o palco 3D ocupa 100% da tela na apresentação e retorna exatamente à área reservada ao voltar ao planejador.

---

### Edge Cases

- O que acontece se o usuário soltar o cursor de tempo exatamente durante uma atualização agrupada pendente? O estado final precisa ser garantido (flush no término do gesto) para que o cursor e a prévia nunca fiquem defasados em relação à posição real do ponteiro.
- O que acontece se o usuário fechar a página ou disparar salvamento manual enquanto o salvamento automático diferido ainda não concluiu? O fluxo de salvamento manual deve aguardar e finalizar o estado mais recente antes de confirmar como salvo, e o fechamento deve tentar concluir a gravação pendente em melhor esforço.
- O que acontece quando o usuário altera a aba ativa ou o zoom durante uma rolagem ou seleção múltipla com blocos pertencentes a outra camada? O aviso de seleção fora da camada visível e a integridade da seleção múltipla devem continuar funcionando normalmente sem erros de referência a elementos ocultos ou reciclados.
- O que acontece ao redimensionar a janela do navegador ou alternar o tamanho da timeline com virtualização ativa na régua e nas faixas? Os elementos visíveis devem ser recalculados imediatamente para nunca deixar áreas vazias ou marcações cortadas.
- O que acontece em projetos pequenos (ex.: 1–30 fogos)? O comportamento funcional e visual deve permanecer idêntico, sem regressões de arrasto, edição, desfazer/refazer, reprodução ou salvamento.
- O que acontece se o ambiente não suportar processamento paralelo para preparação de backup automático? O sistema deve recair de forma transparente para agendamento em período ocioso fora do evento de clique, preservando o salvamento automático.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST distinguir atualizações de estado que alteram dados autorais do show daquelas que alteram apenas o estado de visualização (como seleção, foco, aba ativa, posição do cursor de tempo e estado de interface), atualizando apenas os componentes visuais efetivamente afetados por cada tipo de mudança.
- **FR-002**: O sistema MUST garantir que mudanças puras de seleção de blocos ou foco nunca reconstruam a estrutura inteira da timeline, nunca reconstruam a lista completa de faixas/blocos e nunca forcem recálculo completo da simulação do céu 3D.
- **FR-003**: O sistema MUST garantir que o modal de configurações só seja atualizado quando os dados que ele exibe realmente mudarem e enquanto ele estiver aberto, preservando rolagem e foco sem reconstruções desnecessárias durante seleções ou movimentação do cursor de tempo.
- **FR-004**: O sistema MUST agrupar eventos contínuos de interação (scrub do cursor de tempo, arrasto de bloco, arrasto em grupo, ajuste de pico, estiramento, aparo de áudio, seleção em caixa e redimensionamento da dock) em no máximo uma atualização visual por quadro de tela, garantindo a aplicação exata do valor final ao encerrar o gesto.
- **FR-005**: O sistema MUST garantir que a renderização da régua temporal crie e mantenha elementos apenas para a faixa de tempo visível na janela da timeline (mais uma margem pequena para rolagem suave), recalculando ao rolar, dar zoom, alterar duração ou redimensionar a janela.
- **FR-006**: O sistema MUST evitar recriação desnecessária de blocos de fogos/áudio que estejam fora da área visível da timeline durante renderizações e garantir que mudanças de seleção/foco atualizem os elementos existentes diretamente.
- **FR-007**: O sistema MUST manter o gatilho imediato de salvamento automático local após 2 segundos de inatividade (preservando a proteção contra recarregamento imediato), porém MUST executar a codificação e gravação fora da thread principal da interface em segundo plano para nunca bloquear de forma síncrona o clique ou edição do usuário, mantendo agrupamento de edições contínuas e consistência total com o salvamento manual explícito.
- **FR-008**: O sistema MUST garantir que nenhuma atualização do loop de reprodução ou do mapa de calor cause reconstruções supérfluas quando o estado relevante não tiver sido alterado.
- **FR-009**: O sistema MUST posicionar o palco 3D em uma região dedicada e separada dos painéis da interface no modo planejador (barra lateral, barra superior e timeline permanecem nas posições atuais; o palco ocupa todo o espaço restante livre entre os painéis, sem barras pretas fixas, ajustando câmera e marcadores diretamente às dimensões dessa área), eliminando a sobreposição contínua dos painéis sobre o canvas animado sem introduzir novos controles ou modos visíveis. No modo apresentação (`Play Show`), o palco MUST continuar ocupando 100% da janela.
- **FR-010**: O sistema MUST preservar integralmente todos os fluxos existentes do planejador, incluindo desfazer/refazer, seleção múltipla entre abas, arrastar do céu/biblioteca, menu contextual, camadas de áudio, mapa de calor, reprodução com áudio sincronizado, salvamento `.fw`/`.fwc`, restauração de sessão e sincronização com ponte MCP local.
- **FR-011**: O sistema MUST manter paridade funcional e de experiência de uso — além da separação interna da região do palco 3D prevista em FR-009 (mantendo todos os painéis nas mesmas posições), nenhuma alteração desta especificação pode modificar o funcionamento prático, os fluxos de interação, atalhos, controles disponíveis ou comportamentos visíveis ao usuário.

### Key Entities *(include if feature involves data)*

- **Mudança de Estado Segmentada**: Representa a natureza de uma atualização disparada na sessão (autoral de fogos/camadas, configurações do projeto, áudio, mapa de calor, visualização/seleção ou posição do cursor de tempo), permitindo que cada painel reaja somente ao que lhe diz respeito.
- **Janela Visível da Timeline**: Intervalo temporal e vertical atualmente visível no container rolável da timeline (com margem de pré-renderização), usado para limitar marcações da régua e elementos de blocos renderizados.
- **Fila de Salvamento Automático Não Bloqueante**: Estado do backup local pendente associado à revisão autoral mais recente, agendado fora do caminho crítico de resposta ao clique.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em um show de referência com 2.000 fogos (e centenas de blocos na camada ativa), clicar para selecionar ou trocar a seleção de um bloco completa sua atualização visual em menos de 16 ms (equivalente a manter ≥ 60 FPS percebidos na interação), em contraste com os 112–138 ms medidos anteriormente.
- **SC-002**: No mesmo show de referência com duração ≥ 700 segundos, arrastar o cursor de tempo (scrub) ou mover blocos gera no máximo 1 atualização visual por quadro de tela e mantém fluidez percebida ≥ 30 FPS durante gestos contínuos (em contraste com ~10 FPS medidos anteriormente).
- **SC-003**: Em um show de 700+ segundos com zoom elevado, o número de marcações da régua presentes simultaneamente na tela permanece proporcional à largura visível (redução mínima de 75% em relação às 1.411 marcações criadas anteriormente).
- **SC-004**: Em um show com áudio embutido de 10–30 MB após mais de 2 segundos de inatividade, o primeiro clique de edição responde visualmente em menos de 20 ms sem travar aguardando o empacotamento do salvamento automático.
- **SC-005**: No modo planejador, o palco 3D e os painéis principais (barra superior, sidebar e timeline) ocupam regiões independentes sem sobreposição contínua do canvas animado atrás dos painéis; a interface mantém fluidez ao interagir com menus, hover, digitação e rolagem, e o palco se ajusta corretamente ao redimensionar a timeline, recolher a sidebar ou entrar/sair do modo apresentação em tela cheia.
- **SC-006**: 100% da suíte automatizada de testes existente continua passando sem regressões e todas as funcionalidades verificadas (edição, desfazer/refazer, reprodução, salvamento manual, restauração de sessão e seleção entre camadas) mantêm comportamento correto.
- **SC-007**: Nenhuma diferença de funcionamento prático, layout, controles ou fluxo de uso é introduzida na interface (0 novos botões/modos visíveis e paridade completa de atalhos, interações e resultados visuais em relação à versão atual).

## Assumptions

- O diagnóstico fornecido foi validado diretamente no código-fonte atual:
  - O assinante central do estado aciona atualização síncrona completa de múltiplos painéis e reconstrução do céu 3D a cada emissão.
  - O manipulador de movimento do ponteiro na timeline dispara callbacks diretamente sem agrupamento por quadro.
  - A régua e as faixas recriam todos os elementos da camada ativa independentemente da janela visível.
  - O salvamento automático usa gatilho imediato após 2 segundos de inatividade com codificação síncrona (incluindo verificação de integridade sobre blobs de áudio).
  - O arquivo de estilos possui dezenas de declarações de desfoque de fundo sobre o canvas 3D continuamente animado.
- A estética escura do projeto é preservada; ao separar o palco 3D dos painéis no modo planejador (arquitetura de 3 regiões independentes), os painéis deixam de ser compostos sobre o canvas animado em tempo real, removendo a necessidade de desfoque pesado contínuo sobre o palco.
- Por requisito explícito, todas as melhorias desta especificação preservam o funcionamento prático: não adicionam botões, opções, toggles ou novos comportamentos visíveis ao usuário.
- Os itens previamente descartados na investigação (cópia de estado para desfazer com ~4 ms e cálculo do mapa de calor com ~2–4 ms) estão fora do escopo prioritário desta especificação.
- O ambiente alvo inclui navegadores modernos em Linux, Windows e macOS, incluindo máquinas com GPU integrada ou drivers gráficos modestos.
