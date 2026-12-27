# Feature Specification: Esconder Foguetes por Camada e Individualmente

**Feature Branch**: `023-scoped-rocket-hiding` (a ser cortada de `main` na fase de implementação)

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "Atualmente foguetes podem ser escondidos de forma global no escopo do projeto. Devemos poder esconder foguetes também do escopo da camada, e individualmente. Um foguete em uma mesma camada e uma mesma faixa pode ser escondido, enquanto outro não. Essa feature também deve estar no MCP"

## Clarifications

### Session 2026-12-27

- Q1 (FR-003, FR-004): Como os três escopos (projeto global, camada, foguete individual) combinam? → A: Por prioridade. O cue herda da camada, que herda do global. Mudança na camada tem prioridade sobre o global e mudança no cue tem prioridade sobre a camada e sobre o global (cascata de sobrescrita, cada nível pode ficar em "herdar").
- Q2 (FR-005): O escondimento por camada/cue cobre também o áudio de subida? → A: Espelhar as duas opções — cada escopo (camada/cue) tem toggle visual E de áudio independentes.
- Q3 (FR-013, US1, SC-008): Requisito acrescido após a redação da spec — no bloco do cue, entre o ícone do tipo e o nome do fogo, dois novos ícones de status: um de FOGUETE (ascensão visual) — foguete branco normal quando visível, traço vermelho quando apagado — e um de SOM (áudio de subida) — megafone branco normal quando audível, ícone de som vermelho quando mutado. → A: integrado como FR-013 + cenário de aceitação em US1 + SC-008; ícones refletem o estado EFETIVO resolvido pela cascata.
- Q: Os dois novos ícones de status no bloco do cue (foguete e som) devem ser toggles rápidos clicáveis ou apenas indicadores somente leitura? (FR-013) → A: Toggles rápidos clicáveis: o clique inverte o override local do cue em relação ao estado efetivo atual (com suporte completo a undo); voltar para "herdar" permanece disponível no inspetor/menu contextual.
- Q: Como os dois novos ícones de status devem aparecer em blocos do tipo `Mine`, já que `Mine` não tem fase de ascensão? (FR-012, FR-013) → A: Omitir ambos os ícones em blocos `Mine` (sem fase de ascensão para esconder ou silenciar).
- Q: Quando um bloco de cue estiver estreito demais na timeline para caber ícone do tipo, dois ícones de status e nome, o que deve permanecer visível? (FR-013) → A: Truncar o nome com reticências primeiro; se ainda não houver espaço para ícone do tipo + ambos os ícones de status, ocultar ambos os ícones de status (mantendo apenas o ícone do tipo).
- Q: No Modo Teste (disparos livres sem cues nem faixas), qual configuração de esconder/silenciar subida deve valer? (FR-007) → A: Iniciar sempre com foguetes visíveis e áudio de subida ligado (ignorando o global do projeto e os overrides de camada/cue), permitindo alternar essas opções apenas para a sessão do Modo Teste (sem alterar o show).
- Q: Ao copiar e colar cues ou uma camada pela área de transferência (Ctrl+C / Ctrl+V), as configurações de esconder/silenciar subida devem ser preservadas? (FR-010) → A: Preservar ambas as configurações (visual e áudio, incluindo `herdar`, `ocultar` e `mostrar`) ao copiar e colar cues ou camadas.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Esconder a subida de fogos por camada e foguete a foguete (Priority: P1)

O usuário já pode esconder todos os foguetes na subida globalmente pelas Configurações do projeto (feature 019). Agora ele quer controle mais fino: montar uma camada cuja ascensão nunca apareça (ex.: uma "camada de explosões puras") enquanto outra camada mantém os foguetes visíveis, e — dentro de uma mesma camada/faixa — esconder a subida de um fogo específico sem afetar os vizinhos. As decisões seguem prioridade: o foguete individual vence a camada, que vence o projeto; qualquer nível pode ficar em "herdar" e seguir a decisão do nível acima.

