# Feature Specification: Controles de Reprodução do Show em Tela Cheia (Play Bar)

**Feature Branch**: `021-playshow-playbar`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Precisamos ser capazes de pausar / avançar / voltar o show durante sua execução. Quero uma barra de play igual a de um video. Ao abaixar o mouse para a parte de baixo da tela (referência: o Dock do shell Lucid, que aparece só ao mover o mouse quase para fora da tela na parte de baixo) o menu inferior deve ficar escondido o tempo todo, a não ser que o mouse mova para baixo. No menu inferior, uma barra igual à de reprodução que vai do começo ao fim do vídeo: clicar em qualquer parte pula o show para aquele momento. Botão de pausar (barra de espaço também pausa/despausa). Seta para cima/baixo aumenta/diminui o volume; seta para esquerda/direita retrocede/avança o show em 10 segundos. Botões de retroceder/avançar e um botão de volume: clicar no megafone muta/desmuta; arrastar a barra aumenta/diminui o volume. Na barra superior do planejador, o botão de áudio (que só muta/desmuta) ganha um dropdown vertical com controlador de volume."

## Clarifications

### Session 2026-12-26

- Q1 (escopo): Os controles de reprodução valem para quais modos? → A: Apenas o modo Play Show em tela cheia. Planejador e Modo Teste permanecem como estão.
- Q2 (botão de áudio do planejador): Clique NOVO comportamento vs. dropdown? → A: O clique CONTINUA mutando/desmutando; o dropdown vertical com controlador de volume abre ao passar o mouse (hover) sobre o botão.
- Q3 (persistência de volume/mudo): Onde ficam volume e mudo? → A: Persistidos como configurações do projeto — via `.fw` e no cache de sessão (feature 017) — restaurando junto com o show.
- Q4 (indicador de tempo): A linha de progresso mostra tempo em texto? → A: Sim — mostrar tempo decorrido / duração total (ex. "0:12 / 1:30") junto à barra.
- Q5 (scrubbing): Só clique ou arrasto contínuo na linha de progresso? → A: Clique E arrasto contínuo — o show acompanha o mouse enquanto o usuário arrasta ao longo da linha, como num player de vídeo.
- Q6 (alterações não salvas): Alterar volume ou mudo (no dropdown do planejador ou no Play Show) marca o projeto como alterado (dirty)? → A: Sim, marca o projeto como alterado tanto pelo dropdown do planejador quanto pelo Play Show.
- Q7 (áudio durante scrubbing contínuo): O que acontece com áudio e simulação durante o arrasto contínuo na barra de progresso? → A: Silencia o áudio e pausa o avanço automático enquanto arrasta, atualizando o céu visualmente para o instante sob o mouse; ao soltar, retoma áudio e estado anterior (tocando ou pausado).
- Q8 (desmutar ao aumentar volume): Com o som mutado, aumentar o volume (↑ ou arrastar acima de 0%) deve desmutar automaticamente? → A: Sim, aumentar o volume acima de 0% desmuta automaticamente; diminuir (↓) ou arrastar para 0% mantém o estado de mudo atual.
- Q9 (duração total da barra): O que define a duração total exibida na barra de progresso e o limite direito de avançar/arrastar? → A: A duração total da timeline incluindo o período de espera até a última faísca/fumaça apagar.
- Q10 (fim do show sem loop): Ao atingir o fim da duração total com o Loop desativado (ou ao clicar no fim da barra), o Play Show sai sozinho ou permanece em tela cheia? → A: Permanece em tela cheia no céu escuro com o show pausado no final (saída via duplo ESC, ou revelar a barra para voltar/reproduzir novamente).
- Q11 (aparência e tamanho da barra inferior): A primeira implementação da barra inferior ficou visualmente simples e pequena demais. Qual o padrão visual esperado? → A: Dock flutuante generoso e refinado estilo player de vídeo moderno / Obsidian Smoked Glass do PyroLab (mais largo e espaçoso, revelação deslizante suave inspirada no Dock do Lucid, linha de progresso no topo com thumb arrastável, prévia de hover e tooltip de tempo, ícones SVG vetoriais nítidos em vez de texto/Unicode simples, botão Play/Pause circular principal em âmbar `#f0a429`, layout em 3 zonas equilibradas `[tempo] [−10 · ▶/❚❚ · +10] [volume/status]` e permanência visível enquanto o ponteiro estiver sobre a barra ou arrastando).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pausar, avançar e voltar durante a apresentação (Priority: P1) 🎯 MVP

