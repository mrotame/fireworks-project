# Quickstart: Mapa de Calor de Explosões (feature 020)

Guia de validação end-to-end. Referências: [spec.md](./spec.md), [data-model.md](./data-model.md), [contracts/mcp-get-heatmap.md](./contracts/mcp-get-heatmap.md).

## Pré-requisitos

```bash
cd /home/otame/dev/fireworks-project
PATH="$HOME/.local/node/bin:$PATH" npm install   # se necessário
```

## 1. Gates automatizados

```bash
PATH="$HOME/.local/node/bin:$PATH" npx vitest run tests/unit/burst-heatmap.test.ts   # lógica pura: grade, escopos, janela temporal, paridade web↔MCP
PATH="$HOME/.local/node/bin:$PATH" npm test                                          # suíte completa (incl. mcp-server-tools com tool #20)
PATH="$HOME/.local/node/bin:$PATH" npm run build                                     # TypeScript strict verde
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp && PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp
python3 scripts/mcp-stdio-smoke.py --expect-tools 20
```

Esperado: tudo verde; contagem de tools 20; matriz legada `.fw` v1–v9 intocada (nenhuma mudança de codec).

## 2. Mapa global no navegador (SC-001, SC-003, SC-005)

1. `./dev.sh` e abrir o Planejador.
2. Criar show com ≥ 10 fogos concentrados em 2–3 regiões (ex.: arrastar 5 Peony para o canto esquerdo alto, 5 para a direita).
3. Clicar o toggle **"Mapa de calor"** na barra superior.
   - Esperado: overlay aparece em < 100 ms; regiões concentradas em tons quentes (laranja/vermelho), dispersas em azul; céu vazio permanece transparente.
4. Alternar vista **Topo** no popover.
   - Esperado: painel/minimapa compacto translúcido em um canto do palco com eixos rotulados (`Largura` × `Profundidade`), mantendo o céu visível atrás e refletindo as diferenças de depth entre camadas (Q7).
5. Com o show vazio, verificar o mapa: 100% transparente + indicador discreto `Sem dados`.
6. Desligar o olho de uma camada com fogos e ativar "Todas as camadas" no popover.
   - Esperado: calor das camadas ocultas passa a contar; desligar a opção remove.
7. Ligar/desligar o toggle 20 vezes seguidas.
   - Esperado: sem resíduo visual após desligar; FPS do Planejador inalterado.
8. Criar ou verificar show com explosões isoladas (sem sobreposição):
   - Esperado: centros aparecem em tons frios (azul/roxo), nunca vermelho (Q6).

## 3. Mapa temporal por seleção (US2)

1. Com o toggle ligado, arrastar marquee sobre 3 blocos próximos na timeline.
   - Esperado: mapa recalculado mostrando apenas as 3 explosões selecionadas.
2. Limpar a seleção (clique fora).
   - Esperado: volta ao modo global automaticamente.

## 4. Paridade MCP (SC-002)

1. Com um show carregado na sessão MCP (ex.: via `open_fw_show` de um arquivo de teste):
   - `get_heatmap {view: "front"}` → registrar `cells`/`maxHeat`/`cueCount`.
   - `get_heatmap {view: "top", includeHiddenLayers: true, timeRangeSec: {start: 0, end: 30}}`.
   - Erros: `cueIds: ["nao-existe"]`, `timeRangeSec: {start: 10, end: 5}` → erros acionáveis.
2. Comparar com o cálculo do app web para o mesmo projeto+escopo (teste automatizado em `burst-heatmap.test.ts` cobre bit a bit; verificação manual opcional via devtools).

## 5. Modos e HUD (FR-008, FR-011)

1. Entrar no Modo Teste e na Apresentação com o toggle ligado antes → overlay suprimido nesses modos; ao voltar ao Planejador o estado local (toggle/vista/escopo) é preservado.
2. Ativar modo Câmera 3D e girar/mover a câmera (ou drag da barra tracejada de profundidade): controle e overlay recolhidos com a HUD; restaurados ao sair.
3. Antes de recolher ou via inspeção da vista frontal após redefinir/girar câmera, confirmar que o mapa frontal permanece fixo no plano canônico 2D de referência (Q8).

## Registro de validação (2026-12-26)

Mapeamento critério → mecanismo, executado na sessão de navegador nomeada `pyrolab-020` (Vite em http://localhost:5199/, viewport 1440×900):

- **§1 Gates automatizados**: `burst-heatmap.test.ts` 15/15; suíte completa 516/516 (inclui `mcp-server-tools` 25/25 com tool #20 e paridade bit a bit vs. módulo puro); `npm run build` ✓; `typecheck:mcp` + `build:mcp` ✓; `scripts/mcp-stdio-smoke.py --expect-tools 20` SMOKE OK.
- **§2 Mapa global**: toggle liga/desliga (aria-pressed, painel visível/oculto); frontal pintado (7128 px alfa > 8 com fixture de 7 cues); vista topo = minimapa "Mapa de calor — Topo" rotulado com grade (60 px) e céu visível atrás (vision_analyze confirmou layout); show vazio ⇒ `Sem dados` visível + canvas 0 px; 20 ciclos de toggle ⇒ display alternado sem resíduo (0 px ao desligar); cue isolado ⇒ frio (maxBlue 250 > maxRed 104, Q6).
- **§3 Seleção temporal**: 1 cue = 7125 px, shift+click 2 cues = 10066 px, ESC limpa seleção = 28026 px (global) — precedência e retorno automáticos verificados. Marquee arrastado multi-clip não reproduzido via eventos sintéticos (gestura do TimelineView requer pointer real); coberto semanticamente pela precedência `selectedCueIds` testada em `burst-heatmap.test.ts`.
- **§4 Paridade MCP**: teste automatizado compara `get_heatmap` vs. `computeBurstHeatmap` bit a bit (cells/maxHeat/normMax) + erros acionáveis (`cueIds: []`, id desconhecido, janela invertida, view inválida). Verificação manual via devtools não executada (opcional por design).
- **§5 Modos e HUD**: Modo Teste com toggle ligado ⇒ overlay `display:none`; volta ao builder ⇒ restaurado (`display:''`, pressed=true). Câmera 3D ativa ⇒ overlay `visibility:hidden; opacity:0` (recolhimento FR-011); desativada ⇒ restaurado. Q8: o canvas frontal é um overlay de espaço de tela (`position:fixed`) — imune por construção ao giro da câmera.
- **Screenshots**: `/home/otame/.hermes/cache/scratch/020-frontal-global.png`, `020-topo-global.png`, `020-toggle-off.png`.

Pendências honestas (não automatizáveis nesta sessão):
- SC-004 (teste de usabilidade com 5 usuários) — requer pessoas.
- Play Show com toggle ligado: o pré-check de show vazio recusou a entrada na sessão headless (comportamento existente do app); a supressão em `play-show` passa pelo mesmo gate `setAppMode(next !== 'builder')` já provado no sandbox — verificação manual pendente.
- SC-005 "FPS inalterado": medido qualitativamente (recálculo sob demanda via store.subscribe, sem entrada no loop RAF); medição formal de EMA em play não executada.