# Contract: UI da Oferta de Restauração

Implementada no boot de `src/main.ts` com reuso dos diálogos de confirmação de `src/ui/ToastOverlay.ts`.

## Condição de exibição (FR-004)

Exibir quando, no boot: `read()` resolve um record com `schemaVersion` válido E decode bem-sucedido do payload AND o projeto decodificado difere do projeto default vazio (há trabalho autoral). Caso contrário: nenhuma UI de oferta.

## Conteúdo e ações

| Elemento | Valor |
|----------|-------|
| Título | "Sessão anterior encontrada" |
| Pergunta | "Deseja restaurar a última sessão ou começar do zero?" |
| Ação primária | "Restaurar última sessão" (estilo `tb-btn-primary`, NÃO `tb-btn-danger`) → decode + reset `project.view` e `layer.collapsed = false` + pipeline completo de abertura (`engine.reset()`, `musicPlayer.dropCachedBuffer()`, limpeza de `lastCachedAudioBytesByAssetId`, `store.loadProject(loaded, audioBlobs)`, decode assíncrono de áudio + `timeline.render`, `clearTransientLayerUiStates()`, `undoHistory.clear()`, `syncEngineAndSidebarFromProject()`); encerra oferta |
| Ação secundária | "Começar do zero" (estilo neutro) → `clear()` do record; projeto default; encerra oferta |

## Regras de interação

- A checagem inicial no boot (leitura do IndexedDB + decode único) bloqueia edição até terminar; havendo oferta, o resultado decodificado `{ project, audioBlobs }` é reaproveitado ao clicar em "Restaurar última sessão" (sem decode duplo).
- Oferta é um **modal bloqueante obrigatório** até a decisão (spec US2: escolha "antes de qualquer edição").
- **Não** usar `confirmAction()` diretamente sem desativar fechamento por `Escape`, clique fora e confirmação acidental por `Enter`, e sem trocar o estilo `tb-btn-danger` por `tb-btn-primary` (helper dedicado em `ToastOverlay`).
- Sem terceira opção; sem auto-restauração por timeout; `ESC`, clique no backdrop e `Enter` não fecham nem descartam/restauram o cache (exigir clique explícito).
- Acionar "Novo" (`handleNewShow()`) e confirmar descarte limpa o cache (mesmo efeito de "Começar do zero").
- Cache inválido/corrompido: nenhum diálogo; abrir em estado padrão silenciosamente (FR-007).
- Cota excedida na escrita posterior: toast informativo único por sessão (`quotaWarned`), não bloqueante, sugerindo "Salvar" manual `.fw`/`.fwc` (FR-008); não reaparece na mesma sessão (exceto se rearmado após nova sessão/reabertura).

## Tom visual

Dialog modal discreto no padrão escuro translúcido existente; nenhum banner permanente; autosave em si é 100% invisível (FR-009).