# Contrato: atalhos de teclado do editor (012)

Mapa completo de atalhos da feature no Planejador (`builder`). Wiring central em `src/main.ts` (handler existente a partir da linha 1529; padrão de modificador já usado: `(e.ctrlKey || e.metaKey)` — cobrir macOS via `metaKey`).

## Guards globais

- **Modo**: todos os atalhos abaixo valem apenas em `appMode === 'builder'`. Em `play-show` o lockout existente permanece (só duplo ESC sai); em `sandbox` (Modo Teste), atalhos de edição não se aplicam.
- **Campos de texto**: com foco em `input`, `textarea`, `select` ou `contenteditable`, Ctrl+C/V/X/Z/D e Delete mantêm o comportamento nativo do SO — o app **não intercepta**. Os novos binds devem ficar **DEPOIS** do early-return `isEditableFocused(e.target)` (`main.ts:1559-1563`, função definida em `main.ts:188-196`), assim como `Delete` (`~1574`) e `Ctrl+D` (`~1583`). Nota: `Ctrl+S` (`main.ts:1546-1552`) é exceção intencional — intercepta durante digitação, faz `blur()` no `HTMLInputElement` e salva.
- **Sem seleção + sem camada ativa válida**: ações que dependem de seleção/camada produzem toast discreto ou no-op, nunca exceção.

## Mapa de atalhos

| Atalho | Escopo de foco | Comportamento | Refs |
|---|---|---|---|
| `Ctrl+C` | global (builder) | com seleção → envelope `"cues"`; sem seleção → envelope `"layer"` da camada ativa da aba; **toast explícito** com contagem/nome da camada de origem (evita cópia cega de seleção fora da aba) | FR-003/FR-018/FR-019, R3 |
| `Ctrl+V` | global (builder) | `readText()` no gesto → desserializar envelope → colar conforme regras do contrato `clipboard-envelope-v1.md`; toast diferenciando colagem de elementos vs nova camada; erros de permissão → toast | FR-004..FR-006/FR-019 |
| `Ctrl+Z` | global (builder) | undo global por snapshot estrutural; view atual preservada; **toast breve com `label`** da ação desfeita (e camada quando aplicável); redo **fora de escopo** (adiado na spec) | FR-007..FR-009, R1/R2 |
| `Ctrl+D` | global (builder) | duplicar a **seleção inteira** (hoje duplica cue único em `main.ts:~1583`); se seleção estiver fora da aba ativa, toast indica camada + contagem + ação `"Desfazer"` | FR-023 |
| `Delete` / `Backspace` | global (builder) | excluir a **seleção inteira** (hoje cue único em `main.ts:~1574`); se seleção estiver fora da aba ativa, toast indica camada + contagem + ação `"Desfazer"` | FR-023 |
| arrastar bloco da seleção | timeline | movimento rígido (mesmo delta temporal) com ocupação exclusiva na camada ativa; **uma** entrada de undo por arraste | FR-023, R5/R2 |
| `Shift`+clique | timeline | adiciona/remove cue da seleção | R4 |
| arraste do mouse nas lanes | timeline | marquee de seleção (substitui a seleção; com Shift, acresce) | R4 |
| clique em vazio / `Escape` | timeline | limpa seleção (comportamento existente estendido) | FR-017 |
| `Alt+1..9` | global (builder) | ativa a enésima aba da ordem canônica (1-based; além de 9 ignorado com feedback) | FR-014, R10 |
| `PageUp` / `PageDown` **com foco na barra de abas ou timeline** | focado | aba anterior/próxima (navegação sequencial; `preventDefault` evita scroll da página). Com câmera 3D ativa, a câmera tem precedência (`CameraController3D.ts:416-417` também trata `PageUp`/`PageDown`, e o `#timeline-dock` colapsa com `visibility: hidden !important`, mantendo os escopos exclusivos) | FR-014, R10 |
| `Ctrl+PageUp` / `Ctrl+PageDown` | global — **oportunista** | tratado apenas se a plataforma entregar o evento à página; nunca se depende disso (navegadores reservam para trocar abas do browser — Chrome nem faz dispatch, Firefox intercepta; ver R10 e fontes citadas) | edge case da spec |
| botões ‹ › nas bordas da barra + roda do mouse (horizontal) | barra de abas | navegação sequencial/overflow de fallback sempre disponível | FR-024, R7/R10 |

## Registro da alternativa ao Ctrl+PageUp/Down (edge case da spec)

A spec previa: "se o evento não puder ser interceptado de forma confiável no alvo, a fase de plano deve validar e, se necessário, documentar uma alternativa equivalente". A validação (research.md R10) confirmou que **não é confiável** nos alvos (Chrome/Firefox Linux). Alternativa implementada: `Alt+1..9` global + PageUp/PageDown com escopo de foco + botões ‹ › + scroll horizontal, com listener oportunista de Ctrl+PageUp/Down. O quickstart cobre a verificação manual nos dois navegadores.

## Requisitos de teste

- Testes puros cobrem a lógica por trás dos atalhos (store/clipboard/history); o wiring DOM de teclado é verificado manualmente via quickstart.md (cenários S1–S6) — a suíte atual do repositório não tem harness de DOM.
- Guard de campo de texto: com foco em input, nenhum atalho da tabela intercepta (verificação manual).