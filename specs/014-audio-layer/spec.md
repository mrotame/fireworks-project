# Feature Specification: Camada de Áudio — Música no Show

**Feature Branch**: `014-audio-layer`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "Precisamos ser capazes de colocar musica no show de fogos. Vamos fazer isso criando uma camada especifica para musica e audio. Ao clicar no icone de + na barra de camadas, aparecerá um dropdown. Poderemos escolher entre camada de fogos (tradicional/padrão) e camada de audio (nova opção). Ao selecionar a camada de audio como ativa, a barra lateral de fogos some, e em vez disso, uma barra vazia aparecerá (fundo preto), se ela for nova e/ou estiver vazia. Essa barrá será onde vamos arrastar aquivos de audio para guardar. Será como um stash de audio. Precisamos de funções equivalentes ao que temos com fogos. Poder arrastar o audio para a barra (somente na camada de audio), mas ao contrario dos fogos, poderemos também deletar os audios inseridos. Devemos aceitar os principais e mais comuns arquivos de audio. Enquanto estifver vazia, deverá ter um texto nessa barra dizendo para arrastar arquivos de audio para a barra para fazer upload dos audios. Devemos ter uma opção de abrir o file explorer do sistema para buscar e fazer upload de arquivos de audio, caso o dropdown não funcione. A camada de audio deve ser identica a camada de fogos. Aceitar multiplas faixas. Opções de copy and paste, arrastar, multi-faixas, tudo exatamente igual."

## Clarifications

### Session 2026-12-23

- Q1 (FR-015): A v1 inclui a reprodução real da música em sincronia com o show (Play Show / Play Preview), ou fica restrita à importação e organização? → A: Sim — reprodução completa na v1: blocos tocam a partir do tempo marcado, Loop reinicia junto com o show; escopo maior, mas entrega "música no show" de ponta a ponta.
- Q2 (FR-009): O bloco de áudio é sempre a duração integral do arquivo ou permite aparar? → A: Permitir aparar (trim) início/fim — o usuário escolhe o trecho da música usado via alças de trim na timeline; esticar com física em câmera lenta (próprio dos fogos) não se aplica ao áudio.
- Q3 (FR-008): O stash de áudio é por camada ou compartilhado? → A: Stash único compartilhado entre todas as camadas de áudio — mesmo modelo mental da biblioteca global de fogos: importa uma vez e usa em qualquer camada de áudio.
- Q4 (FR-015): Quando um bloco de áudio termina depois do último fogo, o que encerra a apresentação e o Loop? → A: O show espera a música acabar — a duração efetiva passa a incluir os blocos de áudio e o Loop só reinicia depois de áudio + fumaça + 3s.
- Q5 (FR-011): Copiar/colar blocos de áudio funciona também pelo clipboard do sistema, embutindo o arquivo? → A: O envelope do sistema leva só metadados/referência (nunca conteúdo binário); colar em outro show exige reimportar o arquivo.
- Q6 (FR-015): O que acontece com a música ao pausar ou fazer scrubbing durante Play Preview/Play Show? → A: Pausa congela a música e retomar/seek a reposiciona no offset correto (determinístico, como os fogos).
- Q7 (Assunções/MCP): As ferramentas MCP existentes criam e manipulam camadas de áudio na v1? → A: Operações estruturais (criar/duplicar/excluir/reordenar camada) funcionam simetricamente em camadas de áudio; criação de conteúdo (add_cues/coreografia) e importação de música continuam só pela UI web.
- Q8 (FR-015): Blocos de áudio em faixas diferentes podem soar ao mesmo tempo? → A: Polifonia total — todo bloco de camada visível toca no seu tempo marcado, mesmo quando seus tempos se sobrepõem aos de blocos em outras faixas.
- Q9 (FR-011/FR-017): Como um item do stash é identificado (dedupe na importação e correspondência ao colar bloco em outro show)? → A: Identidade = nome original do arquivo. Importar um nome já existente pergunta: Substituir o item ou adicionar uma cópia (com texto "cópia N" no nome). Ao substituir um item em uso, os blocos referenciantes permanecem e o trecho aparado é reajustado à nova duração do arquivo.
- Q10 (FR-006/SC-002): A lista final de formatos aceitos está confirmada? → A: Sim — MP3, WAV, OGG, M4A/AAC e FLAC (lista proposta mantida, sem ajustes).
- Q11 (FR-018/US2): Existe audição de blocos de áudio durante a edição (fora do Play Preview/Play Show)? → A: Sim — audição pelo menu/contexto do bloco tocando o trecho aparado, parada ao acionar novamente ou clicar em outro lugar (espelhando a prévia isolada dos fogos).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Criar camada de áudio e importar músicas (Priority: P1)