**Why this priority**: É o valor central pedido pelo usuário — granularidade de camadas e blocos individuais sobre a opção global existente. Sem isso a feature não existe.

**Independent Test**: Criar um show com 2+ camadas e múltiplos fogos na mesma camada/faixa; ativar "esconder subida" em uma camada e em um bloco específico dessa camada; rodar Play Preview: apenas os fogos dos escopos marcados detonam sem ascensão visível, e os demais mostram o foguete subindo normalmente.

**Acceptance Scenarios**:

1. **Given** duas camadas com fogos, **When** o usuário ativa a opção visual de escondimento na camada A (e não na B), **Then** os fogos da camada A detonam sem corpo/rastro/clarão de disparo e os da camada B sobem normalmente.
2. **Given** um mesmo cue escondido e outro visível em uma mesma camada/faixa, **When** o show roda, **Then** só o cue marcado some na subida; o vizinho permanece com a ascensão visível.
3. **Given** o projeto global com escondimento DESATIVADO e uma camada/cue com a opção ATIVADA, **When** o show roda, **Then** os escopos marcados escondem a subida (decisão local vence o global desligado).
4. **Given** o projeto global com escondimento ATIVADO e um cue explícito em "mostrar" (valor local oposto), **When** o show roda, **Then** aquele cue específico exibe a subida normalmente (prioridade do escopo mais baixo).
5. **Given** camada e cue ambos em "herdar", **When** o global decide esconder, **Then** todos os fogos herdam o escondimento (comportamento clássico da feature 019 preservado).
6. **Given** um cue cuja ascensão está efetivamente oculta (decisão local ou herdada) e outro com áudio de subida efetivamente silenciado, **When** a timeline renderiza os blocos, **Then** o primeiro exibe o ícone de foguete como traço vermelho e o segundo exibe o ícone de som como vermelho; cues visíveis/audíveis exibem foguete branco e megafone branco, posicionados entre o ícone do tipo e o nome do fogo. Clicar em qualquer um desses dois ícones inverte imediatamente o override local daquele cue em relação ao estado efetivo atual (registrado no undo, sem iniciar arrasto do bloco).

---

### User Story 2 - As decisões de escopo acompanham o show salvo (Priority: P2)

O usuário define escondimentos por camada e por foguete, salva o show em `.fw` e, ao reabrir (qualquer sessão/máquina), todas as decisões permanecem exatamente como definidas. Shows salvos antes desta feature abrem sem erros, com todos os escopos novos em "herdar" (comportamento idêntico ao atual).

**Why this priority**: Sem persistência as decisões se perdem a cada salvar/abrir e a granularidade vira descartável.

**Independent Test**: Definir escondimento em camada + cue, salvar `.fw`, fechar e reabrir: os estados permanecem. Abrir um `.fw` gravado antes desta feature: carrega sem erros com tudo em "herdar".

**Acceptance Scenarios**:

1. **Given** decisões por camada e cue ativadas, **When** o usuário salva e reabre o show, **Then** cada escopo mantém seu estado (esconder/mostrar/herdar) inalterado.
2. **Given** um `.fw` legado (anterior a esta feature), **When** aberto, **Then** carrega sem erros e todos os novos campos ficam em "herdar".
3. **Given** decisões ativadas, **When** o usuário duplica uma camada, **Then** a cópia preserva as decisões de escondimento da camada e dos seus cues.

---

### User Story 3 - Paridade com automação via MCP (Priority: P3)

Usuários que operam o PyroLab pelo servidor MCP local conseguem criar camadas e cues com as decisões de escondimento (visual e áudio), alterná-las depois e inspecionar os estados EFETIVOS resolvidos por cascata, pelas mesmas ferramentas usadas para as demais configurações, com a ponte ao vivo 127.0.0.1 sincronizada.

