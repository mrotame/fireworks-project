# Quickstart & Validation Guide: Ponto de Disparo Fixo e Profundidade em Cenários 3D

**Feature**: `010-launch-origin-depth`  
**Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Pré-requisitos e Comandos de Validação

```bash
# 1. Testes unitários (domínio puro, cascata de profundidade, .fw v1–v6 e MCP)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. Verificação de tipos e build do frontend web
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Verificação de tipos e build do servidor MCP local
PATH="$HOME/.local/node/bin:$PATH" npm run typecheck:mcp
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp

# 4. Subir servidor de desenvolvimento para validação visual e interativa
./dev.sh
```

---

## Cenários de Validação End-to-End

### 1. Padrão Automático por Cenário e Origem na Superfície 3D (US1, SC-001)
1. Abrir `http://localhost:5173` (inicia em **Fundo Preto**).
2. Adicionar fogos com subida (`Peony`, `Palm`, `Kamuro`) e `Mine`, reproduzir em **Play Preview** e confirmar que o comportamento clássico na borda inferior está 100% preservado (`660 cm` automático).
3. Trocar o cenário no dropdown superior para **Praia à Noite**.
4. Reproduzir os mesmos fogos e confirmar:
   - Todos os foguetes emergem diretamente da superfície do mar (`1500 cm` automático, além das ondas), com clarão sutil de morteiro na água — zero fogos saindo da borda inferior da tela.
   - `Mine` irrompe diretamente da superfície da água na mesma profundidade.
5. Ativar o **Modo Câmera 3D** e confirmar que **toda a HUD se recolhe** (barra superior, barra lateral e timeline somem, ficando apenas a pílula flutuante da câmera); girar 60°–90° para a lateral e verificar os fogos subindo verticalmente acima da linha de disparo no mar e explodindo sobre ela. Sair com `Esc` e confirmar restauração exata da HUD.

### 2. Menu Clássico `Arquivo ▾`, Configurações em `cm` (1:10) e Barra Tracejada Arrastável (US2, SC-002)
1. Clicar no botão dropdown clássico **`Arquivo ▾`** na barra superior e verificar os 5 comandos: `Novo`, `Abrir existente…`, `Salvar`, `Salvar como…` e `Configurações…`.
2. Abrir **Configurações…**:
   - Confirmar leitura da escala `1:10` (`250`–`5000 cm`).
   - Digitar `2500` cm e confirmar atualização imediata na pré-visualização.
   - Clicar em **Posicionar no palco (barra tracejada)**: confirmar recolhimento total da HUD, exibição da barra tracejada `- - - - - - - -` apoiada na superfície 3D do mar e barra flutuante compacta com leitura ao vivo em `cm`.
   - Arrastar a barra tracejada para mais perto (sobre a areia, ex.: `750 cm`) e para mais longe (alto-mar, ex.: `3500 cm`); testar `Cancelar (Esc)` (reverte para `2500 cm` e restaura a HUD) e repetir confirmando com `Concluir (Enter)`.

### 3. Múltiplas Camadas em Profundidades Distintas (US2, US3, SC-003)
1. Criar uma segunda camada (`Camada 2`) mantendo `Camada 2` herdando do projeto (`2500 cm`, mar aberto).
2. No cabeçalho da `Camada 1`, clicar no chip de profundidade (`Proj.`), digitar `920` cm (ou clicar em posicionar visualmente e arrastar a barra tracejada da `Camada 1` para a linha d'água/areia).
3. Colocar `Mine` e `Peony` na `Camada 1` e `Kamuro`/`Brocade` na `Camada 2` no mesmo instante.
4. Selecionar alternadamente um fogo da `Camada 1` e um da `Camada 2`: verificar que a guia tracejada e a alça `Base X%` acompanham a profundidade exata da camada selecionada e que arrastar `Base X%` altera apenas a posição horizontal (4%–96% cobrindo toda a largura da cena).
5. Girar com o **Modo Câmera 3D** para visão lateral e reproduzir: confirmar dois planos reais de disparo (areia/costa na frente + mar atrás).
6. Acionar **Herdar do projeto** na `Camada 1` e confirmar retorno imediato à profundidade do projeto.

### 4. Escala Visual Compensada Suave, Reflexos, Áudio e Play Show Limpo (US4, SC-004, SC-005)
1. Comparar a mesma bomba (mesma seed) em `920 cm`, `1500 cm` e `4500 cm` em **Praia à Noite**:
   - Confirmar saída progressivamente mais próxima ao horizonte, reflexos no mar deslocados e leve atraso/suavização do som.
   - Confirmar que mesmo em `4500 cm`–`5000 cm` a explosão permanece grandiosa e bem legível no céu.
2. Iniciar **Play Show** em tela cheia e confirmar **zero** barras tracejadas ou guias visuais de edição sobre o mar/praia.

### 5. Modo Teste, Persistência `.fw` v6 / Retrocompatibilidade v1–v5 e MCP (US5, SC-005)
1. Entrar no **Modo Teste** com **Praia à Noite** e confirmar que disparos sobre o mar respeitam a profundidade do projeto (e que ativar Câmera 3D no Modo Teste também recolhe toda a HUD).
2. Salvar via `Arquivo ▾ → Salvar` e `Arquivo ▾ → Salvar como…`; reabrir o arquivo `.fw` v6 gerado e confirmar restauração exata de `settings.launchDepthCm` e `layer.launchDepthCm`.
3. Abrir um arquivo `.fw` legado (v1–v5) e confirmar abertura sem erros com projeto em modo automático e camadas herdando do projeto.
4. Validar via testes automatizados (`npm test`) e/ou sessão MCP (`get_pyrolab_catalog`, `create_show`, `update_show_settings`, `manage_layer` com `set_launch_depth`, `inspect_show`, `save_fw_show` / `open_fw_show`).

## Referências
- Modelo de dados e layout binário `.fw` v6: [data-model.md](./data-model.md)
- Contrato de domínio puro: [contracts/launch-depth-domain.md](./contracts/launch-depth-domain.md)
- Contrato de UI, barra tracejada e renderer: [contracts/ui-and-renderer.md](./contracts/ui-and-renderer.md)
- Contrato de ferramentas MCP: [contracts/mcp-tools.md](./contracts/mcp-tools.md)