O usuário cria uma nova camada do tipo "Áudio" pelo botão `+` da barra de camadas (escolhendo no dropdown entre "Camada de Fogos" e "Camada de Áudio"). Com a camada de áudio ativa, a biblioteca de fogos dá lugar a uma barra escura (fundo preto) que funciona como stash de áudio: enquanto vazia, exibe um texto orientando arrastar arquivos de áudio para ela. O usuário importa músicas arrastando os arquivos para essa barra — ou, se o drag-and-drop não funcionar em seu ambiente, usando uma opção que abre o explorador de arquivos do sistema. Apenas formatos de áudio comuns são aceitos; qualquer outro arquivo é recusado com aviso discreto. Diferentemente dos fogos, o usuário também pode deletar áudios já inseridos.

**Why this priority**: É o valor central da feature — sem importar música para o show nada mais existe. Também é a fatia MVP: funciona de forma independente mesmo que edição na timeline e reprodução ainda não existam.

**Independent Test**: Criar um projeto novo, criar uma camada de áudio pelo dropdown `+`, confirmar que a barra lateral muda para o stash escuro com texto de orientação, importar um `.mp3` por arraste e pelo explorador de arquivos, e verificar que o item aparece na barra; confirmar que um arquivo não-áudio é recusado.

**Acceptance Scenarios**:

1. **Given** um projeto com apenas a camada de fogos padrão, **When** o usuário clica no `+` da barra de camadas e escolhe "Camada de Áudio", **Then** uma nova camada de áudio é criada e ativada, com aba própria na barra de camadas.
2. **Given** uma camada de áudio ativa com o stash vazio, **When** a barra lateral é exibida, **Then** a biblioteca de fogos desaparece e aparece uma barra escura com texto em pt-BR orientando arrastar arquivos de áudio para fazer o upload.
3. **Given** a camada de áudio ativa, **When** o usuário arrasta um arquivo `.mp3` sobre a barra do stash, **Then** a música é importada e listada na barra, e o texto de orientação desaparece.
4. **Given** a camada de áudio ativa, **When** o usuário usa a opção de abrir o explorador de arquivos do sistema e escolhe um `.wav`, **Then** a música é importada sem depender de arrastar-e-soltar.
5. **Given** qualquer contexto, **When** o usuário solta um arquivo de formato não suportado (ex.: `.pdf`, `.txt`) sobre a barra, **Then** nada é importado e um aviso discreto em pt-BR explica o motivo.
6. **Given** músicas importadas na barra, **When** o usuário deleta uma delas, **Then** ela é removida do stash (opção que não existe para fogos).
7. **Given** uma camada de fogos ativa, **When** o usuário tenta arrastar um arquivo de áudio para a área da barra lateral, **Then** o drop é ignorado — o stash só aceita arquivos com camada de áudio ativa.
8. **Given** um item "abertura.mp3" já existente no stash, **When** o usuário importa um arquivo com o mesmo nome original (por arraste ou pelo explorador), **Then** o sistema pergunta se quer Substituir o item existente ou adicionar uma cópia (nome com sufixo "cópia N") — FR-017.

---

### User Story 2 - Editar músicas na timeline exatamente como os fogos (Priority: P2)

Com as músicas no stash, o usuário as posiciona na timeline da camada de áudio como blocos em faixas, com as mesmas regras e operações dos blocos de fogo: múltiplas faixas ilimitadas, ocupação exclusiva por faixa (sem sobreposição), arrastar entre faixas e tempos, seleção múltipla, copiar e colar, duplicar e excluir. Camadas de áudio participam das mesmas operações de camada dos fogos: visibilidade (olho), recolher/expandir, reordenar, duplicar e excluir camada.