**Why this priority**: Convenção consolidada do repositório — toda configuração tem paridade web + MCP; não bloqueia o valor principal (US1/US2) mas completa o escopo pedido explicitamente pelo usuário ("Essa feature também deve estar no MCP").

**Independent Test**: Via MCP: criar show com camada e cue marcados para esconder subida (visual e áudio), inspecionar e confirmar que `inspect_show` reporta o estado efetivo resolvido; alternar por update e confirmar persistência.

**Acceptance Scenarios**:

1. **Given** um show criado via MCP, **When** o usuário define escondimento em camada/cue pelas ferramentas de camada e de cues, **Then** os valores são aceitos, persistem no show e são refletidos pela inspeção (com estado efetivo resolvido).
2. **Given** decisões ativadas via MCP, **When** a ponte ao vivo sincroniza com o navegador, **Then** o estado espelhado inclui as decisões por escopo.

---

### Edge Cases

- **Mine**: sem fase de ascensão — as opções de escopo não alteram seu comportamento visual nem o áudio contínuo do jato (mesma política da feature 019).
- **Camadas de áudio**: camadas `audio` não possuem fogos; as novas opções são ignoradas nelas e não podem gerar erro.
- **Visual e áudio independentes por escopo**: ativar só o visual ou só o áudio em camada/cue funciona isoladamente, sem efeito colateral sobre o outro; o global continua independente dos escalões locais.
- **Alternância durante reprodução**: mudanças em camada/cue valem imediatamente para os próximos lançamentos, sem reiniciar o show.
- **Scrubbing/pausa e determinismo**: as decisões afetam apenas apresentação (renderização/áudio); a reconstrução determinística por seek permanece intacta — para o mesmo show e seeds, as explosões acontecem nos mesmos instantes e posições com ou sem os escondimentos.
- **Show vazio / só áudio**: sem efeito e sem erro nem toast.
- **Undo/Desfazer**: ativar/desativar escondimento em camada ou cue é registrado no histórico de undo como as demais alterações de apresentação.
- **Marcadores/guias do Planejador**: auxílios de edição (marcador 2D, guia de trajetória, alças) permanecem visíveis conforme o comportamento atual — as opções afetam só a reprodução.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer, no escopo de CAMADA, duas opções tri-state independentes — "esconder subida (visual)" e "silenciar subida (áudio)" — com valor padrão "herdar" (seguir a decisão do projeto).
- **FR-002**: O sistema MUST oferecer, no escopo de CUE (foguete individual), as mesmas duas opções tri-state independentes (visual e áudio), com valor padrão "herdar" (seguir a decisão da camada).
- **FR-003**: A resolução MUST seguir prioridade estrita: cue → camada → projeto. Um valor explícito no escopo mais baixo sobrescreve os níveis acima; "herdar" em todos os níveis equivale à decisão atual do projeto (comportamento clássico da feature 019 preservado bit a bit).
- **FR-004**: O controle por camada MUST estar disponível na interface de camadas (menu/popover da camada) e o controle por cue MUST estar disponível onde o usuário edita um foguete (inspetor/menu contextual do bloco), em pt-BR, no estilo minimalista do repositório.
- **FR-005**: Cada escopo novo MUST espelhar as DUAS opções da feature 019 (visual de ascensão e áudio de subida/morteiro) com toggles independentes entre si e entre escalões; o efeito visual MUST suprimir exatamente os mesmos elementos que a opção global (corpo, rastro, clarão/local de disparo, fumaça de lançamento, luz dinâmica da subida e reflexo na água) e o áudio MUST suprimir os mesmos eventos sonoros de subida/morteiro.
- **FR-006**: As decisões MUST persistir com o show ao salvar/abrir `.fw`, com retrocompatibilidade integral: arquivos gravados antes desta feature abrem sem erros com todos os novos campos em "herdar". A decisão de número de versão do formato fica para a fase de planejamento.
- **FR-007**: As opções de escopo (cue → camada → projeto) MUST afetar Play Preview e Play Show sem alterar o determinismo: para o mesmo show e seeds, explosões nos mesmos instantes e posições com ou sem os escondimentos. No **Modo Teste** (`sandbox`), a sessão MUST iniciar sempre com foguetes visíveis e áudio de subida ligado (ignorando o global do projeto e os overrides de camada/cue), oferecendo toggles próprios apenas para o teste que não alteram o show nem o histórico de undo.
- **FR-008**: Alternar qualquer opção em camada ou cue MUST ter efeito imediato nos próximos lançamentos durante reprodução/edição, sem reiniciar o show.
- **FR-009**: As decisões MUST ser registradas no histórico de undo (alteração e restauração via Desfazer) do mesmo modo das demais alterações de apresentação.
- **FR-010**: A duplicação de camada (incluindo via MCP) e a cópia/colagem via área de transferência (Ctrl+C / Ctrl+V) de cues ou camadas MUST preservar as decisões de escondimento (visual e áudio, incluindo `herdar`, `ocultar` e `mostrar`) da camada e de todos os seus cues.
- **FR-011**: As ferramentas MCP MUST cobrir o ciclo completo com paridade de domínio: criação/edição de camada com as duas opções (via ferramenta de camadas), adição/edição de cues com as duas opções (via `add_cues`/`update_cues`, com "herdar" como padrão quando ausentes — seguindo a convenção de `null`/omissão das ferramentas existentes), e `inspect_show` MUST reportar o estado EFETIVO resolvido por cascata por camada/cue (além das decisões cruas). A ponte ao vivo 127.0.0.1 MUST sincronizá-las com paridade com o app web.
- **FR-012**: O `Mine` MUST permanecer totalmente inalterado pelas opções de qualquer escopo (sem fase de ascensão; áudio contínuo do jato preservado) e seus blocos na timeline MUST omitir os dois ícones de status de ascensão definidos em FR-013.
- **FR-013**: O bloco de cada cue na timeline (exceto `Mine`, ver FR-012) MUST exibir, entre o ícone do tipo de fogo e o nome do fogo, DOIS ícones de status interativos (toggles rápidos clicáveis): (a) ascensão visual — foguete branco normal quando a subida está visível, traço vermelho quando apagada; (b) áudio de subida — megafone branco normal quando audível, ícone de som vermelho quando silenciada. Os ícones MUST refletir o estado EFETIVO resolvido pela cascata (cue → camada → projeto), MUST atualizar imediatamente ao alternar qualquer decisão nos três escopos, e clicar em um ícone MUST inverter imediatamente o override local daquele cue em relação ao estado efetivo atual (com registro no undo e sem disparar arrasto/redimensionamento do bloco). A opção "herdar" permanece acessível pelo inspetor e pelo menu contextual. Em blocos estreitos, o nome MUST ser truncado com reticências primeiro; se ainda não houver espaço para o ícone do tipo mais ambos os ícones de status, ambos os ícones de status MUST ser ocultados (mantendo apenas o ícone do tipo) para evitar sobreposição e cliques acidentais.

