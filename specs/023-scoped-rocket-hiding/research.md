# Research: Esconder Foguetes por Camada e Individualmente (feature 023)

Phase 0 do `/speckit-plan`. Todas as âncoras de código abaixo foram verificadas com leituras diretas nesta sessão (2026-12-27), na árvore atual de `main` (merge da feature 022 em HEAD `4b02724`).

## R1 — Modelo de dados: 4 campos tri-state opcionais, cascata pura nova

**Decision**: Quatro campos booleanos opcionais com semântica tri-state via presença/ausência:

- `ShowLayer.hideAscentVisuals?: boolean` e `ShowLayer.muteLaunchAudio?: boolean` (`src/show/ShowTypes.ts:64`) — `undefined` = herdar.
- `ShowCue.hideAscentVisuals?: boolean` e `ShowCue.muteLaunchAudio?: boolean` (`src/show/ShowTypes.ts:115`) — `undefined` = herdar.

Resolver puro em novo módulo `src/show/AscentCascade.ts`:

```ts
resolveAscentPresentation(cue, layer | undefined, settings): { hideVisuals: boolean; muteAudio: boolean }
```

Regra (FR-003/Q1): primeira decisão explícita na ordem cue → camada → projeto; `undefined` nos três = valor do projeto (`settings.hideAscentVisuals === true`, etc.). "Mostrar forçado" NÃO é um valor extra: `false` explícito no cue já inverte o global ligado (cenário 4 de US1) — o tri-state é só `herdar | true | false`.

**Rationale**: É a convenção exata das cascatas de profundidade (features 010/015: `launchDepthCm`/`burstDepthCm` em camada com `undefined` = herdar). `undefined` vs `false` dá o tri-state sem enum novo; a matriz de prioridade (SC-003) vira uma cadeia de 6 combinações trivialmente testável. Q1 pediu prioridade estrita + herança em qualquer nível — exatamente este modelo.

**Alternatives considered**: (a) enum `'inherit' | 'hide' | 'show'` — rejeitado: 2 enums novos, mais superfície no codec/UI; presença/ausência já codifica herdar; (b) resolver espalhado em `ShowStore` — rejeitado: a convenção do repositório é módulo puro em `src/show/` testável isoladamente (como `BurstDepth.ts`/`LaunchDepth.ts`).

## R2 — Camada de engine: flags por-foguete (não globais), simulação intacta

**Decision**: A feature 019 gateia por flags GLOBAIS em `RocketSystem.hideAscentVisuals/muteLaunchAudio` (`src/engine/systems/RocketSystem.ts:175/181`), lidas no loop de update (linhas ~488, ~528, ~591) e no gate de luz dinâmica (`FireworkEngine.ascentHideVisuals`, linha 920). Para escopo por cue/camada os mesmos gates passam a ser POR-FOGUETE:

1. `RocketSystem.launch()` recebe dois novos parâmetros booleanos (apêndice da assinatura, default `false`) e os grava no entry `Rocket` criado em `this.rockets.push({...})` (L368).
2. Os três gates do loop de update leem `r.hideAscentVisuals` / `r.muteLaunchAudio` do foguete em vez do campo global; o gate do clarão de superfície (`RocketSystem.ts:358`) usa o parâmetro local.
3. Luz dinâmica: `FireworkEngine.commitToRenderer` (L918-924) hoje passa `NO_ROCKET_LIGHTS` quando o global está ligado. Com flags por-foguete, a lista `ActiveRocketLight` (`src/engine/systems/LightManager.ts:9`) ganha campo opcional `hideAscentVisual?: boolean`; `LightManager.upload` ignora entradas marcadas — em vez de lista vazia global.
4. Os campos globais `RocketSystem.hideAscentVisuals/muteLaunchAudio` PERMANECEM como estado derivado do projeto (a cascata sempre os resolve antes do launch): o valor efetivo de cada lançamento = `resolveAscentPresentation(...)`, calculado no ponto de chamada. O global vira o último elo executando normalmente para cues em "herdar".

Caminhos de lançamento a cobrir (verificados):

