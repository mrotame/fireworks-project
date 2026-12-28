# AGENTS.md — PyroLab (`fireworks-project`)

Guia técnico essencial para agentes e desenvolvedores trabalhando neste repositório.

## Visão Geral do Projeto

**PyroLab** é um software 3D interativo de **construção e apresentação de shows pirotécnicos** (evoluído a partir do simulador MVP) focado em realismo físico, visual e sonoro, rodando direto no navegador sobre um céu preto minimalista.

- **Modos de operação:**
  - **Planejador (`builder`, padrão):** barra superior com menu clássico **`Arquivo ▾`** (`Novo`, `Abrir existente…`, `Salvar`, `Salvar como…`, `Configurações…`), seletor de cenário, `Câmera 3D`, `Play Preview`, `Play Show`, `Loop`, `Modo Teste`, `MCP` e título editável; biblioteca lateral com os 17 tipos de fogos arrastáveis e 11 paletas/cores; palco central com marcadores 2D projetados em 3D, guia sutil tracejada da linha de disparo ativa e alças de trajetória; e barra de timeline redimensionável na parte inferior com hierarquia real **Camada → Faixa** (iniciando em 1 camada + 1 faixa, expansão ilimitada, profundidade própria por camada em `cm`, ocupação exclusiva por faixa, recolher/expandir e visibilidade por olho), blocos proporcionais com forma de onda interna, alça arrastável de pico de explosão e estiramento proporcional pela borda direita (`0,6s–30,0s` com física em câmera lenta proporcional).
  - **Modo Teste (`sandbox`):** experiência livre idêntica ao MVP original (clique/segure no céu para testar fogos e rajadas respeitando cenário e profundidade padrão do projeto) com botão `← Voltar ao Planejador` preservando o show em construção.
  - **Apresentação (`play-show`):** execução em tela cheia ocultando 100% da HUD e todas as guias/barras auxiliares, com saída protegida por duplo `ESC` (1º `ESC` exibe aviso por 3s; 2º `ESC` encerra e restaura o planejador) e modo **Loop** opcional (aguarda última faísca e fumaça apagarem totalmente + 3s no céu escuro antes de reiniciar em `0,0s`); barra de transporte flutuante na borda inferior (dock Obsidian Smoked Glass revelada por hover na borda e que some imediatamente ao sair o ponteiro da barra) com Pausar/Retomar (`Espaço`), ±10 s (`←`/`→`), scrubbing por clique/arrasto na linha de progresso com tooltip `M:SS`, volume persistente 0–100 % (`↑`/`↓`, megafone e barra arrastável) e status discreto.
- **Formato binário proprietário `.fw` (v12 com compatibilidade total v1–v11):** contêiner little-endian (`PYFW` magic + versão `12` + payload binário + CRC-32 IEEE 802.3 + sentinela `FWEN`) salvando e restaurando 100% do estado autoral (camadas, profundidade própria da camada em `cm`, profundidade de explosão do projeto e por camada em `cm`, escala manual de explosão por fogo, estado recolhido/visível, faixas, tempos customizados de subida/partículas, seeds, cores livres, altura da timeline, overrides independentes de trajetória/balanço `launchX`/`launchAngleDeg`/`swayIntensity`, cenário 3D, câmera 3D customizada, profundidade padrão do projeto em `cm`, decisões de escondimento de subida por camada/cue (feature 023), volume persistente `volumePct` e estado de visão — aba ativa da timeline e seleção múltipla —), com leitura retrocompatível integral de arquivos v1–v11, além de suporte a abrir por **drag-and-drop** diretamente sobre a janela do planejador.
- **Integração MCP 100% local e opcional (`src/mcp/` + `public/mcp/`):** servidor Model Context Protocol local (`stdio` padrão + `--http` opcional em `127.0.0.1`) empacotado em arquivo único autossuficiente (`dist-mcp/index.mjs` e servido estaticamente em `public/mcp/pyrolab-mcp.mjs` junto com `public/mcp/install.md`), compartilhando diretamente a camada pura `src/show/*` sem contaminar o app web 100% client-side. Oferece 21 ferramentas (catálogo, ciclo de vida `.fw`/`.fwc` com guard estrito, hierarquia Camada→Faixa, duplicação atômica de camada inteira (`duplicate_layer`), stash e blocos de música via `manage_audio`, autoria em lote com `burstTime`, 6 compositores coreográficos, inspeção/diagnóstico não bloqueante, mapa de calor das explosões (`get_heatmap`), otimização de tokens da feature 024 — envelope `responseMode: "summary"` padrão nas 4 escritas (`"full"` preserva o formato antigo), tool `batch_execute` (até 100 operações via allowlist de 16 tools), modo `updates` atômico em `update_cues` (≤500 pares `{cueId, patch}`) e leitura tabular `format: "compact"` + projeção `fields` em `inspect_show` — e ponte local opcional `127.0.0.1` HTTP+SSE com pareamento por código curto, sincronização bidirecional e "Desfazer" rápido).
- **Zero assets externos:** toda a renderização (faíscas, rastros, clarões, fumaça volumétrica) é procedural em GLSL e todo o áudio é sintetizado em tempo real via Web Audio API.

---

## Stack & Ambiente Local

- **Bundler / Linguagem:** Vite 6 + TypeScript 5 (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)
- **Gráficos 3D:** Three.js (`WebGLRenderer` / WebGL2) + Shaders GLSL customizados
- **Pós-processamento HDR:** `postprocessing` (`pmndrs/postprocessing` v6) com `HalfFloatType`, `BloomEffect` (`mipmapBlur: true`, `BlendFunction.ADD`) e `ToneMappingEffect` (`ToneMappingMode.AGX`)
- **Áudio:** Web Audio API procedural (sem MP3/WAV)
- **Nota de ambiente (Node.js):** nesta máquina Linux, o Node.js LTS (`v26.15.1`) está instalado localmente em `~/.local/node/bin` (não no `PATH` global).

