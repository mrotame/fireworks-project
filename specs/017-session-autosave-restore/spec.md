# Feature Specification: Autosave de Sessão e Restauração ao Reabrir

**Feature Branch**: `017-session-autosave-restore` (criada em T001)

**Created**: 2026-12-24

**Status**: Draft

**Input**: User description: "Precisamos adicionar um tipo de cache ou memória em nosso projeto, para quando um usuário fechar ou abrir a janela do app não perder tudo. Hoje, ao dar um F5, todo o conteúdo não salvo é perdido. Eu quero que tudo que o usuário alterar no projeto seja salvo em um cache, e ao reabrir o site, se o site detectar que já existe um cache, ele pergunta se o usuário gostaria de restaurar a última sessão, ou começar do zero. Importante: Tudo deve ser salvo. Cada alteração. Timeline, áudios importados, projeto, tudo. Se o usuário fechar sem ter alterado nada, não salva nada. Não faz sentido restaurar um projeto vazio."

## Clarifications

### Session 2026-12-24

- Q: Como o usuário decide entre restaurar a sessão antiga ou começar do zero na abertura? → A: Diálogo modal bloqueante obrigatório com duas opções explícitas ("Restaurar última sessão" e "Começar do zero"), sem fechamento por `ESC` ou clique fora, para impedir perda acidental do cache ou edição antes da decisão.
- Q: A restauração deve incluir também o estado visual da interface (altura da timeline, camadas recolhidas, aba ativa, seleção) ou apenas o conteúdo autoral do show? → A: Apenas conteúdo autoral; o estado visual transitório da interface volta ao padrão após a restauração.

### Session 2026-12-26

- Q: Abrir um arquivo `.fw` e recarregar em seguida (F5) zerava o app sem oferta — o show carregado não entrava no cache porque `loadProject` cancela pendência. → A: Abrir arquivo passa a gravar cache imediatamente após aplicar o projeto (`pendingSave = true` + write sem debounce); a oferta na reabertura cobre também o show recém-carregado.
- Q: Com a oferta aberta, cliques reais nos dois botões não faziam nada (o foco era perdido ao clicar) — havia "uma tela invisível" bloqueando. → A: O guard transparente de boot (`#session-boot-guard`, `z-index: 9999`) permanecia na tela enquanto o diálogo estava aberto e interceptava os cliques; agora é removido ANTES de exibir a oferta (a própria chooseBlocking já é bloqueante).
- Q: Drop na timeline + F5 em menos de ~5 s não deixava cache — o debounce trailing de ~1 s perdia edições recentes no reload. → A: Leading-edge no agendador: a primeira alteração autoral após ≥2 s de inatividade grava IMEDIATAMENTE; edições contínuas seguem com o debounce trailing (~1 s), preservando SC-005 (nenhum encode por frame de arrasto).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Recuperar trabalho não salvo após fechar ou recarregar a página (Priority: P1)

O usuário está construindo um show no Planejador: criou camadas, adicionou fogos na timeline, ajustou trajetórias, importou áudios. Ele fecha a aba (ou aperta F5) sem ter salvo o arquivo `.fw`. Ao reabrir o site, encontra uma oferta para restaurar a última sessão — ao aceitar, o show reaparece exatamente como estava: camadas, faixas, blocos, configurações e áudios importados.

**Why this priority**: É a dor central relatada pelo usuário: todo trabalho não salvo é perdido em um F5/fechamento. Este story elimina a perda de dados e entrega valor sozinho, mesmo sem os demais stories.

**Independent Test**: Editar um show com blocos e áudios, recarregar a página, aceitar a restauração e verificar que o estado é idêntico ao anterior ao recarregar.

**Acceptance Scenarios**:

1. **Given** um show com camadas, faixas e blocos de fogos editados sem salvar, **When** o usuário recarrega a página (F5), **Then** ao escolher restaurar, o show é reconstruído integralmente (camadas, faixas, tempos, seeds, cores, trajetórias, configurações).
2. **Given** um show com áudio importado e blocos de música na timeline, **When** o usuário fecha e reabre a janela e escolhe restaurar, **Then** os áudios reaparecem no stash e os blocos de áudio voltam a tocar normalmente.
3. **Given** alterações feitas em sequência (criar camada, mover bloco, editar profundidade), **When** a página é recarregada antes de qualquer salvamento manual, **Then** todas as alterações são recuperadas na restauração.

