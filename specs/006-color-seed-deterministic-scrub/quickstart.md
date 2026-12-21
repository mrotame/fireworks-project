# Quickstart Validation Guide: Cores Variadas, Color Picker, Pausa/Retrocesso Determinísticos e Menu Contextual de Seed

**Feature**: `006-color-seed-deterministic-scrub` | **Spec**: [spec.md](./spec.md)

---

## 1. Pré-requisitos e Comandos de Verificação

No diretório raiz do repositório (`/home/otame/dev/fireworks-project`):

```bash
# 1. Rodar toda a suíte de testes unitários (inclui SeededRandom, cores, FwFormat v3 + v1/v2, ShowStore, determinismo e MCP)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. Verificar tipos TypeScript e gerar bundle web de produção
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Verificar tipos e gerar bundle do servidor MCP local
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# 4. Iniciar servidor de desenvolvimento para validação interativa no navegador
./dev.sh
```

Acesse `http://localhost:5173` em um navegador moderno com WebGL2 (Chrome ou Firefox).

---

## 2. Cenários de Validação End-to-End

### Cenário A — Modo Aleatório com Espectro Completo & Preservação de Autêntica (`SC-001`, US2)
1. Clique em **Modo Teste** na barra superior.
2. Observe a paleta de cores na barra lateral:
   - **Autêntica** deve estar selecionada por padrão.
   - Logo ao lado, verifique o botão **Aleatório** exibido como uma **bolinha com fundo branco e interrogação vermelha (`?`)**.
3. Selecione **Autêntica** e dispare *Willow* (`3`) e *Kamuro* (`0`) → devem manter o visual dourado tradicional.
4. Selecione **Aleatório** (bolinha branca com `?` vermelho) e dispare 12 vezes seguidas em cada um destes tipos:
   - *Willow* (`3`), *Brocade Crown* (`4`), *Kamuro* (`0`), *Palm* (`5`), *Heart* (`E`), *Ring* (`W`), *Saturn* (`R`), *Time Rain* (`Y`), *Strobe* (`8`), *Falling Leaves* (`Q`) e *Pistil* (`7`).
5. **Resultado esperado**: Todos os 17 tipos variam livremente por todo o espectro (vermelho, laranja, amarelo/ouro, verde, turquesa, azul, violeta, magenta), produzindo `>= 6` cores distintas a cada 12 disparos, sem repetir identicamente a mesma cor em cliques consecutivos e sem ficar travado em 1 ou 3–4 cores.

### Cenário B — Seletor de Cor Livre (Color Picker) nos Dois Modos (`SC-002`, US3)
1. Ainda no **Modo Teste**, clique no botão do **Color Picker** na paleta lateral, escolha uma cor livre (ex.: `#00f5d4` turquesa claro ou `#ff1493` rosa neon) e clique no céu com *Peony*, *Willow*, *Kamuro* e *Heart*.
   - **Resultado esperado**: Todos disparam claramente na cor personalizada escolhida; escolher uma cor muito escura (ex.: `#050508`) mantém visibilidade legível sobre o céu preto.
2. Volte ao **Planejador**, selecione outra cor livre no **Color Picker** da barra lateral e arraste um fogo para a timeline.
   - **Resultado esperado**: O bloco na timeline, o marcador 2D no céu e a explosão exibem a cor personalizada escolhida.
3. Salve o show em `.fw` (`Salvar .fw`), clique em **Novo** e reabra o arquivo salvo (`Abrir .fw`).
   - **Resultado esperado**: A cor personalizada exata e a *seed* de cada bloco são restauradas integralmente.

### Cenário C — Pausa Real, Sincronização Permanente com Cursor e Retrocesso Determinístico (`SC-003`, `SC-004`, US1)
1. No modo **Planejamento**, adicione 3 ou mais fogos com tempos sobrepostos (ex.: `0,0s`, `0,5s`, `1,0s` em faixas diferentes) e clique em **Play Preview**.
2. Quando um foguete estiver no meio da subida e outro no meio da explosão, clique em **Pausar** (ou pressione `Espaço`).
   - **Resultado esperado**: Todos os foguetes, estrelas, rastros, clarões e fumaça congelam instantaneamente no mesmo quadro (`0` foguetes continuam subindo ou explodindo).
3. Arraste o cursor na régua da timeline **para trás** (até a subida) e **para frente** (atravessando a detonação e o apagamento), depois volte exatamente ao mesmo instante.
   - **Resultado esperado**: A explosão retrocede e avança suavemente acompanhando o cursor sem cascata caótica de áudio; retornar ao mesmo instante exibe exatamente a mesma formação visual; mover para região vazia limpa completamente o céu.
4. Pare o preview (`Parar`) e arraste o cursor na régua ainda **parado (editando)**.
   - **Resultado esperado**: O céu continua sincronizado em tempo real com o cursor, exibindo os fogos congelados do instante atual junto com os marcadores 2D arrastáveis; ocultar uma camada (ícone de olho) remove imediatamente seus fogos da reconstrução.
5. Execute **Play Show** em tela cheia e confirme que as explosões seguem exatamente o mesmo padrão visual validado no `Play Preview`.

### Cenário D — Menu Contextual (Botão Direito), Troca de Tipo e Seed Ao Vivo (`SC-005`, US4)
1. No modo **Planejamento**, posicione o cursor sobre a explosão de um bloco e clique com o **botão direito** nesse bloco.
   - **Resultado esperado**: Abre o menu contextual compacto (sem abrir o menu nativo do navegador, respeitando as bordas da janela) com: seletor de **Tipo de fogo (17 opções)**, controle de **Seed** (barra deslizante + campo manual + sortear), **Cor** (paleta + *color picker*), **Duplicar** e **Excluir**.
2. Arraste a **barra deslizante de Seed** continuamente.
   - **Resultado esperado**: O cursor da timeline não se move, a nova *seed* é salva imediatamente no show e a explosão no céu muda em tempo real a cada movimento da barra.
3. Digite uma *seed* específica (ex.: `42019`), anote o visual, mude para outra *seed* e digite `42019` novamente → o visual volta exatamente idêntico.
4. Mova o cursor da timeline para `0,0s` (fora de um bloco em `5,0s`), clique com o botão direito no bloco em `5,0s` e deslize a barra de *seed*.
   - **Resultado esperado**: O cursor permanece em `0,0s`, a nova *seed* é salva na hora e o céu exibe instantaneamente uma prévia isolada daquele fogo mudando ao vivo; ao clicar fora ou pressionar `Escape`, o menu fecha e o céu retorna exatamente à cena do cursor (`0,0s`).
5. No menu contextual, troque o tipo de fogo (incluindo testar troca para *Mine* e de *Mine* para um tipo com foguete, e troca próximo a outro bloco na mesma faixa) → o tipo, a forma de onda e a cena atualizam preservando posição e não-sobreposição na faixa.

### Cenário E — Retrocompatibilidade `.fw` v1/v2 (`SC-006`)
1. Abra um arquivo `.fw` salvo anteriormente (v1 ou v2, ou validado nos testes unitários `tests/unit/fw-format.test.ts`).
2. **Resultado esperado**: O show abre sem erros, cada elemento recebe uma *seed* determinística estável e suporta imediatamente pausa, retrocesso e edição pelo menu contextual.
