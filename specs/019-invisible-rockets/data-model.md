# Data Model: Foguetes Invisíveis em Ascensão (feature 019)

## Entidades

### 1. ShowSettings (`src/show/ShowTypes.ts`) — extensão

| Campo | Tipo | Default | Validação | Observação |
|---|---|---|---|---|
| `hideAscentVisuals?` | `boolean` | ausente ⇒ `false` (clássico) | booleano estrito (store/encode sanitizam ou ignoram não-booleanos; MCP rejeita com `McpDomainError`) | Suprime TODOS os efeitos visuais da ascensão (R2): corpo/rastro, fumaça, flash de superfície, luz dinâmica de subida, reflexo da subida |
| `muteLaunchAudio?` | `boolean` | ausente ⇒ `false` (clássico) | booleano estrito (store/encode sanitizam ou ignoram não-booleanos; MCP rejeita com `McpDomainError`) | Suprime somente `audio.onLaunch` por lançamento (R3); explosões e jato do Mine intocados |

Independência: ativar um não lê nem escreve o outro (FR-003). Nenhuma transição de estado entre eles.

### 2. UpdateSettingsPatch (`src/show/ShowStore.ts`) — extensão

Campos opcionais `hideAscentVisuals?: boolean` e `muteLaunchAudio?: boolean`, aplicados por igualdade estrita no patch (padrão existente dos campos do store); qualquer mudança ⇒ `changed = true` ⇒ dirty flag + entrada de undo via snapshot estrutural pré-mutação (FR-010, herdados).

### 3. Flags de apresentação no `.fw` v10 (`src/show/FwFormat.ts`) — apêndice

Byte `uint8` gravado ao FIM do payload (após a tabela de Audio Cues da seção 7), somente quando a versão gravada é ≥ 10:

| Bit | Significado |
|---|---|
| `0x01` (`FLAG_HIDE_ASCENT_VISUALS`) | `settings.hideAscentVisuals === true` |
| `0x02` (`FLAG_MUTE_LAUNCH_AUDIO`) | `settings.muteLaunchAudio === true` |

Bits restantes = 0. Decodificação: `hasV10Fields ⇒ readUint8`; ausência nos arquivos legados (v1–v9) ⇒ ambos `undefined` (interpretados como `false`/clássico no domínio). Bytes de reserva devem ser 0 no encode; bits desconhecidos são tolerados no decode (mesma política de flags não reconhecidas do contêiner).

## Fluxos de estado

### Ciclo de vida das opções

```
criar show (create_show / Novo) ──► ambas ausentes (clássico)
updateSettings / MCP patch      ──► liga/desliga independentemente (undoável)
salvar .fw (v10)                ──► bits no apêndice
abrir .fw v10                   ──► restaura bits; abrir v1–v9 ⇒ ambas false
```

Não há estados inválidos: `{false,false}`, `{true,false}`, `{false,true}`, `{true,true}` são todos válidos e independentes.

### Modo de reprodução (invariante, não estado novo)

Com `hideAscentVisuals = true`: lançamento cria o foguete na simulação (balística/detonação intactas), mas zero spawn de sparks/rastro/fumaça, zero flash de superfície, foguete ausente da lista de luzes dinâmicas de subida. Com `muteLaunchAudio = true`: nenhum evento `onLaunch`. O `Mine` não passa por nenhum desses gates (`ascentStyle === 'none'` retorna antes).

## Regras de validação (borda)

- **MCP**: valor não-booleano em qualquer um dos dois campos ⇒ `McpDomainError` com hint acionável (padrão das demais validações de `ShowSession`). Ausência ⇒ no-op (preserva clássico).
- **`.fw` encode**: valores não-booleanos são sanitizados para `false` no domínio antes do encode (campos opcionais estritos); assert de bits 0/1 no byte apêndice.
- **Clone/undo** (`ShowStore` snapshot): campos viajam com o snapshot estrutural — sem tabela paralela (não há bytes binários envolvidos, diferente do stash de áudio).

## O que NÃO muda (por construção)

- `ShowCue` (seeds, tempos de subida, trajetória, balanço, escala de explosão) — FR-004.
- Física, pools SoA, `rngState`, replay/scrub determinístico — as flags só cortam apresentação.
- `FireworkAudio` (nenhuma edição; inclusive a curva `computeDelay`).
- `ShowLayer`/`ShowTrack`/camadas de áudio; contagem de tools MCP (19).