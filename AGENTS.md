# AGENTS.md — PyroLab (`fireworks-project`)

Guia técnico essencial para agentes e desenvolvedores trabalhando neste repositório.

## Visão Geral do Projeto

**PyroLab** é um simulador 3D interativo de fogos de artifício (MVP) focado em realismo físico, visual e sonoro, rodando direto no navegador sobre um céu preto minimalista.

- **Interação principal:** o usuário escolhe um dos 10 tipos clássicos de fogos e uma composição química de cor na sidebar lateral (ou por atalhos de teclado) e clica em qualquer ponto do céu. Um foguete sobe da base em trajetória balística e explode exatamente no ponto clicado (segurar o clique dispara rajadas).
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

# Testes unitários de lógica pura (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# Preview do build de produção
PATH="$HOME/.local/node/bin:$PATH" npm run preview
```

---

## Estrutura do Repositório

```text
fireworks-project/
├── index.html                  # Estrutura HTML (canvas fullscreen + sidebar + toggle + hint)
├── dev.sh                      # Helper para rodar `npm run dev` com Node local no PATH
├── package.json                # Dependências (three, postprocessing, vite, typescript)
├── tsconfig.json               # Configuração TypeScript estrita
├── vite.config.ts              # Configuração Vite (porta 5173, target es2022)
└── src/
    ├── main.ts                 # Bootstrap, loop RAF, raycasting de clique, rajada ao segurar
    ├── types.ts                # Tipos centrais (FireworkTypeId, ColorPaletteId, presets)
    ├── style.css               # UI dark glassmorphic minimalista, responsivo e retrátil
    ├── engine/
    │   ├── shaders.ts          # Shaders GLSL: cápsulas SDF de faíscas, fumaça FBM iluminada, clarões
    │   ├── SceneRenderer.ts    # WebGLRenderer, câmera 3D frontal, EffectComposer HDR e buffers GPU
    │   ├── FireworkEngine.ts   # Física balística, pools flat SoA (zero-GC) e geradores dos 10 fogos
    │   └── presets.ts          # Metadados dos 10 fogos e composições químicas de cores
    ├── audio/
    │   └── FireworkAudio.ts    # Sintetizador procedural Web Audio (morteiro, explosão, reverb, estalos)
    └── ui/
        └── Sidebar.ts          # Sidebar dos 10 fogos (SVGs inline), paleta de cores, mudo e atalhos
```

---

## Arquitetura & Invariantes Críticos

Respeite estas decisões arquiteturais ao evoluir ou refatorar o código:

1. **WebGL2 em vez de WebGPU:** escolha deliberada para garantir 100% de compatibilidade em navegadores Linux (Chrome e Firefox) sem depender de flags experimentais.
2. **Pipeline HDR + AgX Tone Mapping (`SceneRenderer.ts`):**
   - `renderer.toneMapping` **deve permanecer `THREE.NoToneMapping`**. O tone mapping acontece exclusivamente no final do `EffectComposer` (`BloomEffect` → `ToneMappingEffect(AGX)`), preservando valores HDR `> 1.0` para o bloom.
   - No `SPARK_FRAGMENT_SHADER`, o núcleo branco incandescente deve ficar concentrado no centro (`core`), mantendo o halo (`midGlow`/`softEdge`) com cor química saturada (`pureColor`), pois o AgX já dessatura altas intensidades naturalmente.
3. **Ordem de Renderização e Blending:**
   - `renderOrder = 0` — **SmokeMesh** (`NormalBlending`, `DoubleSide`, até `MAX_SMOKE = 480`): fumaça FBM procedural que só aparece quando iluminada por até `MAX_DYNAMIC_LIGHTS = 10` luzes dinâmicas (explosões e foguetes). Sem luz ativa, descarta fragmentos para manter o céu 100% preto.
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

## Convenções

- **Idioma:** textos de interface e documentação em português (`pt-BR`); código, identificadores, tipos e comentários técnicos em inglês.
- **Estilo de UI:** manter a interface minimalista, discreta e translúcida para que o céu preto e os fogos sejam sempre o foco absoluto.
- **Validação antes de finalizar mudanças:** sempre rodar `PATH="$HOME/.local/node/bin:$PATH" npm run build` para garantir zero erros de TypeScript e bundle íntegro.
