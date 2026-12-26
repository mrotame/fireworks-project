# Contract: PlayShowBar + transporte do Play Show (UI)

Contrato normativo da interação da barra inferior e dos atalhos de teclado do
Play Show. Implementação: `src/ui/PlayShowBar.ts` (novo), fiação em
`src/main.ts`, estilos em `src/style.css`.

## Escopo e exclusividade (FR-008)

- Todos os controles descritos valem EXCLUSIVAMENTE em `appMode === 'play-show'`
  com tela cheia; Planejador e Modo Teste inalterados.
- Exceção explícita: dropdown de volume na TopBar do planejador (FR-006).
- A barra NÃO entra na lista de HUD recolhida do play-show
  (`#app.mode-play-show ... { display: none !important }`, `style.css:156-170`)
  nem exibe telemetria; o duplo ESC (`DoubleEscGuard`) permanece intocado e a
  barra não intercepta ESC.

## Revelação / ocultação (FR-003, SC-003, Q12)

- Zona de revelação: ponteiro a ≤ 96 px da borda inferior ⇒ barra visível com
  transição ≤ ~300 ms (opacidade + deslizamento vertical suave a partir da borda
  inferior, estilo Dock do Lucid).
- **Q12 — ocultação imediata**: quando o ponteiro sai da barra
  (`pointerleave` na superfície), o dock some NA HORA (sem grace de
  inatividade); a única guarda é arrasto em curso (scrub/volume segura a barra
  até o release). O atraso de 1200 ms vale apenas como fallback de idle quando
  o ponteiro não passou pela barra.
- Enquanto o ponteiro estiver **sobre a barra** (`pointerenter`), ela
  permanece visível sem ocultar automaticamente.
- Foco de teclado dentro dela continua revelando a barra (Q6) até o ponteiro
  sair da superfície.
- Se o ponteiro já estiver na zona quando o show inicia, a barra nasce
  visível (edge case "mouse parado na borda inferior").
- O show terminar/entrar em loop NÃO revela a barra sozinha.

## Elementos da barra

1. **Linha de progresso (acima dos controles)**: do começo ao fim; duração total =
   `computeTotalShowDurationSec(project)` (research R2); posição atual
   contínua; clique ⇒ seek para o instante proporcional; arrasto contínuo ⇒
   scrubbing (contrato abaixo). Inclui trilha mais espessa no hover/scrub,
   *thumb* circular com halo âmbar, faixa de prévia de hover e tooltip flutuante
   `M:SS` acompanhando o cursor.
2. **Transporte**: botões circulares com ícones SVG vetoriais nítidos (sem
   glifos Unicode crus) — retroceder 10 s, botão **principal** pausar/reproduzir
   em destaque âmbar `#f0a429`, avançar 10 s.
3. **Tempo em texto**: "M:SS / M:SS" (decorrido / duração total — Q4) em
   algarismos tabulares (`tabular-nums`), com o tempo decorrido destacado em
   `--text-primary` e o total em `--text-secondary`.
4. **Volume / status**: botão megafone (clique = mute/unmute) + barra arrastável
   0..100% na zona direita (junto ou substituindo indicador discreto de estado
   `Reproduzindo`/`Pausado`/`Fim do show` quando aplicável).

## Apresentação visual e ergonomia (FR-010, Q11)

- **Superfície**: *Obsidian Smoked Glass* coesa com o restante do PyroLab
  (fundo translúcido escuro + `backdrop-filter: blur(28px) saturate(180%)`,
  borda hairline com rim light superior e sombra de elevação profunda).
- **Dimensões**: dock largo e confortável (`width: min(860px, calc(100vw - 48px))`,
  `bottom: 24px`, `border-radius: 20px`, padding generoso) com adaptação
  responsiva para viewports estreitos (≤ 640 px).
- **Layout em 3 zonas**: `grid-template-columns: 1fr auto 1fr` — esquerda
  (tempo decorrido / total), centro (transporte `−10s`, `▶/❚❚` maior em âmbar,
  `+10s`), direita (volume e/ou status discreto), garantindo centralização
  geométrica do Play/Pause.
