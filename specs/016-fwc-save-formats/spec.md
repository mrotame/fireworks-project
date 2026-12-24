# Feature Specification: Salvamento em Dois Formatos — Projeto Simples (.fw) e Projeto Completo (.fwc)

**Feature Branch**: `016-fwc-save-formats`

> Nota de branch: a feature será desenvolvida em branch própria cortada de `main` (`016-fwc-save-formats`, cortada em 2026-12-24 de main @ `6217a15` — a feature anterior `015-burst-depth-explosion-scale` já foi MESCLADA em `main`; não há ponto de convergência de UI pendente: os controles de arquivo do menu `Arquivo ▾` estão intactos em main).

**Created**: 2026-12-24

**Status**: Draft

**Input**: User description: "Temos mais uma iteração do projeto. Dessa vez, precisamos criar um novo formato de arquivo. Ao salvarmos um projeto, devemos dar duas opções. Salvar projeto simples (.fw) e salvar projeto completo (.fwc)

O projeto completo, deve possuir os arquivos de audio dentro do arquivo salvo (.fwc). A ideia é que com um FWC, temos que apenas carregar o projeto, sem precisar importar as musicas tudo novamente. O arquivo vai ficar bem mais pesado, mas não tem problema.

O botão salvar vai continuar com duas funcionalidades.
1 - Em um projeto novo, que nunca foi salvo, ele vai perguntar qual vamos salvar.
2 - Em um projeto que já salvou uma vez, ele vai salvar por cima do arquivo anterior, usando o mesmo metodo escolhido da primeira vez
3 - Em um projeto carregado, ele vai salvar por cima do projeto aberto, utilizando o mesmo formato do arquivo aberto

O botão salvar como sempre vai perguntar o formato ao usuario e deixar o usuario escolher onde salvar"

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Escolha do formato no primeiro salvamento de um projeto novo (Priority: P1)

Hoje, "Salvar" em um projeto novo grava um `.fw` sem perguntar nada. Com esta feature, ao salvar um projeto que nunca foi salvo, o usuário escolhe entre **projeto simples (`.fw`)** e **projeto completo (`.fwc`)** antes de gravar. A escolha vale para os salvamentos seguintes do mesmo projeto: "Salvar" passa a sobrescrever o mesmo arquivo no mesmo formato, sem perguntar novamente. Para mudar de formato depois, o usuário usa "Salvar como…".

**Why this priority**: é o ponto de entrada de toda a feature — as regras 1 e 2 do pedido definem o fluxo de "Salvar" para o estado mais comum (projeto novo sendo construído) e garantem que a escolha feita uma vez não vire fricção recorrente.

**Independent Test**: criar um projeto novo com fogos e músicas no stash, acionar "Salvar" → o diálogo de formato aparece; escolher um formato → o arquivo é gravado com a extensão escolhida; acionar "Salvar" novamente → nenhum diálogo, o mesmo arquivo é sobrescrito no mesmo formato.

**Acceptance Scenarios**:

1. **Given** um projeto nunca salvo (novo ou carregado de outro estado e nunca gravado), **When** o usuário aciona "Salvar", **Then** o sistema apresenta a escolha entre "projeto simples (.fw)" e "projeto completo (.fwc)" antes de gravar qualquer arquivo.
2. **Given** o primeiro salvamento de um projeto foi concluído no formato escolhido, **When** o usuário aciona "Salvar" novamente (com ou sem edições no meio), **Then** o mesmo arquivo é sobrescrito mantendo o formato escolhido, sem novo diálogo de formato.
3. **Given** o diálogo de formato está aberto em um projeto novo, **When** o usuário cancela a escolha, **Then** nenhum arquivo é gravado e o projeto permanece inalterado (continua "nunca salvo").
4. **Given** um projeto salvo uma vez como `.fw`, **When** o usuário aciona "Salvar como…", escolhe `.fwc` em outro local e conclui, **Then** os dois arquivos existem de forma independente e o "Salvar" subsequente sobrescreve o `.fwc` (novo formato corrente do projeto).

