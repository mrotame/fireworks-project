# Quickstart & Validation Guide: Correção Definitiva de Artefatos de Iluminação e Sombras nas Nuvens

**Feature**: `018-fix-cloud-lighting-seams` | **Date**: 2026-12-25

## Pré-requisitos

- Ambiente local Linux com Node.js em `~/.local/node/bin` (ver `AGENTS.md`).
- Nenhum asset externo ou serviço de rede necessário.

## 1. Validação Automatizada (Testes Unitários + Typecheck + Build)

Execute a suíte completa de testes unitários (incluindo testes de regressão da feature 011 e os novos testes da feature 018) e o build de produção:

```bash
PATH="$HOME/.local/node/bin:$PATH" npm test
PATH="$HOME/.local/node/bin:$PATH" npm run build
```

**Resultados esperados**:
- 100% dos testes unitários passando (incluindo continuidade espacial C¹ sem degraus através de fronteiras `maxRange`, ausência de roubo de slot com 12–24 luzes, suavização contínua de `dirCoherence` sob fogos opostos, continuidade de `LightManager.mergeToCapacity` ao cruzar `24 → 25` candidatos com fonte fraca, isolamento de foguetes/`Mine`/horizonte curvo e determinismo bit-exato).
- `tsc && vite build` finalizando sem erros nem warnings de tipo.

## 2. Validação Visual End-to-End no Navegador

Suba o servidor de desenvolvimento:

```bash
./dev.sh
```

Abra `http://localhost:5173` e valide os 5 cenários abaixo no cenário **"Praia à Noite"** (seletor no topo):

### Cenário A — Reprodução direta do bug original (4–6 fogos bicolores/multicoloridos) — `SC-001`
1. No **Planejador**, crie 4 a 6 cues simultâneos distribuídos na tela usando *Pistil*, *Saturn*, *Peony* (paleta `multicolor`) e *Kamuro*.
2. Reproduza (`Play Preview`) e **pause** no clímax (~`0,4 s` após a detonação).
3. **Esperado**: nuvens iluminadas com transição totalmente orgânica e suave; **zero** faixas diagonais, **zero** bordas recortadas em 1 pixel e **zero** blocos/quadrados recortando as nuvens.

