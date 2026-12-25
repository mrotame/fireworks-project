# PyroLab MCP — Guia de Auto-Instalação (Agentes de IA & Manual)

Este guia estático explica como instalar, configurar e validar o servidor **PyroLab MCP** localmente na máquina do usuário, mantendo o aplicativo web PyroLab **100% client-side e estático**.

- **Pacote único autossuficiente (zero `npm install`, zero clone do repositório)**: `/mcp/pyrolab-mcp.mjs`
- **Requisito mínimo**: Node.js `>= 20`
- **Transportes suportados**:
  - **Padrão (`stdio`)**: processo local direto (recomendado para Claude Desktop, Claude Code, Cursor, Antigravity, Windsurf, VS Code).
  - **Opcional (`--http`)**: Streamable HTTP estritamente local em `http://127.0.0.1:47822/mcp` (nunca exposto na rede).

---

## Instruções para Agentes de IA (Auto-Instalação)

Se você é um agente de IA com acesso a terminal/arquivos locais, execute os passos abaixo usando a mesma origem (`<SITE_ORIGIN>`) de onde você leu este arquivo:

### Passo 1 — Baixar o pacote autossuficiente para uma pasta local dedicada

```bash
mkdir -p "$HOME/.pyrolab-mcp"
curl -fsSL "<SITE_ORIGIN>/mcp/pyrolab-mcp.mjs" -o "$HOME/.pyrolab-mcp/pyrolab-mcp.mjs"
chmod +x "$HOME/.pyrolab-mcp/pyrolab-mcp.mjs"
```

Verifique rapidamente se o Node.js `>= 20` executa o pacote:

```bash
node -v
node "$HOME/.pyrolab-mcp/pyrolab-mcp.mjs" --help
```

### Passo 2 — Registrar o servidor MCP na configuração do seu cliente/agente

#### Opção A (Recomendada) — Transporte `stdio` (processo local)

Adicione a entrada `pyrolab` no arquivo de configuração `mcpServers` do seu cliente (Claude Desktop, Cursor, Antigravity, Windsurf, Claude Code, VS Code):

```json
{
  "mcpServers": {
    "pyrolab": {
      "command": "node",
      "args": ["<HOME_ABSOLUTO>/.pyrolab-mcp/pyrolab-mcp.mjs"],
      "env": {
        "PYROLAB_APP_URL": "<SITE_ORIGIN>"
      }
    }
  }
}
```

#### Opção B (Opcional) — Transporte HTTP local (`--http` em `127.0.0.1`)

Para agentes ou clientes que se conectam a servidores MCP via URL HTTP local:

```bash
node "$HOME/.pyrolab-mcp/pyrolab-mcp.mjs" --http --port 47822
```

E aponte o cliente MCP para a URL local:

```text
http://127.0.0.1:47822/mcp
```

### Passo 3 — Validar a instalação

1. Recarregue ou reconecte o cliente MCP.
2. Chame a ferramenta **`get_pyrolab_catalog`** e confirme que ela retorna os **17 tipos de fogos** e **11 paletas de cor** do PyroLab.
3. Avise o usuário que o PyroLab MCP está instalado e pronto para criar shows personalizados!

---

## Boas Práticas ao Criar Shows com o PyroLab MCP

- **Fluxo universal em arquivo `.fw`/`.fwc` (100% offline)**:
  - Antes de chamar `save_fw_show`, **sempre pergunte ao usuário** em qual pasta e com qual nome ele deseja salvar, e qual formato: `.fw` (leve — metadados sem áudio) ou `.fwc` (completo/autocontido — preserva as músicas do show).
  - O MCP só aceita as extensões `.fw` e `.fwc` e nunca sobrescreve um arquivo existente sem `overwrite: true` confirmado pelo usuário.
  - O usuário pode abrir o show clicando em **Arquivo ▾ → Abrir existente…** ou arrastando o arquivo (`.fw` ou `.fwc`) diretamente sobre a janela do PyroLab.
- **Música no show (`manage_audio`)**:
  - Importe faixas de um caminho no servidor MCP com `manage_audio` (`action: "import_asset"`) — a duração é medida offline pelos parsers estruturais, nunca informada pelo agente.
  - Crie uma camada de áudio com `manage_layer` (`action: "create"`, `kind: "audio"`) e posicione blocos com trims (`add_cue`, `move_cue`, `resize_trim`, `remove_cue`).
  - Para o arquivo final preservar o áudio, salve como `.fwc`; o `.fw` leve não embute músicas.
- **Sincronização ao vivo opcional (`127.0.0.1`)**:
  - Chame `get_live_bridge_status` para obter o código curto de pareamento (6 caracteres) e o link pronto de conexão local.
  - O usuário clica no botão discreto **MCP** na barra superior do PyroLab e informa o código para conectar.
  - Com a aba conectada, use `sync_to_browser`, `pull_from_browser` e `control_browser_preview` (restrito a `Play Preview`; nunca inicia ou interrompe `Play Show`).

---

## Fallback Manual (se o agente não tiver acesso a terminal)

Se o seu agente de IA não puder executar comandos no seu computador, você pode concluir em 2 passos:

1. Baixe o arquivo `<SITE_ORIGIN>/mcp/pyrolab-mcp.mjs` (ou clique em **Baixar pacote (.mjs)** no popover **MCP** do PyroLab) e salve em uma pasta fixa (ex.: `~/.pyrolab-mcp/pyrolab-mcp.mjs` ou `C:\Users\<voce>\.pyrolab-mcp\pyrolab-mcp.mjs`).
2. Cole o trecho abaixo na configuração de servidores MCP do seu aplicativo de IA ajustando o caminho do arquivo:

```json
{
  "mcpServers": {
    "pyrolab": {
      "command": "node",
      "args": ["/caminho/absoluto/para/pyrolab-mcp.mjs"]
    }
  }
}
```
