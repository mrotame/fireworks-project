# Contract: Paridade MCP para Camadas de Áudio (feature 014)

Normativo para `src/mcp/createMcpServer.ts`, `src/mcp/ShowSession.ts` e o bundle `dist-mcp/index.mjs` / `public/mcp/pyrolab-mcp.mjs`. Decisão Q7: **operações estruturais simétricas; criação de conteúdo e importação só pela UI web; nenhuma tool MCP nova na v1** (contagem de tools permanece 18).

## 1. `manage_layer`

- Action `create`: novo parâmetro opcional `kind: 'fireworks' | 'audio'` (default `'fireworks'`). Criação de camada de áudio via MCP é permitida (é operação estrutural) — mas camada de áudio criada por MCP nasce com stash possivelmente vazio; importar músicas continua exclusivo da UI web.
- Actions restantes (`rename`, `remove`, visibilidade, recolhimento, profundidade): simétricas. `set_launch_depth` em camada de áudio é **recusado** com erro acionável (profundidade de disparo é ajuste exclusivo de fogos — FR-013).
- Remoção de camada de áudio: remove faixas e blocos; assets do stash compartilhado **permanecem** disponíveis às demais camadas de áudio (edge case da spec).

## 2. `duplicate_layer`

- Simétrica: duplica camada de áudio com faixas, blocos e referências de asset intactas (mesmo stash compartilhado — nenhum clone de binário).

## 3. `add_cues` / compositores coreográficos / `update_cues`

- Camada de áudio como alvo ⇒ **recusa** com erro acionável em pt-BR ("conteúdo de camada de áudio é criado apenas pela interface web") — criação de conteúdo é exclusiva da UI (Q7).
- `update_cues` nunca alcança `AudioCue`s (escopo inalterado: só `ShowCue`).

## 4. Ciclo de vida `.fw` (`open_fw_show`, `save_fw_show`, guard `FwFileAccess`)

- `save_fw_show` grava v8 quando o show possui camadas/blocos/Assets de áudio (ou sempre v8 — decisão de implementação consistente com `contracts/fw-format-v8.md` §1); `open_fw_show` lê v1–v8.
- Guard estrito `.fw`, destino obrigatório e `overwrite=false` padrão: inalterados.

## 5. `inspect_show` / `get_pyrolab_catalog`

- `inspect_show`: passa a reportar, por camada, o `kind`, e no escopo do projeto contagens de `audioAssets` (nomes + durações) e `audioCues` (tempos/trims). Diagnóstico não bloqueante continua não bloqueante.
- `get_pyrolab_catalog`: pode expor a allowlist de formatos de áudio como informação (sem nova tool).

## 6. Ponte local (`LiveBridgeServer` / `McpBridgeClient`)

- Snapshots bidirecionais passam a incluir camadas de áudio e blocos (estrutura + metadata; **nunca** conteúdo binário — o bridge não transporta músicas).
- Proteção Play Show existente: inalterada.

## 7. Obrigações de verificação

- `npm run typecheck:mcp` + `npm run build:mcp` obrigatórios (bundle estático gitignored é exercitado por `tests/unit/mcp-standalone.test.ts`, cuja asserção de contagem de tools permanece **18**).
- Smoke stdio via `scripts/mcp-stdio-smoke.py` (handshake + tools/list + uma chamada viva) após qualquer mudança de schema.