---

### User Story 2 — Projeto completo (.fwc): abrir em qualquer lugar sem reimportar músicas (Priority: P1)

O projeto completo é um pacote autocontido: além de todo o estado autoral do show, ele leva dentro do arquivo o conteúdo das músicas do stash. Abrir um `.fwc` — na mesma máquina ou em outra — restaura o show e as músicas, permitindo reproduzir sem nenhuma importação manual. O usuário ciente de que o arquivo fica bem mais pesado ("não tem problema", segundo o pedido).

**Why this priority**: é o valor declarado da feature ("carregar o projeto sem precisar importar as músicas tudo novamente") e o motivo de existirem dois formatos em vez de um.

**Independent Test**: montar um show com N músicas no stash e blocos de áudio na timeline, salvar como `.fwc`, abrir o arquivo em uma sessão limpa do app (sem os arquivos de áudio originais disponíveis) → o stash exibe todos os itens e o show reproduz com áudio sem qualquer importação manual.

**Acceptance Scenarios**:

1. **Given** um show com músicas no stash salvo como `.fwc`, **When** o arquivo é aberto em outra máquina/instância do app, sem que os arquivos de áudio originais estejam disponíveis, **Then** todos os itens do stash são restaurados e o show pode ser reproduzido integralmente, sem nenhuma importação manual.
2. **Given** um projeto sem nenhuma camada de áudio, **When** salvo como `.fwc` e reaberto, **Then** o arquivo é válido e o show restaura normalmente (o formato completo não exige que existam músicas).
3. **Given** um `.fwc` aberto e editado (fogos, faixas, cortes de áudio), **When** o usuário aciona "Salvar", **Then** o arquivo aberto é sobrescrito em `.fwc` com o conteúdo atualizado, incluindo as músicas.

---

### User Story 3 — Projeto carregado mantém o formato do arquivo aberto (Priority: P1)

Quando o projeto vem de um arquivo aberto ("Abrir existente…", seletor do sistema ou arrastar-e-soltar sobre a janela), "Salvar" sobrescreve o arquivo aberto utilizando o mesmo formato dele — sem perguntar. Abrir um `.fwc` e salvar mantém `.fwc`; abrir um `.fw` e salvar mantém `.fw`.

**Why this priority**: é a regra 3 do pedido e protege o usuário de sobrescrever/acidentalmente converter o formato de um arquivo que ele escolheu abrir; completa o par com as regras 1–2 do fluxo de "Salvar".

**Independent Test**: abrir um `.fwc` existente → editar → "Salvar" → o mesmo arquivo é sobrescrito continuando `.fwc` (reabrindo confirma-se que nada foi perguntado e nenhuma extensão mudou). Repetir com um `.fw`.

**Acceptance Scenarios**:

1. **Given** um projeto carregado a partir de um arquivo `.fw`, **When** o usuário aciona "Salvar", **Then** o arquivo aberto é sobrescrito no formato `.fw`, sem diálogo de formato.
2. **Given** um projeto carregado a partir de um arquivo `.fwc`, **When** o usuário aciona "Salvar", **Then** o arquivo aberto é sobrescrito no formato `.fwc`, sem diálogo de formato, preservando as músicas embutidas.
3. **Given** um `.fw` legado (versões 1–9, gravado por versões anteriores do app — incluindo os que contêm músicas embutidas), **When** aberto, **Then** ele abre com o comportamento integralmente preservado hoje (nenhum arquivo existente pode ser invalidado pela feature).

---

### User Story 4 — "Salvar como…" sempre pergunta formato e destino (Priority: P2)

"Salvar como…" mantém-se como o caminho explícito para mudar de formato ou de local: em qualquer estado do projeto (novo, já salvo, carregado), ele pergunta o formato e deixa o usuário escolher onde salvar. A escolha feita em "Salvar como…" passa a ser o formato corrente do projeto para os "Salvar" seguintes.

