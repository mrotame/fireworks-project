# Research: Foguetes Invisíveis em Ascensão (feature 019)

Phase 0 do `/speckit-plan`. Todas as âncoras de código abaixo foram verificadas com leituras diretas nesta sessão (2026-12-26).

## R1 — Onde vivem as duas opções (domínio puro)

**Decision**: Dois campos booleanos opcionais em `ShowSettings` (`src/show/ShowTypes.ts:45`):
- `hideAscentVisuals?: boolean` — supressão visual da ascensão (Q1=C, Q3=A).
- `muteLaunchAudio?: boolean` — silêncio do áudio de subida/morteiro (Q1=C, FR-003).

Ambos ausentes/`false` = comportamento clássico bit a bit (mesma política dos campos opcionais das features 010/015: `launchDepthCm`, `burstDepthCm`). Patch via `ShowStore.updateSettings` (`src/show/ShowStore.ts:726`), que já é o caminho undoável de todas as settings (FR-010: o snapshot estrutural pré-mutação do `UndoHistory` cobre `project.settings` como qualquer outra mutação — mesmo mecanismo de `waterEnabled`).

**Rationale**: Convenção consolidada do repositório (profundidade de projeto da feature 010/015 usou exatamente este caminho: campo opcional + patch no store + snapshot undo). Q1 exigiu duas opções independentes ⇒ dois campos, não um enum.

**Alternatives considered**: (a) um único campo ternário (`'off' | 'no-visual' | 'no-audio' | 'both'`) — rejeitado: Q1 pediu independência explícita e combos; (b) flags em `ShowLayer` — rejeitado: a spec fala em Configurações do projeto, não por camada.

## R2 — Supressão visual: gates na engine, simulação intacta

**Decision**: Quando `hideAscentVisuals === true`, a engine suprime apenas os efeitos de APRESENTAÇÃO da ascensão, com gates nos pontos exatos verificados em código:

1. **Corpo/cabeça + rastro (trail sparks)** — em `RocketSystem.update` (`src/engine/systems/RocketSystem.ts:404`): pular os `sparks.spawn`/`gpuSparks.queueSpawn` da cabeça (L467-488) e da cauda (L504-561). A balística, o `flightTime`, a detonação (`onDetonate` em L587) e o `rngState` do foguete permanecem intactos.
2. **Fumaça de lançamento** — pular `smoke.spawn` no acumulado `r.smokeAccum` (L563-578).
3. **Clarão/local de disparo na base** — não invocar `trajectory.onSurfaceLaunchFlash` em `RocketSystem.launch` (L343-351) quando a flag estiver ativa. Esse é o único caminho do clarão de boca de morteiro (`usesSurfaceOrigin`); no fundo preto clássico não há flash de superfície.
4. **Luz dinâmica da ascensão** — o loop "Ascending rockets" do `LightManager.upload` (`src/engine/systems/LightManager.ts:380/413`, já com `cloudGain=0, falloff=0.05`) deixa de receber foguetes subindo quando a flag estiver ativa (a engine passa lista vazia de `ActiveRocketLight`). Explosões/agregadores de partículas intocados — as luzes da detonação seguem normais.
5. **Reflexo da subida na água** — NÃO exige código novo: o `PlanarReflectionPass` espelha apenas o que é emitido (`flashMesh`, `sparkMesh`, etc.). Sem sparks/flash de subida, não há nada para refletir. Verificação manual no quickstart (cenário Praia à Noite + água).

O `Mine` (Q4) fica intocado por construção: o caminho `ascentStyle === 'none'` em `RocketSystem.launch` (L209-232) retorna antes de qualquer gate visual — nenhum foguete é criado, nem flash de superfície, nem `onLaunch`; o jato e o áudio contínuo `onMineLaunch` (`src/audio/FireworkAudio.ts:558`) são caminhos separados.

**Rationale**: FR-002 exige zero elementos da subida; FR-004/FR-006 exigem coreografia/determinismo intactos. Gatear na fonte (spawn) em vez de filtrar na renderização mantém o pool SoA e a contagem de sparks idênticos nos dois regimes quando a flag está off, e não cria tag nova em pool compartilhado com faíscas de explosão.

**Alternatives considered**: (a) tagear sparks de subida no pool e descartar no upload GPU — rejeitado: o pool é SoA compartilhado com faíscas de explosão; exigiria campo/byte novo por partícula, upload parcial condicional e toca a invariantes zero-GC (AGENTS.md §4) sem ganho; (b) remover foguetes da simulação — rejeitado: quebra detonação no ponto/tempo corretos (viola FR-006); (c) suprimir no shader por uniform — rejeitado: não distingue ascensão de explosão (mesmo material/quad).

## R3 — Supressão acústica: gate na chamada, `FireworkAudio` intocado

**Decision**: Em `RocketSystem.launch` (L394-401), quando `muteLaunchAudio === true`, não chamar `audio?.onLaunch(...)` (morteiro + apito de subida, `src/audio/FireworkAudio.ts:265`). Nada mais muda no áudio: explosões (`onBurst`/caminhos de detonação), jato do `Mine` e a curva `computeDelay` permanem intocados. O parâmetro existente `silent` por cue (usado em preview isolado/scrub) continua ortogonal.