### Comandos

```bash
# Subir servidor de desenvolvimento (já configura PATH local do Node)
./dev.sh

# Alternativa manual com PATH explícito
PATH="$HOME/.local/node/bin:$PATH" npm run dev

# Verificação de tipos + build de produção (obrigatório após alterações)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# Testes unitários de lógica pura e MCP (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Verificação de tipos e build do servidor MCP local (gera dist-mcp/index.mjs e public/mcp/pyrolab-mcp.mjs)
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# Executar servidor MCP local em modo stdio (ou --http)
./mcp.sh

# Preview do build de produção
PATH="$HOME/.local/node/bin:$PATH" npm run preview
```

---

## Estrutura do Repositório

```text
fireworks-project/
├── index.html                  # Estrutura HTML (canvas fullscreen + sidebar + toggle + hint)
├── dev.sh                      # Helper para rodar `npm run dev` com Node local no PATH
├── mcp.sh                      # Launcher CLI local para rodar `dist-mcp/index.mjs` com Node local no PATH
├── README-MCP.md               # Documentação em pt-BR de auto-instalação e uso do PyroLab MCP
├── package.json                # Dependências (three, postprocessing, @modelcontextprotocol/sdk, zod, vite, typescript)
├── tsconfig.json               # Configuração TypeScript estrita do frontend (exclui src/mcp)
├── tsconfig.mcp.json           # Configuração TypeScript estrita Node/ESM para src/mcp e src/show
├── vite.config.ts              # Configuração Vite (porta 5173, target es2022)
├── public/mcp/                 # Distribuição estática para auto-instalação do MCP
│   ├── install.md              # Guia estático agent-first + fallback manual
│   └── pyrolab-mcp.mjs         # Bundle único autossuficiente gerado por `npm run build:mcp` (ignorado no git)
└── src/
    ├── main.ts                 # Bootstrap, orquestração de modos (builder/sandbox/play-show), FileDropOverlay, McpBridgeClient e loop RAF
    ├── types.ts                # Tipos centrais da engine e re-exportações do Show Builder
    ├── style.css               # UI dark neutra escalonada (#111111+ sobre céu #000000), camadas/faixas, popover MCP, drag-and-drop e responsividade meia-tela 16:9
    ├── engine/
    │   ├── shaders.ts          # Shaders GLSL: cápsulas SDF de faíscas, fumaça FBM iluminada, clarões
    │   ├── SceneRenderer.ts    # WebGLRenderer, câmera 3D frontal, EffectComposer HDR, buffers GPU e projeção normalizada
    │   ├── FireworkEngine.ts   # Física balística, pools flat SoA (zero-GC, per-particle timeScale), geradores dos 17 fogos, isIdle() e reset()
    │   └── presets.ts          # Re-exporta catálogo puro de src/show/FireworkCatalog.ts + cores e LUT térmica Three.js
    ├── audio/
    │   └── FireworkAudio.ts    # Sintetizador procedural Web Audio (morteiro, explosão, reverb, estalos, subida customizável)
    ├── show/                   # Camada pura de domínio compartilhada (sem DOM nem Three.js, 100% testada em Vitest)
    │   ├── FireworkCatalog.ts  # Catálogo puro dos 17 fogos, 11 paletas, limites de trajetória/balanço, POST_BURST_SPECS, estimateRocketFlightTime e getPyroLabCatalog()
    │   ├── ShowTypes.ts        # ShowProject, ShowLayer, ShowTrack, ShowCue (incl. launchX/launchAngleDeg/swayIntensity), ShowSettings, TimelineViewState, AppMode
    │   ├── RocketTrajectory.ts # Resolução determinística de trajetória/balanço (auto por seed vs fixo manual) e curva quadrática Bézier
    │   ├── FireworkTiming.ts   # Resolução de tempos customizados, particleTimeScale, waveform e visibilidade por cursor/seleção
    │   ├── ShowStore.ts        # Estado da cena, CRUD Camada→Faixa, findTrackForSkyDrop (1ª camada visível), ocupação exclusiva sem sobreposição, pico/estiramento e dirty flag
    │   ├── UndoHistory.ts      # Pilha pura de undo global (snapshot estrutural pré-mutação, piso de 50 entradas, view state fora do histórico)
    │   ├── ShowClipboard.ts    # Envelope JSON v1 do clipboard do SO (formatos "cues" e "layer") com validação atômica e ids regenerados
    │   ├── ShowChoreography.ts # 6 compositores coreográficos de alto nível (salvo, fan, wave, symmetric_pair, rhythm, finale)
    │   ├── ShowDiagnostics.ts  # Diagnóstico determinístico não bloqueante (7 categorias) e inspectShow() com modos auto/fixed de trajetória
    │   ├── FwFormat.ts         # Encoder/Decoder binário proprietário .fw v12 + retrocompatibilidade integral v1–v11 (PYFW + CRC-32 + FWEN)
    │   ├── BurstDepth.ts       # Cascata Camada→Projeto→automático da profundidade de explosão (escala 1:10, 250..100000 cm) + clamp da escala manual por fogo (25..400%)
    │   ├── BurstHeatmap.ts     # Mapa de calor puro das explosões (feature 020): pontos de detonação por autoria, grade 96×54 com splat radial conservativo, escopos visíveis/cueIds/janela temporal e piso normMax (Q6)
    │   ├── ShowPlayback.ts     # Scheduler Play Preview & Play Show (filtro de camadas visíveis + loop pós-céu limpo + 3s)
    │   └── DoubleEscGuard.ts   # Máquina de estados do duplo ESC (janela 3s + deduplicação fullscreenchange)
    ├── mcp/                    # Servidor MCP local (Node.js stdio + --http loopback 127.0.0.1, nunca incluído no bundle web)
    │   ├── index.ts            # Entrypoint CLI (StdioServerTransport padrão + --http StreamableHTTPServerTransport)
    │   ├── createMcpServer.ts  # Registro das 21 tools (dispatcher interno + batch_execute), 2 resources e 1 prompt guiado
    │   ├── ShowSession.ts      # Sessão ativa sobre ShowStore com revisão monotônica e validações de domínio
    │   ├── ToolSummarizers.ts  # Feature 024 — serialização pura (WriteSummary, tabela compacta de cues, envelope de batch)
    │   ├── FwFileAccess.ts     # Guard estrito .fw/.fwc, destino obrigatório, overwrite=false padrão e gravação atômica
    │   ├── LiveBridgeServer.ts # Ponte HTTP+SSE estritamente em 127.0.0.1 com pareamento e proteção Play Show
    │   └── McpError.ts         # Erros estruturados e formatação acionável de respostas MCP
    └── ui/
        ├── Sidebar.ts          # Sidebar dos 17 fogos (arrastáveis p/ timeline), paleta de cores, mudo e água
        ├── TopBar.ts           # Barra superior responsiva (título editável, Play Preview, Play Show, Loop, popover MCP, Modo Teste, .fw)
        ├── TimelineView.ts     # Timeline da camada ativa (abas), régua/scrubbing, seleção múltipla/marquee, alças de pico/estiramento, scroll sincronizado e inspetor
        ├── LayerTabsBar.ts     # Barra de abas de camadas no Planejador (ordem canônica, reordenação DnD com undo, menu contextual, botões ‹ › e +)
        ├── SkyStageOverlay.ts  # Marcadores 2D normalizados exibidos apenas sob o cursor de tempo em camadas ativas
        ├── HeatmapOverlay.ts   # Overlay do mapa de calor (feature 020): canvas frontal no plano canônico 2D (Q8) + minimapa de topo rotulado (Q7), rampa frio→quente com piso normMax (Q6) e curva de sensibilidade só-na-renderização (Q9)
        ├── FileDropOverlay.ts  # Drag-and-drop offline de arquivos .fw sobre a janela do planejador
        ├── McpBridgeClient.ts  # Cliente opcional da ponte local 127.0.0.1 (OFF por padrão, 0 rede, debounce 150ms, pilha Desfazer)
        └── ToastOverlay.ts     # Toasts discretos (com ação inline opcional ex. "Desfazer"), aviso de duplo ESC e diálogos de confirmação
```

