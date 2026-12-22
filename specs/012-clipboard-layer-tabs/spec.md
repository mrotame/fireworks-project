# Feature Specification: Cópia e Cola Múltiplos na Timeline, Desfazer Global e Camadas em Abas

**Feature Branch**: `012-clipboard-layer-tabs` (criada a partir de `main` em 2026-12-22)

**Instrução de Branch**: TODO o desenvolvimento desta feature DEVE acontecer na branch `012-clipboard-layer-tabs`. Não implementar nem commitar código da feature diretamente na `main`; esta spec e seus artefatos derivados (plano, tarefas, checklists, contratos) pertencem a essa branch.

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "Não conseguimos copiar um ou mais elementos da timeline usando CTRL+C/CTRL+V — precisamos ser capazes de copiar elementos e colá-los na tela, inclusive entre janelas, usando um formato comum (JSON). O sistema de camadas está bagunçado: com dezenas de camadas e dezenas de faixas fica impossível navegar; cada camada deve virar uma aba (como Photoshot/Illustrator e terminais do VS Code), em uma barra separada no canto inferior direito, exibindo somente 1 camada na timeline por vez. Além disso: multi-seleção com shift-click e arrasto do mouse; desfazer global com Ctrl+Z; copiar a camada inteira (configurações + faixas + elementos) com Ctrl+C direto; cola/drop usa a primeira faixa livre da camada ativa, cria faixa se necessário e nunca pula entre camadas; atalhos Alt+1..9 e Ctrl+PageUp/PageDown; camada ativa persistida (activeLayerId). Checagem de quais dessas features são importantes para o MCP."

## Clarifications

### Session 2026-12-22

- Q1 (`FR-017`): Ao trocar de aba de camada, o que acontece com a seleção de elementos ativa na camada anterior? → A: **Manter a seleção** — o inspetor passa a indicar a que camada o elemento selecionado pertence; a troca de aba nunca limpa a seleção.
- Q2 (`FR-019`/US5): Ao colar uma cópia de camada inteira, os tempos dos elementos devem ser...? → A: **Clone fiel** — preserva os tempos absolutos originais da composição; a reancoragem relativa ao cursor de tempo vale apenas para a cópia de seleção de elementos.
- Q3 (`FR-022`): Paridade MCP — incluir capacidade programática de duplicar camada inteira nesta feature? → A: **Sim** — ferramenta MCP dedicada que reaproveita a mesma operação de domínio da UI (1 chamada atômica). Demais decisões de paridade permanecem: encaixe headless na primeira camada visível (FR-020) e mecanismo de undo do bridge inalterado (FR-021).
- Q4 (`FR-023`): Com a multi-seleção ativa, o que acontece com as operações já existentes — excluir (`Delete`/`Backspace`), duplicar (`Ctrl+D`) e arrastar para mover? → A: **Todas as operações agem sobre a seleção inteira**, inclusive arrastar/mover vários blocos de uma só vez (movimento rígido que preserva os espaçamentos relativos, respeitando a ocupação exclusiva de faixas na camada ativa).
- Q5 (`FR-024`): Com mais camadas do que cabem na largura, como a barra de abas deve se comportar? → A: **Scroll horizontal** mantendo rótulos completos (roda do mouse/arraste), com auto-scroll até deixar a aba ativa visível ao trocar de camada por qualquer meio.
- Q6 (`FR-006`/`FR-025`): O que fazer sobre o teto `MAX_CUES=2000` ao colar/duplicar em lote? → A: **Remover o limite completamente** (contrato "sem teto"): era guard arbitrário do MVP sem justificativa técnica — o `.fw` já grava a contagem de cues em `uint32` e os pools da engine limitam faíscas simultâneas, não cues totais. Colar, duplicar camada e coreografias ficam sem teto de contagem; guards explícitos alternativos desta feature: undo com orçamento de memória (FR-008) e o limite de corpo de 2 MB da ponte local permanece.
- Q7 (US4/`FR-013`/`FR-026`): A spec cita "reordenar" entre os controles atuais de camada, mas reordenação não existe no código. Remover a menção ou tornar requisito novo? → A: **Tornar requisito novo da 012** — arrastar abas para reordenar camadas: a ordem visual passa a ser a ordem canônica do show, persistida no `.fw` (array de camadas existente), com undo e atalhos integrados.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Seleção múltipla e cópia/cola de elementos na timeline (Priority: P1)

No Planejador, o usuário seleciona um ou mais blocos da timeline e os copia com `Ctrl+C`, move o cursor de tempo e cola com `Ctrl+V`. A seleção múltipla funciona de duas formas: `shift` + clique adiciona/remove blocos individualmente, e arrastar o mouse sobre uma área vazia da timeline desenha um retângulo de seleção (marquee) que seleciona todos os blocos tocados. Todos os blocos selecionados ficam visualmente destacados. Ao colar, os elementos mantêm o espaçamento temporal relativo entre si, ancorados no instante do cursor, e são acomodados respeitando a ocupação exclusiva das faixas: blocos que se sobrepõem no tempo nunca dividem a mesma faixa; quando não há faixa livre suficiente, faixas novas são criadas dentro da camada ativa, sem jamais pular para outra camada. O usuário recebe um retorno discreto do resultado (ex.: "12 elementos colados em 3 faixas"). As operações de edição já existentes passam a valer para todos os elementos selecionados: excluir (`Delete`/`Backspace`) e duplicar (`Ctrl+D`) atuam sobre o lote inteiro de uma só vez, e arrastar qualquer bloco da seleção move todos os demais rigidamente, preservando o espaçamento temporal relativo entre eles e respeitando a ocupação exclusiva de faixas dentro da mesma camada (Clarifications Q4). `Esc` ou clique em área vazia limpa a seleção.

