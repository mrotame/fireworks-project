# Quickstart: validação end-to-end da Play Bar (feature 021)

Guia de validação — cenários executáveis que provam a feature. Detalhes de
entidades em [data-model.md](./data-model.md) e regras normativas em
[contracts/](./contracts/).

## Pré-requisitos

```bash
# Node local (convenção do repositório, ver AGENTS.md)
export PATH="$HOME/.local/node/bin:$PATH"
npm install   # se necessário
```

Show de teste: projeto com pelo menos 1 fogo e duração ≥ 30 s (ex.: 2–3 cues
espalhados), salvo como `show-021.fw`. Opcional: camada de áudio com música
(para validar o clamp da duração total com música — R2).

## Gates automatizados

```bash
npm test                 # suíte completa (transporte, codec v11, MCP)
npm run build            # TypeScript strict + bundle web
npm run typecheck:mcp && npm run build:mcp   # paridade MCP (src/show tocado)
python3 scripts/mcp-stdio-smoke.py --expect-tools 20   # bundle estático verde
```

Esperado: tudo verde; contagem de tools MCP permanece 20.

## Cenários (mapeados aos Acceptance Scenarios da spec)

### S1 — Pause/resume via espaço e botão (US1, SC-001)

1. `npm run dev` → abrir o planejador → carregar `show-021.fw`.
2. Play Show; durante a execução pressionar ESPAÇO: simulação, áudio e
   contagem de loop congelam no mesmo instante; botão da barra inverte o
   estado igualmente. Despausar retoma exatamente no instante da pausa —
   nenhuma explosão atrasada/perdida perceptível.

### S2 — ±10 s com clamp (US1)

3. No tempo ~15 s, seta → salta para ~25 s e continua; ← volta. Perto do
   fim, avançar clamp na duração total; no início, retroceder clamp em 0.

### S3 — Revelação da barra (US2, SC-003)

4. Mouse parado no meio da tela → mover até a borda inferior: barra visível
   em ≤ ~300 ms; **ao sair o mouse da barra ela some imediatamente (Q12)**.
   Mouse já na zona ao iniciar o show ⇒ barra nasce visível. Fim do show/loop
   NÃO a revela.

### S4 — Scrubbing clique + arrasto (US2, SC-002)

5. Barra visível sobre show de ~60 s no tempo 10 s: clicar na posição ~75%
   ⇒ show salta para ~45 s em < 1 s, texto "M:SS / M:SS" atualiza junto.
   Arrastar ao longo da linha: céu acompanha o cursor continuamente, áudio
   silenciado e avanço pausado durante o arrasto; ao soltar, retoma o estado
   anterior (tocando ou pausado) com áudio restaurado.

### S5 — Volume e mudo (US3, Q8)

6. Play Show: ↑/↓ alteram volume em passos audíveis (0..100); megafone
   muta/desmuta; com mudo, ↑ acima de 0 desmuta automaticamente; ↓ ou
   arrasto até 0 mantém mudo; arrastar a barra de volume ajusta o nível.
7. Planejador: hover no botão de áudio ⇒ dropdown vertical com controlador
   arrastável; clique continua mutando; exclusão mútua com outros popovers.

### S6 — Persistência (US3, SC-004)

8. Ajustar volume p/ 60% + mudo ligado → Salvar como `show-021.fw` → F5 →
   Abrir o arquivo: volume volta a 60%, mudo volta ligado. Alternativa via
   autosave: alterar volume (dirty) → F5 → "Restaurar última sessão" ⇒
   mesmos valores.
9. Codec: abrir um `.fw` v10/legado ⇒ volume efetivo 100%, não mudo
   (comportamento clássico — FR-007).

### S7 — Isolamento de modo (SC-005)

10. Planejador e Modo Teste: nenhum controle novo observável; Preview,
    duplo ESC no Play Show e fluxos de salvar/abrir inalterados.

## Verificação via navegador automatizado (gate visual)

