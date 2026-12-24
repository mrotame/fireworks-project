# Specification Quality Checklist: Profundidade de Explosão Independente e Escala Manual da Explosão

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-23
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

- Items marked incomplete require spec updates before `/speckit-clarify` or `/speckit-plan`
- 2026-12-23: Iteração inicial — spec escrita a partir do input do usuário + análise da spec 010 (cascata Camada→Projeto→padrão, escala 1:10 em cm) e do código atual (`FireworkEngine.ts` resolve `targetZ` a partir de `baseZ`, ou seja, explosão hoje coincide com o plano de partida; `.fw` atual é v8). Itens pendentes: 2 marcadores [NEEDS CLARIFICATION] (FR-005 modo visual de arraste para a profundidade de explosão; FR-006 alcance do fator de escala — só por fogo vs. cascata projeto/camada).
- 2026-12-23: Iteração 2 (clarify) — Q1 respondida (paridade total: números em cm + modo visual de arraste com guia flutuante no plano de explosão e recolhimento de HUD, igual à 010) e Q2 respondida (escala apenas por fogo, sem cascata projeto/camada). Seções tocadas: nova `## Clarifications` (Session 2026-12-23), FR-005, FR-006 e US1 (novo cenário de aceite 7 — modo visual de arraste). Ambos os marcadores [NEEDS CLARIFICATION] resolvidos; checklist 16/16.
- 2026-12-23: Iteração 3 (/speckit-clarify) — Q3 respondida (tempo de subida inalterado pela distância extra em Z; durações dos blocos não mudam ao editar profundidades), Q4 respondida (áudio da detonação NÃO é alterado pelo fator de escala nesta iteração) e Q5 respondida (fogo movido entre camadas herda a profundidade de explosão efetiva da nova camada, paridade com o FR-012 da 010). Seções tocadas: `## Clarifications` (bullets Q3–Q5), FR-004, FR-009, novo FR-018, US1 (novo cenário de aceite 8) e Assunções (bullet do áudio). Também preservada edição externa anterior na spec (detalhes de UI do ícone de escala em FR-007/FR-008 e US2: seta diagonal dupla `↗↙`, cursor `nesw-resize`, ~24–28 px, duplo clique restaura 100%, percentual ao vivo). Revalidação: 16/16 itens continuam passando, sem mudanças de estado.