**Why this priority**: É o prerequisito de todo o resto (nada se copia sem seleção) e ataca diretamente a dor declarada: hoje não é possível copiar um ou mais elementos da timeline.

**Independent Test**: Montar um show com pelo menos 5 blocos em faixas diferentes; selecionar vários via shift-clique e via marquee; `Ctrl+C`; mover o cursor para outro instante; `Ctrl+V`; confirmar que os blocos colados reproduzem os originais (tipo, cor, seed, durações, trajetória), mantêm o espaçamento relativo entre si, respeitam ocupação exclusiva (criando faixas novas se necessário) e não atravessam camadas.

**Acceptance Scenarios**:

1. **Given** o usuário tem 6 blocos distribuídos em faixas diferentes, **When** segura `Shift` e clica em 3 deles (e remove 1 com novo shift-clique), **Then** exatamente os 3 blocos restantes ficam destacados como selecionados.
2. **Given** a timeline exibe uma camada com blocos espalhados, **When** o usuário arrasta o mouse sobre uma área vazia cruzando vários blocos, **Then** todos os blocos tocados pelo retângulo ficam selecionados ao soltar o botão.
3. **Given** há 4 blocos selecionados com espaçamentos temporais distintos entre si, **When** o usuário move o cursor de tempo para outro instante e pressiona `Ctrl+V`, **Then** os 4 blocos são colados preservando exatamente os espaçamentos relativos entre eles, ancorados no novo instante do cursor.
4. **Given** os blocos colados se sobrepõem no tempo entre si, **When** o paste é executado, **Then** cada bloco sobreposto ocupa uma faixa própria dentro da mesma camada (criando faixas novas se necessário), sem sobreposição e sem migrar para outra camada.
5. **Given** há uma seleção ativa, **When** o usuário pressiona `Esc` ou clica em área vazia da timeline, **Then** a seleção é limpa e o destaque visual desaparece.
6. **Given** há 5 blocos selecionados, **When** o usuário pressiona `Delete`, **Then** os 5 blocos são excluídos de uma só vez e um único `Ctrl+Z` restaura todos (Clarifications Q4).
7. **Given** há 3 blocos com espaçamentos temporais distintos selecionados, **When** o usuário arrasta um deles para outro instante e solta o botão, **Then** os 3 se movem juntos preservando os espaçamentos relativos; conflitos no destino são acomodados em faixas distintas da mesma camada (ocupação exclusiva), sem migrar para outra camada.
8. **Given** o projeto já contém mais de 2000 elementos e o usuário cola um lote de 50, **When** o paste é executado, **Then** os 50 elementos são colados integralmente — sem qualquer rejeição por contagem (FR-025) — e um único `Ctrl+Z` reverte o lote.

---

### User Story 2 - Desfazer global com Ctrl+Z (Priority: P1)

Após qualquer ação de edição no Planejador — criar, excluir, duplicar (`Ctrl+D`), mover, redimensionar (alças de pico/estiramento), editar propriedades (tipo, cor, seed, trajetória), colar em lote, ou operações de camada/faixa — o usuário pressiona `Ctrl+Z` e obtém de volta exatamente o estado anterior à ação. Arrastos contínuos (mover bloco, esticar borda) contam como uma única ação recuperável ao soltar o botão, não uma por quadro. O histórico cobre um número generoso de ações (ao menos 50), é reiniciado ao criar (`Novo`) ou abrir (`Abrir existente…`, incluindo drag-and-drop de `.fw`) outro show, e não inclui estado puramente visual (scroll, zoom, aba ativa, posição do cursor). Quando não há o que desfazer, nada acontece sem erro; edições irreversíveis de visão não são oferecidas como "desfazer".

**Why this priority**: O usuário pediu explicitamente ("precisaremos do ctrl+z para desfazer a última ação... aproveitar para criar um desfazer global"). Protege todas as operações destrutivas, sobretudo colagens em lote, e beneficia imediatamente ações já existentes (`Ctrl+D`, exclusão).

**Independent Test**: Executar 10 ações de edição variadas (incluindo uma colagem em lote e um arrasto contínuo de bloco); desfazer com `Ctrl+Z` uma a uma, confirmando que cada passo restaura o estado exato anterior e que o arrasto conta como um único passo; abrir outro show e confirmar que o histórico começa vazio.

**Acceptance Scenarios**:

1. **Given** o usuário acabou de colar 15 blocos na timeline, **When** pressiona `Ctrl+Z`, **Then** os 15 blocos somem e faixas criadas exclusivamente por aquele paste são removidas, voltando ao estado exato anterior ao paste.
2. **Given** o usuário arrastou um bloco por vários quadros até nova posição, **When** solta o botão e pressiona `Ctrl+Z` uma vez, **Then** o bloco retorna à posição original (o arrasto inteiro foi uma única ação).
3. **Given** o usuário criou um show novo ou abriu um arquivo `.fw` diferente, **When** pressiona `Ctrl+Z`, **Then** nada é desfeito (histórico reiniciado na troca de show).
4. **Given** o histórico está vazio, **When** o usuário pressiona `Ctrl+Z`, **Then** o estado não muda e nenhum erro/queue é exibido (feedback no máximo discreto).

---

### User Story 3 - Cópia e cola entre janelas e aplicativos via formato JSON interoperável (Priority: P2)

