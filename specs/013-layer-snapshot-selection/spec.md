# Feature Specification: Painel Vertical de Camadas com Miniatura Visual, Controles estilo Photoshop e Seleção Explícita

**Feature Branch**: `013-layer-snapshot-selection` (criada a partir de `012-clipboard-layer-tabs` em 2026-12-23 — a 012 ainda não foi mesclada em `main` e esta feature retrabalha diretamente seus artefatos: a barra de camadas e o gatilho do `Ctrl+C` de camada inteira)

**Instrução de Branch**: TODO o desenvolvimento desta feature DEVE acontecer na branch `013-layer-snapshot-selection`. Não implementar nem commitar código da feature diretamente na `main`; esta spec e seus artefatos derivados (plano, tarefas, checklists, contratos) pertencem a essa branch.

**Created**: 2026-12-23

**Updated**: 2026-12-23 (revisão de layout e controles: painel vertical à direita da timeline, cartões em duas linhas no estilo compacto com groove-miniatura largo e controles de camada inspirados em Photoshop/Illustrator — ocultar no preview, desativar no preview+show, deletar vermelho com confirmação e opções `⋮`)

**Status**: Draft

**Input**: User description: "Temos uma mudança a fazer. 1 - O modo de camadas está funcionando como abas. Mas não era no sentido literal. Eu queria que as camadas fossem visualmente igual as faixas, num painel vertical à direita da timeline (Faixa 1/2/3 à esquerda, blocos no centro, divisor vertical, Camadas empilhadas à direita com '+' no topo). Cada camada como um cartão compacto com o nome e controles no topo (olhinho para ocultar do preview, botão de desativar que remove do preview e do show, lixeira vermelha com confirmação para deletar, botão de opções com 3 pontinhos) — estilo Photoshop/Illustrator — e abaixo um groove escuro com a miniatura visual da timeline para identificação rápida. E o ctrl+c da camada toda exige seleção explícita da camada (modelo pasta do Windows): clicar na camada destaca e limpa seleção de elementos; clicar fora ou selecionar elemento desseleciona a camada e o ctrl+c não copia mais ela."

## Clarifications

### Session 2026-12-23