### Key Entities *(include if feature involves data)*

- **Decisões de apresentação da subida (por escopo)**: par de estados tri-state (herdar/esconder-silenciar) — visual e áudio — que existe em três níveis: projeto (já existente, feature 019, booleano global), camada (novo) e cue (novo). "Herdar" = não decidir; o estado efetivo de um foguete é a primeira decisão explícita encontrada na cascata cue → camada → projeto.
- **Camada (ShowLayer)**: agrupa faixas/cues; passa a carregar suas duas decisões de apresentação próprias (não se aplica a camadas de áudio).
- **Cue de fogo (ShowCue)**: foguete individual; passa a carregar suas duas decisões próprias.
- **Arquivo `.fw`**: contêiner de persistência; as decisões por camada/cue passam a ser parte do estado autoral salvo, sem quebrar a leitura de versões anteriores.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com escondimento ativado em camada (e nenhum cue individual explícito), 0% dos quadros de uma reprodução exibem subida/rastro/clarão de disparo/luz/reflexo da ascensão dos fogos dessa camada, e 100% das demais camadas mantêm o comportamento clássico; as explosões da camada escondida ocorrem nos mesmos instantes (tolerância de 1 quadro) e posições que sem a opção.
- **SC-002**: Com dois cues na MESMA camada/faixa — um escondido e outro não —, 100% das reproduções escondem apenas a subida do cue marcado, e o vizinho exibe ascensão completa, em todas as execuções observadas.
- **SC-003**: A cascata de prioridade confere em 100% das combinações testadas: para cada par (decisão global, decisão local), o estado efetivo exibido é o do escopo mais baixo com valor explícito (cue > camada > projeto).
- **SC-004**: 100% dos shows salvos com decisões por camada/cue reabrem com os mesmos estados; 100% dos `.fw` legados abrem sem erro com tudo em "herdar".
- **SC-005**: Usuário consegue marcar o escondimento de uma camada e o de um cue individual em menos de 30 segundos no total, a partir da interface de camadas e do menu/inspetor do bloco, sem ler documentação.
- **SC-006**: Alternar as opções não introduz degradação perceptível: reprodução com escondimentos ativos sustenta a mesma taxa de quadros (queda ≤ 5%) da configuração clássica em um show de teste padrão.
- **SC-007**: Via MCP, 100% das operações de criar/alternar/inspecionar as decisões por camada e cue retornam sucesso e o estado efetivo reportado pela inspeção confere com a cascata definida.
- **SC-008**: Após alternar qualquer decisão (global, de camada ou de cue), 100% dos blocos de cue afetados atualizam os dois ícones de status imediatamente para o novo estado efetivo, sem recarregar nem reabrir o show; os ícones conferem com o comportamento observado na reprodução em 100% das combinações testadas.