Durante um Play Show em tela cheia, o espectador/apresentador consegue pausar a execução, avançar 10 segundos e retroceder 10 segundos usando teclado e botões da barra inferior, sem sair do modo tela cheia.

**Why this priority**: é a dor central — durante a apresentação não há controle nenhum sobre o tempo; pausar/avançar/voltar é o valor mínimo que torna o show apresentável ao vivo.

**Independent Test**: iniciar um Play Show de 30 s, pausar com espaço (show congela), avançar/voltar 10 s com as setas e confirmar que a execução continua do ponto correto — tudo testável isoladamente.

**Acceptance Scenarios**:

1. **Given** um show tocando em tela cheia, **When** o usuário pressiona a barra de espaço, **Then** a execução pausa (som e simulação congelados) e o mesmo gesto despausa de onde parou.
2. **Given** o show tocando no tempo 15 s de 30 s, **When** o usuário pressiona a seta para a direita, **Then** a execução salta para 25 s e continua do ponto novo; com a seta para a esquerda em 25 s, volta para 15 s.
3. **Given** o show pausado, **When** o usuário clica no botão de pausar/reproduzir da barra inferior, **Then** o estado inverte (retoma ou pausa) exatamente como a barra de espaço.

---

### User Story 2 - Barra de reprodução estilo vídeo com scrubbing (Priority: P2)

Uma barra flutuante na parte de baixo da tela — escondida por padrão, revelada quando o mouse se aproxima da borda inferior (comportamento inspirado no Dock do shell Lucid) — contém uma linha de progresso do começo ao fim do show. Clicar em qualquer ponto da linha pula o show para aquele instante; a linha mostra continuamente onde a execução está.

**Why this priority**: sem scrubbing visual o apresentador não consegue "ir para o finale" rapidamente; depende do P1 (mesma barra e mesmos comandos de tempo), mas entrega valor próprio.

**Independent Test**: iniciar o Play Show, mover o mouse até a borda inferior (barra aparece), clicar no meio da linha de progresso e verificar que o show salta para ~50% da duração; sair o mouse e a barra some.

**Acceptance Scenarios**:

1. **Given** o Play Show tocando com o mouse parado no meio da tela, **When** o usuário move o mouse até a faixa inferior da tela, **Then** a barra de controles desliza para vista em menos de ~300 ms; ao afastar o mouse da barra, ela some imediatamente (Q12 — feedback pós-entrega; antes: curto atraso).
2. **Given** a barra visível sobre um show de 60 s no tempo 10 s, **When** o usuário clica na linha de progresso na posição correspondente a 45 s, **Then** o show pula para 45 s e continua a execução daquele ponto; ao arrastar o cursor pela linha, o show acompanha o movimento contínuamente, e o texto "decorrido / duração" (ex. "0:12 / 1:30") atualiza junto.
3. **Given** a barra escondida, **When** o show termina (ou entra em loop), **Then** a barra não reaparece sozinha — só o movimento do mouse a revela. Com o Loop desativado, o Play Show permanece em tela cheia no céu escuro pausado no final (saída via duplo ESC, ou revelar a barra para voltar/reproduzir novamente).

---

### User Story 3 - Controle de volume na apresentação e no planejador (Priority: P2)

Durante o Play Show há botão de megafone (muta/desmuta por clique) e barra de volume arrastável na barra inferior; setas ↑/↓ ajustam o volume. No planejador, o botão de áudio da barra superior mantém o clique para muta/desmuta e ganha um dropdown vertical (aberto por hover) com um controlador de volume arrastável. Volume e mudo são configurações do projeto: persistem no `.fw` e no cache de sessão.

**Why this priority**: ajuste fino de áudio ao vivo é essencial, mas o show já toca com mudo global existente — este story complementa o controle anterior.

**Independent Test**: no planejador, passar o mouse sobre o botão de áudio (dropdown vertical abre), arrastar o controlador de volume e trocar de cenário/sair e voltar: o nível persiste; durante o Play Show, ↑/↓ e o megafone alteram/mutam o som imediatamente.

**Acceptance Scenarios**:

1. **Given** o planejador com o botão de áudio visível, **When** o usuário passa o mouse sobre ele, **Then** um dropdown vertical abre com um controlador de volume arrastável; clicar no botão continua mutando/desmutando normalmente.
2. **Given** o Play Show tocando, **When** o usuário pressiona ↑ (ou ↓), **Then** o volume sobe (ou desce) em passos audíveis, com limite mínimo 0 e máximo 100%.
3. **Given** um projeto com volume ajustado para 60% salvo em `.fw`, **When** o arquivo é aberto de novo (ou a sessão é restaurada pelo autosave), **Then** o volume volta a 60% — assim como o mudo, se estava ativo.

