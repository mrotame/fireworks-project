# Feature Specification: Deploy Automático no GitHub Pages

**Feature Branch**: `025-github-pages-deploy` (a ser cortada de `main` na fase de implementação)

**Created**: 2026-12-28

**Status**: Draft

**Input**: User description: "Precisamos criar um spec para deploy no Github Pages. Cada commit na main/master ativa a pipeline. A pipeline roda testes, compila o projeto React em JS puro e faz deploy no github Pages"

## Clarifications

### Session 2026-12-28

- Q: Quando um novo push chega na `main` enquanto a pipeline anterior ainda está rodando, o que deve acontecer com a execução em andamento? → A: Cancelar a execução em andamento e iniciar a nova (latest-wins).
- Q: Branches de feature e pull requests devem também disparar a pipeline (apenas testes, sem deploy), ou o repositório só executa CI na `main`? → A: Só a `main` dispara a pipeline; branches de feature e PRs não têm nenhuma verificação automática.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publicação automática a cada push na branch principal (Priority: P1)

Desenvolvedor faz push de um commit qualquer na branch principal do repositório. Sem nenhuma ação manual adicional, uma pipeline automática é disparada: ela roda a suíte de testes, e se tudo passar, compila o frontend do PyroLab em arquivos estáticos (HTML/JS/CSS) e publica o resultado no GitHub Pages. Quem acessa a URL pública passa a ver a versão mais recente do simulador sem que ninguém tenha feito deploy manual.

**Why this priority**: É o cerne da feature — sem o gatilho automático push → testes → build → publicação, não existe deploy contínuo. Todo o resto é reforço em torno deste fluxo.

**Independent Test**: Fazer um push simples (ex.: mudança de texto na interface) na branch principal e observar a pipeline completa: testes executados, build concluído, publicação realizada e URL pública servindo a nova versão — tudo sem intervenção manual.

**Acceptance Scenarios**:

1. **Given** um commit novo enviado à branch principal, **When** a pipeline é disparada automaticamente, **Then** ela executa os testes, compila o projeto e publica a nova versão na URL do GitHub Pages.
2. **Given** a URL pública já acessível, **When** um push bem-sucedido é publicado, **Then** a URL passa a servir a versão daquele commit sem necessidade de passos manuais.

---

### User Story 2 - Segurança: commit quebrado nunca chega ao público (Priority: P1)

Desenvolvedor envia acidentalmente um commit que quebra testes ou a compilação. A pipeline roda, detecta a falha e aborta antes da publicação. O site público permanece servindo a última versão válida, e a falha fica visível como status no repositório (check/run com erro), permitindo correção imediata.

**Why this priority**: Um site público que pode ser sobrescrito por qualquer commit — inclusive quebrado — seria um retrocesso grave. O portão de qualidade (testes verdes) é parte inseparável do valor da feature.

**Independent Test**: Enviar um commit intencionalmente quebrado (teste falhando) e confirmar que a publicação NÃO ocorre, que o site público continua na última versão boa e que o status da execução aparece como falho no repositório.

**Acceptance Scenarios**:

1. **Given** um commit cuja suíte de testes falha, **When** a pipeline executa, **Then** a etapa de compilação/publicação não é alcançada e o site público permanece na última versão publicada com sucesso.
2. **Given** um commit que compila mas quebra os testes, **When** a pipeline termina, **Then** o resultado da execução fica claramente marcado como falho no repositório, sem afetar o site publicado.

---

### User Story 3 - Aplicação completa funcionando na URL pública (Priority: P2)

Qualquer visitante abre a URL do GitHub Pages em um navegador comum. O PyroLab carrega integralmente — cena 3D, timeline, biblioteca de fogos, áudio — funcionando exatamente como no ambiente local de desenvolvimento, mesmo o site sendo servido de um subcaminho do domínio (ex.: `usuario.github.io/nome-do-repositorio/`).

**Why this priority**: Publicar artefatos que não carregam corretamente no endereço real não entrega valor; a correção do comportamento em produção é condição de aceitação da publicação.

**Independent Test**: Abrir a URL pública em um navegador limpo e executar os fluxos principais (criar show, adicionar fogos, reproduzir); confirmar carregamento completo sem erros visíveis de recursos.

**Acceptance Scenarios**:

1. **Given** a URL pública do Pages, **When** aberta em navegador comum, **Then** todo o aplicativo carrega (recursos, scripts e estilos) e os fluxos principais funcionam sem erro.
2. **Given** o aplicativo servido de um subcaminho do domínio, **When** a página é carregada, **Then** nenhum recurso fica com caminho inválido (tela em branco ou recursos 404).

---

### User Story 4 - Reprocessamento manual sob demanda (Priority: P3)

Desenvolvedor precisa republicar o conteúdo atual sem enviar um commit novo (ex.: após habilitar o GitHub Pages no repositório, ou para recuperar-se de uma publicação malograda). Ele aciona a pipeline manualmente na interface do repositório, que repete o mesmo fluxo: testes → compilação → publicação.

**Why this priority**: Conveniência operacional importante, mas o fluxo automático (P1) já entrega o valor central; o gatilho manual é reforço.

**Independent Test**: Acionar a execução manual da pipeline na interface do repositório e confirmar que o fluxo completo (testes, compilação, publicação) roda normalmente.

**Acceptance Scenarios**:

1. **Given** nenhuma alteração nova no repositório, **When** o desenvolvedor dispara a pipeline manualmente, **Then** testes, compilação e publicação são executados do mesmo jeito que no gatilho automático.

---

### Edge Cases

- **Testes falham ou build quebra**: publicação abortada; site público permanece na última versão boa; status de falha visível no repositório.
- **Push em branch que não é a principal** (feature branches/PRs): nenhuma pipeline dispara (nem testes nem deploy); o fluxo automático vale apenas para `main`.
- **PUSHs consecutivos antes da primeira publicação terminar**: uma nova execução cancela a execução em andamento (latest-wins); o estado final publicado corresponde sempre ao commit mais recente processado com sucesso; execuções concorrentes não corrompem o site.
- **GitHub Pages ainda não habilitado no repositório**: a pipeline deve falhar com sinalização clara (e não publicar silenciosamente).
- **Timeout de build** (commit muito grande / infraestrutura lenta): a execução é marcada como falha e o site público não é alterado.
- **Publicação concluída com sucesso seguida de commit quebrado posterior**: site continua na última versão boa; nada é rebaixado nem apagado por falhas posteriores.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST disparar a pipeline de deploy automaticamente a cada push de commit na branch principal (`main`) do repositório.
- **FR-002**: A pipeline MUST executar a suíte completa de testes automatizados como primeira etapa de validação (após preparar o ambiente e os artefatos de fixture ignorados pelo git necessários aos testes, como o pacote estático `pyrolab-mcp.mjs`), e a compilação/publicação da aplicação web MUST ocorrer somente se os testes passarem.
- **FR-003**: A pipeline MUST compilar o projeto web (frontend TypeScript/Vite) em um bundle estático de HTML/JS/CSS — o artefato publicado é 100% estático, sem servidor aplicado.
- **FR-004**: A pipeline MUST publicar o bundle compilado no GitHub Pages do repositório, atualizando a URL pública com a nova versão.
- **FR-005**: Quando qualquer etapa da pipeline falhar (testes, compilação ou publicação), o site público MUST continuar servindo a última versão publicada com sucesso, e a falha MUST ficar visível como status da execução no repositório.
- **FR-006**: A aplicação publicada MUST funcionar integralmente na URL onde o GitHub Pages a serve (incluindo subcaminho de projeto): carregamento completo de recursos e fluxos principais operantes, sem erros de caminho inválido.
- **FR-007**: O sistema MUST permitir reexecução manual da pipeline sob demanda (gatilho manual na interface do repositório), repetindo o fluxo testes → compilação → publicação para o conteúdo atual.
- **FR-008**: A pipeline MUST manter o código do servidor MCP local (`src/mcp/`) fora do bundle JS/TS da aplicação web e sem execução no GitHub Pages (invariante existente: `tsconfig.json` exclui `src/mcp/`). Os arquivos estáticos de auto-instalação em `public/mcp/` (`install.md` e `pyrolab-mcp.mjs`), referenciados para download direto pela UI (`TopBar.ts`), permanecem disponíveis em `dist/mcp/` para preservar FR-006.
- **FR-009**: Branches que não sejam a principal (incluindo pull requests) MUST NÃO disparar a pipeline — nem testes nem deploy; toda execução automática vale apenas para `main`.

### Key Entities

- **Execução da pipeline**: cada disparo (automático ou manual), com branch/commit de origem, etapas (testes, compilação, publicação) e resultado final (sucesso/falha).
- **Artefato compilado**: bundle estático gerado a partir do código-fonte de um commit específico; é o que se publica.
- **Versão publicada**: estado atual do site na URL pública, sempre correspondente à última execução bem-sucedida.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Após um push com sucesso na branch principal, a versão mais recente está disponível na URL pública em até 10 minutos (tempo ponta a ponta da pipeline), sem nenhum passo manual.
- **SC-002**: 100% das publicações no site público são precedidas por execução completa e aprovada da suíte de testes; nenhuma publicação é tentada com testes falhando.
- **SC-003**: Com um commit quebrado enviado à branch principal, o site público permanece inalterado (última versão boa) em 100% dos casos, e a falha é visível no repositório no prazo da pipeline (< 10 min).
- **SC-004**: Ao abrir a URL pública em navegador limpo, o aplicativo carrega com zero erros de recursos e os fluxos principais (criar show, adicionar fogos, reproduzir) funcionam de ponta a ponta.
- **SC-005**: O ciclo completo "commit → versão no ar" exige zero intervenções manuais do desenvolvedor no fluxo normal.

## Assumptions

- A menção "projeto React" na descrição refere-se ao frontend web do PyroLab (Vite + TypeScript, sem React de fato); a "compilação em JS puro" é o build de produção existente (`npm run build`) que gera os arquivos estáticos.
- A branch principal do repositório é `main`; "main/master" foi interpretado como `main` (única branch de integração do projeto).
- O GitHub Pages está (ou será) habilitado no repositório com fonte "GitHub Actions"; o site é servido em subcaminho de projeto (`usuario.github.io/nome-do-repositorio/`).
- Não há domínio personalizado nesta fase; a URL pública é a padrão do GitHub.
- A suíte de testes existente (`npm test`) é a mesma executada pela pipeline; nenhum teste novo é criado por esta feature.
- As invariantes atuais do projeto (zero assets externos, renderização procedural, MCP fora do bundle web) permanecem válidas para o artefato publicado.