# Data Model: Esconder Foguetes por Camada e Individualmente (feature 023)

Fase 1 do `/speckit-plan`. Deriva de [spec.md](./spec.md) + decisões R1–R8 de [research.md](./research.md).

## 1. Entidades modificadas

### 1.1 `ShowLayer` (`src/show/ShowTypes.ts:64`)

Campos novos (aplicam-se SOMENTE a camadas `kind !== 'audio'`; em camadas de áudio são ignorados e nunca gravados):

| Campo | Tipo | Default | Semântica |
| --- | --- | --- | --- |
| `hideAscentVisuals` | `boolean \| undefined` | `undefined` | `undefined` = herdar; `true` = esconder subida; `false` = mostrar (override local explícito) |
| `muteLaunchAudio` | `boolean \| undefined` | `undefined` | `undefined` = herdar; `true` = silenciar subida/morteiro; `false` = audível (override local explícito) |

Validação: booleano estrito ou `undefined`; nenhum outro valor. Camadas de áudio com campo setado são rejeitadas na borda MCP e descartadas silenciosamente no decode legado tolerante (parity com o bit de burst em camada de áudio da 015).

### 1.2 `ShowCue` (`src/show/ShowTypes.ts:115`)

Mesmos dois campos, mesma semântica tri-state, com um elo a menos na cascata (herda da CAMADA):

| Campo | Tipo | Default | Semântica |
| --- | --- | --- | --- |
| `hideAscentVisuals` | `boolean \| undefined` | `undefined` | idem acima |
| `muteLaunchAudio` | `boolean \| undefined` | `undefined` | idem acima |

Regra adicional (FR-012): para `type === 'mine'` os campos são irrelevantes por construção (o caminho de lançamento do Mine não toca os gates) — a UI omite os ícones/controles e o codec pode gravá-los sem efeito, mas a UI nunca os apresenta.

### 1.3 `ShowSettings` (inalterado)

`hideAscentVisuals?: boolean` / `muteLaunchAudio?: boolean` da feature 019 permanecem como estão — agora sendo o último elo da cascata, não mais o estado final.

## 2. Resolver puro: `src/show/AscentCascade.ts` (NOVO)

```ts
export interface AscentPresentation { hideVisuals: boolean; muteAudio: boolean }

export function resolveAscentPresentation(
  cue: ShowCue | undefined,          // undefined no sandbox/launch avulso
  layer: ShowLayer | undefined,      // undefined quando cue não tem camada
  settings: ShowSettings
): AscentPresentation
```

Regra por canal (visual e áudio independentes): primeira decisão `!== undefined` na ordem cue → layer → `settings.X === true`. Cadeia toda `undefined` ⇒ valor do projeto ⇒ comportamento clássico bit a bit (FR-003).

Funções auxiliares exportadas pelo mesmo módulo:

- `invertAscentOverride(current: boolean | undefined, effective: boolean): boolean | undefined` — semântica do toggle rápido FR-013: se o efetivo é `true`, grava `false`; senão grava `true`. (Nunca retorna `undefined` — o toggle sempre cria override local; voltar a herdar é papel do inspetor/menu.)
- Validadores estritos por campo (`boolean | undefined`, com erro acionável pt-BR citando o domínio) para as bordas store/MCP/codec.

Matriz de prioridade (SC-003, testada em `tests/unit/ascent-cascade.test.ts`): 2 canais × 3 níveis × 3 estados = 54 combinações; a regra por canal é independente do outro (edge case "visual e áudio independentes").

## 3. Estado de sessão do Modo Teste (fora do domínio persistente)

`SandboxAscentPanel` (`src/ui/SandboxAscentPanel.ts`): `{ hideVisuals: boolean; muteAudio: boolean }`, default `false/false` ao entrar no modo; reset ao sair; nunca escrito no store/undo/`.fw` (FR-007). Não é entidade de domínio — vive em `src/ui/`.

## 4. Persistência `.fw` v12 (detalhe em contracts/fw-format-v12.md)

| Registro | Codificação | Bytes extras |
| --- | --- | --- |
| Camada | bits `0x20`/`0x40` no byte de flags existente (presente = valor gravado; ausente = herdar) | 0 quando ambos herdam |
| Cue | bit `0x80` (`CUE_FLAG_APEX_EXT`) marca uint8 estendido com 2 bits por canal (00=herdar, 01=true, 10=false) | 1 byte somente quando algum canal é explícito |

Leitura gated por `hasV12Fields`; legado v1–v11 intocado.

## 5. Clipboard (contracts implícitos em ShowClipboard.ts)

- `ShowClipboardCuePayload` += `hideAscentVisuals?: boolean`, `muteLaunchAudio?: boolean`.
- Payload de camada += os mesmos dois campos.
- Envelope v1 mantido; ausente = herdar ⇒ compatibilidade com envelopes antigos por ausência, não por versão.

## 6. Máquina de estados

Nenhuma entidade desta feature tem transições de estado próprias (todos os campos são valores por registro, sem lifecycle). O único "ciclo" é o da sessão sandbox (entrar → defaults; sair → reset), coberto no item 3.

## 7. Relatórios derivados (inspect_show / diagnostics)

`ShowDiagnostics` passa a reportar, por camada e por cue (fogos): `ascent: { hideVisuals, muteAudio, hideVisualsEffective, muteAudioEffective }` — cru + resolvido pela cascata (FR-011/SC-007), ao lado do bloco existente de settings (ShowDiagnostics.ts:331).