- **Playback** — `main.ts` `onFireCue` → `engine.launchAtNormalizedPoint(...)` (L661): resolve a cascata (cue + sua camada + settings) e passa os 2 booleans via `CueLaunchOptions`.
- **Scrub determinístico** — `FireworkEngine.fireCueDeterministic` (L933-957): recebe o callback resoltor no mesmo padrão de `resolveDepth` (`CueLaunchDepthResolver`), estendido para presentation, para que `seekShowToTime`/reconstrução usem a mesma decisão.
- **Preview isolado** — `engine.previewSingleCue(cue, ...)` (main.ts:586): idem.
- **Modo Teste** — `engine.launchAtScreenPoint` (L3700 em main.ts): passa os toggles de SESSÃO do sandbox (R6), nunca os do show.

Simulação intacta por construção: balística, `flightTime`, detonação e `rngState` não leem esses campos (mesma política verificada na 019 — FR-007/SC-001).

**Rationale**: FR-008 exige efeito imediato nos próximos lançamentos — flags por-foguete alimentadas no launch resolvem isso sem reiniciar playback; o loop de update já tem o entry `r` em mão (zero alocação, AGENTS.md §4). Manter os campos globais como elo do projeto minimiza a diff e preserva bit a bit o comportamento clássico quando tudo herda (FR-003).

**Alternatives considered**: (a) manter globais e "mutar" a flag por janela de tempo — rejeitado: cues simultâneos na mesma camada com decisões diferentes (cenário 2 de US1/SC-002) são intrinsecamente por-foguete; (b) filtrar sparks já spawnados no upload GPU — rejeitado: mesma objeção da 019/R2 (pool SoA compartilhado, invariante zero-GC).

## R3 — Persistência `.fw`: bump para v12 com bytes de apêndice por camada e cue

**Decision**: Novo `FORMAT_VERSION_V12 = 12`; writer passa a gravar `12`. Extensão NOVA por registro, seguindo a receita consolidada (flag bit + dado apêndice, gates `hasVNFields`):

- **Camada**: novos bits no byte de flags existente — `LAYER_FLAG_HIDE_ASCENT_VISUALS = 0x20`, `LAYER_FLAG_MUTE_LAUNCH_AUDIO = 0x40` (bits livres hoje: o maior usado é `0x10` burst depth, ver FwFormat.ts:67-76). Sem byte extra quando ambos herdam — o bit ausente já significa `undefined`.
- **Cue**: novos bits em `CUE_FLAG_*` — `CUE_FLAG_HIDE_ASCENT_VISUALS = 0x80`, `CUE_FLAG_MUTE_LAUNCH_AUDIO = ...`: o byte de flags do cue é uint8 e `0x40` (explosion scale) é o último usado (FwFormat.ts:78-93). Como faltam apenas bits 0x80 E 0x100+ (uint8 esgota), o encode adiciona um **uint8 extra por cue SOMENTE quando algum dos 2 bits está setado**, codificando os dois canais em 2 bits (00=herdar, 01=true, 10=false); pré-condição: o bit `CUE_FLAG_APEX_EXT = 0x80` marca a presença do byte estendido. Alternativa simétrica para camada não é necessária há bits livres.

Decodificação: `hasV12Fields := version >= FORMAT_VERSION_V12`; sem o bit, campos ficam `undefined`. Matriz legada v1–v11 lê sem qualquer edição. Writer bump: 16 asserções `toBe(11)` em `tests/unit/fw-format.test.ts` (contagem confirmada por grep nesta sessão) atualizam para 12 no mesmo batch — os testes de decode legado NÃO são tocados.

**Rationale**: Convenção do skill: bump de versão NÃO é automático; aqui é justificado porque o estado novo é por-camada/por-cue (não existe tabela apêndice que o expresse). Para camada os bits livres no byte existente custam ZERO bytes e zero estrutura nova (receita "single appended flag byte"). Para cue o uint8 condicionado minimiza o custo nos shows clássicos (todos herdam ⇒ nenhum byte extra).

**Alternatives considered**: (a) tabela apêndice global pós-volume listando camadas/cues com decisões — rejeitado: acopla a ordem dos registros, mais codep do que os bits por registro; (b) não bumpar e reaproveitar bytes reservados — rejeitado: os reserved bits devem ficar 0 no encode; Usá-los com semântica nova sem versionamento viola o contrato de compatibilidade.

## R4 — UI: modal de camada + menu contextual/inspetor + ícones do bloco

**Decision**:

