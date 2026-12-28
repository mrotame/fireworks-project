# PyroLab

**Construtor e apresentador 3D de shows pirotécnicos direto no navegador — sem assets externos.**

Toda a renderização é procedural em **WebGL2 / GLSL** com pós-processamento **HDR Mipmap Bloom + AgX Tone Mapping**, e todo o áudio é sintetizado em tempo real via **Web Audio API**.

<p align="center">
  <a href="https://mrotame.github.io/fireworks-project/"><strong>Acessar demonstração ao vivo (GitHub Pages)</strong></a>
</p>

<p align="center">
  <img alt="Versão 1.0" src="https://img.shields.io/badge/version-1.0.0-f59e0b?style=flat-square" />
  <img alt="Licença GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-WebGL2-000000?style=flat-square&logo=three.js&logoColor=white" />
</p>

<p align="center">
  <img src="docs/screenshots/hero-night-beach.png" alt="PyroLab — Fogos de artifício no cenário Praia Noturna com iluminação dinâmica nas nuvens e reflexo no mar" width="100%" />
</p>

---

## Principais Funcionalidades (V1)

- **3 modos de operação:**
  - **Planejador (`builder`):** editor de shows com hierarquia **Camada → Faixa** (fogos e áudio), timeline redimensionável, inspetor de trajetória/escala/tempo, mapa de calor das explosões, câmera 3D livre e menu **`Arquivo ▾`**.
  - **Modo Teste (`sandbox`):** simulação livre para disparar e testar fogos e rajadas sem alterar o show em construção.
  - **Apresentação (`play-show`):** tela cheia sem HUD (saída com duplo `ESC`), barra de transporte flutuante e **Loop** opcional (aguarda áudio, última faísca e fumaça apagarem + 3s no céu escuro).
- **17 tipos de fogos e 11 modos de cor** com química pirotécnica realista (Estrôncio, Bário, Cobre, Sódio, Magnésio, Ouro e cor livre).
- **2 cenários 3D:** **Fundo Preto** (`black`) e **Praia Noturna** (`night-beach`, com luar, nuvens iluminadas dinamicamente e reflexo planar no mar).
- **Balística e sincronia piromusical:** foguetes sobem em parábola analítica com profundidade de partida e explosão configuráveis (escala 1:10 em cm) e sincronia acústica precisa com trilhas musicais.
- **Persistência `.fw` (v12):** contêiner binário proprietário com verificação CRC-32, leitura retrocompatível (v1–v11) e suporte a *drag-and-drop* sobre o planejador.
- **Zero assets externos:** renderização 100% procedural (GLSL) e áudio sintetizado (Web Audio API) — morteiro, assobio de subida, explosão com grave, reverberação de céu aberto e estalos secundários.
- **Integração MCP opcional:** servidor Model Context Protocol local para criar, editar e diagnosticar shows via IA (veja [README-MCP.md](README-MCP.md)).

## Screenshots

| Planejador + Timeline (Praia Noturna) | Modo Teste Livre (Fundo Preto) |
| :---: | :---: |
| ![Planejador PyroLab com timeline, inspetor e explosões sobre o mar](docs/screenshots/builder.png) | ![Modo Teste Livre no Fundo Preto com múltiplos fogos e fumaça iluminada](docs/screenshots/sandbox-black.png) |

---

## Catálogo de Fogos (17 tipos)

| Atalho | Fogo | Descrição |
| :---: | :--- | :--- |
| `1` | **Peony** (Peônia) | Esfera clássica limpa e vibrante |
| `2` | **Chrysanthemum** (Crisântemo) | Pétalas com longos rastros luminosos |
| `3` | **Willow** (Salgueiro) | Arcos dourados lentos em cascata |
| `4` | **Brocade Crown** (Coroa de Brocado) | Renda dourada cintilante de grande impacto |
| `5` | **Palm** (Palmeira) | Subida com tronco denso e ramos largos |
| `6` | **Crossette** | Estrelas que se dividem em cruzes (`+`) |
| `7` | **Pistil** (Pistilo) | Dupla esfera concêntrica em duas cores |
| `8` | **Strobe** (Estrobo / Glitter) | Nuvem cintilante de luz piscante |
| `9` | **Crackling** (Crepitante / Dragon Eggs) | Micro-explosões caóticas e estaladas |
| `0` | **Kamuro** | Cúpula japonesa ultra-densa de fios dourados |
| `Q` | **Falling Leaves** (Folhas Cadentes) | Brasas leves oscilando em queda lenta |
| `W` | **Ring** (Anel) | Aro luminoso frontal orientado para o público |
| `E` | **Heart** (Coração) | Silhueta paramétrica frontal vívida |
| `R` | **Saturn** (Saturno) | Anel inclinado com núcleo complementar |
| `T` | **Multi-Break** (Múltiplas Quebras) | 2–3 estágios verticais com salute final |
| `Y` | **Time Rain** (Chuva com Retardo) | Subida apitada e estalos em sequência |
| `U` | **Mine** (Mina de Solo) | Jato cônico instantâneo a partir da base |

