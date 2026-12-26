# Data Model: Controles de Reprodução do Show em Tela Cheia (Play Bar)

Phase 1 do plano 021. Todas as entidades vivem na camada pura (`src/show/`) ou
são estado efêmero de UI (não persiste, fora de undo).

## 1. `ShowSettings.volumePct` (novo campo autoral)

| Campo | Tipo | Faixa | Default implícito | Persistência |
| :--- | :--- | :--- | :--- | :--- |
| `volumePct` | `number \| undefined` (inteiro) | 0..100 | `undefined` ⇒ 100 (comportamento clássico) | `.fw` v11 apêndice uint8 + cache de sessão (payload `.fw`) |

- **Validação**: inteiro dentro de 0..100; fora da faixa ⇒ erro acionável na
  borda MCP (`McpDomainError` com hint) e clamp/sanitização no decode defensivamente.
- **Relações**: pertence a `ShowProject.settings`; clonado por
  `cloneShowProject` (undo/snapshot estrutural) com o mesmo padrão
  spread-if-defined dos campos 019; aplicado a TODA a saída sonora
  (`FireworkAudio.masterGain` e `MusicPlayer.masterGain`).
- **Transições**: nenhuma (campo escalar simples; mudo é gate ortogonal —
  `muted=true` não sobrescreve `volumePct`, e desmutar restaura o nível).

## 2. Duração total exibida (`computeTotalShowDurationSec`)

Função pura, sem estado persistido:

```text
totalSec = max(
  project.durationSec,
  max(audioCueEndSec(cue)) para cada AudioCue visível,        // fim do último bloco de música
  max(cue.startTime + max(totalDurationSec + 2.0,            // fórmula de cauda visual de
      ascentSec + 7.2)) para cada ShowCue visível             // FireworkEngine.ts:1008
)
```

- **Validação**: monotônica em adições de cues; clamp de seek sempre em
  `[0, totalSec]`; nunca tempo negativo; fração da barra de progresso usa
  guarda `totalSec > 0 ? clamp(t / totalSec, 0, 1) : 0` (evita divisão por zero
  em show vazio sem cues visíveis e `durationSec === 0`).
- **Não entra**: `LOOP_CLEAR_DELAY_SEC` (espera pós-fim não é tempo de show).

## 3. Estado de reprodução pausada (efêmero, dentro do `ShowPlayback`)

Estados existentes reutilizados: `playing | paused | waiting-clear |
waiting-loop-delay | finished-dark | stopped`. Novos guards:

| Operação | Pré-condição (nova) | Efeito |
| :--- | :--- | :--- |
| `pause()` | `mode === 'play-show'` e `state` em `playing \| waiting-clear \| waiting-loop-delay` | salva `pausedFromState = state` (efêmero), congela tempo/cues/loop-wait e entra em `paused`; fiação silencia áudio |
| `resume()` | `mode === 'play-show' && state === 'paused'` | restaura `pausedFromState ?? 'playing'` do instante congelado; re-ancora wall clock; fiação restaura áudio e blocos ativos |
| `restartFromStart()` / Play em `finished-dark` | `mode === 'play-show' && state === 'finished-dark'` | reinicia em `0.0s` (`playing`), reconstruindo `nextCueIndex` e reiniciando o áudio; fiação limpa o céu via `seekShowToTime(0)` |
| `seekShow(t)` (novo, mode-aware) | qualquer estado de transporte | clamp em `[0, totalSec]`; reconstrói `nextCueIndex`; para blocos de áudio; sky rebuild via `engine.seekShowToTime` na fiação |

- **Invariantes**: pause congela simulação + áudio + contagem de loop no MESMO
  instante (FR-001/SC-001); scrubbing pausa avanço automático e silencia,
  release restaura estado anterior de reprodução (Q7).

## 4. `PlayShowBar` (estado efêmero de UI — não persiste, fora de undo)

| Estado | Valores | Regra |
| :--- | :--- | :--- |
| `visible` | boolean | revelado quando ponteiro a ≤ 96 px da borda inferior; **some imediatamente** quando o ponteiro sai da barra (`pointerleave`, Q12 — única guarda: arrasto em curso); fallback de idle 1200 ms quando o ponteiro não passou pela barra; nasce visível se o ponteiro já estiver na zona no início |
| `scrubbing` | boolean | true durante arrasto na linha de progresso; silencia + pausa avanço (Q7) |
| `draggingVolume` | boolean | true durante arrasto da barra de volume |

- **Textos**: "M:SS / M:SS" (decorrido / duração total — Q4).
- **Teclado (só play-show)**: espaço = toggle pause; ←/→ = ∓10 s clampado;
  ↑/↓ = volume ±5 (passo audível, limites 0..100); ESC intocado (duplo-ESC).

## 5. Dropdown de volume da TopBar (efêmero)

- Popover vertical no botão `tb-mute-btn`, aberto por hover (`mouseenter`),
  fechado por `mouseleave` com grace; integração com `closeAllPopovers()`
  (exclusão mútua com popovers existentes — edge case da spec).
- Clique do botão: toggle de mudo inalterado (Q2). Arrasto no controlador:
  `volumePct`; subir acima de 0 partindo de mutado ⇒ unmute automático (Q8);
  descer/arrastar para 0 mantém estado de mudo.

## Fluxo de propagação do volume (fiação `main.ts`)

```text
fonte (dropdown TopBar | PlayShowBar | teclado ↑/↓ | MCP update_show_settings)
  → store.updateSettings({ volumePct, muted? })   [dirty + revisão autoral]
  → audio.setVolume(pct) + musicPlayer.setVolume(pct)
  → autosave (gate de revisão autoral, feature 017) e "Salvar" (.fw v11)
```

Uma única direção: settings → consumidores. Nenhum consumidor escreve de
volta no store sem passar por `updateSettings`.