# Quickstart de validação — feature 012 (clipboard + abas de camadas)

Guia de verificação end-to-end após a implementação. Referência: [spec.md](./spec.md) (FR/SC), [data-model.md](./data-model.md), `contracts/*`. Sem código de implementação aqui — os detalhes ficam em `tasks.md` e na fase de implementação.

## Pré-requisitos

- Node local no PATH: `export PATH="$HOME/.local/node/bin:$PATH"` (ou usar `./dev.sh`, que já configura).
- Branch da feature: `012-clipboard-layer-tabs` (nunca commitar código da feature na `main`).
- Dependências instaladas: `npm install`.
- Dois navegadores/abas para os cenários cross-window: Chrome e Firefox (Linux, Wayland ou X11).

## Verificação automatizada (obrigatória ao finalizar cada etapa de implementação)

```bash
PATH="$HOME/.local/node/bin:$PATH" npm test          # Vitest — suítes novas/estendidas
PATH="$HOME/.local/node/bin:$PATH" npm run build     # typecheck estrito + bundle web
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp && PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp   # quando src/mcp for tocado
```

Esperado: zero erros de TypeScript; suítes `undo-history`, `show-clipboard`, `show-store`, `fw-format`, `firework-catalog` e tools MCP verdes (casos listados em `data-model.md` §7 e nos "Requisitos de teste" de cada contrato).

## Execução manual

```bash
./dev.sh    # http://localhost:5173 — Planejador (builder)
```

### S1 — Copiar/colar seleção na mesma janela (US1, FR-001..FR-006)

1. Criar 3+ cues em faixas diferentes da camada ativa; Shift+clique e marquee para montar uma seleção mista (confirmar destaque reforçado no último clicado e resumo `"N elementos selecionados"` no inspetor).
2. `Ctrl+C` (toast identifica contagem + camada de origem) → `Ctrl+V` com o playhead em outro ponto.
3. Esperado: nova seleção colada na **camada ativa**, primeira faixa livre (ou faixa nova criada), menor startTime remontado ao playhead, intervalos relativos preservados; ids regenerados (inspetor mostra cues novos); toast explícito `"N elementos colados em M faixas"`.

### S2 — Colar entre janelas (FR-001 "entre janelas", R3)

1. No Chrome: copiar uma seleção (`Ctrl+C`).
2. Abrir o PyroLab em outra janela (mesmo navegador ou Firefox) e colar com `Ctrl+V`.
3. Esperado: colagem bem-sucedida usando o clipboard do SO; na primeira leitura, o navegador pode pedir permissão/prompt de "Colar" — conceder e validar que o toast orientativo aparece quando a permissão é negada (testar negando uma vez).

### S3 — Camada inteira via Ctrl+C sem seleção (US5, FR-019, Q2)

1. Sem nenhuma seleção; `Ctrl+C` com a aba ativa em uma camada com faixas/cues e configuração própria (profundidade, visibilidade).
2. `Ctrl+V`.
3. Esperado: **nova** camada criada imediatamente após a ativa, clone fiel com **tempos absolutos** (playhead não desloca nada), nome `<origem> cópia`, ids regenerados; undo restaura tudo em um passo.

### S4 — Operações sobre a seleção inteira (US2, FR-023, SC-009)

1. Seleção múltipla (Shift+clique + marquee).
2. `Delete` exclui todos; `Ctrl+D` duplica todos; arrastar um bloco da seleção move o grupo rigidamente (mesmo delta), sem sobreposição de faixas, e **uma** entrada de undo desfaz o arraste inteiro.
3. Esperado: contagem de removidos/duplicados bate com a seleção; movimento respeita ocupação exclusiva na camada ativa.

### S5 — Undo global (FR-007..FR-009)

1. Executar 10+ ações mistas (mover, renomear camada, colar, excluir, reordenar aba).
2. `Ctrl+Z` repetidamente até o início; depois refazer ações e verificar piso de ~50 entradas (pode-se inspecionar via console/devtools o histórico se exposto em debug).
3. Esperado: view (playhead/zoom/aba ativa) **não** rebobina; drag conta como ação única; `Abrir existente…`/`Novo` limpam o histórico; restore < 200 ms perceptível em shows de milhares de cues.

### S6 — Abas de camadas (US3/US4, FR-013/FR-014/FR-024/FR-026, SC-005/SC-010)

1. Criar 12+ camadas; verificar barra no canto inferior direito: rótulos completos com scroll horizontal, auto-scroll da aba ativa, badge de olho desligado em camada oculta, botão "+" ativa a nova camada.
2. `Alt+1..9` troca abas; PageUp/PageDown com foco na barra/timeline navegam anterior/próxima (e com câmera 3D ativa, confirmar que não há dupla ação — precedência exclusiva da câmera); botões ‹ › funcionam; roda do mouse rola horizontalmente.
3. Arrastar aba para reordenar: indicador vertical de inserção visível; `Esc` cancela sem efeito; soltar → ordem canônica muda; `Ctrl+Z` desfaz a reordenação com toast.
4. Salvar `.fw`, reabrir: ordem das abas, aba ativa e seleção persistem (v7). Em arquivo v6 anterior: aba ativa cai na primeira camada, seleção única vira lista.
5. Esperado: apenas uma camada visível na timeline por vez; controles da camada ativa no cabeçalho acima das faixas + duplo clique para renomear e menu contextual na aba; marcadores do céu inalterados; seleção sobrevive à troca de aba com o inspetor exibindo banner + botão `"Ir para camada"` (FR-017).

### S7 — Sem teto de cues (FR-025, SC-002)

1. Montar show grande (compositores/coreografias em lote ou colagens repetidas) até passar de 2000 cues.
2. Salvar `.fw` e reabrir; verificar que nada reprova por contagem.
3. Esperado: encode/decode íntegro acima de 2000 cues; limites que permanecem (duração, seed, ranges, 65535 binário) continuam ativos; histórico de undo respeita piso+orçamento com shows grandes (S5).

### S8 — MCP: `duplicate_layer` + catálogo sem teto (FR-020/FR-022, SC-007)

1. `./mcp.sh` (stdio) ou `--http`; via cliente MCP: `get_pyrolab_catalog` → limites **sem** `maxCues`.
2. `duplicate_layer` em camada existente → cópia completa na posição correta; id inexistente → `LAYER_NOT_FOUND` com sessão inalterada.
3. `add_cues` acima de 2000 cues no total → aceito (sem erro `MAX_CUES_EXCEEDED`).
4. Encaixe headless sem camada informada → permanece "primeira camada visível" (FR-020).

## Critérios de aceite da spec

Todos os cenários Given/When/Then de US1–US5 em `spec.md` devem ser reproduzíveis manualmente; os SC-001..SC-010 mapeiam para: S1/S2 (colagem), S3 (camada inteira), S4 (operação em lote), S5 (undo), S6 (abas/reordenação/overflow), S7 (sem teto), S8 (paridade MCP). Qualquer divergência entre comportamento observado e contrato em `contracts/` bloqueia a conclusão da implementação.