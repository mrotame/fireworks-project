# Data Model: Construtor de Shows Pirotécnicos (Show Builder)

**Feature**: `003-show-builder` | **Date**: 2026-12-20

## 1. Entidades Principais

### `ShowProject` (Raiz da Cena)

Representa o estado completo de um show pirotécnico, serializado integralmente no arquivo `.fw`.

| Campo | Tipo | Padrão | Regras de Validação |
| ----- | ---- | ------ | ------------------- |
| `title` | `string` | `"Novo Show"` | UTF-8, 1–120 caracteres após trim (fallback `"Sem Título"` se vazio ao salvar) |
| `createdAt` | `string` (ISO-8601) | Data/hora de criação | Timestamp UTC válido |
| `updatedAt` | `string` (ISO-8601) | Data/hora da última alteração | Timestamp UTC válido |
| `durationSec` | `number` | `30` | Finito, `>= 5` e `<= 3600` (auto-expande até o teto de 3600s: `Math.min(3600, Math.ceil(cue.startTime + cueDuration + 2))`) |
| `settings` | `ShowSettings` | Ver abaixo | Obrigatório |
| `tracks` | `ShowTrack[]` | 3 faixas iniciais (`Faixa 1`, `Faixa 2`, `Faixa 3`) | Mínimo 1, máximo 32 faixas; `id` único por show |
| `cues` | `ShowCue[]` | `[]` | Máximo 2000 eventos; `id` único; cada `trackId` deve existir em `tracks` |
| `view` | `TimelineViewState` | Ver abaixo | Obrigatório; preservado ao salvar/abrir `.fw` |

---

### `ShowSettings` (Configurações Globais da Cena)

| Campo | Tipo | Padrão | Descrição |
| ----- | ---- | ------ | --------- |
| `waterEnabled` | `boolean` | `false` | Estado da camada *Reflexo / Horizonte* (`M10`) |
| `loopShow` | `boolean` | `false` | Repetição contínua em loop no modo `Play Show` (aguarda céu 100% limpo + 3s antes de reiniciar em `0,0s`) |
| `muted` | `boolean` | `false` | Estado de áudio mudo da cena |

---

### `ShowTrack` (Faixa da Timeline)

| Campo | Tipo | Padrão | Regras de Validação |
| ----- | ---- | ------ | ------------------- |
| `id` | `string` | `"track-1"` | Não vazio, único em `project.tracks` |
| `name` | `string` | `"Faixa 1"` | UTF-8, 1–40 caracteres |

---

### `ShowCue` (Evento Pirotécnico na Timeline)

| Campo | Tipo | Padrão | Regras de Validação |
| ----- | ---- | ------ | ------------------- |
| `id` | `string` | UUID / ID único (`cue-...`) | Não vazio, único em `project.cues` |
| `trackId` | `string` | Faixa destino | Deve corresponder a um `ShowTrack.id` existente |
| `type` | `FireworkTypeId` | Tipo arrastado | Um dos 17 valores válidos de `FireworkTypeId` |
| `colorPalette` | `ColorPaletteId` | Paleta ativa na sidebar | Um dos 9 valores válidos de `ColorPaletteId` |
| `startTime` | `number` (segundos) | Posição de soltura na régua | Finito, `>= 0` e `<= 3600` |
| `x` | `number` (normalizado) | Distribuição na zona visível (`~0.50`) | Finito, clamped em `[0.04, 0.96]` (`0` = esquerda, `1` = direita do céu) |
| `y` | `number` (normalizado) | Altura padrão (`~0.28`) | Finito, clamped em `[0.06, 0.82]` (`0` = topo, `1` = base/horizonte) |

---

### `TimelineViewState` (Estado de Edição da Timeline)

Salvo no arquivo `.fw` para restaurar exatamente o estado visual de edição (`FR-015`).

| Campo | Tipo | Padrão | Regras de Validação |
| ----- | ---- | ------ | ------------------- |
| `playheadSec` | `number` | `0` | Finito, `>= 0` e `<= project.durationSec` |
| `zoomPxPerSec` | `number` | `64` | Finito, `[16, 240]` pixels por segundo |
| `snapEnabled` | `boolean` | `true` | Liga/desliga encaixe magnético na grade (desativável temporariamente via `Alt`) |
| `selectedCueId` | `string \| null` | `null` | `null` ou `id` existente em `project.cues` |

