# Contract: Interações de Interface, Modos e Atalhos

**Feature**: `003-show-builder` | **Date**: 2026-12-20

## 1. Layout do Modo Planejador (`builder`)

- **Barra Superior (`#top-bar`)**:
  - Esquerda: Título editável do show (`input` discreto) + indicador de alterações não salvas (`•`).
  - Centro:
    - Botão `Play Preview` (alterna para `Pausar` durante reprodução) + botão `Parar` (visível/ativo durante preview ou pausa) + indicador de tempo atual (`MM:SS.d / MM:SS.d`).
    - Botão `Play Show` (destaque sutil de apresentação em tela cheia).
    - Toggle `Loop` (ativa/desativa repetição contínua pós-céu limpo + 3s no `Play Show`).
  - Direita:
    - Botão `Modo Teste` (alterna para o modo livre idêntico ao MVP).
    - Botões `Novo`, `Abrir .fw`, `Salvar .fw`.
- **Barra Lateral Esquerda (`#sidebar`)**:
  - Mantém os 17 tipos de fogos, 9 composições químicas, botão de Mudo e botão *Reflexo / Horizonte*.
  - No modo `builder`: pressionar e arrastar (`> 6 px`) qualquer tipo de fogo da lista inicia o arraste para a barra de timeline com preview flutuante; clicar normalmente seleciona o tipo ativo (e se um cue estiver selecionado, mudar a paleta química na barra lateral pode atualizar a paleta ativa para novos arrastes, enquanto o inspetor da timeline muda a cor do cue selecionado).
- **Palco Central (Céu + `#sky-stage-overlay`)**:
  - No modo `builder`: clicar em área vazia do céu NÃO dispara fogos manualmente (limpa seleção atual); quando um cue está selecionado, exibe um marcador 2D arrastável (retículo colorido pela paleta do cue + nome do tipo + posição %) para reposicionamento livre no céu. Demais cues podem aparecer como pontos sutis de referência para facilitar composições simétricas.
- **Barra Inferior de Timeline (`#timeline-dock`)**:
  - Cabeçalho da timeline:
    - Botão `+ Faixa`, controle de duração do show, toggle `Snap` (grade magnética, com dica `Alt = livre`), controles de Zoom (`-` / `+`), e **Inspetor compacto do evento selecionado** (mostrando tipo, seletor de cor química, campo numérico de tempo, botão `Duplicar` e botão `Excluir`).
  - Corpo da timeline:
    - Coluna esquerda fixa de rótulos das faixas (`Faixa 1`, `Faixa 2`, ...).
    - Área rolável horizontalmente contendo:
      - Régua temporal clicável/arrastável para posicionar o `playhead`.
      - Linhas das faixas com grade vertical sutil e blocos retangulares proporcionais dos fogos (`FR-024`):
        - Largura = `totalDurationSec * zoomPxPerSec`.
        - Cor/borda = cor da paleta do fogo (ou cor autêntica do tipo).
        - Conteúdo = ícone SVG + nome do tipo no topo + barras de forma de onda (waveform) destacando visualmente o pico da explosão.
      - Cursor vertical contínuo (`playhead`) cruzando todas as faixas.

---

## 2. Layout do Modo Teste (`sandbox`)

- Oculta `#top-bar`, `#timeline-dock` e `#sky-stage-overlay`.
- Exibe `#sidebar` (com a mesma dica original do MVP), `#sidebar-toggle`, `#launch-hint` e libera disparo manual ao clicar/segurar no céu.
- Exibe um botão flutuante discreto no canto superior direito: `← Voltar ao Planejador`.
- Ao clicar em `← Voltar ao Planejador`: limpa partículas de teste ativas e retorna ao modo `builder` preservando 100% do `ShowProject` em andamento.

---

## 3. Layout do Modo Apresentação (`play-show`)

- Classe `.mode-play-show` no `#app`: oculta 100% da HUD (`#top-bar`, `#sidebar`, `#sidebar-toggle`, `#timeline-dock`, `#sky-stage-overlay`, `#launch-hint`, `#debug-overlay`) e oculta o cursor após breve inatividade.
- Solicita tela cheia (`document.documentElement.requestFullscreen()`).
- Inicia show de `0,0s` automaticamente com áudio desbloqueado pelo clique no botão `Play Show`.
- **Comportamento do Duplo `ESC`**:
  - 1º `ESC` (ou saída não programática de tela cheia): mantém `.mode-play-show` e o show rodando; exibe aviso discreto centralizado no topo (`Pressione ESC novamente em até 3s para encerrar o show`).
  - 2º `ESC` dentro de 3s: encerra o show imediatamente, limpa o motor, sai de tela cheia se ativo e retorna ao modo `builder` no estado exato anterior.
  - Expiração de 3s sem 2º `ESC`: esconde o aviso e continua o show sem HUD.

---

## 4. Tabela de Atalhos de Teclado

| Contexto | Tecla | Ação |
| -------- | ----- | ---- |
| `builder` (fora de `<input>`) | `Space` | Alternar `Play Preview` / `Pausar` |
| `builder` (fora de `<input>`) | `Delete` / `Backspace` | Excluir evento selecionado na timeline |
| `builder` (fora de `<input>`) | `Ctrl+D` / `Cmd+D` | Duplicar evento selecionado |
| `builder` (fora de `<input>`) | `Ctrl+S` / `Cmd+S` | Salvar arquivo `.fw` |
| `builder` (fora de `<input>`) | `Escape` | Desselecionar evento / cancelar arraste |
| `builder` (arrastando bloco) | `Alt` (segurar) | Desativar snap magnético temporariamente |
| `builder` ou `sandbox` (fora de `<input>`) | `1`–`0`, `Q`–`U`, `M`, `Tab` | Atalhos originais da sidebar (tipo, mudo, recolher sidebar) |
| `play-show` | `Escape` | 1º: exibir confirmação (3s); 2º em ≤ 3s: encerrar show e voltar ao `builder` |
| `play-show` | Todas as demais teclas | Ignoradas (nenhum atalho de edição ou sidebar é disparado) |
| Qualquer `<input>` focado | Todas exceto `Enter`/`Escape` | Ignorar atalhos globais para não atrapalhar digitação |