---

### Edge Cases

- **Mouse parado na borda inferior**: se o cursor já estiver na zona de revelação quando o show inicia (ou ao sair do fullscreen), a barra deve começar visível e só esconder após o atraso de inatividade — nunca "prendida" escondida com o mouse em cima.
- **Salto para o início/fim**: clicar na posição 0 volta ao começo do show; clicar no fim leva ao último instante da duração total (incluindo o período de espera até a última faísca/fumaça apagar). Se o modo Loop estiver ativo, o reinício segue a regra existente de céu limpo + 3 s.
- **Setas em conflito com a duração**: avançar 10 s perto do fim clamp no fim do show; retroceder clamp no início — nunca tempo negativo ou além da duração.
- **Pausa + loop**: pausar durante a fase "aguardando céu limpo" do loop congela essa espera também; despausar retoma a contagem de onde parou.
- **Mudo vs. volume 0**: mutar não sobrescreve o nível de volume salvo — desmutar restaura o último nível; arrastar o volume para 0 não ativa o estado de mudo. Se o áudio estiver mutado, aumentar o volume (↑ ou arrastar acima de 0%) desmuta automaticamente; diminuir (↓) ou arrastar para 0% mantém o estado de mudo atual.
- **Dropdown do planejador vs. outros popovers**: o dropdown de volume do botão de áudio mutua a exclusão com os demais popovers da barra superior (comportamento existente de popovers).
- **Show vazio / sem cue**: barra inferior pode aparecer (o show tem duração), mas pular/avançar respeita a duração mínima válida do projeto.
- **Modo Teste**: nenhum controle novo — o Modo Teste permanece intocado (clique/segure para testar fogos).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Durante o Play Show, o sistema MUST permitir pausar e despausar a execução via barra de espaço e via botão dedicado da barra inferior, congelando simulação, áudio e contagem do loop no mesmo instante.
- **FR-002**: Durante o Play Show, o sistema MUST permitir retroceder e avançar exatamente 10 segundos a partir do tempo atual (teclado ← → e botões dedicados), clampado entre o início e o fim do show.
- **FR-003**: O sistema MUST exibir uma barra de reprodução flutuante na parte inferior da tela, escondida por padrão durante o Play Show, revelada quando o ponteiro se aproxima da borda inferior (zona de revelação inspirada no Dock do Lucid) e ocultada novamente após inatividade do ponteiro.
- **FR-004**: A barra MUST conter uma linha de progresso que vai do começo ao fim do show — sendo a duração total exibida e o limite direito de avançar/arrastar a duração total da timeline incluindo o período de espera até a última faísca/fumaça apagar —, mostrando a posição atual continuamente e um indicador de tempo em texto (decorrido / duração total, estilo "0:12 / 1:30"); clicar em qualquer ponto dela MUST pular a execução para o instante correspondente à posição clicada, e arrastar o cursor ao longo da linha MUST fazer scrubbing contínuo (silenciando o áudio e pausando o avanço automático durante o arrasto enquanto o céu atualiza visualmente para o instante sob o cursor; ao soltar, retoma o áudio e o estado anterior de reprodução — tocando ou pausado).
- **FR-005**: A barra MUST conter botão de megafone que muta/desmuta por clique e uma barra de volume arrastável que ajusta o nível de 0% a 100% (arrastar aumenta/diminui); setas ↑/↓ MUST ajustar o volume em passos perceptíveis dentro dos mesmos limites. Com o áudio mutado, aumentar o volume acima de 0% (↑ ou arrasto) MUST desmutar automaticamente; diminuir (↓) ou arrastar para 0% mantém o estado de mudo atual.
- **FR-006**: No planejador, o botão de áudio da barra superior MUST manter o clique para muta/desmutar e MUST abrir um dropdown vertical com controlador de volume arrastável quando o ponteiro passa sobre o botão.
- **FR-007**: Volume (0–100%) e estado de mudo MUST ser configurações do projeto, persistidas no formato nativo `.fw` e restauradas pela abertura de arquivo e pelo autosave de sessão (feature 017); qualquer alteração de volume ou mudo (no dropdown do planejador ou durante o Play Show) MUST marcar o projeto como alterado (dirty); abrir um projeto sem esses dados MUST usar o comportamento atual (não mudo, volume padrão).
- **FR-008**: Os controles novos (barra inferior, atalhos de espaço/setas durante o show) MUST valer exclusivamente no modo Play Show em tela cheia; Planejador e Modo Teste MUST manter seu comportamento atual (o dropdown do planejador é exceção explícita da FR-006).
- **FR-009**: Os controles MUST respeitar as proteções existentes da apresentação — a saída por duplo ESC MUST continuar funcionando e a barra inferior NÃO MUST interferir nesse fluxo nem exibir telemetria. Ao atingir o fim da duração total com o Loop desativado (ou ao clicar no final da barra), o Play Show MUST permanecer em tela cheia no céu escuro com o show pausado no final, permitindo sair via duplo ESC ou revelar a barra para retroceder/reproduzir novamente.
- **FR-010**: A barra inferior MUST seguir um padrão visual de dock flutuante generoso e coeso com o estilo *Obsidian Smoked Glass* do PyroLab (Q11): largura confortável em tela cheia (ex.: `min(860px, calc(100vw - 48px))`, responsiva em telas estreitas), revelação com transição suave de opacidade + deslizamento vertical a partir da borda inferior (≤ ~300 ms), linha de progresso posicionada **acima** dos controles com trilha espessa ao hover/arrasto, indicador circular (*thumb*), prévia de hover e tooltip flutuante de tempo (`M:SS`), controles com ícones SVG vetoriais nítidos (sem caracteres Unicode crus), hierarquia clara destacando o botão circular principal Play/Pause em âmbar dourado (`#f0a429`) e layout equilibrado em 3 zonas (`[tempo]` | `[−10s, ▶/❚❚, +10s]` | `[volume / status]`). A barra MUST permanecer visível enquanto o ponteiro estiver sobre ela ou durante o arrasto da linha de progresso/volume.