**Why this priority**: deriva das regras 1–3 (é o mecanismo de mudança de formato quando "Salvar" já está "prendido" ao formato corrente); essencial, mas sem risco de dados e com fluxo mais simples.

**Independent Test**: em um projeto já salvo como `.fw`, acionar "Salvar como…" → o diálogo pergunta formato e destino; escolher `.fwc` em outro local → os dois arquivos coexistem e o próximo "Salvar" atinge o `.fwc`.

**Acceptance Scenarios**:

1. **Given** qualquer estado do projeto (nunca salvo, salvo uma vez ou carregado de arquivo), **When** o usuário aciona "Salvar como…", **Then** o sistema pergunta o formato (`.fw` ou `.fwc`) e permite escolher nome e local de destino, independentemente do formato corrente.
2. **Given** o usuário concluiu um "Salvar como…" com formato diferente do corrente, **When** aciona "Salvar" em seguida, **Then** o arquivo visado é o do novo "Salvar como…" e no formato recém-escolhado (FR-008).

---

### Edge Cases

- **`.fw` legado com músicas embutido colide com a regra 3**: se o formato simples passar a não embutir áudio (pendente de Q1), abrir um `.fw` legado gravado pela versão atual (que contém músicas) e acionar "Salvar" faria a regra 3 ("mesmo formato do arquivo aberto") descartar as músicas do arquivo. [NEEDS CLARIFICATION: Q3 — seguir a regra literalmente (sem aviso), perguntar/avisar antes de descartar, ou detectar o formato pelo conteúdo do arquivo em vez da extensão?]
- **Projeto sem camada de áudio**: `.fw` e `.fwc` tendem a ter conteúdo equivalente; a escolha de formato continua sendo oferecida nos diálogos (sem caso especial), e ambos os arquivos são válidos.
- **Fallback de download do navegador** (seletor de arquivo do sistema indisponível/bloqueado): o arquivo gravado MUST preservar a extensão do formato escolhido — hoje o fallback força `.fw` em todos os casos (`src/main.ts:1824-1827`); com dois formatos, um `.fwc` não pode ser renomeado para `.fw`.
- **Arquivo `.fwc` muito pesado**: peso elevado é aceito pelo usuário ("vai ficar bem mais pesado, mas não tem problema"); nenhum novo limite de tamanho é introduzido além da allowlist de formatos de áudio vigente (feature 014).
- **Permissão de escrita revogada** em sobrescrita via arquivo do sistema: o comportamento atual de fallback para download do navegador permanece válido (já existe no "Salvar" de hoje).
- **Arquivo `.fwc` corrompido/incompatível**: recusa com mensagem estruturada em pt-BR, no padrão já usado para `.fw` inválido.
- **Arrastar-e-soltar de `.fwc` sobre a janela do planejador**: deve abrir como o "Abrir existente…" comum, incluindo a confirmação de descarte de alterações não salvas quando o projeto estiver sujo.
- **Abrir um `.fw` simples cujos itens de áudio não tenham conteúdo embutido** (consequência de Q1=A, se escolhida): os itens aparecem no stash aguardando arquivo; reimportar pelo mesmo nome original restaura conteúdo e blocos (identidade por nome e reajuste de duração — regras da feature 014).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O app MUST oferecer dois formatos de salvamento de projeto, distintos por extensão e nome amigável: "projeto simples" (`.fw`) e "projeto completo" (`.fwc`).
- **FR-002**: O projeto completo (`.fwc`) MUST conter o conteúdo binário de todos os assets de áudio do show, de modo que abri-lo — na mesma ou em outra máquina — restaure o stash de músicas e permita reproduzir o show sem nenhuma importação manual.
- **FR-003**: O projeto simples (`.fw`) MUST [NEEDS CLARIFICATION: Q1 — a verificação de premissa (Assunções) mostra que o `.fw` do app web JÁ embute áudio hoje (feature 014). Definir se o `.fw` passa a ser leve, sem bytes de áudio embutidos (estrutura/blocos de áudio preservados; música recolocada via reimportação pelo nome original), ou se a distinção simples/completo deve ser outra. A resposta molda FR-002/FR-010, os cenários de US1–US3 e o edge case legado.]
- **FR-004**: Em um projeto nunca salvo, acionar "Salvar" MUST apresentar a escolha entre os dois formatos antes de gravar; cancelar a escolha MUST abortar o salvamento sem gravar arquivo nem alterar o projeto.
- **FR-005**: Após o primeiro salvamento concluído, "Salvar" MUST sobrescrever o mesmo arquivo mantendo o formato escolhido, sem perguntar novamente.
- **FR-006**: Em um projeto carregado a partir de um arquivo, "Salvar" MUST sobrescrever o arquivo aberto utilizando o mesmo formato dele.
- **FR-007**: "Salvar como…" MUST, em qualquer estado do projeto, perguntar o formato e permitir ao usuário escolher nome e local de destino.
- **FR-008**: O formato escolhido em "Salvar como…" MUST tornar-se o formato corrente do projeto, usado nos "Salvar" subsequentes (FR-005) até uma nova mudança de formato. *(derivado — comportamento padrão de editores; não explicitado no pedido)*
- **FR-009**: "Abrir existente…", o seletor de arquivos do sistema e o arrastar-e-soltar sobre a janela do planejador MUST aceitar tanto `.fw` quanto `.fwc`.
- **FR-010**: Abrir um `.fwc` MUST restaurar 100% do estado autoral do show (camadas, faixas, fogos, cortes e seeds, configurações, câmera etc.) incluindo as músicas, sem reimportação — paridade com a garantia de restauração já válida hoje para `.fw` gravados pelo app web.
- **FR-011**: Todo arquivo `.fw` legado (versões 1 a 9) MUST continuar sendo aberto com comportamento integralmente preservado; a feature NÃO pode invalidar, rejeitar ou alterar o conteúdo de arquivos existentes.
- **FR-012**: O nome de arquivo sugerido (derivado do título do show) MUST acompanhar a extensão do formato escolhido, tanto no seletor do sistema quanto no fallback de download do navegador.
- **FR-013**: A superfície MCP local (`open_fw_show`, `save_fw_show`, bridge ao vivo e catálogo) MUST [NEEDS CLARIFICATION: Q2 — hoje o MCP só aceita extensão `.fw` (recusaria `.fwc`) e o round-trip em disco perde áudio nos dois sentidos: gravação sem bytes e leitura descartando-os. Definir se esta iteração inclui paridade `.fwc` no MCP, correção do round-trip de áudio, ambos, ou nenhum.]