O `Ctrl+C` grava na área de transferência do sistema operacional um texto JSON com um envelope versionado que identifica a origem (PyroLab), a versão do formato e o tipo de conteúdo (seleção de elementos ou camada inteira). O `Ctrl+V` lê esse texto e o aplica, permitindo copiar de uma janela do PyroLab e colar em outra janela do PyroLab — mesmo depois de o texto passar por um aplicativo intermediário (editor de texto, chat), pois é texto comum no clipboard do sistema. Conteúdo que não seja PyroLab (qualquer texto alheio) é ignorado com feedback discreto; dados PyroLab inválidos ou fora dos limites do projeto são rejeitados (ou corrigidos dentro dos limites) sem corromper o show em destino.

**Why this priority**: É a extensão explícita desejada pelo usuário ("copiar entre janelas... usar um formato comum, como JSON"). Entrega valor incremental sobre a US1 (o mesmo envelope interno já cobre a cópia na própria janela), por isso P2 e não P1.

**Independent Test**: Copiar uma seleção em uma janela do PyroLab; colar em outra janela do PyroLab com outro show aberto; copiar, passar o texto por um editor de texto (colar e voltar a copiar) e colar no PyroLab; tentar colar texto comum não-PyroLab e confirmar rejeição graciosa.

**Acceptance Scenarios**:

1. **Given** duas janelas do PyroLab com shows diferentes abertos, **When** o usuário copia uma seleção na janela A e cola na janela B, **Then** a seleção aparece no show B respeitando as regras da US1 (camada ativa, faixas livres, cursor de tempo).
2. **Given** o usuário copiou um payload PyroLab e o colou em um editor de texto sem alterá-lo, **When** volta ao PyroLab e pressiona `Ctrl+V`, **Then** o conteúdo é reconhecido e colado normalmente.
3. **Given** o clipboard contém texto comum (não PyroLab), **When** o usuário pressiona `Ctrl+V` no Planejador, **Then** nada é colado, o show permanece inalterado e um aviso discreto informa que o conteúdo não é do PyroLab.
4. **Given** o payload cola traz valores fora dos limites válidos do projeto (ex.: seed ou durações absurdas), **When** o paste é processado, **Then** os valores são corrigidos para os limites ou o payload inválido é rejeitado com mensagem — nunca gerando um show corrompido.

---

### User Story 4 - Camadas em abas: uma camada por vez na timeline (Priority: P1)

A timeline do Planejador passa a exibir somente uma camada por vez. Uma barra de abas de camadas — posicionada conforme descrito pelo usuário como barra separada no canto inferior direito — lista todas as camadas do show; clicar em uma aba troca a timeline inteira para os blocos/faixas daquela camada. Quando há mais camadas do que cabem na largura, a barra mantém rótulos completos e rola horizontalmente (roda do mouse/arraste), com auto-scroll até deixar a aba ativa visível ao trocar de camada por qualquer meio (Clarifications Q5). A barra permite criar camadas novas e dá acesso, adaptado ao novo modelo, aos controles que hoje vivem no cabeçalho de cada camada: visibilidade (olhinho), renomear, profundidade de disparo por camada e excluir. Além disso — como requisito NOVO desta feature, já que reordenação não existe no código atual — as abas podem ser arrastadas para reordenar camadas: a ordem visual passa a ser a ordem canônica do show, com undo e atalhos integrados (Clarifications Q7, FR-026). Camadas ocultas continuam aparecendo como abas esmaecidas com indicação de invisibilidade — nenhuma camada fica inacessível. Atalhos de teclado trocam de aba: `Alt+1`..`Alt+9` global para as nove primeiras camadas; `PageUp`/`PageDown` com foco na barra de abas/timeline e botões `‹ ›` para anterior/próxima (com listener oportunista para `Ctrl+PageUp`/`Ctrl+PageDown`); os atalhos não atuam quando o foco está em campos de texto (título, seed). A camada ativa faz parte do estado de visão do show e é salva no arquivo `.fw` (nova versão do formato, com compatibilidade total com v1–v6: arquivos antigos abrem normalmente e assumem a primeira camada). Scroll, zoom, cursor de tempo e reprodução permanecem globais: trocar de aba nunca afeta Play Preview, Play Show, Marcadores no céu, Modo Teste ou a apresentação — muda apenas a superfície de edição da timeline.

**Why this priority**: É a segunda melhoria central pedida pelo usuário. Com dezenas de camadas, um scroll por camada é muito mais administrável que uma pilha única gigante (ex.: 10 camadas × 40 faixas = 400 linhas hoje vs. no máximo 40 por vez), e a renderização da timeline passa a ficar limitada a uma camada, eliminando pressão de desempenho sem trabalho extra.

**Independent Test**: Criar um show com 10+ camadas e várias faixas/blocos em cada uma; navegar clicando nas abas e pelos atalhos `Alt+1..9`, `PageUp`/`PageDown` focado e botões `‹ ›`; confirmar que a timeline exibe sempre somente a camada ativa, que os controles de camada seguem acessíveis e adaptados, que salvar/reabrir restaura a aba ativa, e que marcadores no céu, reprodução e Play Show não mudam de comportamento.

**Acceptance Scenarios**:

1. **Given** um show com 5 camadas povoadas, **When** o usuário clica na aba da camada 3, **Then** a timeline exibe apenas as faixas e blocos da camada 3, com cursor, zoom e scroll mantidos.
2. **Given** o show tem 12 camadas, **When** o usuário pressiona `Alt+4` e depois `PageDown` com foco na barra de abas/timeline (ou clica em `›`), **Then** a timeline alterna para a camada 4 e em seguida para a 5; pressionando os atalhos com foco em um campo de texto (ex.: edição de título), nada muda.
3. **Given** uma camada está com o olho desligado (oculta), **When** o usuário olha a barra de abas, **Then** a camada aparece como aba esmaecida com indicação de oculta, clicável para editá-la e reativá-la pelos controles adaptados.
4. **Given** o usuário está na aba da camada 2 com Play Preview em reprodução, **When** troca para a aba da camada 4, **Then** a reprodução continua normalmente (todas as camadas visíveis seguem tocando) e apenas a timeline editável muda de camada.
5. **Given** o usuário ativa a camada 3, salva o `.fw` e reabre o arquivo, **When** o show é restaurado, **Then** a aba ativa é a camada 3; ao abrir um `.fw` de versão anterior (sem informação de aba), a primeira camada é assumida sem erro.
6. **Given** o usuário cria uma nova camada pela barra de abas, **When** a criação é concluída, **Then** a nova camada vira a aba ativa e aparece na timeline pronta para receber edição, colagens e drops.
7. **Given** o show tem mais camadas do que cabem na largura da barra, **When** o usuário rola a barra com a roda do mouse ou troca para uma aba fora da visão por atalho (ex.: `Alt+5`), **Then** os rótulos permanecem completos e a barra rola automaticamente até deixar a aba ativa visível (Clarifications Q5).
8. **Given** o show tem várias camadas, **When** o usuário arrasta uma aba da barra para outra posição e solta, **Then** a ordem das camadas muda na barra e passa a ser a ordem canônica do show; um único `Ctrl+Z` reverte a reordenação e a nova ordem persiste após salvar → reabrir (Clarifications Q7).

---

### User Story 5 - Copiar e colar a camada inteira (configurações + faixas + elementos) (Priority: P2)

Com nenhum elemento selecionado, o usuário "clica na camada" (ativa sua aba) e pressiona `Ctrl+C` direto: a camada inteira é copiada — nome, visibilidade, profundidade de disparo própria, todas as faixas e todos os elementos, preservando a estrutura interna (qual elemento está em qual faixa). Colando com `Ctrl+V`, o resultado é uma NOVA camada independente (criada após a camada atual na barra de abas), nunca uma mesclagem na camada existente, com identificadores internos regenerados para não colidir. Isso permite clonar rapidamente um conjunto autoral (ex.: duplicar um salvo e ajustar profundidade/cor da cópia) dentro do mesmo show ou em outro show/janela via US3. O paste preserva os tempos absolutos originais dos elementos — clone fiel da composição; a reancoragem relativa ao cursor de tempo vale apenas para a cópia de seleção de elementos (Clarifications Q2).

**Why this priority**: Extensão natural e de alto valor criativo (clonagem de camadas com configurações), porém depende de US3 (formato interoperável) e US4 (noção de "clicar na camada" via aba), portanto P2.

**Independent Test**: Com uma camada chamada "Final" contendo 3 faixas, 20 elementos e profundidade própria de `1200 cm`, ativá-la sem seleção, `Ctrl+C`; `Ctrl+V` em seguida; confirmar que surge nova camada com 3 faixas, 20 elementos, visibilidade e profundidade copiadas, e que a camada original permanece intacta; salvar/reabrir e conferir persistência; repetir entre duas janelas.

**Acceptance Scenarios**:

1. **Given** a camada ativa "Final" possui 3 faixas e 20 elementos e nenhuma seleção de blocos, **When** o usuário pressiona `Ctrl+C` e depois `Ctrl+V`, **Then** uma nova camada é criada (após a atual) contendo todas as faixas, os 20 elementos com propriedades idênticas e as configurações da origem (nome, visibilidade, profundidade).
2. **Given** uma camada foi copiada, **When** o usuário edita qualquer elemento da camada colada, **Then** a camada original não é alterada (independência total).
3. **Given** a cópia de camada inteira foi feita em uma janela, **When** colada em outra janela/show via clipboard, **Then** o comportamento é o mesmo da US5 no show de destino.
4. **Given** a camada ativa está oculta (olhinho desligado), **When** copiada e colada, **Then** a nova camada herda a visibilidade oculta e pode ser reativada pelos controles adaptados da aba.
5. **Given** a camada de origem possui elementos nos instantes 3,0 s, 6,5 s e 9,0 s, **When** a cópia é colada, **Then** os elementos da nova camada permanecem exatamente nesses mesmos instantes (clone fiel dos tempos absolutos — Clarifications Q2).

---

### Edge Cases

