# Contract: Seleção, Controles estilo Photoshop e Cópia (`Ctrl+C`) — UI

**Branch**: `013-layer-snapshot-selection` | **Date**: 2026-12-23
**Alcance**: comportamento observável do painel vertical `Camadas` (`LayerTabsBar`), do orquestrador (`main.ts`) e do atalho global. Refina a 012; nada muda no envelope de clipboard v1 nem no `.fw` v7.

---

## 1. Layout do painel vertical e cartão em 2 linhas (normativo)

- Contêiner `#layer-tabs-bar` acoplado como **coluna vertical à direita da timeline**, separado por divisor vertical.
- Cabeçalho do painel: título `"Camadas"` + botão `+` (nova camada).
- Lista rolável **verticalmente** (`overflow-y: auto`) com auto-scroll até a camada ativa.
- Cada item `.ltb-tab[data-layer-id]` é um **cartão em duas linhas**:
  - **Linha 1 (topo)**: nome da camada (duplo clique renomeia) + badge discreto opcional (`"oculta"` ou `"desativada"`) + barra de 4 botões de ação à direita (`stopPropagation` obrigatório em todos):
    1. **Ocultar (olhinho)** — `data-action="toggle-preview-hidden"`: alterna `previewHiddenLayerIds`. Quando oculta no preview: ícone olho-cortado em âmbar suave + classe `.layer-preview-hidden` no cartão + badge `"oculta"`. **Não afeta `play-show`.**
    2. **Desativar (power)** — `data-action="toggle-visible"`: alterna `ShowLayer.visible`. Quando `false`: ícone power desligado + classe `.layer-hidden-tab` no cartão + badge `"desativada"`. **Remove do preview e do show (`play-show`), persiste no `.fw` v7.**
    3. **Deletar (lixeira vermelha)** — `data-action="delete-layer"`: ícone vermelho discreto (mais vívido no hover). Ao clicar, abre **confirmação explícita** nomeando a camada (smoked-glass). Cancelar não faz nada; confirmar remove a camada (com undo). `disabled` quando `layers.length <= 1`.
    4. **Opções (`⋮`, 3 pontinhos)** — `data-action="layer-menu"`: abre o menu contextual completo ancorado ao botão (mesmo menu do clique direito: Renomear, Duplicar, Ocultar/Mostrar no preview, Desativar/Ativar no show, Excluir…).
  - **Linha 2 (inferior)**: contêiner `.ltb-thumb` (groove escuro arredondado largo, `aria-hidden="true"`) exibindo as barras arredondadas proporcionais ao eixo global do show.

## 2. Modelo de seleção (normativo)

- Máximo uma camada selecionada por vez (`selectedLayerId: string | null`).
- **Exclusividade mútua com elementos**: clicar no cartão limpa `selectedCueIds`; selecionar elemento (timeline ou céu) limpa `selectedLayerId`.
- **Invariante**: `selectedLayerId !== null ⇒ selectedLayerId === store.getActiveLayerId()`.

## 3. Gestos que SELECIONAM a camada de destino

| Gesto | Observação |
|---|---|
| Clique no corpo do cartão | ativa, seleciona e limpa `selectedCueIds` |
| `Ctrl+PageUp` / `Ctrl+PageDown` | navega para anterior/próxima e seleciona |
| `Alt+1..9` | ativa e seleciona pela posição |
| Botão `+` (topo do painel) | cria e seleciona a nova camada |
| Colagem de camada OK (`Ctrl+V`) | seleciona `result.layerId` |
| Clique direito no cartão | seleciona antes de abrir o menu contextual |

**Nota**: clicar nos 4 botões de ação (`olhinho`, `power`, `lixeira`, `⋮`) chama `stopPropagation()` e **não** inicia rename nem drag.

## 4. Gestos que DesSELECIONAM

- Pointerdown fora de `#layer-tabs-bar`, fora do menu contextual e fora do diálogo de confirmação de exclusão.
- Seleção de elemento não vazia (timeline ou céu).
- `Esc` (fora de camera mode / rename / drag).
- Camada selecionada removida ou deixada inativa (invariante no `subscribe`).

## 5. Prioridade do `Ctrl+C` (normativo)

```text
Ctrl/Cmd+C fora de campo editável focado:
1. selectedCueIds.length > 0  → copia ELEMENTOS selecionados (012 intacto)
2. selectedLayerId !== null   → copia CAMADA inteira (012 intacto)
3. selectedLayerId === null   → NÃO grava clipboard; toast 'info' discreto (~2600ms)
```

## 6. Hooks visuais estáveis

- `.active` + `aria-selected="true"` para camada ativa.
- `.selected` + `data-layer-selected="true"` para camada selecionada.
- `.layer-preview-hidden` quando está em `previewHiddenLayerIds`.
- `.layer-hidden-tab` quando `ShowLayer.visible === false` (prevalece visualmente se ambos ativos).
- DnD vertical (`Y`) com indicador horizontal de inserção entre cartões.

## 7. O que NÃO muda

- `Delete`/`Backspace` e `Ctrl+D` continuam agindo apenas sobre seleção de **elementos**.
- Seleção múltipla de camadas fora de escopo.
- MCP/bridge inalterados; `previewHiddenLayerIds` e `selectedLayerId` não são expostos.
