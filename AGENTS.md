# AGENTS.md — PyroLab (`fireworks-project`)

Guia técnico essencial para agentes e desenvolvedores trabalhando neste repositório.

## Visão Geral

**PyroLab** é um software 3D interativo de **construção e apresentação de shows pirotécnicos** rodando direto no navegador, sem assets externos (toda a renderização é procedural em GLSL e todo o áudio é sintetizado em Web Audio API).

- **Modos de operação:**
  - **Planejador (`builder`, padrão):** editor de show com hierarquia **Camada → Faixa** (camadas de fogos e de áudio), biblioteca dos 17 tipos de fogos e 11 modos de cor, timeline redimensionável, cenários 3D (`black` e `night-beach`), Câmera 3D livre, mapa de calor das explosões e menu **`Arquivo ▾`**.
  - **Modo Teste (`sandbox`):** simulação livre para testar fogos e rajadas preservando o show em construção.
  - **Apresentação (`play-show`):** tela cheia sem HUD (saída com duplo `ESC`), barra de transporte flutuante na borda inferior e **Loop** opcional (aguarda áudio, última faísca e fumaça apagarem + 3s no céu escuro).
- **Persistência `.fw`:** contêiner binário proprietário little-endian (`PYFW` + versão + payload + CRC-32 + `FWEN`), atualmente na **v12** com leitura retrocompatível v1–v11. Também aceita drag-and-drop sobre a janela do planejador.
- **Integração MCP local e opcional:** servidor Model Context Protocol (`stdio` padrão + `--http` em `127.0.0.1`) com **21 tools** (inclui `batch_execute`, `responseMode: "summary"` padrão nas escritas, `updates` em lote e `format: "compact"` em `inspect_show`), reutilizando a camada pura `src/show/*` sem contaminar o bundle web client-side.

## Convenções

- **Idioma:** textos de interface e documentação em português (`pt-BR`); código, identificadores, tipos e comentários técnicos em inglês.
- **Estilo de UI:** interface minimalista, discreta e translúcida para manter o céu e os fogos como foco absoluto.
- **Zero assets externos:** manter renderização procedural em GLSL e áudio sintetizado via Web Audio API.
- **Validação antes de finalizar:** sempre rodar `npm run build` (e `npm test` / `npm run build:mcp` quando tocar em `src/show/` ou `src/mcp/`).

## Stack & Ambiente Local

- **Frontend:** Vite 6 + TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)
- **Gráficos 3D:** Three.js (`WebGLRenderer` / WebGL2) + shaders GLSL customizados + `postprocessing` (`HalfFloatType`, `BloomEffect`, `ToneMappingMode.AGX`)
- **Áudio:** Web Audio API procedural
- **Testes / MCP:** Vitest + `@modelcontextprotocol/sdk` + `zod`
- **Ambiente Linux:** o Node.js LTS está em `~/.local/node/bin` (pode não estar no `PATH` global).

### Comandos

```bash
# Servidor de desenvolvimento (já ajusta o PATH local do Node)
./dev.sh

# Alternativa manual com PATH explícito
PATH="$HOME/.local/node/bin:$PATH" npm run dev

# Verificação de tipos + build de produção (obrigatório após alterações)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Testes unitários (lógica pura e MCP)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Verificação de tipos e build do servidor MCP (gera dist-mcp/index.mjs e public/mcp/pyrolab-mcp.mjs)
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# Executar servidor MCP local (stdio padrão ou --http)
./mcp.sh

# Preview do build de produção
PATH="$HOME/.local/node/bin:$PATH" npm run preview
```

## Deploy (GitHub Pages)

- **URL pública:** https://mrotame.github.io/fireworks-project/ (repo público; Settings → Pages → Source = "GitHub Actions").
- **Workflow:** `.github/workflows/deploy-pages.yml` — dispara em `push` na `main` (+ `workflow_dispatch` manual), roda `npm test` como gate, builda e publica via `upload-pages-artifact` + `deploy-pages`; política latest-wins (`concurrency` com `cancel-in-progress`). Nenhuma outra branch/PR dispara pipeline.
- **Validação ponta a ponta:** `specs/025-github-pages-deploy/quickstart.md` (cenários 1–6).

## Estrutura de Pastas

| Caminho | Responsabilidade |
| :--- | :--- |
| `src/main.ts` | Bootstrap, orquestração de modos (`builder`/`sandbox`/`play-show`), ponte MCP e loop RAF. |
| `src/style.css` | Estilos da UI (carregado direto no `<head>` de `index.html` para abertura sem FOUC). |
| `src/engine/` | Renderização WebGL2/HDR (`SceneRenderer.ts`, `shaders.ts`, `PlanarReflectionPass.ts`), física (`FireworkEngine.ts`, `GpuSparkSystem.ts`, `pools/`, `systems/`, `bursts/`) e cenários 3D (`scenarios/`). |
| `src/audio/` | Áudio procedural (`FireworkAudio.ts`) e reprodução de trilhas musicais (`MusicPlayer.ts`). |
| `src/show/` | **Camada pura de domínio** (sem DOM nem Three.js), compartilhada entre frontend e MCP e testada em Vitest. |
| `src/mcp/` | Servidor MCP local (`stdio`/`--http` em `127.0.0.1`), nunca incluído no bundle web. |
| `src/ui/` | Componentes de interface do Planejador, Timeline, abas de camadas, overlays, menu contextual e cliente da ponte MCP. |
| `public/mcp/` | Artefatos estáticos para auto-instalação do MCP (`install.md` e bundle gerado `pyrolab-mcp.mjs`). |
| `tests/unit/` | Suíte Vitest para domínio puro, `.fw`, iluminação/física e servidor MCP. |
| `specs/` | Especificações detalhadas das features. |