- Q1 (FR-006, FR-009): Quando o usuário clica no cartão de uma camada tendo elementos já selecionados na timeline, a seleção de elementos deve ser limpa para que o `Ctrl+C` seguinte copie a camada (analogia pasta do Windows)? → A: Sim — clicar na camada é exclusivo: limpa a seleção de elementos, destaca a camada e o `Ctrl+C` seguinte copia a camada inteira.
- Q2 (FR-002): Ao mudar a duração total do show (configurações do projeto), as miniaturas das camadas devem reescalar imediatamente para o novo eixo de tempo global? → A: Sim — a miniatura reflete sempre o eixo global vigente e reescala quando a duração do show muda.
- Q3 (FR-001, FR-014..FR-017): Qual é o layout exato do sistema de camadas e quais controles cada camada exibe? → A: Painel **vertical** `Camadas` acoplado à **direita da timeline** (separado por divisor vertical, com cabeçalho `Camadas` + botão `+`). Cada camada é um cartão em duas linhas: topo com nome + 4 ícones estilo Photoshop/Illustrator (**olhinho** = ocultar só do preview; **desativar/power** = remover do preview e do show; **lixeira vermelha** = deletar com confirmação; **`⋮` 3 pontinhos** = menu de opções); linha inferior com groove escuro largo contendo a miniatura visual do conteúdo temporal da camada.
- Q4 (FR-014, FR-015): Como ficam separados "Ocultar" (só preview) e "Desativar" (preview + show)? → A: **Desativar** reutiliza `ShowLayer.visible` (já persistido no `.fw` v7: quando `false`, não renderiza nem dispara na apresentação). **Ocultar no preview** é estado transitório de UI (`previewHiddenLayerIds`), removendo a camada apenas do preview do editor (céu 3D/marcadores no Planejador e Modo Teste), sem afetar o show salvo nem a apresentação (`play-show`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Painel vertical de camadas com miniatura visual (Priority: P1)

O usuário trabalha em um show com várias camadas no Planejador. Em vez de abas horizontais só com texto (012), a área de camadas passa a ser um **painel vertical acoplado à direita da timeline**, separado por um divisor vertical das faixas (`Faixa 1`, `Faixa 2`, ...) e da grade temporal. No topo do painel ficam o título `Camadas` e o botão `+` para criar nova camada. Cada camada é exibida como um cartão compacto em duas linhas: no topo, o nome e os botões rápidos de ação; embaixo, uma **miniatura visual (snapshot)** em groove escuro ocupando toda a largura do cartão, com barras arredondadas coloridas posicionadas proporcionalmente no eixo de tempo global do show. O usuário identifica instantaneamente "qual camada é qual" (densa no fim, rasteira no início, esparsa, vazia) sem precisar ativar uma por uma. A miniatura acompanha edições em tempo real.

**Why this priority**: corrige diretamente o formato pedido pelo usuário (painel vertical igual às faixas, não abas horizontais) e resolve a dor de identificação rápida entre muitas camadas com leitura visual instantânea.

**Independent Test**: montar um show com 5+ camadas de conteúdos distintos; confirmar que o painel vertical `Camadas` aparece acoplado à direita da timeline com `+` no topo; confirmar que cada cartão exibe nome + groove-miniatura largo coerente com seu conteúdo; editar elementos (mover/criar/excluir/desfazer) e confirmar atualização imediata da miniatura correspondente; confirmar estados visualmente distintos para camada vazia, oculta no preview e desativada.

**Acceptance Scenarios**:

1. **Given** um show com 5 camadas de conteúdos visivelmente distintos, **When** o usuário observa o Planejador sem clicar em nada, **Then** o painel vertical `Camadas` à direita da timeline exibe os 5 cartões empilhados verticalmente, cada um com nome na linha superior e miniatura em groove escuro largo na linha inferior refletindo posição e cor dos elementos.
2. **Given** elementos distribuídos entre 0s e 60s de um show, **When** a miniatura de uma camada é renderizada, **Then** cada elemento aparece como uma barra arredondada posicionada proporcionalmente no eixo de tempo global do show (mesma correspondência horizontal da timeline) e com largura proporcional à sua duração.
3. **Given** a camada ativa "Final", **When** o usuário move/cria/exclui um elemento ou desfaz a ação, **Then** a miniatura de "Final" reflete o novo estado imediatamente após a ação concluir (nenhum snapshot desatualizado).
4. **Given** uma camada sem elementos, **When** renderizada no painel, **Then** sua miniatura exibe o groove escuro vazio (sem marcas), claramente distinguível de uma camada com conteúdo.
5. **Given** uma camada com mais camadas do que cabem na altura do painel, **When** o usuário navega ou cria nova camada, **Then** o painel vertical oferece scroll vertical suave e faz auto-scroll até a camada ativa/selecionada.
6. **Given** edições vindas de outro meio (colagem em lote, coreografia, ponte MCP/bridge, abertura de `.fw`), **When** concluídas, **Then** as miniaturas das camadas afetadas também refletem o estado novo.
7. **Given** um show com duração total de 60s e camadas com miniaturas renderizadas, **When** o usuário altera a duração total do show nas configurações do projeto (ex.: para 120s), **Then** as miniaturas de todas as camadas reescalam imediatamente para o novo eixo global (as barras mantêm a posição temporal real dos elementos).

---

### User Story 2 - Seleção explícita de camada no `Ctrl+C`, no modelo de pasta do Windows (Priority: P1)

Hoje (012), com nenhum elemento selecionado, o `Ctrl+C` copia a camada ativa inteira — o usuário pode copiar uma camada sem perceber. Com esta feature, a cópia de camada inteira exige seleção explícita da camada, como selecionar uma pasta no Windows: o último clique ter sido na camada. Clicar em um cartão de camada a destaca (seleciona e a torna ativa) e limpa qualquer seleção de elementos. Clicar em outro lugar (área vazia da timeline, céu/palco, qualquer outro ponto da interface) ou selecionar um elemento (bloco) desseleciona a camada — o cartão perde o destaque e volta à borda discreta — e o `Ctrl+C` deixa de copiá-la. Com nada selecionado (nem elemento, nem camada), o `Ctrl+C` não copia nada e dá um retorno informativo discreto. O conteúdo da cópia de camada inteira e o comportamento do `Ctrl+V` permanecem exatamente como na 012.

**Why this priority**: elimina a cópia acidental/inesperada de camada inteira e torna o alvo do `Ctrl+C` explícito e previsível, seguindo a analogia direta do usuário (pasta no Windows).

**Independent Test**: (a) clicar em um cartão de camada → destaque; `Ctrl+C` sem elementos selecionados → copia camada inteira; `Ctrl+V` → nova camada idêntica após a ativa. (b) clicar em área vazia → camada desseleciona (borda discreta), permanece ativa; `Ctrl+C` → nada copiado + toast informativo discreto. (c) clicar num bloco → elemento selecionado, camada desselecionada; `Ctrl+C` → copia o(s) elemento(s). (d) `Esc`/clique fora → limpa seleção; abrir `.fw` → nada selecionado.

**Acceptance Scenarios**:

1. **Given** nenhum elemento selecionado, **When** o usuário clica no cartão da camada "Final", **Then** "Final" torna-se a camada ativa e fica visualmente destacada (selecionada), e um `Ctrl+C` em seguida copia a camada inteira com o toast existente ("Camada 'Final' copiada.").
2. **Given** a camada "Final" selecionada (e ativa), **When** o usuário clica em uma área vazia da timeline (ou em qualquer outro lugar fora do painel de camadas), **Then** a camada é desselecionada — o cartão perde o destaque e volta à borda discreta — mas permanece como camada ativa (sua timeline continua exibida), e um `Ctrl+C` em seguida não copia nada, exibindo feedback discreto.
3. **Given** a camada selecionada, **When** o usuário clica em um bloco (elemento), **Then** o bloco torna-se selecionado como elemento (comportamento 012), a camada é desselecionada, e o `Ctrl+C` passa a copiar o(s) elemento(s) selecionado(s) — nunca a camada.
4. **Given** nada selecionado (sem elementos e sem camada), **When** o usuário pressiona `Ctrl+C`, **Then** nada é gravado na área de transferência e um aviso discreto (não bloqueante) informa que não há conteúdo selecionado para copiar.
5. **Given** a camada "Abertura" ativa e selecionada, **When** o usuário pressiona `Ctrl+PageDown` (ou clica nas setas de navegação), **Then** a próxima camada torna-se ativa E selecionada (o destaque acompanha a navegação).
6. **Given** uma camada selecionada, **When** o usuário pressiona `Esc`, **Then** a seleção de camada é limpa (juntamente com qualquer seleção de elementos, conforme 012), e o `Ctrl+C` volta ao caso "nada selecionado".
7. **Given** uma camada foi copiada (cenário 1), **When** o usuário cola com `Ctrl+V`, **Then** o resultado é o mesmo da 012: nova camada independente criada após a camada ativa, com todas as faixas, elementos e configurações e identificadores regenerados; a camada de origem permanece intacta.
8. **Given** elementos selecionados na timeline de uma camada, **When** o usuário clica no cartão de uma camada (a ativa ou outra), **Then** a seleção de elementos é limpa, a camada clicada torna-se ativa E destacada (selecionada), e um `Ctrl+C` em seguida copia a camada inteira — não os elementos antes selecionados.

---

### User Story 3 - Controles rápidos estilo Photoshop/Illustrator por camada (Priority: P1)

No topo de cada cartão de camada, ao lado do nome, o usuário dispõe de uma barra compacta de 4 ícones claros e familiares de softwares criativos (Photoshop/Illustrator):

1. **Ocultar (olhinho)** — remove a camada **apenas do preview** (não renderiza fogos/marcadores dessa camada no preview do Planejador/Modo Teste), **mantendo-a ativa no show/apresentação (`play-show`)**. Ícone cortado em destaque âmbar suave quando oculta.
2. **Desativar (power)** — remove a camada **do preview E do show/apresentação** (`ShowLayer.visible = false`; cues não disparam em nenhum modo). Cartão inteiro esmaecido com badge discreto de desativada.
3. **Deletar (lixeira vermelha)** — ícone em vermelho discreto (mais vívido no hover); ao clicar, **exige confirmação explícita** antes de remover a camada (desabilitado se for a única camada restante). Suporta `Ctrl+Z` (undo) após confirmar.
4. **Opções (`⋮` — 3 pontinhos)** — abre o menu contextual completo da camada (Renomear, Duplicar, Ocultar/Mostrar no preview, Desativar/Ativar no show, Excluir…).

**Why this priority**: é pedido explícito do usuário para aproximar o painel da ergonomia de Photoshop/Illustrator, evitando erros caros (excluir sem confirmação ou confundir "esconder no preview" com "tirar do show final").

**Independent Test**: em um show com 3 camadas: (a) clicar no **olhinho** de uma camada → fogos somem do preview do Planejador, ícone fica cortado em âmbar, mas no `play-show` a camada continua disparando normalmente; (b) clicar no botão **desativar (power)** → fogos somem do preview **e** não disparam no `play-show`, cartão fica esmaecido e persiste após salvar/reabrir `.fw`; (c) clicar na **lixeira vermelha** → abre confirmação; cancelar mantém a camada intacta; confirmar remove a camada e `Ctrl+Z` restaura; quando resta apenas 1 camada, a lixeira fica desabilitada; (d) clicar em **`⋮`** → abre o menu com as opções esperadas e cada ação executa corretamente.

**Acceptance Scenarios**:

1. **Given** uma camada visível no preview e ativa no show, **When** o usuário clica no ícone **olhinho (Ocultar)**, **Then** os elementos dessa camada deixam de aparecer no preview do editor, o ícone vira olho cortado em destaque âmbar suave, o cartão recebe esmaecimento leve e badge `"oculta"`, e no Modo Apresentação (`play-show`) a camada **continua disparando normalmente**.
2. **Given** uma camada ativa, **When** o usuário clica no ícone **power (Desativar)**, **Then** a camada fica desativada (`visible = false`), não renderiza no preview **nem** dispara no `play-show`, o cartão inteiro esmaece com badge `"desativada"`, e esse estado é persistido no `.fw` v7.
3. **Given** um show com 2 ou mais camadas, **When** o usuário clica na **lixeira vermelha** de uma camada, **Then** uma confirmação explícita é exibida (nomeando a camada); cancelar não altera nada; confirmar remove a camada (limpa seleção se ela era a selecionada) e a operação pode ser desfeita com `Ctrl+Z`.
4. **Given** um show com apenas 1 camada restante, **When** o usuário observa o cartão dessa camada, **Then** a lixeira fica desabilitada (e a ação de excluir permanece indisponível no menu `⋮`).
5. **Given** qualquer camada, **When** o usuário clica no ícone **`⋮` (Opções)**, **Then** o menu contextual abre ancorado ao botão com: Renomear, Duplicar, Ocultar/Mostrar no preview, Desativar/Ativar no show e Excluir… (respeitando o estado desabilitado quando só há 1 camada).
6. **Given** uma camada com o olhinho desligado OU desativada, **When** o usuário clica em um dos 4 ícones de ação (`olhinho`, `power`, `lixeira`, `⋮`), **Then** apenas a ação daquele botão executa (sem abrir rename acidental nem conflitar com o drag de reordenação).

---

### Edge Cases

- **Excluir a camada selecionada** (lixeira confirmada ou menu `⋮`): a seleção é limpa — não fica "seleção órfã"; a camada ativa segue a convenção existente da 012.
- **Ocultar (preview) vs. Desativar (preview + show) simultâneos**: se uma camada estiver **ambas** oculta no preview e desativada no show, ambos os ícones refletem seus respectivos estados e o estado mais restritivo ("desativada") prevalece na renderização e no badge do cartão.
- **Abrir/criar show (`.fw` v1–v7 ou novo)**: `selectedLayerId` e `previewHiddenLayerIds` são limpos (estados transitórios de UI); `ShowLayer.visible` (desativada) é carregado normalmente do `.fw`.
- **Renomear a camada selecionada** (duplo clique no nome ou menu `⋮`): a seleção é mantida durante e depois do rename; o passe de miniaturas nunca clobbera o `<input>` de rename ativo.
- **Reordenar camadas arrastando verticalmente**: o arrasto passa a operar no **eixo vertical** (`Y`) com indicador horizontal de inserção entre cartões; a seleção e o estado `previewHidden` acompanham a identidade (`id`) da camada; `Esc`/drop fora cancela mantendo a ordem anterior.
- **Clique direito em um cartão de camada**: abre o mesmo menu contextual do ícone `⋮` E seleciona a camada (analogia Windows).
- **Camada com centenas de elementos ou show de vários minutos**: a miniatura permanece legível (largura mínima de visibilidade para marcas pequenas).
- **Desfazer (`Ctrl+Z`)**: `selectedLayerId` e `previewHiddenLayerIds` não entram no undo; porém se o undo excluir a camada selecionada, a invariante limpa `selectedLayerId`; e `ShowLayer.visible` (desativar) **continua** no histórico de undo como já ocorre na 012.
- **Modo Teste e Apresentação (`play-show`)**: o dock do Planejador fica recolhido nesses modos; entrar envolve clique fora do painel → desseleciona `selectedLayerId`; no `play-show`, camadas apenas "ocultas no preview" **disparam normalmente**, enquanto camadas "desativadas" (`visible: false`) **não disparam**.
- **Clique em outro elemento da interface** (barra superior, sidebar, céu/palco 3D, inspetor, área vazia da timeline): desseleciona a camada, sem disparar outras ações além das já existentes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O Planejador MUST exibir as camadas em um **painel vertical** `Camadas` acoplado à **direita da timeline** (separado por um divisor vertical da área de faixas e grade temporal), com cabeçalho contendo o título `Camadas` e o botão `+` (nova camada). Cada camada MUST ser renderizada como um cartão compacto em duas linhas: topo com nome + botões de ação; linha inferior com groove escuro largo exibindo a miniatura visual (snapshot).
- **FR-002**: A miniatura MUST retratar os elementos da camada como barras arredondadas posicionadas proporcionalmente no eixo de tempo global do show (mesma correspondência horizontal da timeline), com largura proporcional à duração efetiva de cada elemento e cor representativa da cor efetiva (paleta escolhida/cor customizada). Ao mudar a duração total do show, todas as miniaturas MUST reescalar imediatamente.
- **FR-003**: A miniatura de uma camada MUST ser recalculada e exibida imediatamente após qualquer alteração de conteúdo por qualquer meio: criação, movimentação, redimensionamento, exclusão, cópia/colagem, duplicação, coreografias, edições via ponte MCP/bridge, desfazer/refazer e abertura de show (`.fw`).
- **FR-004**: Camada sem elementos MUST exibir o groove-miniatura vazio discreto (sem marcas). Camada **oculta no preview** MUST exibir esmaecimento leve + ícone de olho cortado em âmbar suave + badge `"oculta"`. Camada **desativada** (`visible: false`) MUST exibir esmaecimento mais forte + ícone de power desligado + badge `"desativada"`, aplicado ao cartão inteiro (incluindo a miniatura).
- **FR-005**: O painel vertical `Camadas` MUST preservar as funcionalidades da 012 adaptadas à orientação vertical: atalhos de navegação (`Ctrl+PageUp/PageDown`, `Alt+1..9`), botão `+`, scroll vertical com auto-scroll até a camada ativa, reordenação por arrasto **vertical** com indicador horizontal de inserção, renomear com duplo clique no nome e menu contextual completo (renomear, duplicar, ocultar/mostrar no preview, desativar/ativar no show, excluir). Convenções de acessibilidade e foco de teclado são preservadas.
- **FR-006**: Clicar em um cartão de camada MUST ativá-la E selecioná-la, exibindo um destaque visual persistente na borda/cartão claramente distinguível do estado não selecionado. A seleção de camada é exclusiva: clicar em um cartão de camada MUST limpar qualquer seleção de elementos pré-existente.
- **FR-007**: A seleção de camada MUST ser limpa quando o usuário: (a) clicar fora do painel de camadas (e fora do menu contextual/diálogo de confirmação); (b) selecionar um elemento (bloco) na timeline ou no céu; ou (c) pressionar `Esc`. A camada desselecionada MUST permanecer ativa (continua exibida na timeline), salvo se outra camada foi ativada no mesmo gesto.
- **FR-008**: Sem seleção de elementos, o `Ctrl+C` MUST copiar a camada inteira SOMENTE quando houver camada selecionada; caso contrário MUST NOT copiar nada e MUST exibir feedback informativo discreto (não bloqueante) dizendo que não há conteúdo selecionado para copiar.
- **FR-009**: Com seleção de elementos, o `Ctrl+C` MUST copiar os elementos selecionados (comportamento 012); as duas seleções são mutuamente exclusivas nos dois sentidos.
- **FR-010**: O conteúdo da cópia de camada inteira e o comportamento do `Ctrl+V` (nova camada independente após a ativa, ids regenerados, tempos absolutos preservados) MUST permanecer exatamente como na 012.
- **FR-011**: Gestos que ativam uma camada por intenção direta do usuário MUST também selecioná-la: `Ctrl+PageUp/PageDown`, `Alt+1..9`, botão `+` (nova camada), colagem de cópia de camada inteira quando resultar em camada ativa e clique direito no cartão.
- **FR-012**: `selectedLayerId` e `previewHiddenLayerIds` são estados de UI transitórios: máximo 1 camada selecionada por vez com invariante `selecionada ⇒ ativa`; não são persistidos em `.fw` (o formato permanece v7, sem campos novos), não integram o histórico de undo e não são expostos via MCP/bridge. Ao abrir ou criar um show, ambos começam limpos.
- **FR-013**: As miniaturas MUST ser derivadas exclusivamente dos dados existentes do show (`cues`, `tracks`, `durationSec`, cores efetivas). Nenhuma ferramenta MCP nova é introduzida, o contrato da ponte local (bridge) não muda e `.fw` permanece v7 byte-idêntico.
- **FR-014**: Cada cartão MUST exibir um botão **Ocultar (olhinho)** que alterna `previewHiddenLayerIds` para aquela camada: quando oculta no preview, seus fogos e marcadores de céu não são renderizados no preview do editor (Planejador e Modo Teste), mas a camada **continua disparando normalmente no Modo Apresentação (`play-show`)**.
- **FR-015**: Cada cartão MUST exibir um botão **Desativar (power)** que alterna `ShowLayer.visible`: quando `false`, a camada é removida **do preview E do show/apresentação** (cues não disparam em nenhum modo). O valor continua persistido no `.fw` v7 e no histórico de undo.
- **FR-016**: Cada cartão MUST exibir um botão **Deletar (lixeira vermelha)** que, ao clicar, abre uma **confirmação explícita** antes de excluir a camada (exibindo o nome da camada). Cancelar não altera nada; confirmar exclui a camada (com suporte a `Ctrl+Z`). Quando houver apenas 1 camada no show, o botão MUST ficar desabilitado.
- **FR-017**: Cada cartão MUST exibir um botão **Opções (`⋮`, 3 pontinhos)** que abre o menu contextual completo da camada ancorado ao botão (mesmo menu do clique direito: Renomear, Duplicar, Ocultar/Mostrar no preview, Desativar/Ativar no show, Excluir…). Cliques nos 4 botões de ação (`olhinho`, `power`, `lixeira`, `⋮`) MUST parar propagação (`stopPropagation`) para não disparar rename ou drag acidentalmente.

### Key Entities *(include if feature involves data)*

- **Camada (`ShowLayer`)**: entidade existente da 012/v7 (`visible: boolean` passa a corresponder explicitamente ao controle **Desativar** — remove do preview e do show). Passa a ter dois estados de UI ortogonais: *ativa* (exibe faixas na timeline) e *selecionada* (destacada, alvo do `Ctrl+C`).
- **Miniatura (snapshot) da camada**: representação visual derivada do conteúdo temporal da camada em groove escuro largo — barras arredondadas posicionadas no eixo global (`0s → durationSec`), largura proporcional à duração e cor efetiva de cada elemento. Recalculada a cada alteração de conteúdo ou de `durationSec`; não é persistida.
- **Seleção de camada (`selectedLayerId`)**: estado de UI transitório (`string | null`; invariante `selecionada ⇒ ativa`); fora do undo, fora do `.fw`, fora do MCP.
- **Ocultas no preview (`previewHiddenLayerIds`)**: estado de UI transitório (`Set<string>`); remove a camada apenas do preview do editor (Planejador e Modo Teste), preservando o disparo no `play-show`; fora do undo, fora do `.fw`, fora do MCP.
- **Seleção de elementos (012)**: seleção de blocos na timeline/céu; mutuamente exclusiva com `selectedLayerId`; tem precedência no `Ctrl+C`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com 10+ camadas distintas no show, o usuário identifica e clica na camada pretendida em até 3 segundos usando nome + groove-miniatura no painel vertical direito.
- **SC-002**: Em 100% das validações, toda alteração de conteúdo (ou mudança de duração do show) é refletida imediatamente na miniatura da camada afetada.
- **SC-003**: 0 ocorrências de `Ctrl+C` gravando camada inteira sem seleção explícita; 100% dos ciclos "clicar na camada → `Ctrl+C` → `Ctrl+V`" duplicam a camada conforme 012.
- **SC-004**: 100% das camadas ocultadas apenas pelo **olhinho** somem do preview do Planejador/Modo Teste e **continuam disparando normalmente** no `play-show`.
- **SC-005**: 100% das camadas desativadas pelo botão **power** somem do preview **e** não disparam no `play-show`, e mantêm o estado após salvar/reabrir `.fw`.
- **SC-006**: 0 exclusões acidentais por clique único na **lixeira vermelha** (100% passam por confirmação explícita); cancelar preserva tudo e confirmar permite `Ctrl+Z`.
- **SC-007**: Todas as funcionalidades herdadas da 012 (renomear, duplicar, reordenar, scroll, auto-scroll, atalhos) continuam operacionais com zero regressões na suíte de testes e builds (`npm test`, `npm run build`, `typecheck:mcp`, `build:mcp`).

## Assumptions

- **Painel acoplado à direita da timeline**: o dock inferior do Planejador passa a ter 3 áreas alinhadas lado a lado — coluna de cabeçalhos de faixas (`Faixa 1`, `Faixa 2`…) à esquerda, grade temporal com blocos no centro, divisor vertical, e o painel vertical `Camadas` à direita.
- **Estilo visual dos cartões**: combina a estrutura espacial vertical do rascunho do usuário com o acabamento visual do cartão compacto em 2 linhas (nome + controles no topo; groove escuro largo com barras arredondadas coloridas embaixo) — oferecendo muito mais legibilidade temporal do que um quadrado minúsculo.
- **Separação Ocultar vs. Desativar**: `ShowLayer.visible` já existe no `.fw` v7 como toggle de disparo + visibilidade, portanto mapeia naturalmente para **Desativar**. **Ocultar (só preview)** nasce como estado transitório de UI (`previewHiddenLayerIds`), garantindo que ninguém perca fogos na apresentação final por esquecer um olho desligado e mantendo `.fw` v7 byte-idêntico.
- **Confirmação de exclusão**: usar diálogo/modal ou popover discreto no estilo smoked-glass do app (não bloqueante com estética consistente; ou `confirm` apenas se a UI não tiver modal — decisão de implementação no `plan.md`).
- **Fora de escopo**: seleção múltipla de camadas; `Delete`/`Ctrl+D` agindo sobre a camada selecionada (seguem exclusivos para elementos, 012 FR-023); persistir `previewHiddenLayerIds` em `.fw`; novas tools MCP.
- **Base/empilhamento**: incrementação direta da `012-clipboard-layer-tabs` na branch `013-layer-snapshot-selection`.