## Assumptions

- Cascata tri-state ("herdar" como valor padrão) escolhida por conta da resposta Q1 (prioridade com herança); é a mesma convenção de sobrescrita das profundidades das features 010/015 (camada → projeto → padrão).
- O espelhamento das DUAS opções (visual + áudio) em cada escopo novo foi confirmado em Q2; a opção global existente da feature 019 permanece como está e continua a ser o último elo da cascata.
- A opção de camada/cue NÃO cria uma direção "mostrar forçado" além da sobrescrita por prioridade: um valor explícito oposto ao do nível acima é simplesmente a decisão local (ex.: cue em "mostrar" com global ligado exibe a subida — cenário 4 de US1).
- Padrão "herdar" em toda a cadeia preserva o comportamento clássico da feature 019 bit a bit.
- A persistência segue a receita estabelecida de extensão do `.fw` (nova versão/flags apêndice, leitura legada intacta); número de versão e forma (flag byte vs tabela) ficam para o planejamento.
- Paridade MCP incluída por pedido explícito do usuário e convenção consolidada do repositório (superfícies web + `src/mcp/`).
- Os ícones de status do bloco (FR-013) refletem o estado EFETIVO resolvido (herdar segue a cascata), não apenas decisões locais explícitas — é o que o usuário vê na reprodução. A direção visual pedida pelo usuário: foguete branco = visível, traço vermelho = apagado; megafone branco = audível, ícone de som vermelho = mutado.
- Indicadores de status por CAMADA ficam fora deste requisito (a imagem de referência é de um bloco de cue); a UI de camada mantém apenas os toggles (FR-001/FR-004).
- Notas de estado do repositório nesta data: a branch `022-ui-responsiveness-perf` já foi mesclada em `main`; a árvore de trabalho está suja com mudanças não relacionadas a esta feature — os artefatos desta spec ficam não commitados até a branch `023-scoped-rocket-hiding` ser cortada de `main` na implementação.