### Key Entities

- **Controle de áudio do projeto**: par {volume: 0–100%, mudo: booleano} pertencente às configurações do show; vive no mesmo nível das demais configurações persists (`.fw` + autosave), aplicado a TODA a saída sonora (fogos e música).
- **Barra de reprodução**: componente flutuante do Play Show com {visível/escondida, posição de reprodução, duração total, controles: pausar/reproduzir, retroceder 10 s, avançar 10 s, megafone, barra de volume, linha de progresso}.
- **Estado de reprodução pausada**: congelamento coordenado de simulação + áudio + espera de loop no instante atual.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Após pausar (espaço ou botão) e despausar, o show retoma exatamente no instante da pausa — nenhuma explosão "atrasada" ou perdida perceptível ao espectador.
- **SC-002**: Um salto de scrubbing (clique na linha de progresso) reflete no show em até 1 segundo após o clique, em qualquer posição da duração do show (de 5 s a 3600 s).
- **SC-003**: A barra inferior aparece em até ~300 ms após o ponteiro entrar na zona de revelação e esconde-se sozinha quando o ponteiro se afasta (sem cliques extras).
- **SC-004**: 100% das configurações de volume/mudo definidas antes de salvar um `.fw` voltam idênticas ao reabrir o arquivo ou restaurar a sessão.
- **SC-005**: Nenhum comportamento novo é observável fora do Play Show e do dropdown do planejador ( Planejador, Modo Teste, Preview e fluxos existentes inalterados).
- **SC-006**: Em tela cheia (1280×720+ e meia-tela), a barra apresenta hierarquia visual clara de player de vídeo moderno (trilha de progresso acima dos controles com *thumb* e tooltip de hover, ícones SVG nítidos, botão Play/Pause principal em âmbar e 3 zonas equilibradas), sem cortes nem sobreposição entre elementos.

## Assumptions

- A zona de revelação e o atraso de ocultação seguem a referência citada pelo usuário (Dock do Lucid): faixa inferior da tela; o valor numérico fino (px da zona, ms de atraso) é decisão de planejamento, não da spec.
- "Igual a um vídeo" refere-se à forma/funcionalidade da barra (linha de progresso + transporte), não a uma integração com player de vídeo externo — todo o áudio continua sendo o sintetizador procedural existente.
- O volume se aplica igualmente a fogos e música (saída sonora única do show); não há mixing por camada/elemento.
- Passos de teclado: ←/→ = ±10 s (fixo, pedido explícito); ↑/↓ = passos de volume (graneularidade é decisão de planejamento).
- Múltiplos shows/shows longos: um show ativo por vez (mesma premissa da feature 017).
- Dependência existente reutilizada: playback determinístico com seek (base do autosave/preview) e persistência `.fw` v9+.