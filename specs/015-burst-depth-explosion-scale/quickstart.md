# Quickstart: Validação da feature 015 — Profundidade de Explosão e Escala Manual

Guia de validação/run (Phase 1 do `/speckit-plan`). Cenários executáveis que provam a feature ponta a ponta; detalhes normativos ficam em `data-model.md` e `contracts/`, implementação em `tasks.md`.

## Pré-requisitos

- Node.js LTS local: `export PATH="$HOME/.local/node/bin:$PATH"` (ver AGENTS.md).
- Branch da feature cortada de `main` — coordenação de versão `.fw` já resolvida (014 mesclada em `main`, que grava v8; v9 é o próximo número natural, ver nota em `contracts/fw-format-v9.md`).
- Dependências instaladas (`npm install` se necessário).

## Setup e verificações automáticas

```bash
# Tipos + bundle web (obrigatório após cada tarefa)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Suite completa (Vitest) — inclui burst-depth.test.ts novo e extensões
PATH="$HOME/.local/node/bin:$PATH" npm test

# Alvo estrito de scrub <100ms isolado (guard in-suite é tolerante a carga)
PATH="$HOME/.local/node/bin:$PATH" npm test -- tests/unit/deterministic-scrub.test.ts

# Superfície MCP compartilhada (src/show/) — bundle regenerado
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# Smoke stdio do MCP (handshake + contagem 18 + live call com burstDepthCm) — script vendorizado no repo em T001
python3 scripts/mcp-stdio-smoke.py
```

**Resultado esperado**: build verde, suite verde (matriz legada `.fw` v1–v8 sem edições), contagem de tools MCP = 18.

## Dev server + gate visual

```bash
./dev.sh    # http://localhost:5173
```

Cenários visuais seguem a convenção do repo: dev server + sessão de browser nomeada, asserções de DOM programáticas como ground truth, screenshots salvos e caminhos reportados (recipe em `references/browser-visual-gate.md` da skill `pyrolab-spec-workflow`).

## Cenário US1 — Profundidade de explosão por projeto e camada (SC-001/SC-002)

1. Abra o Planejador em **Praia à Noite**; defina a profundidade de **partida** do projeto em `12000 cm` (Alto-mar).
2. Em `Arquivo ▾ → Configurações…`, seção "Profundidade de explosão": defina `660 cm` (Clássico). Confirme pill/zone atualizando e preview refazendo em < 5 s (SC-001).
3. Play Preview: fogos devem emergir atrás/do horizonte distante, viajar em direção à câmera durante a subida e detonar no plano próximo; desloque a câmera 3D para confirmar o plano (SC-002).
4. Crie/ative uma segunda camada, abra o chip de explosão da camada e defina override `1500 cm`; dispare fogos das duas camadas simultaneamente → planos distintos, mesmas origens efetivas (cenário 2 de US1).
5. "Usar padrão" (projeto) / "Herdar do projeto" (camada) → valor volta à cascata imediatamente; sem nenhuma configuração, comportamento 100% idêntico ao atual (cenário 4 / SC-005).
6. Modo visual de arraste ("Arrastar no palco"): HUD recolhe 100% mantendo o cartão flutuante com `cm` ao vivo; `Esc`/Cancelar restaura a HUD intacta e não deixa entrada no undo; `Enter`/Concluir confirma (cenário 7).
7. Em "Praia à Noite", configure explosão em `50000 cm` (atrás do horizonte) → detonação ocluída pela curvatura do mar, luz/reflexos coerentes (cenário 3).

## Cenário US2 — Alça de escala no alvo (SC-003/SC-004)

1. Selecione um fogo na timeline → alvo no céu com ícone `↗↙` na região superior direita (~24–28 px, cursor `nesw-resize`).
2. Clique e segure o ícone → círculo-guia (~90% da extensão com padding) + pill de % ao vivo; arraste para longe ⇒ cresce, para perto ⇒ diminui, com clamp 25–400% nas bordas (SC-003).
3. Solte → novo tamanho vale em preview, Play Show e scrub; Desfazer restaura (cenário 3).
4. Comparativo determinístico: dois fogos idênticos (mesmo tipo/seed/posição), um a 100% e outro a 200% → subidas indistinguíveis (rastro, wobble, clarão de boca idênticos — SC-004), explosões na proporção configurada em qualquer instante reconstruído (cenário 5).
5. Duplo clique no ícone → restaura 100%. Play Show e Modo Teste: nenhum ícone/círculo (FR-012, cenário 6).

## Cenário US3 — `.fw`, MCP, Modo Teste e determinismo (SC-005/SC-006/SC-007)

