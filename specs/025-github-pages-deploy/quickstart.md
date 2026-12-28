# Quickstart: Validar o Deploy Automático no GitHub Pages

Guia de validação ponta a ponta da feature. Referência: [spec.md](../spec.md) (cenários de aceitação), [contracts/deploy-workflow.md](../contracts/deploy-workflow.md) (contrato do pipeline), [data-model.md](../data-model.md) (estados esperados).

## Pré-requisitos (uma vez por repositório)

1. GitHub Actions habilitado no repositório `mrotame/fireworks-project`.
2. Settings → Pages → **Source = "GitHub Actions"** (sem isso, o deploy falha com erro claro — edge case previsto na spec).
3. Nada mais: sem token, sem branch `gh-pages`, sem domínio customizado.

## Validação local (antes de push)

```bash
PATH="$HOME/.local/node/bin:$PATH" npm ci
PATH="$HOME/.local/node/bin:$PATH" npm test        # gate da pipeline deve passar
PATH="$HOME/.local/node/bin:$PATH" npm run build   # gera dist/
PATH="$HOME/.local/node/bin:$PATH" npm run preview # validar execução local do bundle gerado
grep -o 'src="[^"]*"\|href="[^"]*"' dist/index.html # confirmar caminhos relativos (./assets/...) sem / absoluto
```

Esperado: suíte verde; `dist/` gerado; preview carrega o app sem erros de recursos.

## Cenário 1 — Fluxo feliz (US1, SC-001/SC-005)

1. Fazer qualquer mudança trivial e push para `main`.
2. Aba Actions: uma execução dispara automaticamente (gatilho `push` em `main`).
3. Aguardar < 10 min: etapas de teste, build e deploy concluídas com sucesso.
4. Abrir `https://mrotame.github.io/fireworks-project/` e confirmar a nova versão no ar, sem nenhum passo manual.

## Cenário 2 — Commit quebrado não publica (US2, FR-005)

1. Criar um commit temporário com teste falhando (ex.: `expect(1).toBe(2)`) e enviar para `main` em janela controlada (ou validar em fork/repo de teste equivalente).
2. Execução aparece como **falha** na etapa de testes; job de deploy não roda.
3. `https://mrotame.github.io/fireworks-project/` continua servindo a última versão boa.
4. Reverter imediatamente o commit (`git revert` + push para `main`) e confirmar recuperação no Cenário 1.

## Cenário 3 — Pushes consecutivos, latest-wins (clarification Q1)

1. Fazer dois pushes rápidos em `main` (segundos de intervalo).
2. Na aba Actions: a execução do primeiro push é **cancelada** quando o segundo inicia; apenas a mais recente conclui (ou falha) e publica.
3. Site reflete o commit mais recente processado com sucesso.

## Cenário 4 — Aplicação completa na URL pública (US3, FR-006/SC-004)

1. Abrir a URL pública em navegador limpo (aba anônima).
2. Console sem erros de recursos (nenhum caminho absoluto quebrado no subcaminho).
3. Fluxos principais: criar show, adicionar fogos da biblioteca, Play Show com áudio.

## Cenário 5 — Gatilho manual (US4, FR-007)

1. Sem novos commits, acionar a pipeline manualmente (Aba Actions → workflow → "Run workflow", recomendado em `main`).
2. Confirmar que o fluxo completo (testes → build → publicação) roda e o site permanece íntegro.

## Cenário 6 — Branches de feature/PR não disparam pipeline (US2, FR-009)

1. Criar uma branch temporária (ex.: `test/no-ci`) com um commit trivial e fazer push dessa branch (e opcionalmente abrir um PR).
2. Na aba Actions: confirmar que **nenhuma** execução foi disparada (nem testes nem deploy).
3. Apagar a branch temporária ao final.

## Critério de pronto

Todos os 6 cenários validados + cenários negativos do Cenário 2 sem toque no site público = feature entregue conforme Success Criteria da spec.