**Why this priority**: Sem colocar as músicas na timeline em posição temporal, o stash isolado não compõe um show; porém a edição só faz sentido plenos após a importação (P1).

**Independent Test**: Importar duas músicas, soltar uma na primeira faixa no tempo desejado e a segunda em outra faixa; mover blocos entre faixas, aparar as bordas de um bloco, copiar/colar um bloco, duplicar a camada de áudio e excluir blocos — tudo com as mesmas regras dos fogos e coberto pelo Desfazer global.

**Acceptance Scenarios**:

1. **Given** uma camada de áudio com uma faixa e duas músicas no stash, **When** o usuário arrasta uma música para a timeline na posição de tempo T, **Then** é criado um bloco com a duração total da música a partir de T, na primeira faixa livre (criando nova faixa se necessário), sem sobreposição.
2. **Given** blocos de áudio já posicionados, **When** o usuário os move entre faixas, aplica seleção múltipla/marquee e cola uma cópia, **Then** as regras de ocupação e os comportamentos são idênticos aos dos blocos de fogo.
3. **Given** uma camada de áudio com conteúdo, **When** o usuário a duplica, oculta (olho), recolhe, reordena ou exclui pela barra de camadas, **Then** todas as operações se comportam exatamente como nas camadas de fogos.
4. **Given** um bloco de fogo selecionado em camada de fogos, **When** o usuário cola em uma camada de áudio (ou arrasta áudio para camada de fogos), **Then** a operação é recusada — conteúdo de um tipo não cruza para o outro.
5. **Given** qualquer operação de edição na camada de áudio (mover, colar, duplicar camada, excluir), **When** o usuário aciona Desfazer, **Then** a operação é revertida integralmente.
6. **Given** um bloco de áudio na timeline, **When** o usuário arrasta as alças de trim de início/fim do bloco, **Then** o trecho usado da música é ajustado dentro da duração do arquivo, sem que as alças possam cruzar-se ou zerar o trecho.
7. **Given** um bloco de áudio na timeline durante a edição, **When** o usuário aciona a audição pelo menu/contexto do bloco, **Then** o trecho aparado toca e para ao acionar novamente ou clicar em qualquer outro lugar — comportamento espelhando a prévia isolada dos blocos de fogo (FR-018).

---

### User Story 3 - Ouvir a música sincronizada com o show (Priority: P2)

Durante a apresentação do show (Play Show) e a prévia (Play Preview), a música toca em sincronia com a timeline: cada bloco de áudio começa exatamente no tempo marcado, junto com os fogos. No modo Loop, quando o show reinicia, a música reinicia do início junto com a timeline. O Modo Teste (experiência livre de clique no céu) permanece sem reprodução da camada de áudio.

**Why this priority**: É o desfecho declarado do pedido ("colocar música no show de fogos") e foi confirmado como parte da v1 (clarificação Q1); depende de P1 e P2 estarem maduros para ser exercitado.

**Independent Test**: Montar um show com uma música iniciando em 10s e fogos após esse tempo; executar Play Show e verificar que a música inicia no tempo marcado, toca até o fim do bloco e, com Loop ligado, reinicia sincronizada com o show.

**Acceptance Scenarios**:

1. **Given** um bloco de áudio iniciado em 10s, **When** o usuário executa Play Show, **Then** a música começa a tocar em 10s, sincronizada com os fogos, sem atraso perceptível.
2. **Given** Loop ligado e música em edição, **When** o show encerra e reinicia, **Then** a música reinicia do início junto com a timeline (0s).
3. **Given** o usuário no Modo Teste, **When** fogos são disparados livremente, **Then** nenhuma reprodução da camada de áudio ocorre.
4. **Given** a reprodução em curso, **When** o usuário pausa ou arrasta o cursor de tempo (scrubbing), **Then** a música congela e retoma/seek no offset exato esperado, sem dessincronizar dos fogos.
5. **Given** um bloco de áudio que termina depois do último fogo, **When** o Loop está ligado, **Then** o show só reinicia após a música encerrar e a regra existente (fumaça apagada + 3s) se aplicar.
6. **Given** dois blocos de áudio em faixas distintas com tempos sobrepostos, **When** o Play Show está em execução, **Then** ambos tocam simultaneamente nos seus tempos marcados, sem dessincronismo ou dropout audível (polifonia total — Q8).