## Arquitetura & Invariantes Críticos

1. **WebGL2 em vez de WebGPU:** escolha deliberada para compatibilidade total em navegadores Linux sem flags experimentais.
2. **Pipeline HDR + AgX (`SceneRenderer.ts`):** `renderer.toneMapping` **deve permanecer `THREE.NoToneMapping`**. O tone mapping ocorre exclusivamente no final do `EffectComposer` (`BloomEffect` → `ToneMappingEffect(AGX)`), preservando valores HDR `> 1.0`. No `SPARK_FRAGMENT_SHADER`, o núcleo branco fica concentrado no centro (`core`) e o halo preserva cor química saturada (`pureColor`).
3. **Ordem de renderização e blending:**
   - `renderOrder = 0` — **SmokeMesh** (`NormalBlending`, `DoubleSide`, até `MAX_SMOKE = 480`): fumaça FBM que só aparece quando iluminada pelas luzes dinâmicas (`MAX_DYNAMIC_LIGHTS = 24`); sem luz ativa no Fundo Preto, descarta fragmentos para manter `#000000`.
   - `renderOrder = 1` — **FlashMesh** (`AdditiveBlending`, `DoubleSide`, até `MAX_FLASHES = 36`): clarão instantâneo + véu atmosférico.
   - `renderOrder = 2` — **SparkMesh** (`AdditiveBlending`, `DoubleSide`, até `MAX_SPARKS = 55000`): quads instanciados desenhando cápsulas SDF esticadas pela velocidade.
   - Materiais de partículas usam `depthWrite: false` e `side: THREE.DoubleSide`.
4. **Pools Flat SoA zero-GC (`FireworkEngine.ts`):** partículas, fumaça e clarões usam typed arrays pré-alocados com remoção O(1) (*swap-remove*) e upload parcial via `addUpdateRange`. Não crie objetos/vetores temporários dentro dos hot loops (`updateSparks`, `writeGpuBuffers`).
5. **Rastros independentes de FPS:** o rastro é calculado por tempo de obturador simulado (`pos - vel * streakTime`), não por `prevPos`, garantindo aparência idêntica em 60/120/144 Hz.
6. **Balística exata + determinismo:** foguetes sobem em parábola analítica com oscilação que zera no lançamento e no ápice para detonar no alvo exato. No `builder`/`play-show`, o PRNG Mulberry32 (`src/show/SeededRandom.ts`) é isolado por foguete/estrela em passo fixo no `SparkPool` CPU para scrubbing determinístico (`seekShowToTime`).
7. **Física de estrelas e áudio procedural:** arrasto quadrático implícito com aumento conforme queima; buffers de ruído e impulso de reverb gerados uma única vez no `unlock()`, com `StereoPannerNode`, compressor no master bus, atraso acústico por profundidade e throttle em estalos secundários.
8. **Sincronia piromusical (definição canônica):** um fogo é considerado **sincronizado com a música** quando o **som da explosão acontece junto com o momento exato da batida da música** no `Play Show`. No `Play Show`, todos os estouros (`onBurst`, `onSalute`, `onMineLaunch`) usam `ACOUSTIC_MAX_DELAY = 0.10s` (`100 ms`), que somado a `~8 ms` médios da quantização 60 Hz e `~8 ms` de ataque do grave/estalo totaliza **`~116 ms`** entre `burstTime` e o pico sonoro (coincidindo também com a abertura visual plena das estrelas). Portanto, para sincronizar um fogo a uma batida em `t_beat`, posicione `burstTime = t_beat - 0.116s`. Em `src/main.ts`, `anchorPlaybackClockNow()` ancora `wallClock` e `lastTime` no mesmo instante síncrono do disparo do áudio para eliminar desvios de `requestFullscreen()` ou seeks. A barra de sincronia ao vivo no `PlayShowBar` existe apenas em modo DEV (`import.meta.env.DEV`) e é removida do bundle de produção.
9. **Isolamento de camadas:** `src/show/` nunca importa DOM ou Three.js; `src/mcp/` nunca entra no bundle do navegador (`tsconfig.json` exclui `src/mcp`).

## Onde Consultar Detalhes (Fontes da Verdade)

- **Catálogo dos 17 fogos, 11 modos de cor e limites:** [FireworkCatalog.ts](file:///home/otame/dev/fireworks-project/src/show/FireworkCatalog.ts)
- **Formato binário `.fw` (v12 e retrocompatibilidade v1–v11):** [FwFormat.ts](file:///home/otame/dev/fireworks-project/src/show/FwFormat.ts)
- **Ferramentas, resources e prompts MCP:** [createMcpServer.ts](file:///home/otame/dev/fireworks-project/src/mcp/createMcpServer.ts) e [README-MCP.md](file:///home/otame/dev/fireworks-project/README-MCP.md)
- **Especificações históricas de features:** diretório `specs/`
- **Atalhos e flags úteis:** `1–0`, `Q–U` (fogos), `M` (mudo), `Tab` (sidebar), `?debug=1` (telemetria) e `?cpu=1` (fallback CPU).
