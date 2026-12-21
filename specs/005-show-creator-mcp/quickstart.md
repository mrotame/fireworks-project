# Quickstart & Validation Guide: PyroLab MCP

**Feature**: `005-show-creator-mcp` | **Date**: 2026-12-20

Guia prático para construir, configurar em um cliente de IA compatível com MCP e validar ponta a ponta os dois fluxos suportados (arquivos `.fw` e sincronização ao vivo opcional) mantendo o PyroLab 100% client-side.

---

## Pré-requisitos

- Node.js `>= 20` (nesta máquina Linux, instalado em `~/.local/node/bin`)
- Dependências do projeto instaladas (`PATH="$HOME/.local/node/bin:$PATH" npm install`)

---

## 1. Build e Testes Automatizados

```bash
# 1. Rodar toda a suíte de testes unitários e de integração (domínio + MCP + ponte local)
PATH="$HOME/.local/node/bin:$PATH" npm test

# 2. Compilar o aplicativo web 100% client-side (dist/)
PATH="$HOME/.local/node/bin:$PATH" npm run build

# 3. Compilar o servidor MCP local (dist-mcp/index.mjs)
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp
```

**Resultado esperado**:
- `npm test`: 100% dos testes passando (incluindo catálogo, compositores coreográficos, diagnóstico de qualidade, ferramentas MCP, proteção de arquivos `.fw` e ponte HTTP+SSE local).
- `npm run build`: zero erros TypeScript e bundle web `dist/` completamente livre de código Node.js/MCP.
- `npm run build:mcp`: gera `dist-mcp/index.mjs` executável via Node.js.

---

## 2. Configuração em Clientes de IA (Claude Desktop, Cursor, Antigravity, etc.)

Adicione o servidor MCP `pyrolab` à configuração de servidores MCP do seu cliente apontando para `./mcp.sh` (ou diretamente para `node` + `dist-mcp/index.mjs`):

```json
{
  "mcpServers": {
    "pyrolab": {
      "command": "/home/otame/dev/fireworks-project/mcp.sh",
      "env": {
        "PYROLAB_APP_URL": "http://localhost:5173"
      }
    }
  }
}
```

> Em sistemas onde `node` já está no `PATH` global, também é possível usar `"command": "node"` e `"args": ["/caminho/para/fireworks-project/dist-mcp/index.mjs"]`.

---

## 3. Cenários de Validação Ponta a Ponta

### Cenário A — Criação de Show em Arquivo `.fw` e Drag-and-Drop (100% Offline / Client-Side)

1. Inicie o PyroLab web com `./dev.sh` (ou abra o build estático `npm run preview`).
2. Verifique na aba Network do navegador que **zero requisições de rede** são disparadas para qualquer servidor MCP (sincronização ao vivo desligada por padrão).
3. No cliente de IA conectado ao MCP `pyrolab`, peça:
   > *"Crie um show de 45 segundos em dourado e azul com abertura de minas em leque, meio calmo com salgueiros em câmera lenta e um gran finale intenso. Faça o diagnóstico de qualidade antes de salvar."*
4. Verifique que a IA:
   - Consulta o catálogo (`get_pyrolab_catalog`), cria o show (`create_show`), usa compositores (`compose_choreography`) e fogos customizados (`add_cues`), executa `diagnose_show` e **pergunta onde salvar** antes de chamar `save_fw_show`.
5. Informe um caminho `.fw` (ex.: `/tmp/show-teste.fw`). Verifique que o arquivo é salvo com sucesso e que uma nova tentativa sem `overwrite: true` sobre o mesmo caminho é recusada com aviso seguro.
6. Arraste `/tmp/show-teste.fw` sobre a janela do PyroLab (ou clique em **Abrir .fw**).
7. Confirme que:
   - Todas as camadas, faixas (sem sobreposição), cores, posições e tempos customizados aparecem intactos na timeline;
   - `Play Preview` e `Play Show` reproduzem a coreografia fielmente.

