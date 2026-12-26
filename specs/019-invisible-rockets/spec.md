# Feature Specification: Foguetes Invisíveis em Ascensão

**Feature Branch**: `019-invisible-rockets` (a ser cortada de `main` na fase de implementação)

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Preciso de uma opção nas configurações do projeto para deixar os foguetes invisíveis. A ideia é ver apenas as explosões, sem ver os foguetes"

## Clarifications

### Session 2026-12-26

- Q1 (FR-001, FR-003): Com a opção ativada, o que acontece com o áudio da subida? → A: C — duas opções independentes nas Configurações do projeto: uma para suprimir o visual da ascensão e outra para silenciar o áudio de subida/morteiro.
- Q2 (FR-002): Além do corpo e do rastro, o que mais some na ascensão? → A: A — tudo da fase de subida: foguete, rastro E clarão/local de disparo na base; o fogo explode "do nada".
- Q3 (FR-002): Com a opção visual ativada, fumaça de disparo, luz dinâmica da ascensão (nuvens/areia/mar) e reflexo da subida na água também devem ser suprimidos? → A: A — suprimir todo efeito visual da ascensão (corpo, rastro, clarão de disparo, fumaça de lançamento, luz dinâmica da subida e reflexo da subida na água), mantendo intactos os efeitos da explosão.
- Q4 (FR-003): Como o efeito `Mine` (jato cônico na base, sem fase de ascensão) deve se comportar com as opções ativadas? → A: A — manter o `Mine` totalmente inalterado (visual e áudio contínuo do jato), pois não possui fase de ascensão.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ver apenas as explosões, sem os foguetes subindo (Priority: P1)

O usuário monta um show com vários fogos e, ao assistir (Play Preview ou Play Show), não quer ver a fase de subida — nem o rastro dos foguetes atravessando o céu, nem o clarão do disparo na base. Ele ativa uma opção nas Configurações do projeto e passa a ver apenas os clarões, as estrelas e a fumaça das explosões: cada fogo explode "do nada", no ponto e no tempo corretos. Uma segunda opção independente permite silenciar também o áudio de subida/morteiro, mantendo os sons de explosão.

**Why this priority**: É o valor central pedido pelo usuário: a experiência de "só explosões". Sem isso a feature não existe.

**Independent Test**: Criar um show com 3+ fogos, ativar as opções e rodar Play Preview/Play Show: nenhum rastro de subida nem clarão de disparo deve aparecer e todas as explosões devem ocorrer nos mesmos pontos e tempos do show sem as opções; com o áudio de subida silenciado, apenas os sons de explosão são ouvidos.

**Acceptance Scenarios**:

1. **Given** um show com fogos em camadas visíveis, **When** o usuário ativa a opção visual nas Configurações do projeto e roda Play Preview, **Then** nenhuma ascensão/rastro/clarão de disparo é renderizada e cada fogo detona exatamente onde e quando detonaria sem a opção.
2. **Given** as opções ativadas, **When** o usuário roda Play Show (apresentação em tela cheia), **Then** o céu mostra apenas clarão, partículas, luz e fumaça das explosões — sem foguetes nem disparos visíveis.
3. **Given** a opção de áudio de subida ativada (independentemente da visual), **When** o usuário roda qualquer modo de reprodução, **Then** nenhum som de morteiro/subida é emitido e os sons de explosão permanecem inalterados.
4. **Given** ambas as opções desativadas (padrão), **When** o usuário roda qualquer modo de reprodução, **Then** o comportamento é idêntico ao atual (foguetes visíveis na subida, áudio de morteiro presente).

---

### User Story 2 - A opção acompanha o projeto salvo (Priority: P2)

O usuário configura as opções, salva o show em `.fw` e, ao reabrir o arquivo (em qualquer sessão/máquina), as preferências continuam ativas. Shows salvos antes da existência desta feature abrem normalmente, com ambas as opções desativadas por padrão.

**Why this priority**: Sem persistência, as preferências se perdem a cada salvar/abrir e a feature vira um ajuste descartável.

**Independent Test**: Ativar as opções, salvar `.fw`, fechar e reabrir o arquivo: as opções devem continuar ativas. Abrir um `.fw` antigo (pré-feature): abre sem erros com as opções desativadas.

**Acceptance Scenarios**:

