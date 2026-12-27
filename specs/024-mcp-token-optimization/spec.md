# Feature Specification: Otimização de Tokens e Lotes do Servidor MCP

**Feature Branch**: `024-mcp-token-optimization` (a ser cortada de `main` na fase de implementação)

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "Otimização do servidor MCP do PyroLab para redução drástica de consumo de tokens e número de requisições feitas por agentes de IA durante a criação, edição e inspeção de shows piromusicais, mantendo 100% de retrocompatibilidade com clientes existentes." (descrição completa com 4 grupos de requisitos funcionais, restrições não-funcionais e critérios de sucesso — ver Requirements e Success Criteria)

## Clarifications

### Session 2026-12-27

- Q: Quais ferramentas do servidor MCP podem ser chamadas dentro de `batch_execute`? → A: Todas as ferramentas de domínio do show, arquivos locais e catálogo (`open_fw_show`, `save_fw_show`, `get_pyrolab_catalog`), bloqueando `batch_execute` (recursão) e as ferramentas de ponte com o navegador (`sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`).
- Q: O novo limite máximo de `limit` (2500 cues) em `inspect_show` deve valer apenas para `format: "compact"` ou também para `format: "json"`? → A: `limit` máximo de 2500 apenas em `format: "compact"`; `format: "json"` permanece limitado a 500 cues.
- Q: Como `update_cues` deve tratar um mesmo `cueId` aparecendo mais de uma vez na lista `updates`? → A: Recusar toda a chamada antes de qualquer mutação, retornando erro que identifica o índice e o `cueId` duplicado.
- Q: Quando uma operação dentro de `batch_execute` informa seu próprio `responseMode` diferente do `responseMode` do lote, qual deve prevalecer? → A: O `responseMode` explícito da operação individual prevalece sobre o `responseMode` do lote (que atua como padrão para as demais etapas).
- Q: Qual deve ser o valor do campo de status geral retornado por `batch_execute` quando algumas operações falham e outras concluem? → A: Três estados explícitos: `"ok"` (todas concluíram), `"partial"` (pelo menos uma concluiu e pelo menos uma falhou) e `"error"` (nenhuma concluiu).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Retorno compacto nas operações de escrita (Priority: P1)

Um agente de IA monta um show com centenas de fogos via `add_cues`, depois ajusta blocos com `update_cues`/`remove_cues` e compõe atos com `compose_choreography`. Hoje cada chamada devolve o objeto completo de cada cue afetado, acumulando milhares de tokens de ruído no histórico de contexto do agente. Com esta feature, as quatro tools de escrita passam a devolver por padrão um resumo enxuto (status, contagem de afetados, contexto mínimo, avisos deduplicados e IDs de referência), e o formato detalhado atual permanece disponível sob demanda via `responseMode: "full"`.

**Why this priority**: É a maior fonte diária de desperdício de tokens em qualquer fluxo de autoria — toda chamada de escrita se beneficia, sem exigir mudança de comportamento do agente além de poder continuar sem passar nenhum parâmetro novo.

**Independent Test**: Criar um show com 500+ cues via `add_cues` sem informar `responseMode` e medir o volume de caracteres da resposta; compará-lo ao mesmo fluxo com `responseMode: "full"` (formato atual). O resumo deve conter status, `affectedCount`, avisos únicos e IDs de referência, nunca o array completo de cues.

**Acceptance Scenarios**:

1. **Given** uma chamada válida a `add_cues` sem `responseMode`, **When** a operação conclui com sucesso, **Then** a resposta traz apenas o resumo (status, `affectedCount`, contexto mínimo como `layerId` quando aplicável, no máximo 10 avisos únicos deduplicados e primeiro/último ID afetado) e omite o array de cues.
2. **Given** uma chamada com `responseMode: "full"`, **When** a operação conclui, **Then** a resposta é integralmente idêntica ao formato detalhado atual (retrocompatibilidade do caminho `full`).
3. **Given** uma operação que gera avisos repetidos (ex.: ajuste automático de faixa), **When** o modo é `"summary"`, **Then** a lista de avisos é deduplicada e limitada a 10 itens únicos.
4. **Given** uma chamada a `add_cues` com 300 cues (acima do limite antigo de 200), **When** todos são válidos, **Then** a operação é aceita e concluída em uma única requisição.

