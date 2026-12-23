# Quickstart: Validação da Camada de Áudio (feature 014)

Guia de validação ponta a ponta. Referência: [spec.md](./spec.md), [data-model.md](./data-model.md), [contracts/](./contracts/). Cenários mapeados às User Stories e Success Criteria; detalhes normativos ficam nos contratos — aqui apenas o que rodar e o que esperar.

## Pré-requisitos

- Node local no PATH: `PATH="$HOME/.local/node/bin:$PATH"` (AGENTS.md).
- Branch `014-audio-layer` com a implementação completa (tasks.md).
- Arquivos de teste: um `.mp3`, um `.wav` e um arquivo não-áudio (ex.: `.txt`) quaisquer.

## Setup e verificações automáticas

```bash
# 1. Typecheck + build de produção (obrigatório — zero erros de TS)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 2. Suíte completa (Vitest): novos testes de stash/playback + regressão v1–v7 do .fw
PATH="$HOME/.local/node/bin:$PATH" npm test

# 3. Alvo estrito de scrub determinística (<100 ms de produto) — rodar isolado
PATH="$HOME/.local/node/bin:$PATH" npm test -- tests/unit/deterministic-scrub.test.ts

# 4. Bundle MCP (src/show mudou ⇒ paridade obrigatória; contagem de tools = 18)
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp
python3 scripts/mcp-stdio-smoke.py   # handshake + tools/list + chamada viva
```

**Esperado**: build verde; suite verde (flake conhecido de SC-004 sob carga paralela ⇒ validar isolado no passo 3); bundle MCP regenerado com 18 tools.

## Cenário US1 — Criar camada de áudio e importar músicas (SC-001/SC-002/SC-006/SC-007)

```bash
PATH="$HOME/.local/node/bin:$PATH" npm run dev   # http://localhost:5173
```

1. Projeto novo → clicar `+` na barra de camadas → dropdown deve listar "Camada de Fogos" e "Camada de Áudio" (FR-001). Escolher "Camada de Áudio" → nova camada criada e ativada, com aba própria.
2. Sidebar deve trocar para o painel-stash escuro com texto de orientação em pt-BR (FR-003/FR-004). **Esperado**: biblioteca de fogos invisível nesse modo; volta ao normal com camada de fogos ativa.
3. Arrastar `.mp3` sobre a barra → item aparece na lista, texto some (SC-006). Usar "Abrir arquivos…" com `.wav` → também importa (FR-007).
4. Soltar `.txt` → recusa com toast discreto em pt-BR; nada importado (FR-006/US1-caso-5).
5. Reimportar o `.mp3` (mesmo nome) → prompt Substituir / Adicionar cópia; "cópia" cria item independente com sufixo (SC-007/FR-017).
6. Deletar um item → sai do stash; com camada de fogos ativa, drop de áudio sobre a sidebar é ignorado (US1-caso-7).

**Gate visual**: sessão de browser nomeada + assertions DOM + screenshots (conforme skill `pyrolab-spec-workflow`, referência `browser-visual-gate.md`).

## Cenário US2 — Edição na timeline (SC-005)

1. Importar duas músicas; arrastar uma para a timeline em T → bloco com duração integral na primeira faixa livre, sem sobreposição (US2-caso-1).
2. Mover blocos entre faixas, marquee/seleção múltipla, copiar/colar, duplicar camada → regras idênticas às dos fogos; Desfazer reverte cada operação integralmente (US2-casos 2/3/5).
3. Arrastar alças de trim → trecho ajustado dentro da duração do arquivo; alças nunca se cruzam nem zeram o trecho (FR-009/edge case).
4. Menu contextual do bloco → "Ouvir" toca o trecho aparado; reacionar ou clicar fora para (FR-018).
5. Colar/arrastar fogo em camada de áudio (ou vice-versa) → recusado (FR-012/US2-caso-4).

## Cenário US3 — Reprodução sincronizada (SC-004)

1. Bloco de música iniciando em 10 s + fogos depois → Play Show: música inicia em 10 s com desvio ≤ 0,1 s; sem dessincronismo perceptível até o fim.
2. Loop ligado: show encerra → música reinicia do início em 0,0 s junto com a timeline (US3-caso-2); bloco que termina após o último fogo ⇒ Loop espera áudio + fumaça + 3 s (Q4/US3-caso-5).
3. Dois blocos em faixas distintas com tempos sobrepostos → tocam simultaneamente, sem dropout (Q8/US3-caso-6).
4. Pausar/scrub durante reprodução → música congela e retoma no offset exato (Q6/US3-caso-4).
5. Modo Teste → nenhuma reprodução da camada de áudio (US3-caso-3).

**Verificação de áudio** é sensorial/manual no browser (sem harness de teste para Web Audio no repo): gravar/oucer reproduções e conferir sync com marcadores visuais.

## Cenário US4 — Persistência `.fw` (SC-003)

1. Show com camada de áudio + músicas → Salvar como… `show-com-audio.fw` → fechar → Abrir existente… → tudo restaurado 100% idêntico (camadas, faixas, blocos, trims, stash).
2. Abrir qualquer `.fw` legado (v1–v7, sem áudio) → comportamento indistinguível do atual; regressão da suíte `fw-format.test.ts` cobre automaticamente.
3. Round-trip programático: estender `tests/unit/fw-format.test.ts` com encode→decode v8 preservando assets/bytes/trims (contrato em [contracts/fw-format-v8.md](./contracts/fw-format-v8.md)).

## MCP (paridade estrutural — Q7)

```bash
./mcp.sh   # stdio; ou smoke:
python3 scripts/mcp-stdio-smoke.py
```

1. `manage_layer(create, kind:'audio')` → camada criada; `duplicate_layer`/remoção/reordenação simétricas.
2. `add_cues` alvo camada de áudio → recusa acionável em pt-BR.
3. `save_fw_show` com áudio → `.fw` v8 reopened pelo app web intacto; `inspect_show` reporta kinds e contagens de áudio.

## Critério de pronto da feature

Todos os cenários acima verdes + `npm run build`/`npm test`/`typecheck:mcp`/`build:mcp` verdes + gate visual com screenshots reportados (caminhos absolutos) + checklist `checklists/requirements.md` revalidado com nova `Iteração N`.