---

### User Story 4 - Salvar e reabrir o show com música intacta (Priority: P3)

O usuário salva o projeto com a camada de áudio (conteúdo incluído) no formato proprietário `.fw` e o reabre depois: camadas, faixas, blocos e músicas importadas voltam exatamente como estavam. Shows sem áudio e versões anteriores do formato continuam abrindo sem qualquer mudança de comportamento.

**Why this priority**: Invariante do produto (o `.fw` salva e restaura 100% do estado autoral), mas verificável de forma independente após P1/P2 existirem.

**Independent Test**: Criar show com camada de áudio e músicas, salvar em `.fw`, fechar e reabrir o arquivo; conferir integridade total e abrir um `.fw` antigo (sem áudio) para confirmar zero regressão.

**Acceptance Scenarios**:

1. **Given** um show com camada de áudio, faixas, blocos e músicas no stash, **When** o usuário salva em `.fw` e reabre o arquivo, **Then** todo o estado de áudio é restaurado 100% idêntico.
2. **Given** um show sem nenhuma camada de áudio, **When** salvo e reaberto (em qualquer versão do formato), **Then** o comportamento é indistinguível do atual.

---

### Edge Cases

- Arquivo de áudio corrompido ou sem duração legível: recusado no upload com aviso discreto, nada é importado.
- Arquivos muito grandes ou muitos arquivos simultâneos: nenhum limite artificial imposto na v1 (limites do navegador se aplicam); o tamanho do `.fw` salvo cresce proporcionalmente às músicas (ver Assunções).
- Deletar um item do stash que está em uso por blocos na timeline: o item e todos os blocos que o referenciam são removidos numa única operação, reversível com um único Desfazer.
- Importar um arquivo cujo nome original já existe no stash: o sistema pergunta se quer Substituir o item existente ou adicionar uma cópia (sufixo "cópia N" no nome); ao substituir um item em uso, os blocos referenciantes permanecem e o trecho aparado de cada bloco é reajustado (clamp) à nova duração do arquivo (FR-017).
- Excluir uma camada de áudio: faixas e blocos dela são removidos (reversível por Desfazer); as músicas importadas permanecem no stash compartilhado, disponíveis para as demais camadas de áudio (FR-008).
- Arrastar fogo da biblioteca para a timeline de camada de áudio, ou áudio do stash para camada de fogos: sempre recusado — cada tipo só aceita o próprio conteúdo.
- Arrastar a alça de trim para além da extremidade oposta ou tentar zerar o trecho do bloco: a alça é limitada e o trecho nunca fica invertido ou nulo (FR-009).
- Colar bloco de áudio vindo do clipboard do sistema em um show que não possui o item correspondente no stash: o bloco só é criado após a reimportação do arquivo de áudio — o envelope do sistema nunca carrega conteúdo binário (FR-011).
- Camada de áudio visível mas recolhida, ou oculta (olho desligado): blocos de áudio deixam de ser reproduzidos quando a camada está oculta, seguindo a regra de visibilidade das camadas de fogos.
- Aba do navegador silenciada ou áudio bloqueado pelo navegador até interação: vale o mecanismo de desbloqueio de áudio já existente no aplicativo; nenhum estado do show é perdido.
- Projeto sem nenhuma camada de áudio: comportamento 100% idêntico ao da versão atual, em todos os modos.

## Requirements *(mandatory)*

### Functional Requirements

**Criação e ativação de camadas**

