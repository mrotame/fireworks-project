# Contract: Formatos `.fw` (leve) e `.fwc` (completo) — contêiner e call-sites (feature 016)

Normativo para FR-001..FR-003, FR-009..FR-012 e FR-017. Base: research R1/R2/R3/R7. **Não há mudança de contêiner**: o binário continua sendo PYFW v9 (magic `PYFW`, versão uint16 LE em `[4..6)`, CRC-32 IEEE 802.3 em `[12..16)`, sentinel `FWEN` — `src/show/FwFormat.ts:663-696`).

## 1. Semântica dos formatos na gravação

| Formato | Extensão | Encode | Bytes de áudio no arquivo |
|---------|----------|--------|--------------------------|
| Projeto simples | `.fw` | `encodeFwFile(project)` — SEM o mapa de blobs (`src/show/FwFormat.ts:340-343`) | Nenhum: a tabela v8 grava `byteLength = 0` por item (`FwFormat.ts:625,630`), preservando `id`/`name`/`format`/`durationSec` |
| Projeto completo | `.fwc` | `encodeFwFile(project, store.getAudioBlobs())` | Bytes crus de todos os itens com conteúdo; itens pendentes gravam 0 bytes (sujeito ao alerta FR-016) |

A tabela de audio assets v8 já é auto-descritiva por item (metadados + `byteLength` + bytes), portanto **nenhum bit novo, flag ou versão** é necessário. Leitura: `decodeFwFileWithBlobs` (`FwFormat.ts:1300`) tolera `byteLength = 0` e registra array vazio no mapa de blobs (`:1152-1166`) — abrir um `.fw` leve funciona sem mudança de decoder.

## 2. Retrocompatibilidade (FR-011/SC-005)

- Decoder v1–v9 intocado; a matriz de testes legada em `tests/unit/fw-format.test.ts` deve permanecer verde SEM edições.
- Arquivos `.fw` legados gravados pela versão atual (com áudio embutido, v8/v9) abrem com comportamento integralmente preservado; a feature pode alterar apenas o que é GRAVADO daqui para frente.
- Consequência aceita (Q1/Assunções): o `.fw` deixará de restaurar áudio automaticamente; restauração automática passa a ser exclusiva do `.fwc` e dos legados já gravados com bytes.

## 3. Call-sites de gravação/abertura no app web (FR-004..FR-008, FR-012)

Estado de sessão em `src/main.ts` (data-model §3): `currentSaveFormat: SaveFormat | null`, `openedFileHadEmbeddedAudio: boolean`.

1. **Primeiro salvamento** (projeto nunca salvo, `currentSaveFormat === null`): diálogo de escolha entre "Projeto simples (.fw)" e "Projeto completo (.fwc)" + cancelar (aborta sem gravar nem alterar o projeto — US1 cenário 3). A escolha vira o formato corrente.
2. **Salvamentos seguintes** com handle (`currentFileHandle`): sobrescreve via `writeToFileHandle` (`src/main.ts:1840-1847`) no formato corrente, sem diálogo. Se o formato corrente é leve e `openedFileHadEmbeddedAudio` ⇒ confirmação de descarte do FR-014 antes ("Continuar" ou "Salvar como .fwc").
3. **Sem handle** (input file/drop não concedem escrita; permissão revogada — hoje o fallback silencia em `main.ts:1860-1863`): `triggerBrowserDownload` (`main.ts:1824-1836`) preservando a extensão do formato corrente + toast discreto informando que uma nova cópia foi baixada (FR-006).
4. **Abrir existente…**: com `showOpenFilePicker` disponível, usar o picker (accept `.fw,.fwc`) e guardar handle + formato derivado de `handle.name`; fallback `<input type="file" accept=".fw,.fwc">` (hoje `src/ui/TopBar.ts:439` só `.fw`) e drag-and-drop (hoje `src/ui/FileDropOverlay.ts:96` rejeita não-`.fw`). Formato do arquivo aberto vira o corrente; `openedFileHadEmbeddedAudio` derivado do decode.
5. **Salvar como…**: diálogo pergunta formato + destino (`showSaveFilePicker` com as duas extensões no `accept`, hoje `main.ts:1893-1900` só `.fw`; fallback prompt `main.ts:1919-1929` hoje força `.fw`). A escolha vira o formato corrente (FR-008). Antes de gravar `.fwc` com itens sem bytes ⇒ alerta FR-016 (listar pendentes; cancelar ou prosseguir marcados).
6. **Nome sugerido**: `buildSaveFilename(title, format)` (data-model §2) substitui o sufixo hardcoded de `buildFwFilename` (`src/show/FwFormat.ts:1388-1396`) em todos os 3 call-sites de `main.ts:1856,1866,1880`.

## 4. Hardcodes de `.fw` a estender (inventário verificado — FR-009/FR-012)

| Ponto | Hoje | Depois |
|-------|------|--------|
| `src/main.ts:1825-1827` (`triggerBrowserDownload`) | força sufixo `.fw` | respeita a extensão do formato recebido |
| `src/ui/TopBar.ts:439` (`<input id="tb-file-input">`) | `accept=".fw"` | `accept=".fw,.fwc"` |
| `src/ui/FileDropOverlay.ts:96` (validação de drop) | só `.fw` | `.fw` ou `.fwc` |
| `src/show/FwFormat.ts:1388-1396` (`buildFwFilename`) | sufixo `.fw` fixo | generalizado via `SaveFormat.ts` |
| `src/main.ts:1927-1929` (prompt fallback de "Salvar como…") | força `.fw` | extensão do formato escolhido |

## 5. FR-017 — preservação de blobs na abertura (pré-requisito)

- `ShowStore.loadProject(loaded, audioBlobs?)` (`src/show/ShowStore.ts:582-660`): remover o `this.audioBlobs.clear()` incondicional de `:658`; substituir o registro SOMENTE quando `audioBlobs` é fornecido (`:586-588`). Sem parâmetro ⇒ registro vivo intocado (crítico para undo da ponte e apply remoto — `src/main.ts:2028,2213` chamam sem blobs).
- `resetNew` mantém o clear explícito (`:578`).
- `handleOpenFile` (`src/main.ts:1942-1990`) já passa os blobs decodificados (`:1962`); com o fix, o registro sobrevive ao próximo Salvar.
- Teste normativo (SC-009): `store.loadProject(loaded, audioBlobs)` + `encodeFwFile(store.getProject(), store.getAudioBlobs())` ⇒ bytes idênticos aos de entrada; cobertura hoje inexistente em `tests/unit/`.

## 6. Testes normativos

- Round-trip leve: encode sem blobs ⇒ tabela de assets com metadados intactos e `byteLength = 0`; decode devolve itens "sem conteúdo".
- Round-trip completo: encode com blobs ⇒ bytes idênticos; decode + reencode bit a bit.
- Matriz legada v1–v9 verde sem edições (gate).
- `loadProject` com/sem blobs (R7) + SC-009 end-to-end até o encode.
