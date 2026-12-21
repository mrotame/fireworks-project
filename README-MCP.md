# PyroLab MCP — Criação Assistida de Shows Pirotécnicos por IA

O **PyroLab MCP** permite que qualquer assistente de IA compatível com o **Model Context Protocol (MCP)** projete, componha, inspecione, diagnostique e edite shows pirotécnicos personalizados compatíveis com o formato nativo `.fw` do PyroLab — mantendo o aplicativo web **100% client-side, estático e offline**.

---

## 1. Instalação Rápida em 1 Clique (Via Prompt para IA)

Se você está usando o PyroLab no navegador (local ou hospedado estaticamente):

1. Clique no botão discreto **MCP** na barra superior do planejador.
2. Na seção **Instalar via IA**, clique em **Copiar prompt para IA**.
3. Cole o prompt no seu agente de IA local (Claude Code, Antigravity, Cursor, Windsurf, etc.).
4. O próprio agente lê `/mcp/install.md`, baixa o pacote único autossuficiente `/mcp/pyrolab-mcp.mjs` (sem `git clone` e sem `npm install`), registra o servidor e valida consultando `get_pyrolab_catalog`.

---

## 2. Configuração Manual em Clientes MCP

### Requisito

- Node.js `>= 20`

### Modo Padrão: `stdio` (Recomendado)

#### Usando o repositório local

```bash
PATH="$HOME/.local/node/bin:$PATH" npm run build:mcp
```

Adicione à configuração de servidores MCP do seu cliente (Claude Desktop, Cursor, Antigravity, Windsurf, VS Code, Claude Code):

```json
{
  "mcpServers": {
    "pyrolab": {
      "command": "/caminho/absoluto/para/fireworks-project/mcp.sh",
      "env": {
        "PYROLAB_APP_URL": "http://localhost:5173"
      }
    }
  }
}
```

#### Usando o pacote único autossuficiente (`pyrolab-mcp.mjs`)

```json
{
  "mcpServers": {
    "pyrolab": {
      "command": "node",
      "args": ["/caminho/absoluto/para/pyrolab-mcp.mjs"],
      "env": {
        "PYROLAB_APP_URL": "http://localhost:5173"
      }
    }
  }
}
```

### Modo Opcional: HTTP Local (`--http` em `127.0.0.1`)

Para clientes MCP que preferem conectar por endereço HTTP local (restrito exclusivamente ao seu computador):

```bash
node /caminho/para/pyrolab-mcp.mjs --http --port 47822
```

Endpoint MCP Streamable HTTP:

```text
http://127.0.0.1:47822/mcp
```

---

## 3. Dois Fluxos de Trabalho Complementares

### Fluxo A — Arquivos `.fw` Locais (100% Offline / Universal)

- Peça à IA para criar um show (ex.: *"Crie um show de 45s em dourado e azul com abertura em leque, meio calmo de salgueiros em câmera lenta e gran finale épico"*).
- A IA consulta o catálogo (17 tipos de fogos, 11 paletas de cor, limites de trajetória `launchX`/`launchAngleDeg` e balanço lateral `swayIntensity`), monta camadas temáticas com faixas livres de sobreposição (ou aloca automaticamente na primeira faixa livre da primeira camada visível quando omitido), roda `diagnose_show` para checar qualidade coreográfica e **pergunta onde salvar** antes de gravar o arquivo `.fw` v4.
- **Segurança de disco**: leitura e escrita são estritamente limitadas à extensão `.fw`, exigem destino explícito e recusam sobrescrever arquivos existentes sem confirmação explícita (`overwrite: true`).
- Abra o arquivo no PyroLab clicando em **Abrir .fw** ou **arrastando e soltando o arquivo `.fw` diretamente sobre a janela do planejador**.
- Também é possível pedir à IA para abrir qualquer `.fw` existente (v1, v2, v3 ou v4) e ajustar apenas partes específicas — incluindo ponto de partida na base, ângulo de disparo (`-60°..+60°`), balanço lateral (`0..1`) ou restauração para modo automático pela seed via `null` — preservando 100% do restante.

### Fluxo B — Sincronização ao Vivo Opcional (`127.0.0.1`)

Desligada por padrão (zero chamadas de rede quando desconectado). Quando quiser cocriar ao vivo com a aba aberta:

1. Peça à IA: *"Quero conectar o PyroLab ao vivo."*
2. A IA aciona `get_live_bridge_status` e mostra o **código curto de pareamento** (6 caracteres) e um link pronto de conexão local.
3. No PyroLab, clique em **MCP** na barra superior, digite o código (ou abra o link — os parâmetros são removidos da barra de endereços imediatamente) e clique em **Conectar**.
4. **Sincronização bidirecional + Desfazer rápido**:
   - Edições manuais feitas no planejador são espelhadas continuamente para o MCP.
   - Atualizações enviadas pela IA (`sync_to_browser`) aparecem ao vivo em `< 1s` e oferecem botão imediato **Desfazer** no toast e no popover **MCP**.
   - A IA pode controlar apenas **Play Preview** (`seek`, `play_preview`, `pause_preview`, `stop_preview`). Apresentações em tela cheia (**Play Show**) são protegidas e nunca são iniciadas nem interrompidas remotamente.
   - Ao desconectar, 100% do show permanece intacto no planejador.

---

## 4. Superfície MCP Exposta

- **17 Tools**: `get_pyrolab_catalog`, `create_show`, `open_fw_show`, `save_fw_show`, `update_show_settings`, `manage_layer`, `manage_track`, `add_cues`, `update_cues`, `remove_cues`, `compose_choreography`, `inspect_show`, `diagnose_show`, `get_live_bridge_status`, `sync_to_browser`, `pull_from_browser`, `control_browser_preview`.
- **2 Resources**: `pyrolab://catalog`, `pyrolab://show/current`.
- **1 Prompt guiado**: `create_custom_fireworks_show`.