- **Acessibilidade**: `:focus-visible` com contorno âmbar nítido em todos os
  controles interativos; `aria-label` e `title` em pt-BR refletindo o estado
  atual (`Pausar`, `Retomar`, `Reproduzir novamente`).

## Scrubbing contínuo (FR-004, Q5/Q7)

- Ao iniciar arrasto (`pointerdown` na linha): entrar em modo scrub —
  silenciar áudio (ganho 0 + parar blocos de música), pausar avanço
  automático, `setPointerCapture`.
- Durante o arrasto: a cada movimento, atualizar o céu para o instante sob o
  cursor via `engine.seekShowToTime` (caminho determinístico silencioso) e o
  texto/tempo junto.
- Ao soltar (`pointerup`/`pointercancel`): sair do modo scrub restaurando o
  estado ANTERIOR de reprodução (tocando ou pausado) e o ganho de áudio; se o
  estado anterior era `'playing'`, re-sincronizar os blocos de música na nova
  posição via `activeAudioPlanAt` (mantendo `stopAllBlocks()` se `t` estiver
  além de todos os blocos de áudio).
- Cálculo de posição na barra usa guarda `totalSec > 0 ? clamp(t / totalSec, 0, 1) : 0`.

## Teclado no Play Show (FR-001, FR-002, FR-005)

Handler existente com early-return em play-show (`main.ts:3356-3363`):

| Tecla | Ação | Clamp |
| :--- | :--- | :--- |
| `Space` | toggle pause/resume (`playing`/`waiting-*` ↔ `paused` preservando `pausedFromState`); em `finished-dark`, reinicia do início (`0.0s`) | — |
| `ArrowLeft` | retroceder 10 s | mínimo 0 |
| `ArrowRight` | avançar 10 s | máximo = duração total |
| `ArrowUp` | volume +5 | máximo 100; se `nextPct > prevPct && nextPct > 0` partindo de mutado ⇒ unmute automático (Q8) |
| `ArrowDown` | volume −5 | mínimo 0; mantém estado de mudo |
| `Escape` | INALTERADO — duplo ESC continua sendo a única saída | — |

## Fim do show sem loop (FR-009, Q10)

Ao atingir a duração total com Loop desativado: permanecer em tela cheia no
céu escuro com o show pausado no final (`finished-dark`); sair via duplo ESC
ou revelar a barra para retroceder/reproduzir novamente (clicar Play ou
pressionar `Space` em `finished-dark` reinicia de `0.0s`). Com Loop ativo, a
regra existente (céu limpo + 3 s) vale; pausar durante `waiting-clear` ou
`waiting-loop-delay` congela a espera e `resume()` retoma o mesmo estado
(`pausedFromState`).

## Volume — regras de estado (FR-005, Q8, edge cases)

- Mudo não sobrescreve o nível salvo: desmutar restaura o último `volumePct`.
- Arrastar o volume para 0 NÃO ativa mudo.
- Aumentar acima de 0 (teclado ou arrasto, com `nextPct > prevPct && nextPct > 0`)
  partindo de mutado ⇒ unmute automático na mesma alteração; já em 100% mutado,
  pressionar `↑` não altera o volume e mantém o mudo.
- Toda alteração de volume/mudo marca o projeto como dirty (Q6), via
  `store.updateSettings` com colapso de gesto em uma entrada de undo.
- Feedback pós-entrega (Q13): o arrasto da barra de volume usa PREVIEW ao vivo
  durante o `pointermove` (pinta o fill local + consumidores de Web Audio, sem
  store — nada de timeline.render/autosave/bridge por evento) e só COMMITA no
  pointerdown/release final; a hit area do trilho é generosa (~22px de altura,
  trilho visual de 4px que engrossa no hover). A mesma classe de correção vale
  para o dropdown de volume da TopBar.

## Dropdown da TopBar do planejador (FR-006, Q2)

- Botão `tb-mute-btn`: clique CONTINUA mutando/desmutando.
- Hover sobre o botão ⇒ dropdown vertical com controlador de volume
  arrastável; fechado ao sair do hover (grace curto) e por
  `closeAllPopovers()` (exclusão mútua com os popovers existentes).
- Alterações no dropdown seguem as mesmas regras de estado/dirty da barra.