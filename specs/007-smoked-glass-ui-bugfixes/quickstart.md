# Quickstart: Validação

## Pré-requisitos

```bash
export PATH="$HOME/.local/node/bin:$PATH"
npm install
```

## Automatizada

```bash
npm run build   # tsc + vite build, zero erros
npm test        # inclui novos casos de resizeCueDuration com peakRatio
```

Esperado: tudo verde; teste novo comprime a 0,6 s e estica de volta com `peakRatio` inicial e recupera subida/partículas (±0,01 s); chamada sem `peakRatio` mantém resultados antigos.

## Manual (`./dev.sh`, abrir http://localhost:5173)

1. **Vidro (US1)**: Play Preview com fogos coloridos; confirmar cor difusa atrás de barra superior, biblioteca e timeline; paleta de cores clara e translúcida; hover em fogo sem moldura. `?debug=1` mostra overlay neutro acima da timeline.
2. **Cor livre (US2)**: selecionar bloco → clicar no seletor livre do inspetor e fechar: bloco vira “livre”. Repetir na sidebar. Clicar numa cor da paleta continua funcionando. Salvar `.fw`, reabrir: cor válida.
3. **Camada recolhida (US3)**: recolher camada 2, arrastar clipe da camada 1 sobre ela e soltar: permanece na faixa original, com novo horário.
4. **Estiramento (US4)**: clipe com subida; arrastar borda direita até 0,6 s e de volta ao tamanho original sem soltar: subida/partículas como antes.
5. **Início colidente (US5)**: digitar início que colide em `#tl-cue-start` e confirmar: campo volta ao valor real e aparece toast.
6. **Regressão**: Modo Teste e Play Show (HUD oculta, duplo ESC) inalterados.

Ver contratos em [contracts/ui-callbacks.md](./contracts/ui-callbacks.md) e entidades em [data-model.md](./data-model.md).
