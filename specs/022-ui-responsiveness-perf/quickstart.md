# Quickstart / Validation Guide: Desempenho e Fluidez da Interface do Planejador

**Feature**: `022-ui-responsiveness-perf`  
**Date**: 2026-12-27

## Pré-requisitos

- Node.js local em `~/.local/node/bin` (conforme `AGENTS.md`).
- Build e testes base:
  ```bash
  PATH="$HOME/.local/node/bin:$PATH" npm test
  PATH="$HOME/.local/node/bin:$PATH" npm run build
  ```

## Cenários de Validação

### V1 — Cliques e seleções instantâneos (US1 / SC-001)
1. Subir o app (`./dev.sh`) e abrir um show grande (~2.000 fogos em múltiplas camadas).
2. No DevTools Performance, gravar uma sequência de cliques em blocos diferentes e abertura/uso do modal de configurações.
3. **Esperado**:
   - Cada clique de seleção atualiza destaque + inspetor em `< 16 ms`.
   - Nenhuma chamada a `renderRuler`, `renderLanesAndClips`, `settingsModal.render` ou `engine.seekShowToTime` ocorre por simples troca de seleção.
   - Com o modal de configurações aberto, trocar seleção ou mover playhead não reconstrói o modal e preserva rolagem/foco.

### V2 — Gestos contínuos suaves (US2 / SC-002)
1. Em um show de ≥ 700 segundos com zoom alto, arrastar o playhead (scrub) continuamente e arrastar um bloco horizontalmente.
2. **Esperado**:
   - No máximo 1 atualização visual por quadro (`requestAnimationFrame`).
   - Fluidez ≥ 30 FPS durante o arrasto.
   - Ao soltar o ponteiro (`pointerup`), o cursor/bloco e o céu 3D terminam exatamente na posição final do ponteiro.

### V3 — Virtualização da régua e dos blocos (US3 / SC-003)
1. Com o show de 700+ segundos em zoom alto, inspecionar no DevTools:
   - `document.querySelectorAll('.tl-tick').length`
   - `document.querySelectorAll('.tl-clip').length`
2. Rolar horizontalmente de ponta a ponta.
3. **Esperado**:
   - Quantidade de `.tl-tick` reduzida em ≥ 75% em relação às 1.411 anteriores (proporcional à largura visível).
   - Blocos e marcações aparecem corretamente em toda a rolagem sem áreas vazias.

### V4 — Autosave não bloqueante com áudio grande (US4 / SC-004)
1. Carregar um show com áudio embutido (10–30 MB).
2. Aguardar > 2 segundos sem editar e realizar uma edição simples.
3. Verificar no DevTools Performance que `encodeFwFile` não aparece na main thread bloqueando o evento de clique (`< 20 ms`).
4. Recarregar a página (F5) após concluir a gravação em segundo plano e confirmar que a alteração foi restaurada.
5. Repetir o teste com `Ctrl+S` (salvamento manual) logo após editar e confirmar integridade do arquivo salvo.

### V5 — Palco 3D separado em 3 regiões (US5 / SC-005 / FR-009)
1. No modo `builder`, verificar que `#top-bar`, `#sidebar` e `#timeline-dock` não ficam sobrepostos ao `#fireworks-canvas` (que está dentro de `#stage-viewport`).
2. Redimensionar a altura da timeline, recolher/expandir a sidebar e redimensionar a janela.
3. Arrastar um fogo da biblioteca para o céu e clicar nos marcadores — confirmar precisão exata do posicionamento (coordenadas relativas ao `#stage-viewport`, não à janela inteira).
4. Entrar em `Play Show` (tela cheia) e sair com duplo `ESC` — confirmar que o palco expande para 100% da janela e depois retorna exatamente ao espaço restante do planejador.
5. Alternar para o cenário "Praia à Noite" e confirmar enquadramento correto sem cortes ou barras pretas.

### V6 — Paridade funcional e regressão zero (SC-006 / SC-007)
- Executar `PATH="$HOME/.local/node/bin:$PATH" npm test` → 100% dos testes passando (incluindo novos testes de `ShowChangeFlags`, windowing puro da timeline e protocolo delta do worker se aplicável).
- Executar `PATH="$HOME/.local/node/bin:$PATH" npm run build` e `npm run typecheck:mcp` → 0 erros.
- Confirmar ausência de novos botões, toggles ou alterações nos atalhos/fluxos existentes.