**Rationale**: FR-003 e SC-002 exigem "0 eventos de morteiro/subida" sem tocar som/timbre/sincronia de explosões — o gate na chamada é a menor superfície possível e não altera Web Audio agendado (edge case "não atrasar/adiantar explosões já agendadas" da spec fica satisfeito por construção). A convenção do skill sobre `computeDelay` (não editar a curva pura) é respeitada: nenhum arquivo de áudio é tocado.

**Alternatives considered**: (a) mute no master bus — rejeitado: silenciaria explosões também; (b) ganho zero no evento — rejeitado: mais código no sintetizador para o mesmo resultado.

## R4 — Persistência `.fw` v10: byte de flags apêndice (não reutilizar o byte de settings)

**Decision**: Bump `FORMAT_VERSION_V10`. O byte de flags existente do bloco de settings (`src/show/FwFormat.ts:48-57`: 0x01..0x40 em uso; só 0x80 livre) NÃO comporta dois booleanos. A receita do repositório é apêndice no fim do payload: gravar ao final (após a tabela de Audio Cues da seção 7, L636-661) um único `uint8` "presentation flags" — bit `0x01 = hideAscentVisuals`, `0x02 = muteLaunchAudio` — escrito apenas quando a versão gravada é ≥ 10, lido com gate `hasV10Fields`. CRC-32 e sentinela `FWEN` intocados; codec não reestruturado.

**Rationale**: A skill/repositório fixa a receita de extensão `.fw` (bump de versão, tabela apêndice APÓS as seções existentes, gate booleano de leitura). Duas flags não cabem no byte atual ⇒ apêndice é o caminho canônico (precedentes: v8 tabelas appended de audio assets/cues; v9 bit em settings + cue flags).

**Alternatives considered**: (a) usar só o bit 0x80 restante — rejeitado: insuficiente para dois campos; (b) gravar em `view`/outro bloco — rejeitado: fora do padrão de apêndice e arriscaria deslocar offsets legados; (c) sem bump de versão (escrever sempre o byte) — rejeitado: um byte extra sem gate de versão quebraria a leitura estrita por versões anteriores dos próprios arquivos gravados pela nova build (o decode é versionado).

**Matriz legada**: v1–v9 nunca leem o apêndice ⇒ teste de retrocompat passa sem edição, por construção (declaração obrigatória na research conforme a skill).

## R5 — Paridade MCP e ponte ao vivo: schema + inspect; bridge herda do codec

**Decision**:
- `create_show`/`update_show_settings` (`src/mcp/createMcpServer.ts`, validação em `src/mcp/ShowSession.ts:77/690-727`): campos zod opcionais `hideAscentVisuals?: boolean` e `muteLaunchAudio?: boolean` (aninhados em `settings` no `create_show` e no topo do `inputSchema` no `update_show_settings`, padrão de `waterEnabled`); ausência preserva o clássico; inválido (não booleano) ⇒ erro acionável estruturado (`McpDomainError`).
- `inspect_show` (`ShowDiagnostics.ts`): reporta os dois estados efetivos por projeto.
- `get_pyrolab_catalog`: sem mudança necessária (não há limites numéricos novos).
- **Ponte ao vivo 127.0.0.1**: zero trabalho extra — o `McpBridgeClient` (`src/ui/McpBridgeClient.ts`) sincroniza o projeto serializando com `encodeFwFile`/`decodeFwFile`; o campo passa a viajar no payload `.fw` automaticamente (FR-009 satisfeito via R4).
- Contagem de tools NÃO muda (19) ⇒ sem bump em asserts de contagem; ainda assim rodar `typecheck:mcp` + `build:mcp` obrigatoriamente (par da skill: `tests/unit/mcp-standalone.test.ts` exercita o bundle estático).

**Rationale**: Convenção de paridade web+MCP consolidada (o usuário valida impacto nas duas superfícies); o bridge já é codec-driven.

**Alternatives considered**: endpoint/tool dedicado para as opções — rejeitado: convenção é estender settings existentes (`waterEnabled`/`loopShow`/`muted` vivem no mesmo schema).

## R6 — Fiação na engine e nos modos (main.ts)

**Decision**: `FireworkEngine` ganha um setter pequeno (`setAscentPresentation({ hideVisuals, muteAudio })`, campos primitivos, zero alocação) que guarda dois booleanos lidos por `RocketSystem.launch/update`. `src/main.ts` aplica os valores do projeto em todos os pontos onde settings já são propagadas (troca de modo `setAppMode`, abertura de show, mudança de settings via store/bridge), incluindo o Modo Teste — que já respeita as settings do projeto desde a feature 010 (assunção da spec confirmada: o sandbox usa profundidade efetiva do projeto). FR-007 (efeito imediato nos próximos lançamentos) é satisfeito: os gates são lidos por lançamento/frame, sem cache por show.

**Rationale**: Espelha a propagação existente de `waterEnabled`/cenário/profundidade em `main.ts` (verificados L1494-1500, L1640-1703); evita parameter threading de 17 argumentos já existentes em `launch()` — dois booleanos num setter do engine são o padrão da engine para estado de apresentação.

**Alternatives considered**: passar os flags dentro do objeto `RocketTrajectoryOptions` existente — viável, mas esse objeto descreve trajetória resolvida por cue; flags de projeto valem para todos os lançamentos e mudam em runtime ⇒ setter do engine é mais fiel semanticamente.

## NEEDS CLARIFICATION

Nenhum — todas as incertezas da Technical Context foram resolvidas acima (Q1–Q4 já respondidos na spec).