- **FR-001**: O botão `+` da barra de camadas MUST abrir um dropdown permitindo escolher o tipo da nova camada: "Camada de Fogos" (tradicional/padrão) ou "Camada de Áudio".
- **FR-002**: Cada camada MUST ter um tipo definido na criação e imutável; camadas de fogos e de áudio MUST poder coexistir no mesmo projeto.
- **FR-003**: Com uma camada de áudio ativa, a biblioteca lateral de fogos MUST ser substituída pela barra de stash de áudio (fundo preto), mantendo o estilo visual minimalista e discreto do aplicativo.
- **FR-004**: Enquanto o stash de áudio estiver vazio, a barra MUST exibir um texto em pt-BR orientando o usuário a arrastar arquivos de áudio para a barra para fazer o upload dos áudios; o texto MUST desaparecer após o primeiro import e reaparecer se o stash voltar a ficar vazio (o stash é único e compartilhado entre camadas de áudio — FR-008).

**Importação de arquivos**

- **FR-005**: O sistema MUST aceitar arraste e solta (drag-and-drop) de arquivos de áudio sobre a barra do stash SOMENTE com uma camada de áudio ativa; em qualquer outro contexto o drop MUST ser ignorado sem efeito.
- **FR-006**: O sistema MUST aceitar os formatos de áudio mais comuns para a web (lista padrão documentada nas Assunções: MP3, WAV, OGG, M4A/AAC, FLAC); arquivos de outros formatos, ou que falhem na verificação de integridade/duração, MUST ser recusados com aviso discreto em pt-BR.
- **FR-007**: O usuário MUST ter uma alternativa ao arraste: uma opção visível na barra que abre o explorador de arquivos do sistema para buscar e importar arquivos de áudio.
- **FR-008**: O stash de áudio MUST ser único e compartilhado por todas as camadas de áudio do projeto — igual à biblioteca global de fogos: itens importados uma única vez ficam disponíveis para qualquer camada de áudio e não pertencem a uma camada específica.
- **FR-017**: A identidade de um item do stash MUST ser o nome original do arquivo (Q9). Importar um arquivo cujo nome já existe no stash MUST apresentar um prompt com duas opções: "Substituir" (atualiza o conteúdo do item existente, mantendo o item e os blocos que o referenciam — o trecho aparado de cada bloco é reajustado à nova duração do arquivo) ou "Adicionar cópia" (cria um segundo item independente com sufixo "cópia N" no nome). A correspondência de itens ao colar blocos entre shows (FR-011) usa a mesma identidade por nome.

**Edição na timeline**

- **FR-009**: Músicas do stash MUST poder ser posicionadas como blocos nas faixas da camada de áudio; a duração padrão de cada bloco MUST corresponder à duração total da música, e o usuário MUST poder aparar o início/fim do bloco por alças na timeline, escolhendo o trecho da música que será usado. Um bloco aparado MUST sempre manter trecho positivo não nulo (as alças nunca se cruzam nem zeram o trecho). Esticamento com física em câmera lenta (exclusivo dos fogos) NÃO se aplica ao áudio.
- **FR-010**: A camada de áudio MUST aceitar múltiplas faixas ilimitadas com regras idênticas às das camadas de fogos: ocupação exclusiva por faixa (sem sobreposição), encaixe automático na primeira faixa livre ao soltar e criação de nova faixa quando necessário.
- **FR-011**: Blocos de áudio MUST suportar as mesmas operações dos blocos de fogo, no que for fisicamente aplicável: mover entre faixas e tempos, seleção múltipla (incluindo marquee), copiar e colar, duplicar e excluir — todas cobertas pela pilha de Desfazer global. O envelope do clipboard do sistema para blocos de áudio MUST carregar apenas metadados/referência (nome, duração, trecho usado), nunca o conteúdo binário; colar em um show que não possui o item correspondente no stash MUST exigir a reimportação do arquivo de áudio antes de criar o bloco; a correspondência do item no stash destino é feita pelo nome original do arquivo (Q5/Q9).
- **FR-012**: Conteúdo MUST não cruzar entre tipos de camada: colar, arrastar ou soltar itens de áudio em camadas de fogos (e vice-versa) MUST ser recusado.
- **FR-013**: Camadas de áudio MUST oferecer as mesmas operações de camada das camadas de fogos na barra de abas: visibilidade (olho), recolher/expandir, reordenar (arrastar), menu contextual, duplicar e excluir; ajustes exclusivos de fogos (profundidade de disparo etc.) NÃO se aplicam a camadas de áudio.
- **FR-014**: O usuário MUST poder deletar um áudio importado do stash (capability inexistente para fogos); se houver blocos na timeline referenciando o item, todos os blocos referenciados MUST ser removidos na mesma operação, reversível com um único Desfazer.
- **FR-018**: O usuário MUST poder ouvir um bloco de áudio durante a edição (audição isolada), pelo menu/contexto do bloco: a audição MUST tocar o trecho aparado do bloco e MUST parar ao acionar novamente ou ao clicar em qualquer outro lugar — espelhando a prévia isolada dos blocos de fogo (Q11). Iniciar Play Preview/Play Show MUST interromper qualquer audição em curso.

