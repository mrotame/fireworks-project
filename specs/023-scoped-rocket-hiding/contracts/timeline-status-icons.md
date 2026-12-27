# Contrato: ícones de status interativos do bloco na timeline (FR-013)

Contrato de UI para o header do bloco de cue em `src/ui/TimelineView.ts` (layout atual verificado: `tl-clip-header` com `tl-clip-icon` + `tl-clip-name` + `tl-clip-dur`, L2354-2358).

## 1. Posicionamento

Entre o ícone do tipo (`tl-clip-icon`) e o nome do fogo, inserir DOIS botões-ícone (elemento `<button type="button">` nativo, sem iniciar arrasto):

1. **Ascensão visual** — glifo de foguete: branco normal quando `hideVisualsEffective === false`; traço/riscado vermelho quando `=== true`.
2. **Áudio de subida** — glifo de megafone/som: branco normal quando `muteAudioEffective === false`; vermelho mutado quando `=== true`.

Ambos refletem o estado EFETIVO resolvido pela cascata cue → camada → projeto (via `resolveAscentPresentation`, data-model §2) — não a decisão local crua.

## 2. Interação (toggle rápido)

- Clique: aplica `invertAscentOverride(effective, ...)` do cue (data-model §2) — se efetivo=true grava `false`, senão grava `true` — via mutador de store DENTRO de `captureGestureEdit` (uma entrada de undo por clique, FR-009).
- O handler faz `stopPropagation()` + `preventDefault()` no `pointerdown` para que o clique NÃO inicie arrasto/redimensionamento do bloco (invariante: gestos contínuos commitam uma vez; aqui é commit imediato único).
- Atualização imediata de todos os blocos afetados ao alternar QUALQUER escopo (global/camada/cue), sem recarregar o show (SC-008) — coberto pelo ciclo sync/render existente do store.

## 3. Omissões e truncamento

- **`Mine`** (`resolved.hasAscent === false`, já disponível no render): omite ambos os ícones (FR-012).
- **Camadas de áudio**: inaplicável (sem blocos de foguete).
- **Bloco estreito**: o nome trunca com reticências primeiro (CSS ellipsis em `tl-clip-name`); se a largura do clip não comportar ícone do tipo + 2 ícones de status, os DOIS ícones de status são OMITIDOS do DOM (mantendo só o ícone do tipo) — limiar determinístico em px sobre `widthPx` (L2326), documentado no código.

## 4. Estilo

- Ícones SVG inline discretos (mesma família dos glifos existentes `EYE_OPEN_SVG`/`EYE_OFF_SVG`, L143-144), herdam `currentColor`; estado vermelho via classe CSS dedicada no `style.css` (tom de alerta discreto do tema escuro).
- Tooltips pt-BR: "Esconder subida" / "Mostrar subida" e "Silenciar subida" / "Tornar subida audível" conforme o efetivo.

## 5. Gates de verificação

- Browser gate obrigatório (não Vitest): estados brancos/vermelhos nas combinações da cascata, clique inverte o override local com undo, clique não arrasta o bloco, Mine omite, bloco estreito oculta os ícones — conforme a doutrina do skill (DOM como ground truth + screenshot).