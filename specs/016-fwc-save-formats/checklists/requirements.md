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

- [ ] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [ ] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [ ] All functional requirements have clear acceptance criteria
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