---

### User Story 2 - Escolha explícita na reabertura: restaurar ou começar do zero (Priority: P2)

Ao reabrir o site com uma sessão anterior em cache, o usuário vê um diálogo modal bloqueante perguntando se deseja restaurar a última sessão ou começar do zero. A escolha dele é honrada e não o incomoda novamente enquanto não houver trabalho novo a proteger.

**Why this priority**: Sem a oferta explícita o usuário não tem controle; porém a recuperação em si (P1) já entrega valor mesmo com uma oferta simples.

**Independent Test**: Com cache existente, abrir o site e verificar que a oferta aparece; escolher cada opção e validar o resultado (estado restaurado vs. projeto vazio sem cache residual).

**Acceptance Scenarios**:

1. **Given** existe uma sessão anterior em cache, **When** o usuário reabre o site, **Then** é exibida uma oferta com duas opções claras ("restaurar última sessão" / "começar do zero") antes de qualquer edição.
2. **Given** a oferta é exibida, **When** o usuário escolhe "restaurar", **Then** o estado anterior completo é carregado e a oferta some.
3. **Given** a oferta é exibida, **When** o usuário escolhe "começar do zero", **Then** o app abre com um projeto novo vazio e a sessão antiga não é restaurada nem oferecida novamente.

---

### User Story 3 - Nenhuma oferta quando não há trabalho a recuperar (Priority: P2)

O usuário abre o site pela primeira vez, ou fecha sem ter feito nenhuma alteração desde a última abertura. Não deve existir cache residual: o app abre direto no estado padrão, sem oferta de restauração.

**Why this priority**: Evita ruído e a impressão de que "algo foi salvo" quando nada mudou; depende do rastreamento de alterações do P1, mas é testável isoladamente.

**Independent Test**: Abrir o site sem alterações (ou após "começar do zero"), fechar e reabrir: nenhuma oferta deve aparecer e o estado padrão deve ser exibido.

**Acceptance Scenarios**:

1. **Given** nenhum show novo foi criado desde a última sessão limpa, **When** o usuário fecha e reabre o site, **Then** nenhuma oferta de restauração é exibida.
2. **Given** o usuário escolheu "começar do zero" e fechou sem editar nada, **When** reabre o site, **Then** abre direto no estado padrão, sem oferta.

---

### Edge Cases

- **Cache corrompido ou de versão incompatível**: se os dados guardados não puderem ser lidos com segurança, o app ignora o cache, abre no estado padrão e nunca quebra a abertura; nada é oferecido ao usuário.
- **Armazenamento local insuficiente** (ex.: muitos áudios importados): o app não pode falhar silenciosamente nem corromper o cache; deve manter o funcionamento normal e avisar o usuário de que parte do conteúdo não pôde ser guardada, sugerindo salvamento manual em `.fw`/`.fwc`.
- **Cache muito antigo vs. versão atual do app**: restauração de estado de versão anterior do app só ocorre se puder ser convertido com perda zero; caso contrário, o cache é tratado como inválido (edge case "corrompido").
- **Múltiplas abas abertas do mesmo app**: a última sessão válida guardada é a que é oferecida na próxima abertura; não há sincronização em tempo real entre abas.
- **Usuário escolheu "Salvar" (.fw/.fwc) antes de fechar**: o autosave continua independente — restaurar a última sessão traz o estado mais recente, mesmo que um arquivo já tenha sido salvo; salvar arquivo não apaga o cache.
- **Bloqueio até a decisão**: enquanto a oferta estiver aberta, a edição e o fechamento acidental (`ESC`/clique fora) ficam bloqueados até o usuário escolher explicitamente "Restaurar última sessão" ou "Começar do zero" (decisão da clarificação de 2026-12-24).
- **Novo show em branco**: ao acionar explicitamente "Novo" no Planejador e confirmar o descarte do show atual, o cache da sessão anterior também é limpo (mesmo efeito de "Começar do zero").
- **Modo Teste / apresentação**: alterações do Modo Teste (fogos livres) não são trabalho autoral e não geram cache; o cache reflete apenas o show em construção no Planejador.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST registrar automaticamente, sem ação do usuário, cada alteração autoral feita no show em construção (camadas, faixas, blocos de fogos, propriedades de cue, configurações do projeto/cenário/câmera, stash de áudio e blocos de áudio). Estado visual transitório da interface (altura da timeline, camadas recolhidas, aba ativa, seleção) NÃO integra o cache.
- **FR-002**: O sistema MUST guardar na memória persistente local do navegador o estado completo da última sessão com alterações, incluindo os bytes dos arquivos de áudio importados, de modo que a restauração não exija reimportação manual.
- **FR-003**: O sistema MUST NÃO gravar cache quando o usuário não tiver feito nenhuma alteração desde a abertura (sem trabalho = sem cache).
- **FR-004**: Ao abrir o site, se existir sessão com alterações em cache, o sistema MUST oferecer ao usuário a escolha entre restaurar a última sessão e começar do zero, antes de qualquer edição.
- **FR-005**: Ao escolher restaurar, o sistema MUST reconstruir o estado anterior com fidelidade total: 100% das camadas, faixas, blocos, ajustes (seeds, cores, trajetórias, profundidades, escala de explosão), configurações e áudios importados.
- **FR-006**: Ao escolher começar do zero, o sistema MUST abrir um projeto novo vazio e descartar a sessão antiga do cache (sem oferecer novamente até haver novas alterações).
- **FR-007**: O sistema MUST lidar com cache ilegível/corrompido sem impedir a abertura do app: abrir em estado padrão e ignorar o cache.
- **FR-008**: O sistema MUST avisar o usuário quando parte do conteúdo não puder ser guardada por falta de espaço local, orientando o uso de salvamento manual em arquivo.
- **FR-009**: O autosave MUST funcionar de forma invisível: nenhum aviso, toast ou bloqueio durante a edição normal; apenas a oferta na abertura.

