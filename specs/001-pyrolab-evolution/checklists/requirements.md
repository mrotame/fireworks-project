# Specification Quality Checklist: Evolução Técnica do PyroLab (M1–M14)

**Purpose**: Validar completude, consistência cruzada e aderência ao código-fonte e ao relatório antes de `/speckit-plan`.  
**Created**: 2026-12-20  
**Feature**: [`spec.md`](../spec.md)

## Content Quality

- [x] Todos os 5 documentos obrigatórios criados dentro de `specs/001-pyrolab-evolution/`
- [x] `spec.md` atua como índice mestre interligando todos os documentos via links relativos válidos
- [x] Nenhuma expressão genérica, placeholder ou "a detalhar depois" presente
- [x] Idioma consistente (`pt-BR` para documentação/UI; inglês para código, tipos e identificadores)
- [x] *(Nota de exceção ao template padrão Spec Kit)*: detalhes de implementação (WebGL2, GLSL, TypeScript, buffers `Float32Array`/`Uint8Array`) incluídos **intencionalmente** por exigência explícita do prompt do usuário.

## Requirement Completeness

- [x] Nenhum marcador `[NEEDS CLARIFICATION]` remanescente
- [x] Todas as 14 melhorias (`M1` a `M14`) especificadas individualmente com classificação, prioridade, arquivos, contratos A/B/C, código TS/GLSL, dependências e riscos
- [x] 9 invariantes arquiteturais (`INV-01` a `INV-09`) documentados com finalidade, implementação atual, dependências e critérios de verificação
- [x] Conflitos e bugs entre `01-relatorio_aprimoramento_fogos.md` e `src/` auditados e resolvidos (`D1`–`D12`)
- [x] Casos de borda identificados (clique na base, saturação de pools, FPS variável, perda WebGL2, aba em background, áudio mudo)
- [x] Grafo de dependências e ordem cronológica estrita definidos entre Fases 1, 2 e 3
- [x] Matriz de impactos completa cobrindo todas as 14 melhorias (CPU, GPU, memória/banda, áudio)

## Feature Readiness

- [x] Critérios objetivos de verificação e checklists por fase definidos (`Fase 1`, `Fase 2`, `Fase 3`) e global (`spec.md`)
- [x] Cuidados técnicos críticos explícitos: `renderer.state.reset()` (M3), preenchimento inicial dos 14 nós (M4), wrap periódico `256×256` (M2), `tiltMaxRad = 0.55 rad` (M8), correção do rotacional `CurlField3D.bake()` (M6), `DepthTexture` em `EffectComposer` (M10)
- [x] Nenhum arquivo de código-fonte (`src/`, `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`) foi alterado

## Notes

- **Divergência de caminho registrada (`D1`):** o relatório técnico está localizado em `/01-relatorio_aprimoramento_fogos.md` (raiz do repositório), não em `specs/01-relatorio_aprimoramento_fogos.md`.
- **Pronta para próxima etapa:** especificação validada para seguir diretamente para `/speckit-plan` ou `/speckit-tasks`.