1. **Given** as opções ativadas, **When** o usuário salva o show e o reabre, **Then** ambas permanecem ativas, cada uma com seu próprio estado.
2. **Given** um show `.fw` gravado antes desta feature (v1–v9), **When** o usuário o abre, **Then** o arquivo é carregado sem erros e as opções aparecem desativadas (comportamento clássico).
3. **Given** as opções ativadas, **When** o usuário entra no Modo Teste, **Then** as opções são respeitadas (foguetes invisíveis e áudio de subida silenciado), assim como o projeto já respeita a profundidade padrão dele.

---

### User Story 3 - Paridade com automação via MCP (Priority: P3)

Usuários que operam o PyroLab pelo servidor MCP local conseguem criar shows, alternar as duas opções (visual e áudio de subida) e inspecionar seus estados efetivos pelas mesmas ferramentas usadas para as demais configurações do projeto (`create_show`, `update_show_settings`, `inspect_show`), com a ponte ao vivo 127.0.0.1 sincronizada.

**Why this priority**: Convenção consolidada do repositório — toda configuração de projeto tem paridade web + MCP; não bloqueia o valor principal (US1/US2) mas completa o escopo.

**Independent Test**: Via MCP: criar show com as opções ativadas, inspecionar e confirmar que os estados efetivos reportados refletem as opções; alterná-las por `update_show_settings` e confirmar efeito na reprodução.

**Acceptance Scenarios**:

1. **Given** um show criado via MCP, **When** o usuário alterna as opções por `update_show_settings`, **Then** os valores são aceitos, persistem no show e são refletidos pelo `inspect_show`.
2. **Given** as opções ativadas via MCP, **When** a ponte ao vivo sincroniza com o navegador, **Then** o estado espelhado inclui as preferências.

---

### Edge Cases

- **Mine**: o jato de base não tem fase de ascensão — nenhuma das opções altera seu comportamento visual; o áudio contínuo do jato (`onMineLaunch`) NÃO é considerado som de subida e permanece inalterado mesmo com a opção de áudio ativada.
- **Opções independentes**: ativar apenas uma (só visual ou só áudio) deve funcionar isoladamente, sem efeito colateral sobre a outra.
- **Opção alternada durante reprodução**: a mudança passa a valer imediatamente para os próximos lançamentos, sem exigir reabrir o show.
- **Scrubbing da timeline / pausa**: a opção visual afeta apenas a renderização da subida; a reconstrução determinística (seek) permanece intacta — pausar/avaliar não pode corromper explosões. O silenciamento de áudio também não pode atrasar ou adiantar sons de explosão já agendados.
- **Guia de trajetória e marcadores no Planejador**: são auxílios de edição (2D projetado), não fazem parte da "ascensão" exibida na reprodução — permanecem visíveis durante a edição com as opções ativadas.
- **Shows vazios / só áudio**: as opções não têm efeito sobre conteúdo inexistente e não podem gerar erro nem toast.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer nas Configurações do projeto (`Configurações…`) DUAS opções independentes, ambas desativadas por padrão: (a) ocultar os foguetes durante a ascensão ("ver apenas as explosões" — visual) e (b) silenciar o áudio de subida/morteiro (acústico).
- **FR-002**: Com a opção visual ativada, o sistema MUST não renderizar NENHUM elemento da fase de subida — corpo do foguete, rastro luminoso, clarão/local de disparo na base, fumaça de lançamento, luz dinâmica da ascensão (no céu, nuvens, areia ou mar) e reflexo da subida na água — no Play Preview, no Play Show e no Modo Teste, mantendo intactas a detonação (clarão da explosão, estrelas, luz, fumaça e reflexo da explosão) no ponto e no tempo corretos.
- **FR-003**: Com a opção de áudio ativada, o sistema MUST suprimir os eventos sonoros de subida/morteiro de cada lançamento, mantendo inalterados os sons de explosão, o jato contínuo do `Mine` e a sincronia acústica das explosões. As duas opções MUST funcionar isoladamente (ativar uma não afeta a outra).
- **FR-004**: Tempos de subida definidos por cue, seeds, trajetórias, balanço e toda a simulação MUST permanecer inalterados com qualquer combinação das opções — ambas afetam apenas apresentação (renderização e áudio), nunca a coreografia.
- **FR-005**: As duas opções MUST persistir com o projeto ao salvar/abrir arquivos `.fw`, com retrocompatibilidade integral: arquivos v1–v9 abrem sem erros com ambas desativadas por padrão.
- **FR-006**: As opções MUST afetar todos os modos de reprodução que respeitam as configurações do projeto (Play Preview, Play Show e Modo Teste), sem alterar o determinismo: para o mesmo show e seeds, as explosões acontecem nos mesmos instantes e posições com ou sem as opções.
- **FR-007**: Alternar qualquer das opções MUST ter efeito imediato nos próximos lançamentos durante reprodução/edição, sem reiniciar o show.
- **FR-008**: As opções MUST permanecer fora dos auxílios de edição do Planejador: marcadores 2D, guias de trajetória e alças continuam visíveis conforme o comportamento atual, independentemente das opções.
- **FR-009**: As ferramentas MCP `create_show` e `update_show_settings` MUST aceitar as duas opções (com valor padrão preservando o clássico quando ausentes) e o `inspect_show` MUST reportar seus estados efetivos; a ponte ao vivo 127.0.0.1 MUST sincronizá-las com paridade com o app web.
- **FR-010**: Alternar qualquer das opções MUST ser registrada no histórico de undo do mesmo modo das demais configurações de projeto (alteração e restauração via Desfazer).