---

### User Story 2 - Construção do show completo em uma única requisição (Priority: P1)

Um agente precisa inicializar um show piromusical completo: criar o show, configurar camadas (profundidades), posicionar blocos de áudio, aplicar remoções, atualizações pontuais e coreografias iniciais. Hoje isso exige dezenas de requisições sequenciais. Com a nova tool `batch_execute`, o agente envia uma lista ordenada de operações (`{ tool, args }`, até 100 por chamada) e recebe de volta o status geral, quantas operações concluíram e uma lista compacta indexada por passo (resumo de cada operação ou a mensagem de erro exata da que falhou).

**Why this priority**: Reduz o número de requisições à mesma ordem de grandeza quanto a redução de tokens; é o requisito com maior impacto estrutural no fluxo de um agente.

**Independent Test**: Executar `batch_execute` com uma sequência create_show → manage_layer (camadas + profundidades) → posicionamento de áudios → compose_choreography e verificar que o show final é idêntico ao construído passo a passo, com uma única requisição.

**Acceptance Scenarios**:

1. **Given** uma lista ordenada de operações todas válidas e `stopOnError: true` (padrão), **When** `batch_execute` executa, **Then** todas as operações são aplicadas em ordem e o retorno informa status geral, `concluídas/total` e resultados indexados por passo.
2. **Given** uma operação inválida no meio da lista com `stopOnError: true`, **When** a falha ocorre, **Then** as operações anteriores permanecem aplicadas, as posteriores não executam e o retorno identifica o índice e a mensagem de erro exata da operação que falhou.
3. **Given** uma chamada contendo `batch_execute` como ferramenta aninhada em `operations`, **When** a validação roda, **Then** a recursão é recusada com erro claro antes de qualquer mutação.
4. **Given** um batch com `responseMode: "summary"`, **When** cada passo conclui, **Then** o retorno de cada passo é o resumo compacto correspondente (não o formato detalhado).

---

### User Story 3 - Atualização heterogênea em lote de cues (Priority: P2)

Um agente precisa reposicionar 500 fogos, cada um com um `launchX` diferente (um por cue). Hoje `update_cues` aplica um único `patch` a todos os `cueIds`/`filter`, obrigando 500 requisições. Com a lista `updates` (`{ cueId, patch }` individual, até 500 itens), o agente faz tudo em uma chamada, com validação atômica: qualquer `cueId` inexistente ou `patch` inválido aborta a chamada inteira sem mutar o show, e o erro aponta índice e `cueId` falhos.

**Why this priority**: Elimina o padrão "um cue, uma requisição" em edições em massa — frequente em shows com posicionamento por fogo — mas depende das ferramentas de escrita já otimizadas (US1) para fechar o fluxo completo.

**Independent Test**: Criar 500 cues e chamar `update_cues` com `updates` de 500 pares distintos; verificar que todos os valores foram aplicados em uma requisição e que uma versão da chamada com um `cueId` inexistente não altera nenhum cue.

**Acceptance Scenarios**:

1. **Given** 500 cues existentes, **When** `update_cues` recebe `updates` com 500 pares `{ cueId, patch }` válidos, **Then** todos os patches são aplicados em uma única requisição.
2. **Given** `updates` onde o item de índice 7 referencia um `cueId` inexistente, **When** a chamada é processada, **Then** nenhuma mutação é aplicada ao show e o erro identifica o índice (7) e o `cueId`.
3. **Given** uma chamada que mistura `updates` com `cueIds`, `filter` ou `patch`, **When** a validação roda, **Then** a chamada é recusada como ambígua antes de qualquer mutação.

---

### User Story 4 - Leitura global compacta com projeção de campos (Priority: P2)