### Key Entities

- **Sessão guardada (cache)**: instantâneo do show em construção no momento da última alteração — camadas/faixas/blocos com todos os campos autorais, configurações do projeto e conteúdo dos áudios importados. Não contém estado de runtime (partículas, reprodução) nem estado visual transitório da interface.
- **Registro de alterações**: indicador de que houve pelo menos uma alteração autoral desde a última abertura/sessão limpa; é o gatilho para gravar e oferecer cache.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Após F5 ou fechamento da janela com trabalho não salvo, 100% do estado autoral (incluindo áudios importados) é recuperável escolhendo "restaurar", sem nenhuma perda perceptível ao usuário.
- **SC-002**: A oferta de restauração aparece na abertura em até 1 segundo após o app ficar utilizável (caso típico; payloads muito grandes com dezenas de MB de áudio podem levar mais tempo de decode antes de liberar a edição).
- **SC-003**: Em sessões sem alterações (primeira abertura ou pós-"começar do zero"), 0 ofertas de restauração são exibidas.
- **SC-004**: O conteúdo autoral restaurado é indistinguível do anterior ao fechamento: mesmo número de camadas/faixas/blocos, mesmas configurações e mesmos áudios tocando normalmente; o estado visual da interface pode voltar ao padrão sem contar como perda.
- **SC-005**: Nenhuma edição normal (arrastar bloco, criar camada, importar áudio) recebe aviso ou atraso perceptível por causa do autosave.

## Assumptions

- O app roda 100% no navegador; o cache usa a memória persistente local disponível ao usuário para este site (sobrevivendo a F5 e fechamento de aba). Sem servidor: não há sincronização entre máquinas/perfis.
- Um único show em construção por vez é suportado pelo Planejador atual; o cache guarda esse show ativo. Múltiplos projetos simultâneos ficam fora de escopo.
- O cache é independente dos arquivos `.fw`/`.fwc`: salvar arquivo não substitui nem apaga o autosave, e abrir um arquivo não oferece restauração automática por cima (a oferta só ocorre na abertura do site). **Revisado pela feedback pós-entrega 017**: abrir um arquivo passa a gravar cache IMEDIATAMENTE (o show carregado vira sessão recuperável no próximo F5/abertura); a oferta continua sendo exibida apenas na abertura do site.
- Alterações feitas via Ponte MCP ao vivo contam como alterações autorais do show e entram no cache.
- Estado de runtime (simulação em execução, modo apresentação) não é persistido; a restauração reconstrói o show em estado de edição, com o estado visual da interface no padrão.
- Alterações exclusivamente visuais da interface não contam como "alteração" para o gatilho do cache (ver FR-001 e FR-003).
- Tamanho dos áudios é limitado pela capacidade de armazenamento do navegador; o FR-008 cobre o estouro.