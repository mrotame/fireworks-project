# Phase 1 Data Model: Deploy Automático no GitHub Pages

A feature não cria persistência própria; as entidades da spec são estados observáveis de uma execução de pipeline e do site publicado. Modelo abaixo define campos e transições para fins de verificação/aceitação (não implica schema de banco).

## Entidades

### Execução da pipeline

Cada disparo (automático em push `main` ou manual via `workflow_dispatch`).

| Campo | Tipo/Valores | Origem | Regra |
|-------|--------------|--------|-------|
| `runId` | inteiro | GitHub Actions | único por execução |
| `trigger` | `push` \| `workflow_dispatch` | gatilho | `push` só em `main` (FR-001/FR-009); `workflow_dispatch` manual (recomendado em `main`, mas aceita qualquer ref válida) |
| `sha` | hash do commit | ref do evento | identifica a versão de origem |
| `branch` | string | ref do evento | sempre `main` no fluxo automático |
| `statusEtapas` | lista ordenada: `install`, `test`, `build`, `publish` | jobs/steps | ordem fixa (research R6) |
| `resultado` | `success` \| `failed` \| `cancelled` | estado da execução | ver transições abaixo |
| `canceladaPor` | runId ou nulo | concurrency policy | preenchido só em `cancelled` (latest-wins, Q1) |

**Transições de estado**:

```
(criada) → testando → compilando → publicando → success
              │            │             │
              └────────────┴─────────────┴→ failed   (testes/build/publish falharam; site inalterado — FR-005)
(any → cancelled)  quando nova execução da mesma ref inicia (cancel-in-progress, Q1)
```

Regras de validação derivadas da spec:
- `failed` implica que `publish` não concluiu e que a **Versão publicada** não mudou (FR-005).
- `success` implica `test` aprovado (FR-002) e `sha` exatamente igual ao commit de origem.

### Artefato compilado

| Campo | Tipo/Valores | Regra |
|-------|--------------|-------|
| `diretorio` | `dist/` (saída do `npm run build`) | conteúdo 100% estático (FR-003) |
| `shaOrigem` | hash do commit compilado | casa com `Execução.sha` |
| `mcpNoBundleJs` | sempre `false` | FR-008 — `src/mcp/` nunca entra no bundle JS/TS nem executa no Pages (`public/mcp/` segue em `dist/mcp/` apenas como download estático da UI em `TopBar.ts`) |

### Versão publicada

| Campo | Tipo/Valores | Regra |
|-------|--------------|-------|
| `url` | `https://mrotame.github.io/fireworks-project/` | única, estável entre deploys |
| `shaServido` | hash do último `success` | muda somente em execução `success` (FR-004/FR-005) |
| `carregamentoOk` | bool | assets sem erro no subcaminho (FR-006/SC-004) |

## Relacionamentos

- Uma **Execução** produz no máximo um **Artefato compilado**; zero se falhou antes do build.
- Um **Artefato compilado** publicado com sucesso torna-se a **Versão publicada** corrente (1:1 no instante da publicação).
- **Versão publicada** é sempre derivada da última Execução `success`; execuções `failed`/`cancelled` não a alteram.

## Restrições de integridade

1. Nunca existe Versão publicada derivada de execução `failed` ou `cancelled` (FR-005).
2. Artefatos de execuções concorrentes: apenas o mais recente não cancelado pode publicar; cancels não publicam nada (Q1).
3. `shaServido` nunca retrocede por falha posterior — só um novo `success` o altera (edge case "commit quebrado após publicação boa").