**Reprodução sincronizada**

- **FR-015**: A música MUST tocar em sincronia com o show durante Play Show e Play Preview: cada bloco MUST começar a reprodução exatamente no seu tempo marcado, a partir do início do trecho aparado (quando houver trim). Blocos de áudio em faixas diferentes MUST poder soar simultaneamente (polifonia total — Q8): todo bloco de camada visível reproduz no seu tempo mesmo quando seu tempo se sobrepõe ao de blocos em outras faixas. Pausa MUST congelar a reprodução e retomar/seek MUST reposicionar a música no offset exato (comportamento determinístico, como os fogos) (Q6). A duração efetiva do show MUST considerar o fim dos blocos de áudio: quando a música termina depois do último fogo, o Loop MUST aguardar o áudio encerrar antes de aplicar a regra existente de reinício (fumaça apagada + 3s) (Q4). No modo Loop, a música MUST reiniciar do início em sincronia com a timeline. Camadas ocultas (olho desligado) MUST suprimir a reprodução dos seus blocos. O Modo Teste MUST permanecer sem reprodução da camada de áudio.

**Persistência**

- **FR-016**: Um projeto com camadas de áudio MUST ser salvo e reaberto em `.fw` com 100% do estado de áudio intacto (camadas, faixas, blocos e músicas importadas), mantendo retrocompatibilidade integral: shows sem áudio e versões anteriores do formato MUST abrir sem qualquer mudança de comportamento.

### Key Entities

- **Camada de Áudio**: camada do show com tipo "áudio" (imutável após criação); possui abas na barra de camadas, estado de visibilidade e recolhimento, faixas próprias e posição na ordem canônica de camadas — paralela à Camada de Fogos.
- **Faixa (áudio)**: mesmo conceito de faixa das camadas de fogos: ocupação exclusiva, sem sobreposição de blocos.
- **Item de Áudio Importado (stash)**: música trazida pelo usuário; atributos: identificação interna, nome original do arquivo, formato, duração e conteúdo binário. Pertence ao projeto (stash único compartilhado — FR-008). A identidade do item é o nome original do arquivo (Q9): nomes duplicados na importação geram prompt de Substituir/Adicionar cópia ("cópia N" — FR-017).
- **Bloco de Áudio**: ocorrência de um item importado em uma faixa da timeline; atributos: faixa, tempo de início, trecho da música utilizado (padrão: duração integral; pode ser aparado pelas alças de trim) e duração resultante. Atributos exclusivos de fogos (trajetória, seed, cores, balanço) NÃO se aplicam.
- **Show (`.fw`)**: contêiner proprietário que passa a carregar também o estado das camadas de áudio, preservando compatibilidade com todos os formatos anteriores.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A partir de um projeto novo, o usuário cria uma camada de áudio e importa sua primeira música (por arraste ou pelo explorador de arquivos) em menos de 1 minuto, sem ajuda externa.
- **SC-002**: 100% dos arquivos nos formatos mais comuns listados (MP3, WAV, OGG, M4A/AAC, FLAC) são importados com sucesso; 100% dos arquivos de formatos não suportados são recusados com mensagem clara em pt-BR.
- **SC-003**: Um show com camadas de áudio salvo e reaberto preserva 100% de camadas, faixas, blocos e músicas importadas; um show sem áudio abre sem nenhuma mudança de comportamento em relação à versão atual.
- **SC-004**: Em um show completo com música, o início da reprodução coincide com o tempo marcado do bloco (a partir do trecho aparado, quando houver trim) com desvio de no máximo 0,1 segundo, e nenhum dessincronismo perceptível entre música e fogos ocorre durante a apresentação inteira; blocos sobrepostos em faixas distintas soam simultaneamente sem dropout audível (polifonia total — Q8); com Loop ligado, a música reinicia junto com o show — inclusive quando ela termina depois do último fogo (o Loop aguarda áudio + fumaça + 3s); pausar ou fazer scrubbing mantém a música no offset exato ao retomar.
- **SC-005**: 100% das operações de edição disponíveis para blocos de fogo (mover entre faixas, seleção múltipla, copiar/colar, duplicar camada, excluir, reordenar camadas) funcionam igualmente para conteúdo de camadas de áudio, sem regras extras além das documentadas nesta spec; a audição isolada de bloco via menu/contexto também funciona em 100% dos blocos (Q11).
- **SC-006**: Com o stash vazio, o texto de orientação é exibido; após o primeiro import ele desaparece; ao remover todas as músicas e voltar a ficar vazio, o texto reaparece — em 100% das transições observadas.
- **SC-007**: Importar um arquivo com nome já presente no stash apresenta as opções Substituir e Adicionar cópia em 100% das tentativas; substituir um item em uso preserva todos os blocos referenciantes (com trecho aparado reajustado à nova duração) e adicionar uma cópia cria um segundo item independente — em 100% dos casos observados.