---

## Arquitetura & Invariantes Críticos

Respeite estas decisões arquiteturais ao evoluir ou refatorar o código:

1. **WebGL2 em vez de WebGPU:** escolha deliberada para garantir 100% de compatibilidade em navegadores Linux (Chrome e Firefox) sem depender de flags experimentais.
2. **Pipeline HDR + AgX Tone Mapping (`SceneRenderer.ts`):**
   - `renderer.toneMapping` **deve permanecer `THREE.NoToneMapping`**. O tone mapping acontece exclusivamente no final do `EffectComposer` (`BloomEffect` → `ToneMappingEffect(AGX)`), preservando valores HDR `> 1.0` para o bloom.
   - No `SPARK_FRAGMENT_SHADER`, o núcleo branco incandescente deve ficar concentrado no centro (`core`), mantendo o halo (`midGlow`/`softEdge`) com cor química saturada (`pureColor`), pois o AgX já dessatura altas intensidades naturalmente.
3. **Ordem de Renderização e Blending:**
   - `renderOrder = 0` — **SmokeMesh** (`NormalBlending`, `DoubleSide`, até `MAX_SMOKE = 480`): fumaça FBM procedural que só aparece quando iluminada por até `MAX_DYNAMIC_LIGHTS = 24` luzes dinâmicas (explosões, partículas vivas e foguetes). Sem luz ativa, descarta fragmentos para manter o céu 100% preto.
   - `renderOrder = 1` — **FlashMesh** (`AdditiveBlending`, `DoubleSide`, até `MAX_FLASHES = 36`): clarão instantâneo no centro da detonação + véu atmosférico sutil.
   - `renderOrder = 2` — **SparkMesh** (`AdditiveBlending`, `DoubleSide`, até `MAX_SPARKS = 55000`): quads instanciados orientados à câmera desenhando cápsulas SDF esticadas pela velocidade.
   - Todos os 3 materiais usam `depthWrite: false`, `depthTest: false` e `side: THREE.DoubleSide` (evita backface culling em billboards).
4. **Pools Flat SoA sem Alocações no Loop (`FireworkEngine.ts`):**
   - Partículas, fumaça e clarões usam `Float32Array`/`Uint8Array` pré-alocados com remoção O(1) (*swap-remove*) e upload parcial para GPU via `addUpdateRange(0, count * itemSize)`.
   - Não crie objetos/vetores temporários dentro dos loops `updateSparks` ou `writeGpuBuffers`.
5. **Rastros Independentes de Taxa de Atualização:**
   - O rastro da faísca é calculado por tempo de obturador simulado (`pos - vel * streakTime`), não por `prevPos` do frame anterior — garantindo aparência idêntica em monitores 60Hz, 120Hz e 144Hz.
