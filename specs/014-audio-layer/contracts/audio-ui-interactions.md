# Contract: Interações de UI — Stash, Dropdown e Timeline de Áudio (feature 014)

Normativo para `src/ui/LayerTabsBar.ts`, `src/ui/Sidebar.ts` + novo `src/ui/AudioStashPanel.ts`, `src/ui/TimelineView.ts`, `src/ui/CueContextMenu.ts`, `src/audio/MusicPlayer.ts` e orquestração em `src/main.ts`. Textos de interface em pt-BR; estilo minimalista/discreto (AGENTS.md).

## 1. Dropdown de tipo de camada (FR-001/FR-002)

- Gatilhos: botão `.ltb-add` (`LayerTabsBar.ts` ~L90/L112) e botão `+ Camada` do timeline (`TimelineView.ts` ~L227/L502) — **ambos** abrem o mesmo dropdown de duas opções: "Camada de Fogos" (tradicional/padrão) e "Camada de Áudio".
- Comportamento: criar a camada escolhida **e ativá-la/selecioná-la** (mantém o comportamento atual do `+` da 013, verificado em `main.ts:726`). Entrada única de undo por criação ("adicionar camada" / "adicionar camada de áudio").
- Menu reusa o padrão contextual existente no arquivo (viewport-clamp; Esc e clique-fora fecham sem efeito).

## 2. Painel-stash (FR-003..FR-007, FR-014, FR-017)

Precondição de exibição: camada ativa com `kind === 'audio'`. Nesse modo a biblioteca de fogos some e o painel-stash ocupa o contêiner da sidebar (fundo preto, estilo escuro existente).

Elementos obrigatórios:

1. **Texto de orientação** visível enquanto o stash estiver vazio, em pt-BR, orientando arrastar arquivos de áudio para a barra para fazer upload; desaparece no primeiro import e reaparece se o stash voltar a ficar vazio (FR-004/SC-006 — stash é único e compartilhado, não por camada).
2. **Drop zone**: `dragover`/`drop` aceitos SOMENTE neste modo e SOMENTE sobre o painel; arquivos de formato fora da allowlist (MP3, WAV, OGG, M4A/AAC, FLAC) ou que falhem na verificação de integridade/duração são recusados com toast discreto em pt-BR explicando o motivo (FR-006). Drop fora do contexto de camada de áudio é ignorado sem efeito (FR-005/US1-caso-7) — inclusive sobre a timeline e o céu.
3. **Botão "Abrir arquivos…"**: `<input type="file" multiple>` com `accept` da allowlist; mesmo pipeline de validação do drop (FR-007/US1-caso-4).
4. **Lista de itens**: nome, duração; ação **deletar** por item (inexistente para fogos). Deletar item em uso remove o asset e todos os blocos referenciantes numa única operação de undo (FR-014), com toast "Desfazer" do `ToastOverlay` existente.
5. **Conflito de nome** (FR-017/Q9): importar arquivo cujo nome original já existe no stash apresenta prompt com duas opções — "Substituir" (conteúdo atualizado via copy-on-write; blocos referenciantes permanecem com trecho clampado à nova duração) e "Adicionar cópia" (novo item independente, nome com sufixo "cópia N").

## 3. Timeline de áudio (FR-009..FR-013, FR-018)

- Bloco de áudio: largura proporcional ao trecho usado no eixo global; waveform simplificado derivado dos picos do asset (gerados no decode); sem alça de pico de explosão e sem esticamento com câmera lenta (exclusivos dos fogos — Q2).
- **Alças de trim** nas duas bordas: arraste ajusta `trimStartSec`/`trimEndSec` dentro de `[0, durationSec]`; clamp impede cruzamento, inversão ou trecho nulo (FR-009/edge case). Movimento entre faixas/tempos reusa o drag de clip existente com as mesmas regras de ocupação exclusiva e snap.
- Seleção múltipla/marquee, copiar/colar, duplicar e excluir: idênticos aos fogos no que for fisicamente aplicável (FR-011/SC-005), todos cobertos pela pilha global de Desfazer.
- **Menu contextual do bloco** ganha item "Ouvir"/"Parar" (audição isolada — FR-018/Q11): toca o trecho aparado; para ao acionar novamente, clicar em qualquer outro lugar (listener global de `pointerdown`) ou iniciar Play Preview/Play Show.
- Recusa cross-type (FR-012): colar, arrastar ou soltar itens de um tipo em camada do outro é recusado com toast discreto; drag da biblioteca de fogos sobre timeline de camada de áudio não cria nada.

## 4. Reprodução (FR-015, Q1/Q4/Q6/Q8) — `src/audio/MusicPlayer.ts` + `ShowPlayback`

- Play Preview/Play Show: cada bloco inicia exatamente no tempo marcado a partir de `trimStartSec`, com desvio ≤ 0,1 s (SC-004), agendado no relógio do `AudioContext` (`start(when, offset)`).
- **Polifonia total** (Q8): blocos de faixas distintas soam simultaneamente sem dropout audível — cada bloco ativo tem seu próprio `AudioBufferSourceNode`.
- Pausa congela; retomar/seek reposiciona no offset exato `trimStartSec + (t - startTime)` (Q6/US3-caso-4).
- Loop: música reinicia do início em sincronia com a timeline; o show só termina/reinicia após áudio encerrar + regra existente (fumaça apagada + 3 s) (Q4/US3-caso-5).
- Camada oculta (olho desligado) suprime a reprodução dos seus blocos; Modo Teste nunca reproduz áudio.
- `ShowSettings.muted` silencia música e fogos juntos; desbloqueio no primeiro gesto do usuário reusa o padrão de `FireworkAudio.unlock()`.
- Iniciar qualquer modo guiado interrompe audição isolada em curso (FR-018).

## 5. Superfícies intocadas

- `FileDropOverlay` (drops de `.fw` sobre a janela): inalterado — o drop de áudio é capturado apenas pelo painel-stash.
- Modo Teste, cenários 3D, câmera livre: sem reprodução/efeitos de áudio de camada.
- Projeto sem camada de áudio: comportamento pixel-a-pixel idêntico ao atual em todos os modos (edge case final).