- **Blocos colados que se sobrepõem no tempo**: paste de seleção com elementos sobrepostos deve acomodá-los em faixas distintas (ocupação exclusiva), criando faixas novas dentro da mesma camada — nunca sobrepondo nem pulando de camada.
- **Arraste múltiplo com colisão no destino**: mover vários blocos selecionados para uma região já ocupada MUST redistribuir os conflitantes em faixas distintas da mesma camada (ocupação exclusiva), preservando o espaçamento relativo entre eles; nunca migra para outra camada e conta como uma única ação de desfazer.
- **Clipboard com conteúdo não-PyroLab ou JSON corrompido/incompleto**: `Ctrl+V` não altera o show, informa discretamente e mantém a seleção anterior intacta.
- **Valores válidos em formato porém fora dos limites do projeto** (seed, durações, coordenadas): corrigidos para os limites vigentes ou payload rejeitado com mensagem; nenhum estado inválido entra no show.
- **Lote gigante sem teto de contagem**: colar/duplicar milhares de elementos não é rejeitado por contagem (FR-025) — o paste conclui respeitando ocupação exclusiva e os limites restantes (durações/seed/coordenadas), e o histórico aplica orçamento de memória (FR-008) em vez de crescer sem limite; a ponte local mantém o corpo máximo de 2 MB.
- **`Ctrl+Z` com histórico vazio**: nada acontece, sem erro; não há "desfazer" de mudança de aba/scroll/zoom.
- **Troca de show (Novo/Abrir/drag-and-drop de `.fw`)**: histórico de desfazer reinicia; seleções e estado de paste anterior são descartados.
- **Camada ativa salva que deixou de existir** (arquivo editado externamente): fallback para a primeira camada, sem erro.
- **Arraste de aba sem reordenação efetiva** (soltar na mesma posição ou fora da barra): a operação é cancelada sem nenhum efeito no histórico; quando a ordem muda, conta como uma única ação de desfazer.
- **Cópia de camada vazia** (0 elementos): permitida — copia configurações e faixas; o paste cria a nova camada vazia.
- **Seleção nunca atravessa camadas**: como a timeline exibe uma camada por vez, shift-clique e marquee selecionam apenas blocos da camada exibida; ao trocar de aba, a seleção é mantida e o inspetor indica a que camada o elemento selecionado pertence (Clarifications Q1).
- **Conflito de atalhos com o navegador**: `Ctrl+PageUp`/`Ctrl+PageDown` são reservados por Chrome/Firefox para alternar abas da janela e não são entregues de forma confiável à página. Alternativa adotada (ver `research.md` R10 e `contracts/keyboard-shortcuts.md`): `Alt+1`..`Alt+9` global + `PageUp`/`PageDown` com escopo de foco + botões `‹ ›` + scroll horizontal, mantendo listener oportunista para `Ctrl+PageUp`/`Ctrl+PageDown`.
- **Paste/drop em camada oculta**: permitido (a camada foi explicitamente escolhida na aba); marcadores no céu mantêm a indicação "Camada oculta" já existente.
- **Undo vs. alterações vindas da ponte MCP local**: o mecanismo de desfazer próprio da ponte/bridge permanece inalterado por esta feature; o histórico global do editor cobre edições da interface do Planejador (detalhe nas Assunções e na paridade MCP).

## Requirements *(mandatory)*

### Functional Requirements

**Seleção múltipla e cópia/cola (US1)**

- **FR-001**: O sistema MUST permitir seleção múltipla de blocos da timeline via `Shift` + clique (adicionar/remover individualmente) e via arraste do mouse em área vazia (retângulo de seleção tocando blocos), restrita à camada exibida na timeline.
- **FR-002**: O sistema MUST destacar visualmente todos os elementos selecionados (diferenciando a **seleção primária** — último bloco clicado — com borda/anel reforçado) e permitir limpar a seleção com `Esc` ou clique em área vazia. Com `N > 1` elementos selecionados, o inspetor MUST exibir resumo `"N elementos selecionados"`, botão `"Limpar seleção"` e sinalizar que as edições de campo se aplicam ao foco primário (ou, se a seleção pertencer a outra camada, mostrar banner + botão `"Ir para camada"`).
- **FR-003**: Com uma ou mais seleções ativas, `Ctrl+C` MUST copiar os elementos selecionados para a área de transferência do sistema; sem seleção ativa, `Ctrl+C` MUST copiar a camada ativa inteira (ver FR-018). Em ambos os casos, o sistema MUST exibir toast explícito identificando **o que** foi copiado e a camada de origem (ex.: `"3 elementos da camada 'Final' copiados"` vs `"Camada 'Final' copiada"`), evitando cópia silenciosa equivocada.
- **FR-004**: `Ctrl+V` MUST colar os elementos copiados ancorados no instante atual do cursor de tempo, preservando o espaçamento temporal relativo entre os elementos copiados.
- **FR-005**: O paste MUST usar a primeira faixa livre da camada ativa (camada ativa na barra de abas), criando faixas novas quando necessário e NUNCA distribuindo elementos entre camadas diferentes; elementos colados que se sobrepõem no tempo MUST ocupar faixas distintas (ocupação exclusiva).
- **FR-006**: O paste MUST respeitar todos os limites vigentes do projeto (durações, seed, coordenadas) e produzir feedback discreto diferenciando o tipo de colagem (ex.: `"4 elementos colados em 2 faixas"` vs `"Camada 'Final cópia' criada"`); não existe teto de contagem de elementos para colar/duplicar (ver FR-025). A operação em lote conta como uma única ação de desfazer.
- **FR-023**: Com uma ou mais seleções ativas, as operações de edição MUST agir sobre TODOS os elementos selecionados: excluir (`Delete`/`Backspace`), duplicar (`Ctrl+D`) e arrastar/mover. O movimento múltiplo MUST ser rígido (preservar o espaçamento temporal relativo entre os blocos) e MUST respeitar a ocupação exclusiva de faixas na camada ativa — elementos que ficarem sobrepostos no destino MUST ocupar faixas distintas, criadas quando necessário, sem migrar para outra camada. Cada operação em lote conta como uma única ação no histórico de desfazer (Clarifications Q4). Quando `Delete`/`Backspace` ou `Ctrl+D` atuar sobre seleção fora da aba ativa, o toast MUST informar a camada afetada e a contagem, oferecendo ação rápida `"Desfazer"`.