## Assunções

- **Formatos aceitos (confirmado na clarify Q10)**: MP3, WAV, OGG, M4A/AAC e FLAC — os formatos de áudio mais suportados em navegadores hoje; demais extensões são recusadas com aviso. Lista validada pelo usuário em 2026-12-23; qualquer ajuste futuro exige nova clarificação.
- **Edição de áudio limitada a posição e trim (Q2)**: controle de volume por bloco, fades, equalização e processing ficam fora de escopo da v1; o que existe é posição temporal na timeline e aparar início/fim do trecho usado.
- **Modo Teste não reproduz áudio**: a camada de áudio só vale nos modos guiados pela timeline (Play Preview / Play Show); o Modo Teste permanece experiência livre idêntica ao atual.
- **Conteúdo binário embutido no `.fw`**: o show permanece 100% autocontido (filosofia do projeto de zero assets externos); consequência aceita: arquivos `.fw` com música crescem proporcionalmente ao tamanho das músicas importadas. Shows sem áudio gravam tabelas de áudio vazias (sem aumento perceptível) e mantêm compatibilidade integral de leitura com versões anteriores.
- **Desfazer global**: todas as operações de camadas/faixas/blocos/stash de áudio entram na pilha de undo existente, cobrindo também a deleção de item em uso (FR-014).
- **Impacto nas superfícies (web e MCP)**: o modelo de domínio do show e o formato `.fw` ganham camadas de áudio; as superfícies que inspecionam/salvam camadas — app web e ferramentas MCP — MUST permanecer consistentes. Na v1, as operações estruturais das ferramentas MCP existentes (criar/duplicar/excluir/reordenar camada via `manage_layer`/`duplicate_layer`, ciclo de vida `.fw` e inspeção) funcionam simetricamente para camadas de áudio; a criação de conteúdo (`add_cues`, coreografia) e a importação de músicas continuam exclusivas da UI web. Nenhuma ferramenta MCP específica de áudio é criada na v1 (Q7).
- **Ramificação**: a implementação ocorrerá em branch `014-audio-layer` cortada de `main`, conforme convenção do repositório; `main` já contém o trabalho mesclado da feature 013.
- **Convergência com a feature 013 (já mesclada em `main`)**: o painel vertical de camadas da 013 está em `main`, e seu botão `+` hoje cria e ativa uma camada diretamente; nesta feature, esse mesmo controle MUST passar a abrir o dropdown de tipo de camada (FR-001), mantendo o comportamento descrito — criar e ativar a camada escolhida. Nenhuma outra dependência da 013 é pressuposta; shows sem camadas de áudio permanecem indistinguíveis.