### Cenário B — Edição Iterativa de Show `.fw` Existente

1. No PyroLab, edite manualmente o show (renomeie uma camada, oculte uma camada com o ícone de olho, ajuste o pico de explosão de um fogo) e salve em `.fw`.
2. Peça à IA para abrir esse arquivo (`open_fw_show`), diagnosticar (`diagnose_show` — deve alertar sobre a camada oculta contendo fogos), adicionar uma camada nova e ativar `loopShow` e `waterEnabled`, salvando em um novo `.fw`.
3. Reabra no PyroLab e confirme que **100%** dos atributos não tocados (nomes, estado oculto/recolhido, tempos customizados) foram preservados.

### Cenário C — Sincronização ao Vivo Opcional, Pareamento e Desfazer Rápido

1. Peça à IA: *"Quero conectar o PyroLab ao vivo."*
2. A IA chama `get_live_bridge_status` e informa o código curto de pareamento (ex.: `K7M9P2`) e o link pronto de conexão local.
3. No PyroLab aberto, clique no botão discreto **MCP** na barra superior, digite o código (ou abra o link de conexão — observe que os parâmetros somem da barra de endereço imediatamente e o popover abre pré-preenchido aguardando clique em **Conectar**) e clique em **Conectar**.
4. Peça à IA para alterar as cores de uma camada e enviar ao vivo (`sync_to_browser`):
   - A timeline atualiza em `< 1s` e exibe toast com botão **Desfazer**.
5. Faça um ajuste manual no planejador (ex.: arraste um bloco de fogo ou mude o título) e peça à IA *"inspecione o show atual e adicione 3 corações no final"*:
   - O ajuste manual foi espelhado automaticamente para o MCP e preservado na atualização seguinte.
6. Clique em **Desfazer** no toast (ou no popover **MCP**) e confirme que o estado anterior é restaurado e espelhado de volta ao MCP.
7. Peça à IA para pré-visualizar o trecho a partir de `10s` (`control_browser_preview`):
   - O planejador move o cursor e inicia `Play Preview`.
8. Inicie **Play Show** em tela cheia no PyroLab e tente enviar uma atualização ou comando via IA:
   - O `Play Show` **não é interrompido** e o MCP recebe rejeição segura (`play-show-active`).
9. Clique em **Desconectar** no popover **MCP** e confirme que o show permanece 100% intacto e salvável em `.fw`.

---

### Cenário D — Auto-Instalação Assistida por Prompt/Link (`/mcp/install.md` e `/mcp/pyrolab-mcp.mjs`)

1. No PyroLab servido estaticamente (`./dev.sh` ou `npm run preview`), abra o popover discreto **MCP** na barra superior e acesse a seção **"Instalar via IA"**.
2. Clique em **"Copiar prompt para IA"** e confirme que o texto copiado referencia `${origin}/mcp/install.md` e `${origin}/mcp/pyrolab-mcp.mjs`.
3. Copie `public/mcp/pyrolab-mcp.mjs` para um diretório temporário completamente fora do repositório (ex.: `/tmp/pyrolab-standalone-test/pyrolab-mcp.mjs`, sem nenhum `node_modules` ao lado).
4. Execute-o isoladamente em modo `stdio` (`node /tmp/pyrolab-standalone-test/pyrolab-mcp.mjs`) e em modo HTTP local (`node /tmp/pyrolab-standalone-test/pyrolab-mcp.mjs --http --port 47822`) verificando que:
   - Inicia sem precisar de `npm install` nem acesso ao repositório;
   - Responde a `tools/list` e `get_pyrolab_catalog` em ambos os transportes (`stdio` e `http://127.0.0.1:47822/mcp`).

---

## Referências

- Contratos de ferramentas MCP: [contracts/mcp-tools.md](./contracts/mcp-tools.md)
- Protocolo da ponte local HTTP+SSE: [contracts/live-bridge-protocol.md](./contracts/live-bridge-protocol.md)
- Modelo de dados e regras de diagnóstico: [data-model.md](./data-model.md)