**Desfazer global (US2)**

- **FR-007**: O sistema MUST oferecer desfazer global via `Ctrl+Z` cobrindo todas as ações de edição do Planejador (criar/excluir/duplicar/mover/redimensionar/editar propriedades de elementos, colagens em lote, criação/edição/exclusão de camadas e faixas e reordenação de camadas por arraste de abas), restaurando o estado exato anterior à ação. Ao desfazer com sucesso, o sistema MUST exibir toast breve nomeando a ação desfeita e, quando aplicável, a camada afetada (ex.: `"Desfeito: 4 elementos colados em 'Camada 2'"`), pois a aba ativa não muda no undo (FR-009).
- **FR-008**: Operações contínuas (arrastos e redimensionamentos por arraste) MUST contar como uma única ação recuperável registrada ao concluir o arraste; o histórico MUST manter piso de ao menos 50 ações (que prevalece sobre o orçamento de ~256 MB quando houver conflito em shows extremos), MUST ser reiniciado ao criar ou abrir outro show e MUST evictar os estados mais antigos acima do piso quando o orçamento de memória for atingido — porque, sem teto de contagem de elementos (FR-025), snapshots de shows muito grandes podem ser caros (Clarifications Q6).
- **FR-009**: Estado puramente de visão (scroll, zoom, cursor de tempo, aba ativa) NÃO MUST fazer parte do histórico de desfazer; com histórico vazio, `Ctrl+Z` não produz efeito nem erro.

**Formato interoperável de área de transferência (US3)**

- **FR-010**: A cópia MUST gravar na área de transferência do sistema um texto no formato comum JSON, com envelope versionado contendo identificação PyroLab, versão do formato e tipo de conteúdo (seleção de elementos ou camada inteira), incluindo todos os dados autorais dos elementos (tipo, paleta/cor livre, seed, tempos, posições, durações customizadas e controles independentes de trajetória/balanço) e, no tipo camada inteira, nome, visibilidade, profundidade própria e estrutura de faixas.
- **FR-011**: O paste MUST aceitar payloads PyroLab vindos de qualquer janela ou aplicativo (texto comum no clipboard do sistema), MUST ignorar com feedback discreto conteúdo que não seja PyroLab e MUST rejeitar atomicamente payloads inválidos/de versão futura ou fazer clamp seguro onde especificado no contrato de clipboard (`x`/`y` e piso de luminância da cor customizada), sem corromper o show em destino.

**Camadas em abas (US4)**

- **FR-012**: A timeline MUST exibir uma única camada por vez; uma barra de abas de camadas separada no canto inferior direito da área do Planejador MUST permitir ver todas as camadas do show, criar novas (botão `+` fixo ao final) e trocar a camada exibida por clique, mantendo botões `‹ ›` e `+` sem encolhimento (`flex-shrink: 0`) em telas estreitas (ex.: meia-tela 16:9).
- **FR-013**: Os controles da camada ativa (visibilidade/olhinho, renomear, profundidade de disparo por camada em `cm` e excluir) MUST permanecer em uma faixa compacta de cabeçalho da camada ativa acima das faixas da timeline (sem poluir cada aba). Cada aba exibe o rótulo completo e indicação visual de camada oculta (esmaecida + ícone de olho desligado), suportando **duplo clique** para renomear inline e **menu contextual (botão direito)** com ações rápidas (*Renomear*, *Ocultar/Mostrar*, *Duplicar camada*, *Excluir camada*). O controle de recolher/expandir por camada perde função com uma camada exibida por vez e não migra para a barra (o campo permanece no formato de arquivo por compatibilidade — ver Assumptions).
- **FR-014**: O sistema MUST oferecer atalhos de teclado para trocar de camada: `Alt+1`..`Alt+9` global para as nove primeiras camadas; `PageUp`/`PageDown` com escopo de foco (barra de abas ou timeline) e botões `‹ ›` para navegação sequencial anterior/próxima; e listener oportunista para `Ctrl+PageUp`/`Ctrl+PageDown` (reservado por Chrome/Firefox para abas do navegador — não confiável como mecanismo único). Todos os atalhos MUST permanecer inativos quando o foco estiver em campos de texto.
- **FR-015**: A camada ativa MUST fazer parte do estado de visão do show e MUST ser persistida no arquivo `.fw` em nova versão do formato, com leitura retrocompatível integral (arquivos v1–v6 abrem sem erro e assumem a primeira camada quando a informação não existe).
- **FR-016**: Trocar de aba MUST afetar apenas a superfície de edição da timeline: reprodução (Play Preview/Play Show/Loop), marcadores no céu, Modo Teste, apresentação em tela cheia, cenário, câmera e física MUST permanecer inalterados; cursor, zoom e scroll são globais entre abas.
- **FR-017**: Ao trocar de aba, a seleção de elementos ativa MUST ser mantida (a troca de aba nunca a limpa automaticamente), e o inspetor MUST indicar a que camada o elemento selecionado pertence; quando a seleção estiver fora da aba ativa, o inspetor MUST exibir banner claro + botão **`"Ir para camada"`** que ativa a aba de origem (Clarifications Q1).
- **FR-024**: Quando houver mais camadas do que a largura disponível permite exibir, a barra de abas MUST rolar horizontalmente (roda do mouse/arraste) mantendo rótulos completos — sem encolher abas, quebrar em múltiplas linhas ou truncar com elipse — e MUST rolar automaticamente até deixar a aba ativa visível sempre que a camada ativa mudar por qualquer meio (clique, atalho, criação, colagem) (Clarifications Q5).
- **FR-026**: A reordenação de camadas por arraste de abas MUST existir como requisito novo desta feature (não há reordenação no código atual): durante o arraste, a barra MUST exibir indicador vertical claro da posição de inserção e cancelar sem efeitos ao pressionar `Esc` ou soltar fora da barra; a ordem visual na barra MUST tornar-se a ordem canônica das camadas do show e MUST ser persistida no `.fw` (array de camadas existente — sem mudança estrutural de formato); os atalhos `Alt+1`..`Alt+9` e a navegação sequencial (`PageUp`/`PageDown` focado, botões `‹ ›` e `Ctrl+PageUp`/`Ctrl+PageDown` oportunista) MUST seguir a ordem visual vigente após reordenar; cada reordenação conta como uma única ação no histórico de desfazer (FR-007/FR-008); a ordem reordenada MUST valer também para as regras existentes que dependem de ordem, como o encaixe na primeira camada visível do MCP (FR-020) e o posicionamento "após a camada ativa" de paste de camada inteira (FR-019) (Clarifications Q7).