### Key Entities *(include if feature involves data)*

- **Formato de salvamento (escolha do usuário)**: alternativas "projeto simples" (`.fw`) e "projeto completo" (`.fwc`); determina se as músicas viajam dentro do arquivo. Todo projeto carrega um formato corrente na sessão de edição: inexistente (nunca salvo), o escolhido no primeiro salvamento/"Salvar como…", ou o herdado do arquivo aberto.
- **Arquivo de projeto**: artefato em disco com uma das duas extensões; transporta o estado autoral do show e, no formato completo, o conteúdo das músicas.
- **Item de áudio (stash)**: música importada pelo usuário; identidade por nome original do arquivo (feature 014); possui conteúdo binário que pode ou não viajar dentro do arquivo conforme o formato.
- **Bloco de áudio**: trecho de música posicionado em faixa de camada de áudio; referencia um item do stash; sua estrutura é independente do formato de salvamento (preservada nos dois formatos).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos primeiros salvamentos de projetos nunca-salvos, o diálogo de formato é apresentado; em 100% dos salvamentos subsequentes do mesmo projeto, nenhum diálogo é apresentado e o arquivo/formato corrente é preservado.
- **SC-002**: Abrir um `.fwc` contendo N músicas restaura 100% do stash e permite reproduzir o show sem qualquer importação manual, em 100% das tentativas testadas — inclusive abrindo o arquivo em outra máquina/instância, sem os arquivos de áudio originais.
- **SC-003**: Sobrescrever um arquivo aberto preserva o formato dele em 100% dos casos (reabrir após salvar confirma a mesma extensão e o mesmo tipo de conteúdo).
- **SC-004**: "Salvar como…" pergunta formato e destino em 100% das execuções, e o formato escolhido é o utilizado no "Salvar" seguinte em 100% das execuções.
- **SC-005**: Todo arquivo `.fw` legado (versões 1–9) abre com resultado idêntico ao comportamento atual — nenhum teste de retrocompatibilidade regrediu.
- **SC-006**: O ciclo salvar→abrir de um projeto com áudio preserva 100% do estado autoral e das músicas, sem tempo de abertura perceptivelmente pior que o comportamento atual para arquivos de tamanho comparável.

