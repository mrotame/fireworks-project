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
   em ≤ ~300 ms; afastar: esconde sozinha após o atraso. Mouse já na zona ao
   iniciar o show ⇒ barra nasce visível. Fim do show/loop NÃO a revela.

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