# Contract: MCP Tools & Resources Parity (`src/mcp/*`)

**Feature**: `010-launch-origin-depth`  
**Scope**: `src/show/FireworkCatalog.ts`, `src/show/ShowDiagnostics.ts`, `src/mcp/ShowSession.ts`, `src/mcp/createMcpServer.ts`.

## 1. `get_pyrolab_catalog` & `pyrolab://catalog`

Adiciona em `scenarios[]`:
```json
{
  "id": "night-beach",
  "name": "Praia à Noite",
  "includesWaterSurface": true,
  "hasAmbientAnimation": true,
  "hasTerrainSurface": true,
  "defaultLaunchDepthCm": 1500
}
```

Adiciona em `limits.launchDepthCm`:
```json
{
  "min": 250,
  "max": 5000,
  "unit": "cm",
  "scaleRatio": "1:10 (1 cm configurado = 10 cm no cenário 3D)",
  "defaultsByScenario": {
    "black": 660,
    "night-beach": 1500
  },
  "landmarks": [
    { "label": "Areia próxima", "depthCm": 450 },
    { "label": "Clássico (Fundo Preto)", "depthCm": 660 },
    { "label": "Linha d'água (Praia à Noite)", "depthCm": 920 },
    { "label": "Mar próximo (padrão Praia)", "depthCm": 1500 },
    { "label": "Mar aberto", "depthCm": 2500 },
    { "label": "Alto-mar distante", "depthCm": 4500 }
  ]
}
```

---

## 2. `create_show`

`settings` aceita novo campo opcional:
- `launchDepthCm?: number` (`250..5000`, escala 1:10; omitir = modo automático do cenário).

Validação:
- Rejeita valores não finitos ou fora de `[250, 5000]` com `McpDomainError('INVALID_INPUT', ...)`.

---

## 3. `update_show_settings`

Input aceita novo campo opcional:
- `launchDepthCm?: number | null` — número em `[250, 5000]` fixa a profundidade padrão do projeto em `cm` (escala 1:10); `null` restaura o modo automático do cenário (`660 cm` em `black`, `1500 cm` em `night-beach`).

Resposta inclui:
```json
{
  "revision": 4,
  "settings": { "scenario": "night-beach", "launchDepthCm": 2200, "..." : "..." },
  "launchDepth": {
    "mode": "fixed",
    "configuredCm": 2200,
    "effectiveCm": 2200,
    "worldZ": -154,
    "worldDistanceM": 220,
    "visualScale": 2.38,
    "usesClassicScreenBase": false
  }
}
```

---

## 4. `manage_layer`

Estende `action` enum com **`set_launch_depth`**:
- `action`: `'create' | 'rename' | 'set_visibility' | 'set_collapsed' | 'set_launch_depth' | 'remove'`
- Novo parâmetro opcional `launchDepthCm?: number | null`:
  - Em `action: 'create'`: número opcional em `[250, 5000]` define override inicial da camada; omitir ou `null` cria herdando do projeto.
  - Em `action: 'set_launch_depth'`: obrigatório informar `layerId` e `launchDepthCm` (`number` em `[250, 5000]` para fixar profundidade própria, ou `null` para voltar a herdar do projeto).

Resposta retorna `layer` atualizado junto com `launchDepth: ResolvedLayerLaunchDepth`.

---

## 5. `compose_choreography`

Aceita o campo opcional `layerLaunchDepthCm?: number | null` (`250..5000`, escala 1:10):
- Quando informado junto com uma nova camada (`layerName`) ou camada existente (`layerId`), aplica essa profundidade própria à camada alvo (ou `null` para herdar do projeto), permitindo compor atos em planos distintos (ex.: ondas de `mine` a `920 cm` na beira-mar + `finale` a `2600 cm` em alto-mar) em uma única chamada.

---

## 6. `inspect_show` & `pyrolab://show/current`

- Nível raiz adiciona `launchDepth: ResolvedProjectLaunchDepth`.
- Cada objeto em `layers[]` adiciona `launchDepth: ResolvedLayerLaunchDepth` (`mode: 'inherit' | 'fixed'`, `source: 'layer' | 'project' | 'scenario-default'`, `configuredCm`, `effectiveCm`, `worldZ`, `worldDistanceM`, `visualScale`).

---

## 7. `open_fw_show`, `save_fw_show`, Prompt Guiado & Ponte ao Vivo (`sync_to_browser` / `pull_from_browser`)

- `open_fw_show` lê `.fw` v1–v6 preservando `launchDepthCm` de projeto e camadas em v6 e defaulting para automático/herdar em v1–v5.
- `save_fw_show` grava `.fw` v6 com integridade CRC-32.
- `sync_to_browser` / `pull_from_browser` transportam o `.fw` v6 diretamente, mantendo sincronização bidirecional imediata entre agente MCP e navegador.
- O prompt guiado `create_custom_fireworks_show` e `compositionGuidelines` do catálogo documentam o uso de `launchDepthCm` (projeto e camada em escala 1:10).
- O build final recompila o bundle autossuficiente `dist-mcp/index.mjs` e `public/mcp/pyrolab-mcp.mjs` (`npm run typecheck:mcp && npm run build:mcp`).