6. **Balística de Subida com Alvo Exato:**
   - Foguetes sobem em parábola analítica (`gRocket` e `vy0` resolvidos para atingir `targetY` com pequena velocidade residual `vApex`) mais oscilação aerodinâmica multiplicada por `sin(π * progress)`, que zera no lançamento e no ápice para detonar exatamente onde o usuário clicou.
7. **Física de Estrelas:**
   - Arrasto quadrático implícito (`damp = 1 / (1 + (effQuadDrag * speed + linDrag) * dt)`) com aumento de arrasto conforme a queima/perda de massa (`1 + 0.95 * lifeRatio`), gravidade escalável por efeito e turbulência suave.
8. **Áudio Procedural (`FireworkAudio.ts`):**
   - Buffers de ruído branco/rosa e impulso de reverberação de céu aberto são gerados uma única vez no `unlock()`.
   - Todo evento usa `StereoPannerNode` mapeado à posição X do clique, compressor no master bus contra clipping em rajadas, leve atraso acústico por profundidade Z e throttle em estalos secundários (`Crossette` e `Crackling`).

---

## Os 17 Tipos de Fogos Implementados

| Atalho | ID (`FireworkTypeId`) | Nome | Assinatura Física / Visual |
| :---: | :--- | :--- | :--- |
| `1` | `peony` | Peony | Esfera limpa e vibrante (`curveId = 0`, ou `4` com troca complementar), quase sem rastro |
| `2` | `chrysanthemum` | Chrysanthemum | Esfera ampla com cada estrela soltando rastro luminoso contínuo |
| `3` | `willow` | Willow | Estrelas pesadas de carvão âmbar escuro (`3.5–4.6s`), sem cintilação, rastro granulado denso (`shedRate = 30`) |
| `4` | `brocade` | Brocade Crown | Cúpula ultra-densa de ouro champanhe com *glitter* cintilante |
| `5` | `palm` | Palm | Subida com tronco dourado espesso + 10 ramos granulados densos (`shedRate = 58/30`) + núcleo verde ("coco") |
| `6` | `crossette` | Crossette | 16 cometas que se partem simultaneamente em cruzes `+` de 4 pontas |
| `7` | `pistil` | Pistil | Dupla esfera concêntrica (anel externo + núcleo interno complementar) |
| `8` | `strobe` | Strobe | Nuvem flutuante de alto arrasto com piscar intenso de magnésio no shader |
| `9` | `crackling` | Crackling | Esfera rápida cujas estrelas explodem assincronamente em 7–9 micro-faíscas com fase individual |
| `0` | `kamuro` | Kamuro | Cúpula champanhe-prata ultra-densa (`280` estrelas) com frenagem brusca, glitter e rastro granulado (`shedRate = 40`) |
| `Q` | `falling-leaves` | Falling Leaves | Folhas multicoloridas quentes com *flutter* lateral oscilatório em queda lenta |
| `W` | `ring` | Ring | Aro luminoso orientado para o público |
| `E` | `heart` | Heart | Silhueta paramétrica frontal reamostrada por comprimento de arco (`256` amostras) |
| `R` | `saturn` | Saturn | Anel dourado champanhe inclinado (`tiltX >= 0.28 rad`) com núcleo azul complementar e trilha leve |
| `T` | `multibreak` | Multi-Break | 2–3 estágios verticais bem separados preservando a paleta escolhida + clarão único final |
| `Y` | `timerain` | Time Rain | Subida apitada + cortina dourada descendente com estalos retardados |
| `U` | `mine` | Mine | Jato cônico instantâneo a partir da base (elevado acima de `WATER_Y` quando água ligada) + áudio contínuo `onMineLaunch` |

**Outros atalhos e flags:** `M` alterna mudo; `Tab` recolhe/expande a sidebar. Flags de URL: `?debug=1` exibe telemetria discreta no canto inferior direito (`EngineStats`, incluindo reset de `stl` ao expirar) e `?cpu=1` força o fallback CPU + `M14` (sem alocar Transform Feedback). O botão "Reflexo / Horizonte" ativa a camada opcional de água (`M10`, sempre desligada por padrão, com recorte uniforme em CPU, GPU-TF, fumaça, stateless e ribbons). `RibbonRenderer.ts` permanece disponível/compatível com água, porém dormente (`rib:0`) para *Willow*, *Palm* e *Kamuro* (decisão Q1=A da spec `002-fix-fireworks-realism`).

---

## Seeds, Cores Livres e Simulação Determinística (feature 006)

- **`.fw` v3:** cada `ShowCue` persiste `seed` (`1..999999`, `uint32`) e, quando `colorPalette === 'custom'`, RGB (`CUE_FLAG_CUSTOM_COLOR 0x04`). v1/v2 são lidos com `deriveLegacyCueSeed(id, index)` estável.
- **11 modos de cor:** `authentic` (padrão), `random` (bolinha branca com `?` vermelho, roda de 12 matizes `FULL_SPECTRUM_COLORS`, anti-repetição no Modo Teste via `RandomColorDeck`), 7 químicas, `multicolor` e `custom` (*Color Picker* + `customColorHex`, piso de luminância em `normalizeCustomFireworkRgb`).
- **Determinismo:** PRNG Mulberry32 (`src/show/SeededRandom.ts`) isolado por foguete (`Rocket.rngState`) e por estrela-mãe (`SparkPool.rngState`); no `builder`/`play-show` a engine usa o `SparkPool` CPU (`setDeterministicMode`, `lodScale = 1`, passo fixo `FIXED_SIM_DT = 1/60`). `seekShowToTime` reconstrói qualquer instante em `< 100 ms`; pausa/edição congelam a engine e `uTime`.
- **Menu contextual:** botão direito em blocos da timeline abre `src/ui/CueContextMenu.ts` (tipo, seed ao vivo, cor, duplicar, excluir) sem mover o cursor; prévia isolada via `engine.previewSingleCue`.
- **MCP:** `add_cues`/`update_cues` aceitam `seed` e `customColorHex` opcionais; catálogo expõe 11 cores e `minSeed`/`maxSeed`.

