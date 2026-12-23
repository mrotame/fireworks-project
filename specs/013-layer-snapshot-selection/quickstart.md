# Quickstart de Validação: Camadas como Faixas com Miniatura e Seleção Explícita

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23
**Propósito**: cenários executáveis que provam a feature ponta a ponta (spec US1/US2, SC-001..SC-006). Guia de validação — implementação vive em `tasks.md`.

## Pré-requisitos

```bash
# Node local (não está no PATH global neste host)
export PATH="$HOME/.local/node/bin:$PATH"
cd ~/dev/fireworks-project
git checkout 013-layer-snapshot-selection
npm install   # se necessário
```

Comandos de verificação obrigatórios ao final de cada task:

```bash
npm test                 # Vitest (suíte pura; inclui novos testes de LayerThumbnails)
npm run build            # typecheck estrito + bundle web (zero erros)
npm run typecheck:mcp && npm run build:mcp   # src/show compartilhado com MCP — bundle não deve crescer
```

Gates visuais/browser ( recipes de 012: screenshot loop + eventos sintéticos ):

```bash
./dev.sh                 # Vite em http://localhost:5173/
```

## Cenário A — Miniaturas (US1, SC-001/SC-002)

1. Abrir o Planejador; criar 5 camadas com conteúdos distintos (ex.: "Densa" com rajada no fim, "Rasteira" concentrada no início, "Esparsa" com 2 elementos, "Vazia", "Oculta" com olho-off).
2. **Confirmar**: cada tab exibe nome + quadradinho com marks proporcionais no tempo global e na cor efetiva; a camada vazia mostra groove sem marks; a oculta mantém esmaecimento/badge. (SC-001: identificar a camada pretendida em ≤3s só pela miniatura.)
3. Mover/criar/excluir um elemento na camada ativa → **confirmar** a miniatura reflete imediatamente (drag conta, sem esperar fim do gesto). Desfazer/refazer → miniatura acompanha. (SC-002)
4. Abrir um `.fw` salvo → miniaturas coerentes com o conteúdo; nenhuma camada selecionada. (SC-006)

## Cenário B — Seleção explícita e Ctrl+C (US2, SC-003/SC-004)

1. **Sem nada selecionado**: `Ctrl+C` → nada vai para o clipboard; toast informativo discreto aparece (~2.6s). Colar em outro campo não traz camada alguma.
2. **Clicar na camada "Final"** → tab fica destacado (`.selected`, `data-layer-selected="true"`) e ativo; `Ctrl+C` → toast `Camada "Final" copiada.`; `Ctrl+V` → nova camada idêntica após a ativa, com ids regenerados e tempos absolutos. Ciclo completo < 5s. (SC-003/SC-004)
3. **Clicar em área vazia da timeline** (ou no céu) → destaque some (borda discreta), camada permanece ativa; `Ctrl+C` → volta ao caso 1 (nada copiado + toast).
4. **Selecionar um bloco** → camada desseleciona; `Ctrl+C` → copia o(s) elemento(s) (toast 012). `Delete`/`Ctrl+D` seguem agindo só em elementos.
5. **Navegação**: `Ctrl+PageDown`, `Alt+2`, `›` → camada de destino vira ativa E selecionada; clique direito no tab → seleciona + abre menu.
6. **Exclusão**: com camada selecionada, excluí-la pelo menu → seleção limpa (sem destaque órfão); `Ctrl+C` → caso 1.

## Cenário C — Regressões da barra 012 (SC-005)

1. Reordenar por drag (indicador de inserção), renomear com duplo clique, mostrar/ocultar, duplicar, "+" — todos intactos; labels completos com scroll horizontal + auto-scroll da ativa.
2. Rename em andamento não é clobberado por edits vindos de outro meio.
3. Play Show / Modo Teste: barra recolhida; ao voltar, nenhuma camada selecionada.
4. Suíte completa verde: `npm test` (novo arquivo `tests/unit/layer-thumbnails.test.ts` cobre geometria/fingerprint/determinismo do módulo puro), `npm run build`, `typecheck:mcp` + `build:mcp`; grep no bundle MCP confirma que `LayerThumbnails` não entrou.

## Critérios de pronto (mapeamento spec → validação)

| Spec | Cenário |
|---|---|
| FR-001..FR-004 (miniatura) | A1-A4 |
| FR-005 (funcionalidades 012 preservadas) | C1-C3 |
| FR-006..FR-012 (seleção/Ctrl+C) | B1-B6 |
| FR-013 (MCP/.fw intocados) | C4 + `git diff --stat` em `src/mcp/`, `FwFormat.ts`, `ShowTypes.ts` vazio |
| SC-006 (.fw roundtrip) | A4 |