Um agente precisa inspecionar um show com 1000+ cues para decidir edições. Hoje `inspect_show` limita a 500 cues por chamada e repete todas as chaves JSON em cada cue, dobrando/triplicando o payload. Com `format: "compact"` (cues como `columns: string[]` + `rows: any[][]`) e `fields` (projeção opcional de colunas), o agente lê o show inteiro em uma única requisição com payload mínimo; `format: "json"` permanece o padrão retrocompatível.

**Why this priority**: Impacta todos os fluxos de inspeção/diagnóstico, mas é leitura — não bloqueia a autoria como US1/US2/US3.

**Independent Test**: Criar um show com 1000+ cues, chamar `inspect_show` com `format: "compact"`, `fields: ["id","type","burstTime","x","y","launchX","explosionScalePct"]` e `limit` elevado; verificar leitura completa em uma requisição e rejeição de campo desconhecido.

**Acceptance Scenarios**:

1. **Given** um show com 1000+ cues, **When** `inspect_show` é chamado com `format: "compact"` e `limit` até 2500, **Then** todos os cues são retornados em formato tabular (`columns` + `rows`) em uma única requisição.
2. **Given** `fields: ["id", "campoInexistente"]`, **When** a chamada roda, **Then** o erro claro lista o campo desconhecido e nada é serializado.
3. **Given** nenhuma mudança de parâmetro (chamada legada sem `format`/`fields`), **When** `inspect_show` roda, **Then** a resposta é idêntica à atual (`format: "json"` padrão).

---

### User Story 5 - Retrocompatibilidade total dos clientes existentes (Priority: P1)

Clientes MCP já integrados (agentes, scripts, a ponte local) chamam as 20 tools atuais sem nenhum parâmetro novo. Após esta feature, todas essas chamadas devem continuar funcionando sem quebra de contrato — com uma única exceção intencional e documentada: o padrão de `responseMode` nas tools de escrita passa a ser `"summary"`.

**Why this priority**: Sem isso a feature não pode ser entregue; é restrição de aceite transversal a todas as histórias.

**Independent Test**: Executar a suíte de chamadas legadas (sem os novos parâmetros) contra o servidor atualizado e comparar o comportamento com o baseline: mesmas mutações, mesmos erros, mesma estrutura nas respostas `full`/`json`.

**Acceptance Scenarios**:

1. **Given** uma chamada legada a qualquer tool existente sem os parâmetros novos, **When** executada, **Then** a mutação e os erros são idênticos aos do contrato atual.
2. **Given** a mudança de padrão de `responseMode` para `"summary"` nas tools de escrita, **When** o contrato público é revisado, **Then** `pyrolab_mcp_spec.md` documenta explicitamente a mudança e todos os novos parâmetros, limites e valores padrão.

---

### Edge Cases

- `add_cues` com mais de 500 cues: recusa com erro claro citando o limite (o limite máximo sobe de 200 para 500).
- `updates` com mais de 500 itens, ou `operations` de `batch_execute` com mais de 100 itens: recusa com erro citando o limite.
- `updates` com `cueId` duplicado na lista: recusado atomicamente antes de qualquer mutação, com erro identificando o índice e o `cueId` duplicado.
- `batch_execute` com lista `operations` vazia: recusa com erro claro.
- `batch_execute` dentro de `batch_execute` (qualquer profundidade de aninhamento): recursão proibida, recusada na validação antes de mutar.
- Operação de escrita dentro de batch com `responseMode` explícito no passo (ex.: `"full"` em um lote `"summary"`): o modo explícito do passo prevalece sobre o padrão do lote.
- `inspect_show` com `fields` em `format: "json"`: projeção aplicada também ao formato JSON (apenas as propriedades pedidas em cada cue) — ver Assumptions.
- `inspect_show` com `format: "compact"` e `limit` acima de 2500: recusa citando o novo teto.
- Chamada mista `updates` + `cueIds`/`filter`/`patch`: recusa por ambiguidade (FR-007).
- Avisos excedendo 10 itens únicos no modo summary: apenas os 10 primeiros únicos são retornados (contagem total de avisos permanece informada).

## Requirements *(mandatory)*

### Functional Requirements