## Assumptions

- **Premissa verificada em código (2026-12-24)**: o `.fw` gravado pelo app web JÁ embute os bytes crus das músicas desde a feature 014 (`.fw` v8+), e abrir um `.fw` restaura o áudio sem reimportação (`handleOpenFile` em `src/main.ts` decodifica e faz cache dos buffers; round-trip coberto por teste em `tests/unit/fw-format.test.ts`; garantia explícita na US3 da spec 014). A experiência de "ter que reimportar as músicas" hoje ocorre apenas quando o arquivo é gravado pela superfície MCP: `saveFwFileToDisk` codifica sem os blobs (`src/mcp/FwFileAccess.ts:177`), `readFwFileFromDisk` descarta os bytes ao ler (`decodeFwFile`, `src/mcp/FwFileAccess.ts:98`) e o bridge também (`src/ui/McpBridgeClient.ts:360,439`). As perguntas Q1/Q2 desta spec decorrem dessa constatação.
- **Impacto MCP declarado explicitamente**: as ferramentas `open_fw_show`/`save_fw_show` restringem caminhos à extensão `.fw` (`src/mcp/FwFileAccess.ts:43-48`) e recusariam `.fwc`; o escopo desta iteração na superfície MCP (tools, bridge, catálogo) está pendente de Q2 (FR-013).
- Allowlist de formatos de áudio inalterada (MP3/WAV/OGG/M4A/AAC/FLAC — feature 014); nenhum novo limite de tamanho por arquivo é introduzido (peso maior do `.fwc` é aceito pelo usuário no próprio pedido).
- A memória de formato ("mesmo método escolhido da primeira vez") vale dentro da sessão de edição do projeto; fora dela, o formato é determinado pelo arquivo aberto (regra 3) ou perguntado no primeiro salvamento (regra 1). A escolha de formato não é estado autoral do show (não participa de undo/clipboard).
- Se Q1 resultar em `.fw` leve (sem áudio embutido): camadas, faixas e blocos de áudio e os metadados dos itens (nome original, formato, duração) são preservados na estrutura do arquivo, e a reimportação pelo mesmo nome original religa conteúdo aos itens/blocos (identidade por nome da feature 014, com reajuste de duração) — *(derivado, pendente de Q1/Q3)*.
- Interfaces em pt-BR no estilo minimalista/discreto atual; os diálogos de formato reutilizam os padrões de overlay/confirm já existentes no app.
- Feature anterior (015) mesclada em `main`; nenhum ponto de convergência de UI pendente — o menu `Arquivo ▾` (`Novo`, `Abrir existente…`, `Salvar`, `Salvar como…`, `Configurações…`) está intacto em main e é o ponto de acoplamento desta feature.