1. Configure explosão (projeto + camada) e escalas variadas; `Arquivo ▾ → Salvar como…` em `.fw`; reabra → restauração exata de valores e modos (cenário 1).
2. Abra um `.fw` antigo (v7/v8 gerado antes da feature) → abre sem erros, explosão no plano de partida, escala 100%, aparência idêntica (cenário 2 / SC-005).
3. MCP via `./mcp.sh` (ou cliente): `get_pyrolab_catalog` expõe `burstDepthRange`/`explosionScaleRange`; `update_show_settings({ burstDepthCm })`, `manage_layer(set_burst_depth)`, `add_cues/update_cues({ explosionScalePct })`, `inspect_show` reflete efetivos/modos; ponte ao vivo sincroniza com o navegador (cenário 3 / SC-006).
4. Modo Teste: clique no céu → disparos respeitam partida + explosão efetivas do projeto, escala 100% (cenário 4).
5. Duplicar fogo (menu contextual), duplicar camada e colar envelope 'cues' → escala preservada; override de explosão preservado na camada duplicada (cenário 5).
6. Mover um fogo para outra camada (arraste entre faixas) → passa a respeitar a profundidade de explosão efetiva da nova camada, alvo e propriedades autorais intactos (FR-018/Q5, cenário 8 de US1).
7. `Mine`: jato na base ignorando explosão configurada; Multi-Break: todos os estágios no mesmo plano (Edge Cases — Multi-Break também coberto por automação via T028).
8. SC-007: show com 2+ camadas em planos de explosão distintos e escalas variadas, `?debug=1` ligado; comparar fluidez de simulação e navegação da câmera com o baseline (sem degradação percebida de framerate).

## Critério de pronto da feature

- [x] SC-001..SC-007 validados nos cenários acima (automatizados onde o repo permite; visuais via gate de browser com screenshots reportados).
- [x] `npm run build`, `npm test`, `typecheck:mcp` + `build:mcp` e smoke stdio verdes na branch da feature.
- [x] Matriz legada `.fw` v1–v8 verde sem edições em `fw-format.test.ts`.
- [x] Tasks marcadas `[X]` apenas com verificação real executada (convenção do repo).

## Registro de validação T030 (2026-12-24)

Verificação completa executada na branch `015-burst-depth-explosion-scale`:

- **Automatizado**: `npm run build` ✓; `npm test` 393/393 (35 arquivos) ✓; scrub estrito isolado (`deterministic-scrub.test.ts`, 10/10, incluindo FR-016 dois planos + escalas e FR-010 Multi-Break) ✓; `typecheck:mcp` + `build:mcp` ✓ (bundle regenerado após mudanças de descrição do T029); `python3 scripts/mcp-stdio-smoke.py --expect-tools 18` ✓ (handshake, contagem 18 e live calls de `burstDepthCm`: set → recusa fora de faixa → reset).
- **Matriz legada**: decodificação v1–v8 verde sem edições; apenas o bump mecânico das asserções de versão do writer (`toBe(8)`→`toBe(9)`, 9 ocorrências), precedentemente decidido no T021/T024 como legítimo.
- **SC-007 (gate de browser, sessão `pyrolab-t030`, `?debug=1`)**: fixture com 2 camadas em planos de explosão distintos (Camada 1 override `1500cm` com Chrysanthemum a escala `250%`; Camada 2 override `5000cm`) — preview durante ~9s de show: `EngineStats` EMA estável em `16.7ms` mesmo com até ~3,8k faíscas (`sp:3841 sm:29`); exercício de navegação da Câmera 3D (giro sintético) mantendo EMA em `16.7ms` com pico de ~12,5k faíscas (`sp:12476`); uma amostra rAF direta mediu ~60fps (`frames:146/2.4s`). Sem degradação de framerate percebida vs baseline. Screenshot: `/home/otame/.config/browser-harness/tmp/p-fe4a3fad4aae/shot.png`.
- **US3 cenário 4 (Modo Teste, browser)**: clique no céu → foguete em subida (`rk:1`, modo `gpu-tf`) e zero alças/círculos de escala (FR-012). A honra da profundidade de explosão efetiva do projeto no Modo Teste foi verificada por código + gates anteriores (T020), não re-medicida por profundidade neste registro.
- **Gates visuais herdados**: US1 cenários 1–7 e US2 cenários 1–5 (alça `↗↙`, guia, clamp, undo, SC-004 A/B) foram verificados nos gates de browser `pyrolab-t014`/`pyrolab-t020` (sessões anteriores desta feature, screenshots reportados nos commits T014/T018/T020).
- **Pendências honestas (cenários manuais não re-exercitados neste registro)**: (a) Salvar/reabrir `.fw` via diálogo do navegador (US3 cenário 1) — coberto por automação `fw-format.test.ts` v9 roundtrip, mas não clicado em browser nesta sessão; (b) pareamento da ponte local ao vivo com o navegador (US3 cenário 3) — coberto por `mcp-stdio-smoke.py` + testes MCP, UI de pareamento não exercitada aqui; (c) arraste manual de fogo entre camadas (US3 cenário 6) e Mine/Multi-Break in-browser (cenário 7) — cobertos por unit tests (`show-store`, T028); drag em browser ficou nos gates T014/T020 para alças/marcadores.