**Cópia de camada inteira (US5)**

- **FR-018**: Sem seleção de elementos, `Ctrl+C` MUST copiar a camada ativa inteira: nome, visibilidade, profundidade de disparo própria, todas as faixas e todos os elementos, preservando a estrutura interna de qual elemento pertence a qual faixa; identificadores internos MUST ser regenerados no paste para evitar colisões.
- **FR-019**: O paste de uma cópia de camada inteira MUST criar uma NOVA camada independente (posicionada após a camada ativa na barra de abas) com todas as configurações copiadas, nunca mesclando em camada existente; os tempos dos elementos MUST preservar os valores absolutos originais (clone fiel da composição — Clarifications Q2); a camada de origem MUST permanecer intacta.

**Paridade MCP (análise solicitada pelo usuário)**

- **FR-020**: As regras de encaixe automático do MCP MUST permanecerem determinísticas e inalteradas por esta feature: quando camada/faixa são omitidas, o encaixe continua mirando a primeira camada visível (regra headless), jamais dependa de qual aba está ativa no navegador; a interface MCP não ganha conceito de "aba ativa".
- **FR-021**: O histórico global de desfazer do editor MUST ser independente do mecanismo de desfazer existente da ponte local MCP (snapshot + ação "Desfazer" no bridge/Toast), que permanece inalterado; alterações originadas via ponte não devem corromper nem ser revertidas pelo `Ctrl+Z` do editor de forma inesperada.
- **FR-022**: A paridade MCP MUST incluir capacidade programática de **duplicar camada inteira** (Clarifications Q3): ferramenta dedicada que reaproveita a mesma operação de domínio da UI, criando em uma única chamada atômica uma nova camada com nome, visibilidade, profundidade própria, faixas e elementos da origem (clone fiel dos tempos absolutos), regenerando identificadores internos; MUST respeitar os limites vigentes do projeto (máximo de camadas/faixas — contagem de elementos sem teto, ver FR-025) e reportar erro estruturado e acionável quando a camada de origem não existir ou os limites remanescentes forem excedidos.

**Sem teto de contagem de elementos (Clarifications Q6)**

- **FR-025**: Esta feature MUST remover o teto de contagem de elementos (`SHOW_LIMITS.MAX_CUES = 2000`, guard arbitrário do MVP sem justificativa técnica — a contagem de cues no `.fw` já é `uint32` e os pools da engine limitam faíscas simultâneas, não cues totais): colar, duplicar camada, `add_cues`, compositores coreográficos e as validações de encode/decode do `.fw` deixam de rejeitar por contagem total (contrato "sem teto"). Limites reais permanecem (camadas/faixas `65535`, duração `5–3600s`) e o catálogo MCP (`get_pyrolab_catalog`) MUST deixar de anunciar teto de cues; nenhum ajuste estrutural no `.fw` é necessário para isso — a nova versão do formato segue valendo apenas pela camada ativa (FR-015) (Clarifications Q6).

### Key Entities