---

### `CueTimingProfile` (Derivado em Runtime — Não Serializado)

Calculado de forma pura e determinística a partir de `(cue.type, cue.y)` por `src/show/FireworkTiming.ts` para desenhar o bloco proporcional e a waveform (`FR-024`).

| Campo | Tipo | Descrição |
| ----- | ---- | --------- |
| `ascentSec` | `number` | Tempo de subida da base até a explosão (`0` para `mine`, `0.62–1.32s` conforme altitude `y`) |
| `totalDurationSec` | `number` | Tempo total de existência do fogo na tela (do lançamento até o apagamento completo das faíscas) |
| `burstPeaks` | `Array<{ offsetSec: number; amplitude: number }>` | Instante(s) relativo(s) e intensidade do(s) pico(s) de explosão (ex.: 1 pico principal em *Peony*, 3 picos em *Multi-Break*, estalos pós-explosão em *Crackling* / *Crossette* / *Time Rain*) |
| `waveform` | `Float32Array` | Vetor normalizado `[0.05..1.0]` usado para desenhar as barras da forma de onda dentro do bloco |

---

## 2. Estados de Execução e Transições

### Modos da Aplicação (`AppMode`)

```text
                ┌──────────────────────────────┐
                │   builder (Planejador)       │  ◄── Modo inicial
                └────┬────────────────────┬────┘
                     │                    │
       [Modo Teste]  │                    │  [Play Show] (timeline não vazia)
                     ▼                    ▼
        ┌─────────────────────┐  ┌─────────────────────────┐
        │ sandbox (Modo Teste)│  │ play-show (Tela Cheia)  │
        │  idêntico ao MVP    │  │  HUD 100% oculta        │
        └─────────┬───────────┘  └────────────┬────────────┘
                  │                           │
    [Voltar ao Planejador]          [Duplo ESC ≤ 3s]
                  │                           │
                  └───────────► builder ◄─────┘
```

- **Invariante de transição**:
  - `builder → sandbox → builder`: preserva 100% de `ShowProject` e flag `isDirty` sem alterações; limpa efeitos visuais ativos no retorno.
  - `builder → play-show → builder`: restaura exatamente a HUD, posição de playhead, zoom, seleção e configurações anteriores ao início do `Play Show`.

### Máquina de Estados de Reprodução (`PlaybackState`)

- `stopped`: parado; no modo `builder`, permite edição e scrubbing livres.
- `playing`: avançando `currentTimeSec += dt`, disparando todos os `ShowCue` com `startTime` no intervalo atingido. No modo `Play Preview`, ao atingir `currentTimeSec >= project.durationSec` com todos os cues disparados, transita automaticamente para `stopped` retornando `playheadSec` ao ponto inicial do preview (deixando as faíscas finais apagarem naturalmente no céu).
- `paused`: congelado em `currentTimeSec` (apenas em `Play Preview`; permite retomar ou parar).
- `waiting-clear`: (apenas `Play Show` quando todos os cues já foram disparados):
  - Se `settings.loopShow === false`: permanece em `finished-dark` (céu escuro em tela cheia, sem HUD) até duplo `ESC`.
  - Se `settings.loopShow === true`: aguarda `engine.isIdle() === true` (todas as faíscas e fumaça apagadas) → transita para `waiting-loop-delay`.
- `waiting-loop-delay`: conta `3.0s` no céu escuro; ao atingir `>= 3.0s`, reinicia `currentTimeSec = 0`, reseta fila de cues e volta para `playing`.

### Máquina de Estados do Duplo `ESC` (`DoubleEscState`)

- `idle`: nenhuma confirmação visível.
- `confirming(expiresAtMs)`: disparado pelo 1º `ESC` (via `keydown` ou `fullscreenchange` não programático); mantém show rodando e HUD oculta; exibe aviso discreto.
  - 2º `ESC` com `now <= expiresAtMs` (e `now - firstEscAtMs >= 150ms` para deduplicar `keydown` + `fullscreenchange` do mesmo toque físico) → emite comando `exit-show` e volta para `idle`.
  - `now > expiresAtMs` → oculta aviso, volta para `idle` e mantém show rodando sem HUD.