## Trajetória Independente, Balanço Lateral, Soltar no Céu e Abertura Zero-FOUC (feature 008)

- **Abertura instantânea (zero FOUC):** `index.html` carrega `/src/style.css` diretamente no `<head>` junto com critical CSS escuro inline (`#000000`) e restauração síncrona de `--timeline-height`; `src/main.ts` não importa mais `./style.css`.
- **Marcador sob seleção e soltar no céu:** clicar em qualquer bloco na timeline exibe imediatamente seu marcador e guia de trajetória no céu mesmo fora do cursor de tempo (em estilo esmaecido com selo `Camada oculta` se o olho estiver desligado). Arrastar um fogo da biblioteca direto sobre o céu define o ponto de explosão onde soltou e encaixa automaticamente o bloco a partir do cursor de tempo na primeira faixa livre da primeira camada visível (criando nova faixa nessa camada se necessário, sem pular de camada).
- **Trajetória em curva Bézier quadrática e balanço (`src/show/RocketTrajectory.ts` + `.fw` v4):** cada foguete possui 3 controles independentes — `launchX` (`0.04..0.96`), `launchAngleDeg` (`-60°..+60°` em relação à vertical, `0°` = vertical para cima) e `swayIntensity` (`0..1`, `0%` totalmente reto sem oscilação até `100%`). No modo padrão (`undefined`), são derivados deterministicamente da `seed` em faixas realistas; ao editar manualmente no céu (3 alças), inspetor, menu contextual ou MCP, ficam fixos e ignoram a `seed` (com botão/reset `Auto` ou `null` no MCP). `.fw` v4 persiste os 3 campos via bitflags `0x08`/`0x10`/`0x20` mantendo compatibilidade integral com v1/v2/v3.
- **MCP:** `get_pyrolab_catalog` expõe limites de trajetória/balanço; `add_cues`/`update_cues` aceitam `launchX`, `launchAngleDeg` e `swayIntensity` (com `null` para restaurar automático, avisos não bloqueantes em `mine` e encaixe automático na primeira camada visível quando faixa/camada são omitidas); `inspect_show` expõe valores efetivos e modos (`auto`/`fixed`).

## Cenários 3D, Câmera 3D Livre e "Praia à Noite" (feature 009)

- **Seletor de cenários extensível (`src/show/ScenarioCatalog.ts` + `TopBar.ts`):** dropdown acessível na barra superior alternando instantaneamente entre **Fundo Preto** (`black`, padrão sem custo residual de GPU) e **Praia à Noite** (`night-beach`), preservando estado do show, câmera e preferência de `Reflexo / Horizonte` (suprimida automaticamente enquanto o oceano 3D da praia está ativo).
- **Cenário 3D procedural "Praia à Noite" (`src/engine/scenarios/NightBeachScenario.ts`, `beachShaders.ts` e `cloudNoise.ts`):** 100% procedural e offline (zero assets externos), composto por abóbada 360° (`12 km`) em GLSL3 com céu noturno de meia-noite, estrelas, lua no quadrante superior direito, nuvens volumétricas 3D Perlin-Worley em altitude realista (`2.2–3.2 km`, `Data3DTexture` 64³ RG8, `renderOrder = -10`, raymarch adaptativo `36 → 22` passos + 5 passos de auto-sombreamento lunar + espalhamento Henyey-Greenstein), horizonte costeiro 360° (bruma marinha sutil, silhuetas de península/ilha distante, luzinhas de vila costeira, farol rotativo e 3 barcos ancorados com reflexos sincronizados na água) e malha 3D unificada de oceano (`20×10 km`, `far: 16000`, `FOV: 75°`, `pitchDeg` padrão `+21°`) com ondas quebrando, espuma noturna discreta, reflexo físico Fresnel + decaimento azimutal da lua e faixa de areia úmida (`renderOrder = -6`, depth test ativo), iluminados dinamicamente pelas 10 luzes dos fogos (`uLightPos`/`uLightColorFw`, filtrados por falloff/altitude para evitar tingimento pré-subida) abaixo do limiar de bloom (`0.78`) e animados via `uScenarioTime` sem bloquear `FireworkEngine.isIdle()` no modo Loop.
- **Ferramenta de Câmera 3D Livre (`src/show/CameraState.ts` + `src/ui/CameraController3D.ts`):** disponível na barra superior do Planejador e de forma discreta no Modo Teste; oferece giro 360° + movimento nos 3 eixos (arrastar gira, botão direito/`Shift`+arrastar desloca, rodinha aproxima/afasta, `WASD` + `Q/E` voa livremente suspendendo temporariamente atalhos `Q–U`), proteção contra atravessar areia/mar (`getNightBeachSurfaceY + 1.8`), 1 clique para **Redefinir câmera** e projeção 3D real dos marcadores no `SkyStageOverlay` (ancorados à `stageRefCamera` fixa, com guarda de aviso + reset ao tentar soltar fora do palco).
- **Persistência `.fw` v5 e MCP:** `.fw` v5 grava `scenarioCode` e pose opcional de câmera (`FLAG_CUSTOM_CAMERA = 0x10` + 5×`float64`) mantendo retrocompatibilidade integral com v1–v4; `get_pyrolab_catalog`, `create_show`, `update_show_settings`, `inspect_show` e a ponte ao vivo sincronizam cenário e câmera com paridade total.