1. **Camada**: `SettingsModal.openLayer` (`src/ui/SettingsModal.ts:93`, aberto via `main.ts:1220` `onOpenLayerSettings`) ganha dois seletores tri-state em pt-BR ("Esconder subida (visual)" / "Silenciar subida (áudio)"; opções Herdar/Ocultar-Mostrar). Mutação via novo método de store no mesmo padrão de patch estrito (`undefined` para herdar), com snapshot undo automático.
2. **Cue**: `CueContextMenu` (`src/ui/CueContextMenu.ts:21`) ganha os dois itens tri-state; o inspetor do bloco (header `tl-insp-ico`, TimelineView.ts:1591) mostra os mesmos controles. FR-004 atendido nos dois pontos onde o usuário edita um foguete.
3. **FR-013 (ícones interativos)**: no header do bloco (`TimelineView.ts:2356`: `tl-clip-icon` + `tl-clip-name`), inserir DOIS botões-ícone entre eles — foguete (branco = visível / traço vermelho = apagado) e megafone/som (branco = audível / vermelho = mutado) — refletindo o estado EFETIVO da cascata. Clique: inverte o override LOCAL do cue em relação ao estado efetivo atual (se efetivo=true → grava `false`; senão grava `true`) dentro de `captureGestureEdit`, com `stopPropagation`/`preventDefault` no pointerdown para não iniciar arrasto/redimensionamento (invariante do skill: drag contínuo commita uma vez; aqui o gesto é um clique — commit imediato único). `Mine` omite ambos os ícones (`resolved.hasAscent === false`, FireworkTiming.ts:82/113 — já disponível no render).
4. **Truncamento (Q sem número)**: nome trunca com reticências primeiro (CSS `text-overflow: ellipsis` no `.tl-clip-name`); se a largura do clip não comportar ícone do tipo + 2 ícones de status, os 2 ícones de status são OMITIDOS do DOM (mantendo só o ícone do tipo). Regra determinística por `widthPx` (L2326) comparado a um limiar fixo de px — testável via browser gate.
5. **Modo Teste**: novo `src/ui/SandboxAscentPanel.ts` (padrão dos painéis sandbox existentes, ex. botão+popover do `sandbox-visual-btn` no main.ts já nesta árvore) com dois toggles de SESSÃO; default ao entrar: visível+áudio ligado (Q sem número); ignoram settings/show/undo; resetados ao sair do modo.

Os ícones e os menus recalculam o estado efetivo a cada render sincronizado com o store — SC-008 coberto por atualização imediata (subscriber existente re-renderiza o bloco).

**Rationale**: FR-004 nomeia exatamente esses dois pontos de edição; o popover `openLayer` já é o lar dos overrides de camada (profundidades) — adicionar os 2 seletores ali mantém a UI minimalista e coesa. Q "toggle rápido" pede clique que inverte contra o efetivo — semântica documentada no contrato `timeline-status-icons.md`.

**Alternatives considered**: (a) toggles binários por camada/cue sem "herdar" na UI — rejeitado: FR-001/FR-002 exigem herdar como padrão e volta a herdar via inspetor/menu; (b) ícones somente leitura — rejeitado explicitamente pela resposta Q (toggles clicáveis com undo).

## R5 — MCP: paridade nas ferramentas existentes, contagem inalterada (20)

**Decision**: Nenhuma tool nova (contagem permanece 20 — sem bump de asserções):

- `manage_layer`: nova ação `{ action: 'set_ascent'; layerId; hideAscentVisuals?: boolean | null; muteLaunchAudio?: boolean | null }` no union de `LayerActionInput` (`src/mcp/ShowSession.ts:149-159`); `null` = herdar (convenção dos campos numéricos `null` da 010/015). `create` aceita os 2 campos opcionais.
- `add_cues`/`update_cues`: 2 campos booleanos opcionais por cue (`boolean | null`; ausência/`null` = herdar), validados com erro acionável pt-BR no padrão de `validateExplosionScaleOrThrow`/flags da 019 (`ShowSession.ts:124-132`).
- `inspect_show`: reporta por camada/cue os valores CRUS e o EFETIVO resolvido (`ascent.hideVisualsEffective` etc.), ao lado do bloco de settings da 019 (ShowDiagnostics.ts:331).
- Ponte ao vivo 127.0.0.1: herda paridade via codec `.fw` — nenhum endpoint novo; provado com round-trip encode/decode no teste (precedente 019/T015).

