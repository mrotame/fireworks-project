# Implementation Plan: Integração MCP para Criação Assistida de Shows Pirotécnicos

**Branch**: `005-show-creator-mcp` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/005-show-creator-mcp/spec.md`

## Summary

Implementar um servidor **Model Context Protocol (MCP)** local e autossuficiente para o PyroLab que permite a assistentes de IA criar, inspecionar, diagnosticar e editar shows pirotécnicos personalizados com facilidade, preservando o aplicativo web **100% client-side e estático**. A arquitetura reutiliza diretamente a camada pura de domínio `src/show/*` (desacoplada do Three.js pela extração de `src/show/FireworkCatalog.ts`), adiciona compositores coreográficos de alto nível (`src/show/ShowChoreography.ts`) e diagnóstico determinístico não bloqueante (`src/show/ShowDiagnostics.ts`), gera/edita arquivos nativos `.fw` v2 (com leitura retrocompatível v1, destino explícito e proteção contra sobrescrita), empacota o servidor MCP em um **único arquivo autossuficiente** (`public/mcp/pyrolab-mcp.mjs`, com suporte a `stdio` padrão e `--http` local em `127.0.0.1`) acompanhado do guia estático `public/mcp/install.md` e de um botão **"Copiar prompt para IA"** no planejador (permitindo que agentes de IA baixem e configurem o MCP sozinhos sem servidor backend nem `npm install`), e oferece uma ponte estritamente local (`127.0.0.1`, HTTP+SSE sem dependências externas, desligada por padrão, protegida por código curto de pareamento) para sincronização bidirecional ao vivo, "Desfazer" rápido e controle seguro de `Play Preview`, além de drag-and-drop de arquivos `.fw` diretamente na janela do planejador.

## Technical Context

**Language/Version**: TypeScript 5.8 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) + Node.js `>= 20` (local em `~/.local/node/bin`, v26.15.1) + ES2022 no navegador

**Primary Dependencies**:
- **Frontend (100% client-side, zero novas dependências)**: `three`, `postprocessing`, `vite` (já existentes)
- **Servidor MCP (Node.js local, nunca incluído no bundle `dist/`)**: `@modelcontextprotocol/sdk`, `zod` (novas dependências); `node:http`, `node:crypto`, `node:fs/promises`, `node:path` (nativos do Node.js); `@types/node` (devDependency); empacotamento via `esbuild` já presente em `node_modules`

**Storage**: Arquivos binários nativos `.fw` (v2 para gravação com CRC-32 IEEE 802.3; v1 e v2 para leitura) no sistema de arquivos local do usuário + estado em memória na sessão MCP (zero banco de dados, zero servidor remoto)

**Testing**: Vitest (`vitest run`) para testes unitários e de integração (catálogo puro, compositores coreográficos, diagnóstico de qualidade, sessão/ferramentas MCP, segurança de `.fw` e ponte local HTTP+SSE) + checagem de tipos (`tsc` frontend + `tsc -p tsconfig.mcp.json`) + `vite build` + `build:mcp`

**Target Platform**:
- **App Web**: Navegadores desktop modernos Linux/macOS/Windows (Chrome, Firefox, Edge) 100% client-side
- **Servidor MCP**: Processo local Node.js via transporte `stdio` compatível com clientes MCP (Claude Desktop, Cursor, Antigravity, Windsurf, VS Code, Claude Code)

**Project Type**: Aplicação web client-side (Vite + Three.js) + servidor MCP CLI local (`stdio` + ponte loopback opcional `127.0.0.1`) no mesmo repositório compartilhando `src/show/*`

**Performance Goals**:
- Startup do servidor MCP `< 150ms` (zero importação de Three.js/WebGL)
- Diagnóstico e inspeção de show com até `2000` fogos `< 10ms`
- Latência de sincronização ao vivo na aba conectada `< 100ms` (meta spec `SC-005`: `< 1s`)
- Zero impacto no loop de 60–144 FPS WebGL2/SoA do simulador 3D

**Constraints**:
- Aplicativo web (`dist/`) 100% client-side e offline — **zero** importações Node.js/MCP no bundle web e **zero** requisições de rede quando a ponte local estiver desligada (`SC-007`)
- Leitura e escrita em disco restritas estritamente à extensão `.fw`, caminho de destino obrigatório explícito e `overwrite: false` por padrão (`FR-002`)
- Ponte local vinculada exclusivamente a `127.0.0.1`, desligada por padrão e protegida por código curto de pareamento em todas as rotas (`FR-014`)
- Comandos remotos de reprodução restritos estritamente a `Play Preview` no modo `builder`, proibindo iniciar ou interromper `Play Show` (`FR-013`)

**Scale/Scope**:
- 17 ferramentas MCP, 2 recursos MCP, 1 prompt guiado MCP
- 17 tipos de fogos, 9 paletas químicas, 6 padrões coreográficos, 7 categorias de diagnóstico
- Até `2000` fogos por show, `5s..3600s` de duração, camadas e faixas ilimitadas (`SHOW_LIMITS`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

O arquivo `.specify/memory/constitution.md` contém apenas o template base ainda não customizado; portanto, avaliamos os gates contra os princípios arquiteturais obrigatórios documentados em `AGENTS.md` e nas restrições da especificação:

| Gate / Invariante | Pré-Design | Pós-Design (Fase 1) | Verificação |
| ----------------- | ---------- | ------------------- | ----------- |
| **App Web 100% Client-Side & Offline** | PASS | PASS | Bundle `dist/` construído por Vite não importa `src/mcp/*`; `McpBridgeClient` faz 0 chamadas de rede enquanto desligado; fluxo `.fw` (botão + drag-and-drop) funciona 100% offline. |
| **Fonte Única de Verdade (`src/show/*`)** | PASS | PASS | `FireworkCatalog.ts` desacopla catálogo e balística analítica de `three`; MCP reutiliza diretamente `ShowTypes`, `FireworkTiming`, `ShowStore` e `FwFormat` sem duplicar regras. |
| **Integridade do Pipeline WebGL2 / HDR / SoA** | PASS | PASS | Nenhuma alteração em `SceneRenderer.ts`, `FireworkEngine.ts`, shaders GLSL ou `FireworkAudio.ts`. |
| **Segurança Local (`.fw` e `127.0.0.1`)** | PASS | PASS | Guard estrito `.fw` + destino explícito + `overwrite: false`; ponte vinculada apenas a `127.0.0.1` com código de pareamento obrigatório e strip de query params na URL. |
| **Testabilidade & Build Limpo** | PASS | PASS | Toda lógica de domínio, coreografia, diagnóstico, sessão MCP e ponte HTTP+SSE é 100% testável em Vitest sem navegador; `npm run build` + `npm run build:mcp` independentes e limpos. |
| **Simplicidade / Mínimo de Dependências** | PASS | PASS | Apenas `@modelcontextprotocol/sdk` + `zod` (+ `@types/node` em dev); ponte local usa apenas `node:http` + `node:crypto` nativos (zero WebSocket/Express). |

**Resultado do Gate**: **APROVADO** (nenhuma violação).

## Project Structure

### Documentation (this feature)

```text
specs/005-show-creator-mcp/
├── plan.md                              # Este plano de implementação
├── research.md                          # Decisões técnicas e alternativas avaliadas (Fase 0)
├── data-model.md                        # Entidades de domínio, padrões, diagnóstico e sessão (Fase 1)
├── quickstart.md                        # Guia de build, configuração em clientes MCP e validação E2E (Fase 1)
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da especificação (16/16)
├── contracts/
│   ├── mcp-tools.md                     # Contrato das 17 tools, 2 resources e 1 prompt MCP
│   └── live-bridge-protocol.md          # Contrato HTTP+SSE da ponte local opcional (127.0.0.1)
└── tasks.md                             # Gerado posteriormente pelo comando /speckit-tasks
```

### Source Code (repository root)

```text
fireworks-project/
├── package.json                         # Scripts build:mcp, typecheck:mcp, bin pyrolab-mcp + deps MCP
├── tsconfig.json                        # Mantido focado no frontend (src/ excluindo src/mcp/)
├── tsconfig.mcp.json                    # Typecheck estrito Node.js para src/mcp/ e src/show/
├── mcp.sh                               # Launcher CLI local (configura PATH ~/.local/node/bin e executa dist-mcp/index.mjs)
├── README-MCP.md                        # Documentação simples em pt-BR para usuários configurarem o MCP (FR-016)
├── public/
│   └── mcp/
│       ├── install.md                   # [NOVO] Guia estático de auto-instalação legível por agentes de IA + fallback manual (FR-015)
│       └── pyrolab-mcp.mjs              # [GERADO] Bundle único autossuficiente (zero npm install) servido estaticamente em /mcp/pyrolab-mcp.mjs
├── dist-mcp/                            # Saída compilada local do servidor MCP (gerada por npm run build:mcp, ignorada no git)
├── src/
│   ├── engine/
│   │   ├── presets.ts                   # Re-exporta FIREWORK_PRESETS e COLOR_OPTIONS de ../show/FireworkCatalog
│   │   └── systems/
│   │       └── RocketSystem.ts          # Re-exporta estimateRocketFlightTime puro de ../../show/FireworkCatalog
│   ├── show/                            # Camada pura de domínio (0 dependências de Three.js ou DOM)
│   │   ├── FireworkCatalog.ts           # [NOVO] Metadados puros dos 17 fogos, 9 paletas, estimateRocketFlightTime e getPyroLabCatalog()
│   │   ├── FireworkTiming.ts            # [ATUALIZADO] Importa de ./FireworkCatalog em vez de engine/*
│   │   ├── ShowChoreography.ts          # [NOVO] 6 compositores coreográficos (salvo, fan, wave, symmetric_pair, rhythm, finale)
│   │   ├── ShowDiagnostics.ts           # [NOVO] Diagnóstico determinístico não bloqueante + inspectShow()
│   │   ├── ShowTypes.ts                 # Existente (inalterado no formato .fw v2)
│   │   ├── ShowStore.ts                 # Existente (reutilizado diretamente pelo MCP)
│   │   └── FwFormat.ts                  # Existente (reutilizado diretamente pelo MCP e pela ponte live)
│   ├── mcp/                             # [NOVO] Servidor MCP local (Node.js stdio + modo --http loopback opcional + ponte live)
│   │   ├── index.ts                     # Entrypoint CLI (StdioServerTransport padrão + --http StreamableHTTPServerTransport em 127.0.0.1)
│   │   ├── createMcpServer.ts           # Registro das 17 tools, 2 resources e 1 prompt (testável in-memory)
│   │   ├── ShowSession.ts               # Estado do rascunho ativo, revisão monotônica e operações de domínio
│   │   ├── FwFileAccess.ts              # Leitura/escrita segura restrita a .fw, destino explícito, overwrite=false e escrita atômica
│   │   └── LiveBridgeServer.ts          # Ponte HTTP+SSE estritamente em 127.0.0.1 com pareamento e ack de comandos
│   ├── ui/
│   │   ├── TopBar.ts                    # [ATUALIZADO] Botão discreto "MCP" + popover (pareamento ao vivo, Desfazer e botão "Copiar prompt para IA")
│   │   ├── ToastOverlay.ts              # [ATUALIZADO] Suporte opcional a botão de ação inline (ex.: "Desfazer") no toast
│   │   ├── McpBridgeClient.ts           # [NOVO] Cliente opcional 100% browser-side (OFF por padrão, SSE + fetch + undo stack)
│   │   └── FileDropOverlay.ts           # [NOVO] Drag-and-drop de arquivos .fw sobre a janela do planejador (100% offline)
│   ├── main.ts                          # [ATUALIZADO] Integra FileDropOverlay, McpBridgeClient (OFF por padrão) e ?mcpToken strip
│   └── style.css                        # [ATUALIZADO] Estilos minimalistas do botão/popover MCP, botão Desfazer no toast e overlay drag-and-drop
└── tests/
    └── unit/
        ├── firework-catalog.test.ts     # [NOVO] Validação do catálogo puro (17 fogos, 9 paletas, tempos, zero Three.js)
        ├── show-choreography.test.ts    # [NOVO] Testes dos 6 padrões coreográficos, simetria, limites e zero sobreposição
        ├── show-diagnostics.test.ts     # [NOVO] Testes de todas as categorias de diagnóstico e inspectShow()
        ├── fw-file-access.test.ts       # [NOVO] Restrição .fw, destino obrigatório, overwrite=false, round-trip v1/v2 e corrupção
        ├── mcp-server-tools.test.ts     # [NOVO] Testes de integração das 17 tools, 2 resources e validações de erro
        ├── live-bridge.test.ts          # [NOVO] Testes HTTP+SSE loopback, pareamento 401/200, handshake seguro e bloqueio Play Show
        └── mcp-bridge-client.test.ts    # [NOVO] Testes do cliente browser (0 rede por padrão, strip ?mcpToken, debounce, undo e Play Show)
```

**Structure Decision**: Mantemos o projeto único (`fireworks-project`) com separação clara entre `src/show/` (domínio puro compartilhado sem Three.js nem DOM), `src/ui/` + `src/engine/` (app web 100% client-side empacotado pelo Vite em `dist/`) e `src/mcp/` (servidor MCP Node.js empacotado separadamente em `dist-mcp/index.mjs`). Essa estrutura evita a sobrecarga de um monorepo multi-pacote, garante fonte única de verdade para o formato `.fw` e física de tempos, e impede qualquer vazamento de código Node.js no aplicativo web.

## Complexity Tracking

Nenhuma violação de constituição ou invariante arquitetural foi identificada; não há exceções a justificar.