## Ponto de Disparo Fixo, Profundidade em Escala 1:10 e Recolhimento Total da HUD (feature 010)

- **Cascata de profundidade de disparo em 3 níveis (`src/show/LaunchDepth.ts`):** `ShowLayer.launchDepthCm` (override por camada) → `ShowSettings.launchDepthCm` (profundidade padrão do projeto) → padrão automático do cenário (`660 cm` = comportamento clássico na base da tela em **Fundo Preto** `black`; `1500 cm` = `z = -84` ancorado na superfície do oceano em **Praia à Noite** `night-beach`). Fogos individuais (`ShowCue`) controlam apenas o ponto horizontal (`launchX` em `4%–96%`, alinhado visualmente à largura da tela em qualquer profundidade).
- **Escala 1:10 em centímetros (`cm`) + Curvatura da Terra:** cada `1 cm` configurado equivale a `10 cm` (`0,1` unidade de mundo) à frente (`-Z`) da câmera padrão (`z = +66`), no intervalo válido `250–100000 cm` (`25 m` a `10 km`, `worldZ = 66 - depthCm * 0.1`, passando pela linha d'água em `920 cm`, pelo horizonte curvo do mar em `~24720 cm` e indo atrás da curvatura da Terra até `100000 cm`). Em **Praia à Noite**, o oceano 3D curva esfericamente além de `180 m` (`NIGHT_BEACH_CURVATURE_RADIUS = 160000 m`), sincronizado com o horizonte do céu (`BEACH_SKY_FRAGMENT_SHADER`), e os materiais de partículas ativam `depthTest: true` (com `depthWrite: false`) para que foguetes lançados atrás do horizonte surjam fisicamente detrás da curvatura do oceano.
- **Origem na superfície + escala cinematográfica compensada (`SparkPool.ts`, `RocketSystem.ts`, `LightManager.ts`, `FireworkAudio.ts`):** em **Praia à Noite** (ou profundidade customizada), foguetes e `Mine` emergem diretamente da superfície real 3D (`getNightBeachSurfaceY` / `WATER_Y`) com clarão sutil local de boca de morteiro (suprimido atrás do horizonte e sempre com `falloff > 0.04`, assim como a luz do foguete em subida, garantindo que o céu/nuvens nunca clareiem antes da detonação). Explosões, foguetes, fumaça, clarões e luzes dinâmicas recebem compensação suave `computeDepthVisualScale(depthCm) = clamp(pow((depthCm * 0.1) / 66, 0.72), 0.50, 40.0)` (`1.0` exato em `660 cm`) zero-GC no `SparkPool`, atenuação física de nuvens em longas distâncias e atraso acústico suavemente saturado em `FireworkAudio`.
- **Menu clássico `Arquivo ▾`, Configurações, barra tracejada interativa e recolhimento total da HUD (`TopBar.ts`, `SettingsModal.ts`, `LaunchDepthOverlay.ts`, `TimelineView.ts`, `CameraController3D.ts`):** barra superior reúne `Novo`, `Abrir existente…`, `Salvar` (com reuso de `FileSystemFileHandle` quando disponível), `Salvar como…` e `Configurações…`. Tanto o modal de Configurações do projeto quanto o popover de profundidade de cada camada permitem digitar a profundidade em `cm`, resetar (`Usar padrão` / `Herdar do projeto`) ou entrar no modo visual de arraste com barra tracejada (`- - - - - - - -`) sobre o palco 3D. Tanto o **modo de arraste da barra tracejada** (`#app.depth-drag-active`) quanto o **modo Câmera 3D** (`#app.camera-mode-active`, no Planejador e no Modo Teste) recolhem 100% da HUD mantendo apenas o cartão flutuante compacto da ferramenta, restaurando o estado anterior ao sair; ambos os modos são mutuamente exclusivos.
- **Persistência `.fw` v6, Modo Teste e paridade MCP completa:** `.fw` v6 grava `FLAG_CUSTOM_LAUNCH_DEPTH (0x20)` nas configurações e `LAYER_FLAG_CUSTOM_LAUNCH_DEPTH (0x04)` por camada (retrocompatível com v1–v5). O Modo Teste respeita a profundidade efetiva do projeto; `get_pyrolab_catalog`, `create_show`, `update_show_settings` (`number | null`), `manage_layer` (`create` + `set_launch_depth`), `compose_choreography` (`layerLaunchDepthCm`), `inspect_show`, `open_fw_show`/`save_fw_show` e a ponte local `127.0.0.1` oferecem controle completo das profundidades de projeto e camadas.

## Iluminação Realista de Partículas e Explosões (feature 011)

- **Sistema unificado em duas fases (`ParticleLightAggregator.ts` + `LightManager.ts`, `MAX_DYNAMIC_LIGHTS = 24`, `uLightMeta`/`uLightCount`):** separa clarões transientes de detonação (`cloudGain = 1.0`) da emissão luminosa sustentada derivada diretamente das partículas vivas em `SparkPool` (campos SoA `burstGroupId` e `lobeHint`, pool fixo de 32 `ActiveBurstGroup` e 96 acumuladores zero-GC com LUT térmica 256×8 cacheada), acompanhando queda gravitacional, expansão de `areaRadius`, sub-lóbulos bicolores/multicoloridos (*Pistil*, *Saturn*, *Palm*, *Multicolor*, *Falling Leaves*), cintilação coletiva real de *Strobe*, pulsos sincronizados de *Crossette*/*Crackling*/*Time Rain*/*Multi-Break*, câmera lenta (`0,6s–30,0s`), atenuação por profundidade e exclusão abaixo da superfície/horizonte curvo (`minVisibleY`).
- **Fusão aglomerativa sem piscadas (`LightManager.mergeToCapacity`):** em grandes finais (`> 24` emissores), mescla pares compatíveis respeitando isolamento estrito `sameCloudGate` (`cloudGain === 0` vs `> 0`), conservando energia e expandindo `areaRadius` sem descartes abruptos.
- **Reflexo planar espelhado HDR dedicado a partículas (`PlanarReflectionPass.ts`):** renderiza apenas camadas emissivas (`flashMesh`, `sparkMesh`, `statelessMesh`, `ribbons.mesh` e `gpuSparks` no Modo Teste) via câmera espelhada `syncMirrorCamera` em `y = WATER_Y` com FOV expandido (mantendo reflexo completo mesmo com a Câmera 3D inclinada para baixo) para FBOs `HalfFloatType` pré-alocados (`uReflSharpTex` + `uReflBlurTex` anisotrópico em 2 passos), com salto completo em repouso e controlador de histerese `AdaptiveLightingController` (`tier 2/1/0`, ajustando `uReflUvScale` e `cloudSteps` sem realocação de FBO nem desligamento do reflexo). Aplicado em composição híbrida por zona do mar em `BEACH_OCEAN_FRAGMENT_SHADER` (quebrado nas ondas na costa/arrebentação, progressivamente mais contínuo no mar aberto, com ombro HDR preservador de croma) e no plano opcional **"Reflexo / Horizonte"** (`WATER_FRAGMENT_SHADER`).
- **Nuvens em duas fases, fumaça direcional e bruma costeira diferenciada por cenário:** `BEACH_SKY_FRAGMENT_SHADER` usa portão explícito `uLightMeta[li].x` (`cloudGain`: `1.0` flash aéreo, `~0.34` copa sustentada aérea, `0.0` foguetes/morteiros/`Mine`) e bruma atmosférica costeira local via `uLightMeta[li].z` (`<= 0.125`, exclusiva da **"Praia à Noite"**); `SMOKE_FRAGMENT_SHADER` ilumina plumas de dentro para fora com relevo direcional 3D sobre os 24 slots mantendo guarda `totalLight <= 0.002` `discard` no **"Fundo Preto"**, enquanto **"Praia à Noite"** adiciona ~35% de plumas extras (sub-seed isolada) e fumaça sutil em rastros densos sem alterar a geometria determinística das estrelas. Operação 100% automática sem alterações em UI, `.fw` ou MCP (`FR-012`).

## Camada de Áudio — Música no Show (feature 014)

- **Domínio puro e stash compartilhado (`src/show/AudioStash.ts`, `src/show/ShowTypes.ts`, `src/show/ShowStore.ts`, `src/show/UndoHistory.ts`, `src/show/ShowClipboard.ts`):** `ShowLayer.kind` (`'fireworks' | 'audio'`, imutável após criação), `AudioAsset` (metadados apenas; bytes crus vivem em registro paralelo não-undo `Map<blobId, Uint8Array>`), `AudioCue` (blocos aparados com ocupação exclusiva e clamp `MIN_AUDIO_BLOCK_SEC`, sem campos de fogos), allowlist MP3/WAV/OGG/M4A/AAC/FLAC, identidade por nome original (Substituir copy-on-write / Adicionar cópia `"cópia N"`), deleção em cascata em 1 undo e envelope de clipboard `'audio-cues'` (metadados apenas, correspondência por nome).
- **UI e motor Web Audio (`src/ui/LayerKindMenu.ts`, `src/ui/AudioStashPanel.ts`, `src/ui/TimelineView.ts`, `src/ui/CueContextMenu.ts`, `src/audio/MusicPlayer.ts`):** ambos os botões `+` abrem o mesmo dropdown `"Camada de Fogos"` / `"Camada de Áudio"`; com camada de áudio ativa a sidebar exibe o painel-stash escuro (drop exclusivo + `"Abrir arquivos…"`); timeline renderiza blocos de áudio com waveform por picos e alças duplas de trim (sem pico/esticamento, sem profundidade em camadas de áudio) e drag do stash com guarda cross-type; `AudioCueContextMenu` oferece audição isolada (`"Ouvir"`/`"Parar"`); `MusicPlayer` reproduz com polifonia total em sincronia com `ShowPlayback` (`getVisibleAudioCues`, `activeAudioPlanAt`, `computeEffectiveEndSec` e gate de loop aguardando áudio + engine idle + 3s; Modo Teste sem reprodução).
- **Persistência `.fw` v8 e paridade MCP estrutural (`src/show/FwFormat.ts`, `src/mcp/createMcpServer.ts`, `src/mcp/ShowSession.ts`, `src/show/ShowDiagnostics.ts`):** `.fw` v8 adiciona `LAYER_FLAG_KIND_AUDIO (0x08)` e tabelas appended de assets (bytes embutidos) e `audioCues` mantendo retrocompatibilidade integral v1–v7; MCP mantém **18 tools** — `manage_layer(create)` aceita `kind`, `set_launch_depth`/`add_cues` recusam camadas de áudio, `duplicate_layer` preserva `kind`/`audioCues` sem clonar binários e `inspect_show` reporta `kind` e contagens de áudio.
- **Testes:** `tests/unit/audio-stash.test.ts`, `tests/unit/audio-playback.test.ts` e extensões em `show-store.test.ts`, `show-clipboard.test.ts`, `fw-format.test.ts` e `mcp-server-tools.test.ts`.

## Profundidade de Explosão e Escala Manual (feature 015)

- **Cascata Camada → Projeto → automático (`src/show/BurstDepth.ts`, `src/show/LaunchDepth.ts`):** separa o plano de detonação do plano de partida — `ShowLayer.burstDepthCm` (override por camada, exclusivo de camadas de fogos) → `ShowSettings.burstDepthCm` (profundidade padrão do projeto) → automático (= plano de partida efetivo da camada, preservando 100% do comportamento clássico e o jitter por seed, SC-005). Reutiliza integralmente a escala `1:10` em `cm` (`250..100000`, mesmo `isValidLaunchDepthCm`/`sanitizeLaunchDepthCm` da feature 010) via `resolveProjectBurstDepth`/`resolveLayerBurstDepth`/`resolveCueBurstDepth`; o `Mine` ignora a profundidade de explosão (jato instantâneo na base).
- **Escala manual por fogo (`ShowCue.explosionScalePct`, `src/show/BurstExtent.ts`):** fator 25..400% (padrão 100%; inteiro; clamp no domínio/UI via `sanitizeExplosionScalePct`, recusa com erro acionável na borda MCP e no encode `.fw`). Atua SOMENTE na detonação (`computeExplosionScaleFactor` em `FireworkEngine`/`RocketSystem` — subida, áudio e geometria de rastros inalterados, SC-004); `explosionScaleFactor` é exatamente `1.0` no modo automático (retro-compat bit a bit). Guia visual transitória (`BURST_GUIDE_RATIO = 0.9`, `estimateBurstExtentM`) + alça radial `↗↙` no alvo selecionado e seção "Explosão" no inspetor — uso exclusivo de UI, nunca entra em simulação, `.fw` (exceto o campo autoral), undo dedicado ou MCP.
- **Persistência `.fw` v9 e paridade MCP (`src/show/FwFormat.ts`, `src/mcp/ShowSession.ts`, `src/mcp/createMcpServer.ts`, `src/show/ShowDiagnostics.ts`):** `.fw` v9 adiciona `FLAG_CUSTOM_BURST_DEPTH (0x40)` nas configurações, `LAYER_FLAG_CUSTOM_BURST_DEPTH (0x10)` por camada e `CUE_FLAG_EXPLOSION_SCALE (0x40)` por fogo, mantendo retrocompatibilidade integral v1–v8 (bit de burst em camada de áudio é tolerado e descartado no decode); MCP mantém **18 tools** — `create_show`/`update_show_settings` aceitam `burstDepthCm` (`null` ⇒ automático), `manage_layer` ganha `set_burst_depth` + `burstDepthCm` em `create`, `add_cues`/`update_cues` aceitam `explosionScalePct` (`null` ⇒ restaura 100%), o catálogo expõe `limits.burstDepthRange`/`limits.explosionScaleRange` e `inspect_show` reporta os efetivos por projeto/camada/cue.
- **Testes:** extensões em `burst-depth.test.ts`, `burst-extent.test.ts`, `show-store.test.ts`, `show-clipboard.test.ts`, `fw-format.test.ts`, `mcp-server-tools.test.ts` e `deterministic-scrub.test.ts` (FR-016: reconstrução bit a bit em dois planos de explosão e escalas variadas; FR-010: Multi-Break no mesmo plano efetivo).

## Escondimento de Foguetes por Camada e Individualmente (feature 023)

- **Cascata tri-state cue → camada → projeto (`src/show/AscentCascade.ts`):** dois canais independentes (`hideAscentVisuals`, `muteLaunchAudio`) em `ShowLayer`/`ShowCue` com `undefined` = herdar; o resolver puro `resolveAscentPresentation(cue, layer, settings)` aplica precedência estrita (decisão explícita vence o nível acima; `false` local reativa a subida mesmo sob global `true`, SC-003). Engine: gates de apresentação POR-FOGUETE no entry `Rocket` (`RocketSystem.launch` recebe os dois booleans apêndice — `undefined` herda o global da feature 019), sem tocar balística/determinismo.
- **UI e persistência:** seletores tri-state no modal de camada (`SettingsModal.openLayer`) e menu contextual/inspetor de cue; ícones de status interativos (foguete/megafone, branco×vermelho via estado EFETIVO) no header do bloco da timeline com quick-toggle `invertAscentOverride` + undo (omitidos em `mine` e blocos estreitos); `SandboxAscentPanel` no Modo Teste (estado de sessão, nunca toca o show/undo/`.fw`). `.fw` v12 grava os dois canais por camada/cue via bits de presença `LAYER_FLAG_APEX_EXT (0x20)`/`CUE_FLAG_APEX_EXT (0x80)` + 1 byte condicionado (2 bits por canal; camada de áudio nunca grava); clipboard e `duplicateLayer` preservam os 3 estados.
- **Paridade MCP (contagem inalterada — 20 tools):** `manage_layer` ganha ação `set_ascent` (+ campos em `create`, recusa em camada de áudio), `add_cues`/`update_cues` aceitam `boolean | null` por cue (warning não bloqueante em `mine`), `inspect_show` reporta bloco `ascent` cru + efetivo por camada/cue; a ponte local herda a paridade via codec `.fw` v12.

## Convenções

- **Idioma:** textos de interface e documentação em português (`pt-BR`); código, identificadores, tipos e comentários técnicos em inglês.
- **Estilo de UI:** manter a interface minimalista, discreta e translúcida para que o céu preto e os fogos sejam sempre o foco absoluto.
- **Validação antes de finalizar mudanças:** sempre rodar `PATH="$HOME/.local/node/bin:$PATH" npm run build` para garantir zero erros de TypeScript e bundle íntegro.