**Rationale**: FR-011 + convenção consolidada (toda configuração tem paridade web+MCP). Estender tools existentes evita o custo do bump de contagem em `mcp-server-tools.test.ts` (`(20 tools)` ×2) e `mcp-standalone.test.ts`.

**Alternatives considered**: tool nova `manage_ascent` — rejeitado: fragmenta o ciclo de vida de camada/cue que já vive em `manage_layer`/`update_cues` e forçaria bump de contagem nos 3 arquivos de teste.

## R6 — Modo Teste: sessão isolada, sem tocar o show

**Decision**: `SandboxAscentPanel` mantém estado local (`{ hideVisuals: boolean; muteAudio: boolean }`, default `false/false`). Ao entrar no sandbox (hook já existente em `setAppMode`, main.ts ~L1855 onde o painel de cor do sandbox é aplicado/resetado), os toggles alimentam `engine.launchAtScreenPoint` via `CueLaunchOptions`; ao sair, reset para default. Nada escreve no store, no undo ou no `.fw` (FR-007).

**Rationale**: Q sem número da spec exige "iniciar sempre com foguetes visíveis e áudio ligado, ignorando o global do projeto". O caminho de lançamento do sandbox não passa pela cascata de cues (não há cue), então a simples passagem dos toggles de sessão já satisfaz FR-007 sem ramificar `resolveAscentPresentation`.

**Alternatives considered**: reutilizar `syncAscentPresentationToEngine` no sandbox — rejeitado: ele aplica as settings do projeto, violando o Q.

## R7 — Clipboard e duplicação: preservação literal dos 4 campos

**Decision**: `ShowClipboardCuePayload` (`src/show/ShowClipboard.ts:51`) ganha os 2 campos opcionais do cue; o payload de camada ganha os 2 da camada. Envelope **v1 mantido** (`CLIPBOARD_ENVELOPE_VERSION = 1`, L48): campos ausentes = herdar, então envelopes v1 antigos validam sem mudança (validação atômica aceita campo extra ausente). `duplicateLayer` (`ShowStore.ts:1319`) copia os 2 campos da camada e, no clone de cues, os 2 do cue — guard `kind !== 'audio'` como nas profundidades. FR-010/US2-cenário-3 cobertos.

**Rationale**: Q sem número exige preservar `herdar`, `ocultar` E `mostrar` — presença/ausência mapeia 1:1 para JSON opcional; sem need de envelope v2 (o skill só exige bump quando o formato muda estruturalmente).

**Alternatives considered**: envelope v2 com campos obrigatórios — rejeitado: quebraria compatibilidade com envelopes antigos sem ganho.

## R8 — Testes: matriz de prioridade pura + round-trip codec + paridade MCP

**Decision**:

- NOVO `tests/unit/ascent-cascade.test.ts`: matriz completa 3×2×2 (decisão global × camada × cue) para os dois canais; inversão do toggle rápido; mutadores do store + undo (snapshot/restauração); `duplicateLayer` preserva; clipboard round-trip (cues e layer).
- `tests/unit/fw-format.test.ts`: round-trip v12 com decisões em camada/cue (todos os 3 estados por canal); matriz legada v1–v11 VERDE SEM EDIÇÕES; asserções do writer `toBe(11)`→`toBe(12)` (16 ocorrências) no mesmo batch.
- `tests/unit/mcp-server-tools.test.ts`: ações/campos novos + effective report de `inspect_show`; contagem 20 sem bump.
- `tests/unit/deterministic-scrub.test.ts` (ou equivalente): com escondimentos ativos, posições/temporais de detonação idênticos (FR-007/SC-001) — apresentação não entra na assinatura de determinismo.
- Browser gate (não Vitest): ícones do bloco (estados, clique inverte, Mine omite, truncamento estreito), toggles da camada/menu, sandbox — conforme a doutrina do skill para UI.

**Rationale**: Segue o padrão das features 015/019 (domínio puro matricial + codec + MCP); determinismo é invariante crítico (AGENTS.md).

**Alternatives considered**: testar só via browser gate — rejeitado: a cascata é lógica pura e DEVE ter Vitest (convenção `src/show/`).