### Key Entities

- **Configurações do Projeto (ShowSettings)**: agrupa as preferências do show; ganha DOIS campos booleanos independentes — "ocultar ascensão dos foguetes" (visual) e "silenciar áudio de subida" (acústico); ausentes/falsos = clássico.
- **Fase de Ascensão (rocket ascent)**: período entre o lançamento e a detonação de cada foguete — os elementos que as opções suprimem: corpo, rastro, clarão de disparo, fumaça de lançamento, luz dinâmica da subida e reflexo na água (visual) e som de morteiro/subida (acústico).
- **Arquivo `.fw`**: contêiner de persistência do show; as duas opções passam a ser parte do estado autoral salvo, sem quebrar a leitura de versões anteriores.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com a opção visual ativada, 0% dos quadros de uma reprodução de show contendo apenas fogos convencionais exibem rastro, corpo, clarão/fumaça de disparo, luz dinâmica da subida ou reflexo da ascensão na água, e 100% das explosões ocorrem nos mesmos instantes (tolerância de 1 quadro) e posições que sem a opção.
- **SC-002**: Com a opção de áudio ativada, 0 eventos sonoros de morteiro/subida são emitidos em uma reprodução completa, e 100% das explosões mantêm som, timbre e sincronia idênticos aos sem a opção.
- **SC-003**: 100% dos shows salvos com as opções ativadas reabrem com ambas ativas; 100% dos `.fw` legados (v1–v9) abrem sem erro com as opções desativadas.
- **SC-004**: Um usuário consegue localizar e ativar as opções em menos de 15 segundos a partir do menu `Arquivo ▾ → Configurações…`, sem ler documentação.
- **SC-005**: Alternar as opções não introduz degradação perceptível de desempenho: reprodução com as opções ativadas sustenta a mesma taxa de quadros (sem queda > 5%) da configuração clássica em um show de teste padrão.
- **SC-006**: Via MCP, 100% das operações de alternar/criar/inspecionar as duas opções retornam sucesso e o estado reportado por inspeção confere com o definido.

## Assumptions

- O escopo acústico cobre os sons de subida/morteiro dos foguetes convencionais; o jato contínuo do `Mine` não é som de subida e permanece inalterado (confirmado em Q4).
- Padrão desativado preserva o comportamento clássico bit a bit (mesma política das features 010/015 para novos campos de projeto).
- A persistência segue a receita estabelecida de extensão do `.fw` (nova versão do formato com tabela/bit-flag apêndice, leitura legada intacta); a decisão final de número de versão fica para a fase de planejamento.
- O Modo Teste respeita as configurações efetivas do projeto (mesma política da profundidade padrão da feature 010), portanto herda as duas opções.
- Paridade MCP incluída por convenção consolidada do repositório (usuário costuma validar impacto em ambas as superfícies: app web e `src/mcp/`).
- Stack note: no momento desta spec a branch `018-fix-cloud-lighting-seams` ainda não foi mesclada; os artefatos desta feature ficam não commitados até a branch `019-invisible-rockets` ser cortada de `main` na implementação.