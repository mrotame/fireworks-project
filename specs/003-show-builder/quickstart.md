# Quickstart Validation Guide: Construtor de Shows Pirotécnicos

**Feature**: `003-show-builder` | **Date**: 2026-12-20

## Pré-requisitos

- Node.js LTS local instalado em `~/.local/node/bin` (conforme `AGENTS.md`).
- Navegador moderno com WebGL2 (Chrome ou Firefox Linux).

## 1. Validação Automatizada (Build + Testes Unitários)

```bash
# Rodar toda a suíte de testes unitários (inclui FwFormat, ShowStore, FireworkTiming, ShowPlayback, DoubleEscGuard)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Verificação estrita de tipos TypeScript + build de produção Vite
PATH="$HOME/.local/node/bin:$PATH" npm run build
```

**Resultado esperado**:
- Todos os testes unitários existentes e novos passam com 0 falhas.
- `tsc && vite build` conclui sem erros nem warnings de tipos.

## 2. Subir o Aplicativo Localmente

```bash
./dev.sh
```

Abrir `http://localhost:5173` no navegador.

## 3. Roteiro de Validação Ponta a Ponta (Manual)

### Cenário A — Construção na Timeline, Blocos com Waveform e Marcador 2D (US1, FR-001..FR-006, FR-024)
1. Confirme que o aplicativo abre no modo **Planejador** (barra superior, sidebar esquerda, céu escuro no centro, barra de timeline na base).
2. Clique em área vazia do céu e confirme que **não** dispara fogo manualmente.
3. Selecione a paleta **Vermelho** na sidebar e arraste *Chrysanthemum* para `1,0s` na `Faixa 1`.
   - Verifique o bloco retangular na cor vermelha, comprimento proporcional (~4s), ícone + nome e forma de onda interna com pico claro da explosão.
4. Arraste *Willow* (cor **Ouro**) para o mesmo instante `1,0s` na `Faixa 2` (confirme comprimento maior ~5,6s que *Chrysanthemum*).
5. Arraste *Multi-Break* para `4,0s` na `Faixa 1` e confirme os múltiplos picos na waveform interna.
6. Com um bloco selecionado, arraste seu marcador 2D no céu para a esquerda/topo; selecione outro bloco e arraste seu marcador para a direita.
7. Teste arrastar um bloco horizontalmente com **Snap** ligado, depois segurando `Alt` (movimento livre fino), e depois desligando o botão **Snap**.
8. Teste **Duplicar**, alterar **Cor** no inspetor e **Excluir** um bloco.

### Cenário B — Modo Teste (Sandbox Idêntico ao MVP) (FR-023)
1. Clique em **Modo Teste** na barra superior.
2. Confirme que a timeline e barra de construção somem e que clicar/segurar no céu dispara fogos e rajadas livremente como no MVP.
3. Clique em **← Voltar ao Planejador** e confirme que todos os eventos montados na timeline continuam intactos.

### Cenário C — `Play Preview` (US2, FR-007..FR-008)
1. Posicione o playhead em `0,0s` clicando na régua e clique em **Play Preview**.
2. Confirme que o cursor avança em tempo real e cada fogo dispara exatamente no instante programado, na cor e posição 2D definidas, com áudio sincronizado.
3. Clique em **Pausar**, mova o playhead para `2,0s`, retome e depois clique em **Parar**.
4. Teste clicar em **Play Preview** com a timeline vazia (após clicar em **Novo**) e confirme o aviso claro em português.

### Cenário D — Salvar e Carregar `.fw` (US3, FR-014..FR-020)
1. Dê um nome ao show (ex.: `Reveillon Teste`), ative **Reflexo / Horizonte** e ative **Loop**.
2. Clique em **Salvar .fw** e confirme o download do arquivo `reveillon-teste.fw` (arquivo binário iniciado por `PYFW`).
3. Recarregue a página (`F5`) para começar do zero.
4. Clique em **Abrir .fw** e carregue `reveillon-teste.fw`.
5. Confirme restauração 100% idêntica: título, todos os eventos, tempos, faixas, cores, posições 2D no céu, *Reflexo / Horizonte* ativo, *Loop* ativo, zoom, snap e playhead.
6. Tente abrir um arquivo `.txt` renomeado para `.fw` ou um `.fw` com 1 byte alterado: confirme mensagem de erro amigável em português e preservação intacta do show atual.

### Cenário E — `Play Show` em Tela Cheia, Duplo `ESC` e Loop com Pausa de 3s (US4, FR-009..FR-013)
1. Com **Loop** desligado, clique em **Play Show**.
2. Confirme entrada em tela cheia e **0 elementos de HUD visíveis**.
3. Pressione `ESC` **uma vez**: confirme que o show **não para**, a HUD continua oculta e aparece o aviso discreto de confirmação por 3 segundos.
4. Aguarde mais de 3 segundos sem pressionar `ESC`: confirme que o aviso some e o show continua rodando.
5. Deixe o show chegar ao final: confirme que a tela permanece no céu escuro sem expor a HUD.
6. Pressione `ESC` **duas vezes** dentro de 3 segundos: confirme saída imediata do show e retorno integral à HUD de construção.
7. Ative **Loop**, clique em **Play Show** novamente e aguarde o último fogo apagar totalmente (última faísca e fumaça): confirme a pausa de **3 segundos** no céu escuro seguida de reinício automático em `0,0s`. Encerre com duplo `ESC`.