**Modo de resposta compacta nas escritas**

- **FR-001**: As tools `add_cues`, `update_cues`, `remove_cues` e `compose_choreography` MUST aceitar o parâmetro opcional `responseMode` com valores `"summary"` (padrão) e `"full"`.
- **FR-002**: No modo `"summary"`, o retorno das quatro tools de escrita MUST conter apenas: status de sucesso, quantidade de itens afetados (`affectedCount`), contexto mínimo (ex.: `layerId` quando aplicável), contagem e lista deduplicada/limitada de avisos (até 10 avisos únicos) e identificadores de referência mínimos (ex.: primeiro e último ID afetado), omitindo o array completo de cues.
- **FR-003**: No modo `"full"`, o retorno MUST preservar integralmente o formato detalhado atual das quatro tools.
- **FR-004**: O limite máximo de cues por chamada em `add_cues` MUST subir de 200 para 500 cues.

**Atualização heterogênea em lote (`update_cues`)**

- **FR-005**: `update_cues` MUST aceitar, além do modo atual (`cueIds`/`filter` + `patch` único), uma lista `updates` de pares individuais `{ cueId, patch }`, com máximo de 500 itens por chamada.
- **FR-006**: A validação de `updates` MUST ser atômica: todos os itens validados antes de qualquer mutação; item inválido, `cueId` inexistente ou `cueId` duplicado na mesma lista implica zero alteração no show e erro que identifica o índice e o `cueId` que falhou.
- **FR-007**: `update_cues` MUST rejeitar chamadas ambíguas que misturem `updates` com `cueIds`, `filter` ou `patch` na mesma requisição.

**Execução encadeada em lote (`batch_execute`)**

- **FR-008**: MUST existir a tool `batch_execute` aceitando uma lista ordenada `operations` (até 100 operações por chamada), onde cada item especifica `{ tool, args }`.
- **FR-009**: `batch_execute` MUST aceitar `stopOnError` (booleano, padrão `true`) e `responseMode` (`"summary"` padrão ou `"full"`), que atua como padrão para as operações do lote (prevalecendo o `responseMode` explícito informado em uma etapa individual).
- **FR-010**: `batch_execute` MUST suportar o encadeamento das ferramentas de domínio do show (criação, configuração, edição, coreografia, inspeção, diagnóstico e mapa de calor), arquivos locais (`open_fw_show`, `save_fw_show`) e catálogo (`get_pyrolab_catalog`) em uma única requisição, recusando antes de qualquer mutação as ferramentas de ponte com o navegador (`sync_to_browser`, `pull_from_browser`, `control_browser_preview`, `get_live_bridge_status`).
- **FR-011**: `batch_execute` MUST proibir recursão (`batch_execute` chamando `batch_execute`), recusando a chamada antes de qualquer mutação.
- **FR-012**: O retorno de `batch_execute` MUST informar status geral em três estados (`"ok"` se todas concluíram, `"partial"` se pelo menos uma concluiu e pelo menos uma falhou, `"error"` se nenhuma concluiu), quantidade de operações concluídas vs. total e uma lista compacta de resultados indexados por passo (resumo de cada operação ou mensagem de erro exata da operação que falhou).

**Leitura global compacta (`inspect_show`)**

- **FR-013**: `inspect_show` MUST aceitar `format` com valores `"json"` (padrão, mantendo retrocompatibilidade) e `"compact"`.
- **FR-014**: `inspect_show` MUST aceitar `fields` (lista opcional de nomes de campos de cue) retornando apenas as propriedades solicitadas, rejeitando campos desconhecidos com erro claro.
- **FR-015**: No modo `"compact"`, os cues MUST ser serializados em formato tabular/colunar (`columns: string[]` + `rows: any[][]`), eliminando a repetição de chaves por objeto, e o limite máximo de `limit` MUST subir para até 2500 cues (exclusivamente em `"compact"`; `"json"` permanece limitado a 500 cues), permitindo leitura completa de shows extensos em uma única requisição.

**Retrocompatibilidade e documentação**

