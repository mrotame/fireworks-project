# Specification Quality Checklist: Salvamento em Dois Formatos (.fw simples / .fwc completo)

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-24
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Validação inicial (2026-12-24, rascunho do `/speckit-specify`): 3 marcadores [NEEDS CLARIFICATION] presentes (limite máximo atingido), cobrindo 3 perguntas independentes apresentadas ao usuário via formulário único:
  - Q1 → FR-003 (+ impacta FR-002/FR-010, US1–US3, edge case "`.fw` simples sem conteúdo de áudio"): premissa verificada em código — o `.fw` do app web JÁ embute músicas hoje (feature 014); definir o que distingue simples vs completo.
  - Q2 → FR-013 (+ Assunções "Impacto MCP"): escopo da superfície MCP nesta iteração (paridade `.fwc` e/ou correção do round-trip de áudio em disco, que hoje perde músicas).
  - Q3 → Edge case "`.fw` legado com músicas embutidas" (+ Assunções derivadas): comportamento ao sobrescrever arquivo legado cujo conteúdo colide com a regra 3.
- Itens "No [NEEDS CLARIFICATION] markers remain", "Scope is clearly bounded" e "All functional requirements have clear acceptance criteria" ficam pendentes até a integração das respostas (Iteração 1 abaixo).
- Citações de código em Assunções/Edge Cases seguem a convenção do repo (âncoras verificadas diretamente no código nesta sessão: `src/main.ts:1824-1827`, `src/mcp/FwFileAccess.ts:43-48,98,177`, `src/ui/McpBridgeClient.ts:360,439`, `tests/unit/fw-format.test.ts`).
- Iteração 1 (2026-12-24): perguntas Q1–Q3 respondidas via formulário único de clarify e integradas na spec. Marcador → resposta → seções tocadas:
  - Q1 → `.fw` = LEVE (não embute bytes de áudio; preserva estrutura/blocos/metadados; reimportação por nome original restaura) × `.fwc` = COMPLETO (embute todo o áudio) → FR-003 reescrito; US3 cenários 4–5 adicionados; edge cases "legado×regra 3" e ".fw leve sem conteúdo" resolvidos; Assunção ".fw leve" reescrita como confirmado.
  - Q2 → paridade total MCP (guard aceita `.fw`/`.fwc`; round-trip em disco preserva áudio nos dois sentidos) + texto literal do usuário "Bridge ao vivo tambem transporta musica" (supera a decisão 014 §6 — sinalizado nas Assunções para confirmação/veto antes do plan) → FR-013 reescrito; Assunção "Impacto MCP" reescrita.
  - Q3 → confirmar antes de descartar áudio embutido ao sobrescrever com formato leve (nunca perda silenciosa) → novo FR-014, novo SC-007, US3 cenário 4, edge case legado resolvido.
  - Re-validação: 0 marcadores [NEEDS CLARIFICATION]; todos os itens do checklist passam (16/16). Pendência registrada nas Assunções: confirmação/veto do usuário quanto ao bridge transportar música (decisão literal do usuário, mas conflita com contrato vigente da 014).
- Iteração 2 (2026-12-24): steering posterior do usuário — "Os requisitos mudaram, agora o MCP precisa transferir binario" — confirma o transporte de música/binário pelo bridge ao vivo; pendência de veto da Iteração 1 encerrada. Seções tocadas: Clarifications (novo Q4), FR-013 (reescrita em presente + nota derivada: criação/importação de áudio segue exclusiva da UI web, 014 Q7), Assunção "Impacto MCP" ("Atenção" → "Confirmado"). Re-validação: 0 marcadores [NEEDS CLARIFICATION]; checklist permanece 16/16.
- Iteração 3 (2026-12-24): steering posterior do usuário (Q5) — refuta a nota derivada da Iteração 2 ("Nós não criamos audio, apenas importamos... o MCP precisa ser capaz de importar, criar camadas de audio, posicionar os audios na barra, tudo 100% normal. Qualquer ação de edição feita via UI precisa estar disponivel para ser feita via MCP também"). Seções tocadas: Clarifications (Q4 com nota de supersessão + novo Q5 com citação literal), FR-013 (014 Q7/§3 superados), novo FR-015 (paridade 100% da superfície de áudio via MCP), novo US5 (edição de áudio 100% via agente, 4 cenários), novo SC-008, Assunção "Impacto MCP" reescrita (contagem de tools 18 provavelmente muda — asserções/smoke/catálogo/README a atualizar no mesmo batch), entidade "Item de áudio (stash)" (importação também via MCP). Re-validação: 0 marcadores [NEEDS CLARIFICATION]; checklist permanece 16/16. Observação de escopo: o princípio geral do usuário foi registrado como citação; a lacuna concreta mapeada nesta iteração é a superfície de áudio (edição de fogos já é coberta pelas tools existentes desde 005/014) — se a intenção for auditoria de toda a edição, ampliar no plan.
- Iteração 4 (2026-12-24, review pós-specify): incorporadas correções e lacunas verificadas em código — contradição FR-003 × FR-013 resolvida (`.fw` grava leve e `.fwc` grava com blobs no MCP; `FR-014` estendido a `save_fw_show`), fallback de download quando não há handle de escrita (`FR-006`), novo `FR-016`/`SC-010` (sinalização visual de item sem bytes e alerta ao converter `.fw` leve pendente para `.fwc`), novo `FR-017`/`SC-009` (bug existente `ShowStore.loadProject` linha `658` limpando `audioBlobs` + `handleOpenFile` sem `registerAudioBlob`), pré-requisito de extração offline de `durationSec`/integridade em Node.js (`FR-015`), gargalos reais do Live Bridge (2 MB, 3 s, debounce 150 ms, cache de `musicPlayer` em apply/undo) e inventário dos 5 pontos hardcoded de `.fw`. Re-validação: 0 marcadores `[NEEDS CLARIFICATION]`; checklist permanece 16/16 (nota: citações de arquivos/linhas em Edge Cases/Assumptions seguem a convenção do repo para ancoragem do plan).