Seguir a convenção do repositório (skill pyrolab-spec-workflow): dev server +
sessão de navegador nomeada; assertivas DOM programáticas como ground truth
(barra com classe visível na zona, texto de tempo, posição do playhead);
cliques em botões da barra via `Input.dispatchMouseEvent` real (nunca
`.click()` sintético para gates de hit-test); screenshots salvos e caminhos
absolutos reportados.

## MCP (paridade)

```bash
# via smoke stdio: create_show com volumePct 60 → inspect_show reporta 60
python3 scripts/mcp-stdio-smoke.py --expect-tools 20
```

Esperado: `update_show_settings(volumePct: 150)` recusa com erro acionável;
`inspect_show` nunca omite o campo (efetivo 100 quando ausente).

## Registro de validação

Data: 2026-12-26. Gates automatizados em lote na branch `021-playshow-playbar`
(commit T014): `npm test` 553/553 (42 arquivos); `npm run build` ✓;
`npm run typecheck:mcp && npm run build:mcp` ✓;
`python3 scripts/mcp-stdio-smoke.py --expect-tools 20` → SMOKE OK.

Gate de navegador (sessão nomeada `pyrolab-021`, dev server localhost:5199,
viewport 1440×900, assertivas DOM como ground truth; cliques de hit-test via
`Input.dispatchMouseEvent` real):

| Cenário | Mecanismo verificado | Resultado |
|---------|----------------------|-----------|
| S1 pausa/resume (SC-001) | `Espaço` → tempo congela (leituras idênticas com pumps de frame entre elas, 0:00 estável) e glifo/título viram "Retomar (Espaço)" | ✓ congelamento; retomada coberta por testes unitários T004 (rAF headless não mantém wall-clock entre tool calls) |
| S2 ±10 s com clamp | `→` 0:00→0:10; `←`×8 clamp em 0:00; total 0:30 | ✓ |
| S3 revelação (SC-003) | pointermove na zona ≤96 px ⇒ visível; afastar ⇒ auto-hide após 1,2 s | ✓ ambos os sentidos (Q12 pós-entrega: agora some IMEDIATAMENTE ao sair o ponteiro da barra — ver ajuste posterior) |
| S4 scrubbing (SC-002) | clique real a 75% da linha ⇒ tempo 0:22/0:30 + fill 75%; arrasto contínuo (`mousePressed`+`buttons=1`) ⇒ classe `playshow-bar-scrubbing` ativa durante, tempo segue o cursor (0:24/fill 80%), classe removida no release | ✓ |
| S5 volume/mudo (Q8) | ↓/↑ em passos de 5 (100→95→100; ↓×4→80%); megafone (clique real com barra revelada) ⇒ ícone off e nível preservado (80%); ↑ partindo de mutado ⇒ desmuta (85%) | ✓ no Play Show; planejador: hover abre dropdown, arrasto no trilho grava 60%, exclusão mútua com popover MCP fecha o de volume |
| S6 persistência (SC-004) | autosave: volume 60% + F5 ⇒ oferta "Restaurar última sessão" ⇒ dropdown mostra 60% após restauração | ✓ via caminho de autosave; round-trip `.fw` v11 coberto por fw-format.test.ts |
| S7 isolamento (SC-005) | duplo `ESC` retorna a `mode-builder`; nenhuma `.playshow-bar` no DOM do planejador/Modo Teste; cues preservados | ✓ |

Pendências honestas: avanço contínuo do tempo e o avanço pós-retomada não são
observáveis em headless (rAF suspenso entre tool calls — o relógio de parede
salta além do fim do show); ambos cobertos por testes unitários (T004: resume
retoma do instante congelado; transporte determinístico). Áudio audível e a
"percepção" de explosões atrasadas não verificáveis headless. Screenshot de
referência: `/home/otame/.hermes/cache/scratch/t011b-playshow-dock-tooltip.png`
(dock redesenhado com tooltip) e `/home/otame/.hermes/cache/scratch/t014-builder-after-restore.png`
(planejador pós-restauração, sem controles novos).