- **FR-016**: Chamadas existentes que não informem os novos parâmetros MUST continuar funcionando sem quebra de contrato, exceto a mudança intencional do padrão de `responseMode` para `"summary"` nas tools de escrita, que MUST ser documentada claramente na especificação do MCP.
- **FR-017**: `pyrolab_mcp_spec.md` MUST refletir fielmente todas as novas tools, parâmetros, limites e valores padrão introduzidos por esta feature (contrato público sincronizado).
- **FR-018**: MUST existir cobertura de testes automatizados validando caminhos de sucesso, retrocompatibilidade, atomicidade de erros em `updates`, limites máximos (500 cues / 500 updates / 100 operações / 2500 limit) e bloqueio de recursão do `batch_execute`.

### Key Entities

- **Resumo de operação (summary)**: estrutura de retorno compacto das tools de escrita — status, `affectedCount`, contexto mínimo, avisos únicos (≤10) com contagem total, IDs de referência (primeiro/último).
- **Item de atualização (`updates`)**: par `{ cueId, patch }` aplicado individualmente dentro de uma única chamada `update_cues`; validado em lote com semântica atômica.
- **Operação de lote (`operations`)**: item `{ tool, args }` dentro de `batch_execute`, executado em ordem com índice, resultado resumido ou erro exato.
- **Tabela compacta de cues**: representação colunar (`columns` + `rows`) usada por `inspect_show` no modo `"compact"`, opcionalmente projetada por `fields`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Fluxos típicos de criação de show com 500+ cues usando `responseMode: "summary"` retornam pelo menos 70% menos caracteres JSON serializados (proxy determinístico de tokens) que o formato detalhado atual.
- **SC-002**: A leitura completa de um show com 1000+ cues via `inspect_show` com `format: "compact"` e `fields` tem payload pelo menos 60% menor que a leitura equivalente no formato JSON atual.
- **SC-003**: Um agente consegue aplicar atualizações individuais em 500 cues distintos em 1 única requisição via `update_cues(updates)`.
- **SC-004**: Um agente consegue inicializar e estruturar um show completo (show + camadas + áudios + coreografias iniciais) em 1 única requisição via `batch_execute`.
- **SC-005**: A suíte de testes automatizados cobre caminhos de sucesso, retrocompatibilidade legada, atomicidade de erros, limites máximos e bloqueio de recursão, sem regressões no contrato existente.
- **SC-006**: Nenhuma chamada legada (sem os novos parâmetros) muda de comportamento além do padrão documentado de `responseMode: "summary"` nas tools de escrita.

## Assumptions

- O usuário final direto da feature é o agente de IA cliente do MCP; a interface web do PyroLab não é tocada por esta feature (apenas o servidor MCP e sua documentação pública `pyrolab_mcp_spec.md`).
- `fields` é respeitado nos dois formatos: em `"compact"` define as colunas da tabela; em `"json"` filtra as propriedades de cada cue. Campo desconhecido é erro claro em ambos.
- A deduplicação de avisos no modo summary preserva a ordem de ocorrência e informa a contagem total mesmo quando truncada em 10 itens únicos.
- "ID de referência" no summary significa primeiro e último ID afetado na ordem da chamada (ex.: primeiro/último `cueId` criado ou alterado); tools sem IDs de cue (ex.: `manage_layer`) usam seu identificador natural equivalente.
- Ferramentas de leitura (`inspect_show`, `get_heatmap`, `inspect`/diagnóstico) dentro de um `batch_execute` retornam no modo solicitado pelo batch (`summary` → versão compacta quando existente, caso contrário o formato atual íntegro).
- A mudança de contagem de tools (20 → 21 com `batch_execute`) e a atualização das asserções de contagem nos testes são consequência mecânica registrada em FR-017/FR-018.
- `cueId` duplicado dentro de `updates` é sempre recusado atomicamente na validação (FR-006).
- Sem mudanças no formato `.fw`, na camada pura `src/show/` além do necessário para as novas operações, e nenhum impacto no app web 100% client-side — paridade da ponte local `127.0.0.1` preservada por herança do contrato existente.