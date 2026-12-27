# PyroLab MCP — Criação Assistida de Shows Pirotécnicos por IA

O **PyroLab MCP** permite que qualquer assistente de IA compatível com o **Model Context Protocol (MCP)** projete, componha, inspecione, diagnostique e edite shows pirotécnicos personalizados compatíveis com os formatos nativos `.fw`/`.fwc` do PyroLab — mantendo o aplicativo web **100% client-side, estático e offline**.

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

### Fluxo A — Arquivos `.fw`/`.fwc` Locais (100% Offline / Universal)

- Peça à IA para criar um show (ex.: *"Crie um show de 45s na Praia à Noite com minas na beira-mar a 920 cm, atos principais a 1600 cm e gran finale em alto-mar a 2800 cm"*).
- A IA consulta o catálogo (17 tipos de fogos, 11 paletas de cor, cenários 3D `black` / `night-beach`, câmera 3D, limites de trajetória `launchX`/`launchAngleDeg`, balanço lateral `swayIntensity`, profundidade de disparo e de explosão em `cm` na escala `1:10` de `250` a `100000 cm`, incluindo horizonte e lançamentos atrás da curvatura da Terra, e escala manual de explosão por fogo de `25%` a `400%` com padrão `100%`), monta camadas temáticas com profundidades próprias opcionais (`manage_layer` `action="set_launch_depth"`/`"set_burst_depth"` ou `layerLaunchDepthCm` em `compose_choreography`) e faixas livres de sobreposição, roda `diagnose_show` para checar qualidade coreográfica e **pergunta onde salvar** antes de gravar o arquivo `.fw` (leve) ou `.fwc` (completo, autocontido) v12.
- **Segurança de disco**: leitura e escrita são estritamente limitadas às extensões `.fw`/`.fwc`, exigem destino explícito e recusam sobrescrever arquivos existentes sem confirmação explícita (`overwrite: true`).
- Abra o arquivo no PyroLab pelo menu **`Arquivo ▾` → `Abrir existente…`** ou **arrastando e soltando o arquivo `.fw`/`.fwc` diretamente sobre a janela do planejador**.
- Também é possível pedir à IA para abrir qualquer show existente (`.fw` v1 a v12 ou `.fwc`) e ajustar apenas partes específicas — incluindo cenário 3D, pose de câmera, profundidade padrão do projeto (`update_show_settings.launchDepthCm`/`burstDepthCm`, ou `null` para automático do cenário), profundidade individual por camada (`manage_layer` `set_launch_depth`/`set_burst_depth`, ou `null` para herdar do projeto), escala manual de explosão por fogo (`explosionScalePct`, ou `null` para restaurar 100%), ponto de partida horizontal, ângulo de disparo (`-60°..+60°`) e balanço lateral (`0..1`) — preservando 100% do restante.
- **Música no show (`manage_audio`)**: importe faixas de um caminho no servidor MCP (`import_asset` — a duração é medida offline pelos parsers estruturais; o agente nunca a informa), crie uma camada de áudio (`manage_layer` com `kind: "audio"`) e posicione blocos com trims (`add_cue`, `move_cue`, `resize_trim`, `remove_cue`). Para preservar o áudio no arquivo, salve como `.fwc` (completo/autocontido); o `.fw` leve não embute músicas.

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

- **20 Tools**: `get_pyrolab_catalog`, `create_show`, `open_fw_show`, `save_fw_show`, `update_show_settings`, `manage_layer`, `duplicate_layer`, `manage_track`, `manage_audio`, `add_cues`, `update_cues`, `remove_cues`, `compose_choreography`, `inspect_show`, `diagnose_show`, `get_heatmap`, `get_live_bridge_status`, `sync_to_browser`, `pull_from_browser`, `control_browser_preview`.
- **2 Resources**: `pyrolab://catalog`, `pyrolab://show/current`.
- **1 Prompt guiado**: `create_custom_fireworks_show`.
