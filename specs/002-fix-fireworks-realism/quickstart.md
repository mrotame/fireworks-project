# Quickstart Validation Guide — `002-fix-fireworks-realism`

**Objetivo**: Validar ponta a ponta que todos os bugs `B1–B22` foram resolvidos e que os critérios `SC-001`–`SC-008` de [spec.md](./spec.md) são atendidos.

## 1. Pré-requisitos

- Node.js local disponível em `~/.local/node/bin` (ver `AGENTS.md`).
- Navegador com WebGL2 (Chrome/Brave ou Firefox; opcionalmente Brave Headless para capturas automáticas).

## 2. Build e Testes Automatizados (`SC-008`)

```bash
PATH="$HOME/.local/node/bin:$PATH" npm run build
PATH="$HOME/.local/node/bin:$PATH" npm test
```

**Resultado esperado:**
- TypeScript estrito (`tsc`) e bundle Vite concluem com **0 erros**.
- Vitest passa 100%, incluindo os novos testes estáticos/unitários de:
  - `precision highp sampler3D` e escala `uCurlGridSize` em `SPARK_TF_VERTEX_SHADER` (`B1`, `B2`),
  - `uWaterEnabled` / `uWaterY` em `GPU_SPARK_RENDER_FS` e `RIBBON_FRAGMENT_SHADER` (`B8`),
  - `getComplementary(GOLD_CHAMPAGNE)` retornando azul e `Saturn` autêntico (`B3`),
  - Ausência de alocação de ribbon em `Willow`, `Palm` e `Kamuro` (`B5`, `B20–B22`),
  - Espaçamento uniforme por comprimento de arco do `Heart` (`B14`).

## 3. Validação em Runtime com Diagnóstico (`?debug=1`)

Subir o app (`./dev.sh` ou servir `dist/`) e abrir `http://localhost:5173/?debug=1`:

1. **Modo GPU-TF ativo (`SC-001`)**:
   - Abrir Console: **0 erros e 0 avisos** de compilação de shader.
   - Conferir `#debug-overlay` no canto inferior direito (`B12` — sem colisão com o botão da sidebar recolhido ou aberto): deve exibir `gpu-tf` e `gpu > 0` ao disparar efeitos com rastro.
2. **Paridade CPU vs. GPU (`B2`)**:
   - Comparar visualmente `Chrysanthemum` e `Brocade` em `/` vs. `/?cpu=1`: a deriva e turbulência devem ter a mesma suavidade espacial e temporal.
3. **Rastros granulados sem despawn súbito (`SC-002`)**:
   - Disparar `Willow` (`3`), `Palm` (`5`) e `Kamuro` (`0`) individualmente e em rajada (5+ `Kamuro` seguidos).
   - Confirmar `rib:0` no overlay, ausência de "bastões lisos", ausência de sumiço em 1 quadro e núcleo verde visível na `Palm` (`B11`).
4. **Fidelidade de cores e geometria (`SC-003`, `SC-005`)**:
   - `Saturn` (`R`) em *Autêntica*: anel dourado + núcleo azul visível em 100% dos disparos, nunca como linha horizontal reta, com leve poeira de rastro.
   - `Multi-Break` (`T`) em *Vermelho*: todas as estrelas de todas as quebras vermelhas, apenas 1 clarão breve branco-prateado na quebra final e estágios bem separados verticalmente.
   - `Peony` (`1`) em *Azul*/*Verde*: mantém cor química pura sem deriva dourada.
   - `Heart` (`E`): pontos distribuídos de forma uniforme ao longo do contorno.
5. **Mine com e sem *Reflexo / Horizonte* (`SC-004`)**:
   - Desligado: `Mine` (`U`) atinge 30–50% da altura da janela e reproduz lift + chiado contínuo.
   - Ligado: base e corpo permanecem visíveis a partir da linha do horizonte sem corte horizontal nem apagamento inicial.
6. **Diferenciação e fumaça (`SC-006`)**:
   - Comparar `Time Rain` (`Y` — cortina dourada descendente retardada) vs. `Crackling` (`9` — esfera rápida).
   - Comparar `Willow` (`3` — carvão âmbar escuro sem cintilação) vs. `Kamuro` (`0` — champanhe-prata brilhante, denso e cintilante).
   - Verificar `Falling Leaves` (`Q`) com boa abertura, brilho e oscilação lateral em cores variadas quentes.
   - Confirmar cintilação independente nos estalos de `Crackling`/`Time Rain` (`B7`) e fumaça central mais sutil em `Pistil`/`Heart`/`Ring`/`Brocade` (`B10`).
7. **Reset do contador `stl` (`SC-007`)**:
   - Após disparar `Crackling` ou `Time Rain` e esperar o céu ficar totalmente preto, confirmar `stl:0` no `#debug-overlay`.
8. **Verificação frame a frame (opcional/recomendada)**:
   - Reexecutar o script de contact sheets 4×4 em Brave Headless para confirmar visualmente os 17 fogos do lançamento ao fadeout, conforme detalhado em [contracts/burst-parameters.md](./contracts/burst-parameters.md) e [contracts/shaders-and-gpu.md](./contracts/shaders-and-gpu.md).