### Modos de cor (11 opções)

`Autêntica` · `Aleatório` · `Ouro` (Carvão & Titânio) · `Vermelho` (Estrôncio) · `Verde` (Bário) · `Azul` (Cobre) · `Âmbar` (Sódio) · `Violeta` (Sr + Cu) · `Prata` (Magnésio) · `Show Multi` · `Cor livre`

---

## Atalhos e Flags

| Atalho / Flag | Ação |
| :--- | :--- |
| `1–0`, `Q–U` | Selecionar tipo de fogo |
| `Espaço` | Play / Pause do preview no Planejador |
| `M` | Mutar / desmutar áudio |
| `Tab` | Ocultar / exibir a sidebar |
| Duplo `ESC` | Sair do modo Apresentação (`play-show`) |
| `?debug=1` | Ativar telemetria de depuração |
| `?cpu=1` | Forçar fallback de partículas em CPU |

---

## Como rodar localmente

Requer **Node.js 20+**.

```bash
git clone https://github.com/mrotame/fireworks-project.git
cd fireworks-project
npm install
npm run dev
```

No ambiente local do repositório (caso o Node esteja em `~/.local/node/bin`), você também pode usar:

```bash
./dev.sh
```

Outros comandos úteis:

```bash
npm run build        # Verificação de tipos + build de produção (dist/)
npm run preview      # Preview local do build de produção
npm test             # Testes unitários (domínio puro, .fw e MCP)
npm run build:mcp    # Compila o servidor MCP local (dist-mcp/index.mjs)
```

## Integração MCP (opcional)

O PyroLab inclui um servidor **Model Context Protocol** local (`stdio` ou `--http` em `127.0.0.1`) com ferramentas para criar, coreografar, inspecionar e diagnosticar shows em tempo real no navegador. Consulte o guia completo em [README-MCP.md](README-MCP.md).

---

## Arquitetura & Stack Técnica

- **Frontend:** Vite 6 + TypeScript 5 (`strict: true`)
- **Gráficos 3D:** Three.js (`WebGLRenderer` / WebGL2) + shaders GLSL customizados + `postprocessing` (`HalfFloatType`, `BloomEffect`, `ToneMappingMode.AGX`)
- **Áudio:** Web Audio API procedural (`FireworkAudio`) + reprodução de trilhas musicais (`MusicPlayer`)
- **Testes / MCP:** Vitest + `@modelcontextprotocol/sdk` + `zod`

```text
src/
├── main.ts      # Bootstrap, modos (builder/sandbox/play-show), ponte MCP e loop RAF
├── style.css    # Estilos da interface translúcida (carregado direto no <head>)
├── engine/      # Renderização WebGL2/HDR, física, pools SoA, bursts e cenários 3D
├── audio/       # Síntese procedural (Web Audio API) e player de música
├── show/        # Domínio puro (sem DOM nem Three.js), .fw v12 e PRNG determinístico
├── ui/          # Planejador, Timeline, abas de camadas, overlays e cliente MCP
└── mcp/         # Servidor MCP local (excluído do bundle web)
tests/unit/      # Suíte Vitest para domínio puro, formato .fw, física e MCP
```

### Destaques de engenharia

- **Pipeline HDR + AgX:** o `renderer.toneMapping` permanece `NoToneMapping`; o tone mapping ocorre exclusivamente no `EffectComposer` após o `BloomEffect`, mantendo núcleo branco intenso e halos com cor química saturada.
- **Pools flat SoA zero-GC:** partículas, fumaça e clarões usam *typed arrays* pré-alocados com remoção O(1) (*swap-remove*) e upload parcial para GPU via `addUpdateRange`.
- **Rastros independentes de FPS:** calculados por tempo de obturador simulado (`pos - vel * streakTime`), mantendo aparência idêntica em 60/120/144 Hz.
- **Determinismo para scrubbing:** PRNG `Mulberry32` isolado por foguete/estrela em passo fixo, permitindo avançar ou retroceder o show para qualquer instante exato.
- **Fumaça iluminada dinamicamente:** invisível no céu preto sem luz ativa, revelada apenas pelos clarões das explosões e pelo luar na Praia Noturna.

---

## Licença

Copyright © 2026 **Matheus Menezes Almeida**.

Este projeto é distribuído sob a licença **GNU General Public License v3.0 (GPL-3.0)**. Consulte o arquivo [LICENSE](LICENSE) para os termos completos.