- **Seleção múltipla**: conjunto de blocos da timeline selecionados pelo usuário (via shift-clique e/ou marquee), restrito à camada exibida, com destaque visual próprio; as operações de edição (excluir, duplicar, arrastar/mover) incidem sobre o conjunto inteiro como ação única de desfazer (FR-023).
- **Payload de área de transferência**: texto JSON versionado que transporta conteúdo autoral entre janelas/aplicativos — envelope de identificação (app, formato, versão) + corpo (seleção de elementos ou camada inteira com faixas e configurações).
- **Camada copiada**: instantâneo completo de uma camada (nome, visibilidade, profundidade própria, faixas, elementos e estrutura interna), regenerado com identificadores novos no paste.
- **Aba/camada ativa**: estado de visão que define qual camada a timeline exibe e onde colagens/drops são acomodados; persistido no show e no arquivo `.fw`; a ordem da barra de abas é ajustável por arraste (FR-026) e define a ordem visual das camadas, o mapeamento dos atalhos `Alt+1`..`Alt+9` e as regras que dependem de "primeira camada" (encaixe MCP, posicionamento de paste).
- **Histórico de desfazer**: pilha ordenada de ações de edição reversíveis do Planejador, com profundidade limitada por contagem de ações e por orçamento de memória, reinício por troca de show e granularidade de "ação" (não de quadro).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: O usuário consegue selecionar 20 ou mais blocos via marquee em menos de 2 segundos e completar o ciclo copiar → mover cursor → colar em menos de 5 segundos no total.
- **SC-002**: Em 100% dos testes de paste (inclusive com elementos sobrepostos e lotes que levam o show a ultrapassar a antiga contagem de 2000 elementos, hoje sem teto — FR-025), zero blocos se sobrepõem na mesma faixa, zero elementos migraram para outra camada e o show permanece válido (abre, reproduz e salva sem erros).
- **SC-003**: Cópia entre duas janelas do PyroLab e cópia passando por aplicativo intermediário de texto funcionam em 100% dos testes; colar conteúdo não-PyroLab nunca corrompe o show (0% de falhas) e produz feedback discreto.
- **SC-004**: `Ctrl+Z` restaura o estado exato anterior em 100% das ações verificadas (incluindo paste em lote de 15+ elementos e arrasto contínuo como passo único); o histórico mantém ao menos 50 níveis sem degradação perceptível de fluidez (meta manual: restore `< 200 ms` mesmo em shows de milhares de cues, validado via `quickstart.md` S5).
- **SC-005**: Em um show com 10 camadas × 40 faixas, o usuário alcança qualquer camada visível na largura atual da barra em no máximo 2 interações (clique ou atalho); camadas além da visão são alcançadas por scroll horizontal ou navegação sequencial (`PageUp`/`PageDown` focado ou botões `‹ ›`), a timeline nunca exibe mais de uma camada por vez e a troca de aba é percebida como instantânea (aceitação manual/perceptual via `quickstart.md` S6, sem travamento perceptível).
- **SC-006**: 100% dos arquivos `.fw` v1–v6 existentes abrem sem erros na nova versão; um show salvo com aba ativa restaura exatamente essa aba ao reabrir; arquivos antigos sem a informação assumem a primeira camada.
- **SC-007**: A cópia de camada inteira reproduz 100% das configurações (nome, visibilidade, profundidade), da estrutura de faixas e de todos os elementos, verificável por inspeção e por ciclo salvar → reabrir; a camada de origem permanece com conteúdo idêntico após o paste, e a capacidade equivalente do MCP (duplicar camada, FR-022) produz resultado igual ao fluxo da interface.
- **SC-008**: Nenhuma regressão nos fluxos existentes: Play Preview, Play Show com Loop, Modo Teste, marcadores no céu e drop da biblioteca continuam funcionando de forma idêntica ou com a única mudança esperada (alvo de drop/cola passando a ser a camada ativa).
- **SC-009**: Com seleção de N blocos (N ≥ 3), excluir, duplicar e arrastar-mover executam sobre os N blocos em uma única ação de edição — um único `Ctrl+Z` restaura o lote inteiro em 100% dos testes.
- **SC-010**: A reordenação de camadas por arraste de abas conclui em uma única ação (um `Ctrl+Z` reverte), persiste após o ciclo salvar → reabrir e mantém atalhos `Alt+1`..`Alt+9`/`PageUp`/`PageDown` focado e botões `‹ ›` coerentes com a nova ordem visual em 100% dos testes.

## Assumptions

- A área de transferência é a do sistema operacional (texto comum): "entre janelas" funciona sem servidor, rede ou arquivo intermediário; dois PyroLab abertos ao mesmo tempo são suportados pelo navegador.
- O paste de seleção de elementos ancora no instante atual do cursor de tempo preservando espaçamentos relativos (mesma filosofia do drop da biblioteca a partir do cursor); o drop da biblioteca pelo céu passa a mirar a camada ativa (regra unificada combinada no brainstorm), criando faixa se necessário e sem pular camadas.
- Camadas ocultas aparecem na barra de abas como abas esmaecidas com indicação; colar/soltar em camada oculta é permitido e os marcadores mantêm o selo "Camada oculta" já existente.
- O estado `collapsed` (recolher) por camada perde sentido visual com uma camada exibida por vez; o campo permanece no formato de arquivo por compatibilidade, sem função na nova UI.
- Redo (`Ctrl+Y`/`Ctrl+Shift+Z`) está fora do escopo desta versão — o usuário pediu apenas "desfazer a última ação"; a abordagem de histórico escolhida na fase de plano deve tornar redo barato se um dia for desejado.
- O undo global cobre edições da interface do Planejador; mudanças vindas da ponte MCP local mantêm o mecanismo próprio de snapshot/"Desfazer" (FR-021).
- Atalhos seguem as guardas já existentes no app (inativos com foco em campos de texto); para evitar conflito com abas do navegador em `Ctrl+PageUp`/`Ctrl+PageDown`, a navegação sequencial oficial usa `PageUp`/`PageDown` com escopo de foco + botões `‹ ›` + scroll horizontal (listener oportunista para `Ctrl+PageUp`/`Ctrl+PageDown`).
- O teto `MAX_CUES=2000` nasceu como guard do MVP (Show Builder/`.fw` v2) sem justificativa técnica documentada; nesta feature ele é removido por decisão do usuário (FR-025), com guards explícitos onde o consumo real pode crescer: undo por orçamento de memória (FR-008) e limite de 2 MB no corpo da ponte local.
- Nenhuma mudança em física, engine 3D, áudio, cenários ou formatos de fogos; o escopo é edição (seleção/cópia/cola/undo), navegação de camadas e formato de arquivo (nova versão com retrocompatibilidade).
- Usuário-alvo: mesmo público atual do Planejador (criadores de shows pirotécnicos avançados que já usam dezenas de camadas/faixas).