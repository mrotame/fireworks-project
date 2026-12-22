# Quickstart Validation Guide: Iluminação Realista de Partículas e Explosões

**Feature**: `011-realistic-firework-lighting`  
**Date**: 2026-12-21  
**Spec**: [spec.md](./spec.md) | **Data Model**: [data-model.md](./data-model.md) | **Contracts**: [lighting-pipeline-contract.md](./contracts/lighting-pipeline-contract.md)

---

## Pré-requisitos e Comandos de Verificação

```bash
# 1. Rodar toda a suíte de testes unitários e contratos (Vitest)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. Verificar tipagem estrita e gerar build de produção do app web
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Garantir integridade do servidor MCP (zero regressão)
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp

# 4. Subir servidor de desenvolvimento para validação visual interativa
./dev.sh
```

---

## Cenários de Validação Automatizada (Vitest)

1. **Agregação Sustentada e Vida Luminosa (`SC-001`, `FR-001`, `FR-002`, `FR-009`)**:
   - Simular `willow`, `kamuro`, `brocade`, `falling-leaves`, `timerain` e uma `willow` esticada para `12,0 s` em modo determinístico.
   - Confirmar que a energia luminosa enviada via `LightManager` permanece ativa durante `>= 85%` do tempo visível das partículas, que o centroide desce com a gravidade e que `areaRadius` cresce com a abertura da copa.
2. **Fidelidade Cromática e Sub-Lóbulos (`SC-003`, `FR-002`)**:
   - Simular `multicolor`, `pistil`, `saturn`, `palm` e `custom` (`#38f2a8`) e validar que os sub-lóbulos carregam cores distintas correspondentes às regiões reais das estrelas.
3. **Portão de Nuvens e Efeitos Secundários (`FR-005`, `FR-007`)**:
   - Validar `cloudGain === 0.0` para foguetes em subida, ignição de morteiro na superfície e `mine` (tanto no jato inicial quanto durante toda a vida das 90 estrelas do cone).
   - Validar `cloudGain === 1.0` no flash aéreo inicial e `cloudGain ∈ [0.25, 0.40]` nas copas sustentadas aéreas.
   - Validar modulação temporal de `strobe`, pulsos tardios de `crackling`/`timerain`, reforço no split de `crossette` e novo pico aéreo em cada estágio de `multibreak`.
4. **Fusão Aglomerativa Sem Piscadas em Finais Densos (`FR-010`, `SC-005`)**:
   - Disparar 25 fogos simultâneos (`> MAX_DYNAMIC_LIGHTS = 24`) e validar conservação suave de energia total, `activeSlots <= 24`, ausência de descarte abrupto de copas brilhantes e zero alocações no caminho crítico.
5. **Determinismo de Scrubbing e Câmera Espelhada Off-Screen (`FR-011`, `FR-013`, `SC-004`)**:
   - Executar `seekShowToTime` indo/voltando para `t = 1,8 s` e validar identidade bit-a-bit das posições, cores e metadados das luzes.
   - Validar matemática da `mirrorCamera` quando a câmera principal inclina para baixo (`pitchDeg = -25°`): confirmar que pontos de explosão acima do topo do frustum principal projetam dentro do frustum da `mirrorCamera`.
6. **Contratos de Shaders e Retrocompatibilidade (`SC-007`, `FR-012`)**:
   - Executar `tests/unit/shaders-contract.test.ts`, `tests/unit/fw-format.test.ts`, `tests/unit/scenario-and-camera.test.ts` e `tests/unit/mcp-server-tools.test.ts` garantindo 100% de aprovação sem regressões.

---

## Cenários de Validação Visual no Navegador (`http://localhost:5173`)

1. **Comparação Direta com a Foto de Referência (`SC-002`, `FR-003`, `FR-006`)**:
   - Selecionar cenário **"Praia à Noite"** e disparar uma **Willow** dourada junto com uma **Mine** baixa (ou cometas baixos) sobre o mar.
   - Confirmar:
     - (a) após o clarão inicial acabar, a copa dourada continua projetando reflexo largo e texturizado sobre as ondas acompanhando a abertura e a queda dos ramos até quase a última faísca apagar;
     - (b) a **Mine** e partículas baixas geram reflexos e realce na espuma/areia visivelmente mais intensos logo abaixo delas sem acender as nuvens altas;
     - (c) fumaça próxima e bruma costeira muito sutil assumem a cor local das estrelas acesas sem ofuscar a nitidez;
     - (d) nuvens volumétricas exibem pico claro no estouro + brilho difuso suave (~25%–40%) enquanto a copa queima.
2. **Híbrido por Zona do Mar (`FR-003`)**:
   - Configurar uma camada próxima à costa (`1100 cm`) e outra em alto-mar (`3200 cm`) com **Heart** / **Ring** / **Peony** multicolorido.
   - Confirmar reflexo fortemente quebrado em faixas largas na zona de arrebentação/mar próximo e progressivamente mais contínuo nas águas abertas ao fundo.
3. **Câmera 3D Olhando para Baixo (`FR-013`)**:
   - Ativar **Câmera 3D**, inclinar para baixo mirando apenas o mar e as ondas (deixando o céu e as explosões acima da borda superior da tela) e reproduzir um show.
   - Confirmar que os reflexos das partículas continuam vivos e coloridos sobre as ondas mesmo com os fogos fora do topo da tela.
4. **Planejador (Pausa / Scrubbing) & Câmera Lenta (`FR-009`, `FR-011`)**:
   - Esticar uma **Kamuro** para `14,0 s` na timeline, arrastar o cursor para `t = 4,0 s`, `t = 8,0 s` e `t = 11,0 s`, pausar e trocar a cor pelo menu contextual.
   - Confirmar sincronismo imediato entre partículas congeladas, fumaça, nuvens e reflexo no mar, e zero perda de iluminação em câmera lenta.
5. **Fundo Preto Minimalista e "Reflexo / Horizonte" (`FR-006`, `FR-008`, `SC-007`)**:
   - Trocar para **"Fundo Preto"** (água desligada): disparar *Heart*, *Pistil* e *Willow*; confirmar nitidez máxima, fumaça iluminada localmente durante toda a queima e céu 100% preto puro assim que o fogo se apaga.
   - Ativar **"Reflexo / Horizonte"** no **"Fundo Preto"**: confirmar reflexo vivo sustentado das partículas na água.
6. **Grande Final (20+ Fogos) e Play Show com Loop (`FR-010`, `FR-012`, `FR-014`, `SC-005`, `SC-006`)**:
   - Abrir/compor um clímax com 20 fogos simultâneos em **"Praia à Noite"** com `?debug=1` ativo; confirmar `>= 30 FPS` (meta `60 FPS`), zero piscadas abruptas, zero saturação para branco lavado, adaptação suave sem cortar o reflexo e reinício limpo em **Play Show + Loop** após céu limpo + 3s.