### Cenário B — Grande final denso e estabilidade temporal (20–25 fogos simultâneos) — `SC-001`, `SC-002`, `SC-006`
1. Crie um salvo/finale com 20+ fogos disparando em rajadas sobrepostas (ex.: 6 *Kamuro*/*Willow* longos já abertos enquanto 15 outros fogos detonam em sequência rápida de `0,15 s`).
2. Assista em reprodução contínua e também avance passo a passo na timeline.
3. **Esperado**: nenhuma faixa/quadrado piscando, nenhuma queda abrupta de brilho nas nuvens já iluminadas quando novos clarões surgem/morrem, animação fluida e estrelas sempre mais nítidas/brilhantes que as nuvens ao fundo.

### Cenário C — Sombras sob fogos opostos — `FR-004`, `SC-002`
1. Posicione dois fogos brilhantes em lados opostos do céu (`x = 0.25` e `x = 0.75`) sobre uma mesma massa de nuvens, com leves diferenças de tempo (`0,15 s`).
2. Observe as nuvens entre os dois fogos enquanto cada um atinge o pico e enfraquece.
3. **Esperado**: relevo bem definido quando apenas um lado brilha, diluindo suavemente em luz envolvente quando ambos equilibram — **zero** inversão brusca ou tremulação de sombra.

### Cenário D — Câmera 3D livre 360° e Scrubbing Determinístico — `SC-003`, `SC-004`
1. Pause no pico do Cenário B e ative a **Câmera 3D**; gire 360° (incluindo olhando para cima, para os lados e deixando fogos logo fora da margem da tela).
2. **Esperado**: iluminação das nuvens atualiza continuamente sem cortes ou saltos quando fogos entram/saem da tela.
3. Redefina a câmera, arraste o cursor da timeline para frente/trás e volte exatamente ao mesmo instante.
4. **Esperado**: iluminação e sombras nas nuvens reproduzidas de forma idêntica.

### Cenário E — Regressões (Subida, `Mine`, Horizonte, Loop e "Fundo Preto") — `SC-005`
1. Dispare um foguete com subida longa (`2,5 s`) e uma `Mine`: confirme que **nenhum** dos dois acende as nuvens altas antes da explosão.
2. Em `Play Show` com **Loop** ligado, aguarde o fim do último fogo e confirme retorno ao céu noturno natural + reinício normal após 3 s.
3. Troque o cenário para **"Fundo Preto"**: confirme céu 100% preto sem luz ativa e comportamento visual inalterado.

## Registro de validação (2026-12-25)

Mapeamento critério → mecanismo de verificação executado nesta sessão:

- **§1 Validação automatizada**: CONCLUÍDA — `npm test` 486/486 verdes (39 arquivos, incluindo a nova suíte `tests/unit/cloud-lighting-continuity.test.ts` com 20 testes e a regressão completa `realistic-firework-lighting.test.ts`) e `npm run build` limpo (TypeScript strict, zero erros).
- **Compilação do shader sem warnings GLSL ES 3.00 (T012c)**: CONCLUÍDA — sessão de navegador nomeada `pyrolab-018` em `http://localhost:5199`, console instrumentado (`console.error/warn` capturados): alternância Fundo Preto ↔ Praia à Noite repetida com **zero** entradas de console; nuvens renderizadas corretamente.
- **Cenário A (faixas/quadrados sob 4–6 fogos)**: PARCIALMENTE exerciseado — bursts disparados no Modo Teste sobre "Praia à Noite" iluminam as nuvens de forma suave e contínua, **zero** faixas diagonais/bordas duras/blocos recortados visíveis (análise visual das capturas). Cobertura determinística equivalente: `cloud-lighting-continuity.test.ts` T008a/T008b (bitmask 24 luzes sem teto de slots; Δirradiance → 0 cruzando `normD2 == 17.64`).
  - Screenshots: `~/.hermes/cache/scratch/018-nightbeach-idle.png`, `018-sandbox-bursts.png`, `018-sandbox-bursts2.png`, `018-sandbox-climax.png`.
- **Cenário B (finale 20–25 fogos, estabilidade temporal)**: pendente de checagem manual do usuário (pacing headless não reproduz finais densos de forma confiável). Cobertura determinística: T011b/T011c (continuidade de `mergeToCapacity` cruzando 24→25 com fonte fraca a 50 m, variação < 2%; suporte a 160 candidatos sem descarte) e regressão US5 da feature 011.
- **Cenário C (sombras sob fogos opostos)**: pendente de checagem manual. Cobertura determinística: T011a (varredura ±3% de brilho entre fogos opostos sem salto de `fwShadow`/`fwPhase`; `dirFactor === 1` para fogo isolado).
- **Cenário D (Câmera 3D 360° + scrubbing)**: pendente de checagem manual. Cobertura determinística: T013b (projeção contínua sob 8 poses de câmera 360°, fogos fora do frustum mantidos) e T013c (scrubbing de ida e volta bit-idêntico em finale de 16 fogos multicoloridos via `FireworkEngine.seekShowToTime` + `CloudLightProjector`).
- **Cenário E (regressões)**: parcialmente exerciseado — troca para "Fundo Preto" sem erros de console e projeção de nuvens inativa por construção (guard `currentScenario === 'night-beach'` em `SceneRenderer.render()`). Isolamento de subida/`Mine`/horizonte curvo coberto por T013a; retorno limpo a `uCloudLightCount === 0` coberto por T013a segundo bloco. Play Show + Loop permanece para checagem manual.
- **Escopo (FR-010)**: CONCLUÍDA — `git diff main...HEAD --name-only`: apenas `src/engine/**`, `tests/unit/**` e `specs/018/**`; zero mudanças em `src/ui/`, `src/show/`, `src/mcp/` ou formatos `.fw`/`.fwc`.
