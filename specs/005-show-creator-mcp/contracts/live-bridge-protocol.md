# Contract: Optional Local Live Sync Bridge Protocol (`127.0.0.1`)

**Feature**: `005-show-creator-mcp` | **Transport**: HTTP/1.1 + Server-Sent Events (SSE) em loopback exclusivo (`127.0.0.1`) | **Date**: 2026-12-20

Este protocolo conecta opcionalmente uma aba aberta do PyroLab (100% client-side) ao servidor MCP rodando localmente na mesma máquina do usuário. Quando o usuário não ativa a conexão no planejador, **zero requisições** são realizadas pelo aplicativo web.

---

## 1. Endereço, Segurança e Pareamento

- **Bind estrito**: `127.0.0.1` apenas (nunca `0.0.0.0`, nunca acessível pela rede local ou internet).
- **Porta**: padrão `47821` (configurável via `PYROLAB_BRIDGE_PORT`; se ocupada, escolhe automaticamente porta livre via porta `0` do SO).
- **Código de pareamento (`pairingCode`)**: 6 caracteres aleatórios gerados via `crypto.randomBytes` no alfabeto sem ambiguidade `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (ex.: `K7M9P2`).
- **Autenticação obrigatória em todas as rotas**:
  - Rotas `POST` / `GET /ping`: cabeçalho `X-PyroLab-Token: <pairingCode>` (com comparação constante `crypto.timingSafeEqual`).
  - Rota SSE `GET /events?token=<pairingCode>`: query param `token` validado com `timingSafeEqual` (exigência da API nativa `EventSource` do navegador).
  - Requisições sem token ou com token inválido recebem `401 Unauthorized` com `{ "error": "INVALID_PAIRING_CODE" }` sem revelar nenhum dado de show.
- **CORS**:
  - Responde a `OPTIONS` preflight permitindo `GET, POST, OPTIONS` e cabeçalhos `Content-Type, X-PyroLab-Token`, refletindo `Access-Control-Allow-Origin: <Origin>` somente para origens HTTP/HTTPS válidas (ou `*` quando `Origin` ausente). A segurança efetiva é garantida pelo segredo `pairingCode` exigido em todas as operações.
- **Link de pareamento (`connectUrl`)**:
  - Formato: `<PYROLAB_APP_URL>/?mcpPort=<port>&mcpToken=<pairingCode>`.
  - Ao carregar com esses parâmetros, o cliente web **remove-os imediatamente da URL** (`history.replaceState`), pré-preenche os campos do popover discreto `MCP` e abre o popover pronto para o clique explícito do usuário em **"Conectar"**.

---

## 2. Endpoints HTTP / SSE

### 2.1 `GET /events?token=<PAIRING_CODE>` (Server-Sent Events)

Abre o canal persistente servidor MCP → navegador. Apenas **uma** aba ativa por sessão é mantida (se o usuário parear outra aba explicitamente com o código válido, a anterior recebe evento `session_replaced` e encerra limpa).

- **Headers de resposta**:
  - `Content-Type: text/event-stream; charset=utf-8`
  - `Cache-Control: no-cache, no-transform`
  - `Connection: keep-alive`
- **Heartbeat**: comentário SSE `: ping\n\n` a cada `15000ms`.
- **Eventos emitidos pelo servidor**:

1. `event: connected`
```json
{
  "protocolVersion": 1,
  "serverRevision": 3,
  "hasServerDraft": true
}
```

2. `event: show_update`
```json
{
  "requestId": "req-1734730001-1",
  "revision": 4,
  "fwBase64": "UFlGVwIAAAA...",
  "summaryLabel": "Gran finale adicionado"
}
```
- `fwBase64`: bytes exatos do arquivo `.fw` v2 produzidos por `encodeFwFile(project)` em Base64.
- Comportamento no cliente:
  - Se `appMode === 'play-show'`: **NÃO aplica** e envia `POST /ack` com `{ requestId, status: "rejected", reason: "play-show-active" }`.
  - Caso contrário: decodifica com `decodeFwFile()`, salva clone profundo do projeto atual na pilha de desfazer rápido (`lastAiUndoSnapshot`), carrega no `ShowStore` sem ecoar `POST /state` de volta, atualiza UI/engine, exibe toast discreto com botão **"Desfazer"** e envia `POST /ack` com `{ requestId, status: "applied", revision }`.

3. `event: preview_command`
```json
{
  "requestId": "req-1734730002-2",
  "action": "play_preview",
  "timeSec": 10.0
}
```
- Valores permitidos de `action`: `'seek' | 'play_preview' | 'pause_preview' | 'stop_preview'`.
- **Proibido**: qualquer comando para iniciar `play-show`.
- Comportamento no cliente:
  - Se `appMode === 'play-show'`: ignora e responde `POST /ack` com `{ requestId, status: "rejected", reason: "play-show-active" }`.
  - Se `appMode !== 'builder'`: ignora e responde `POST /ack` com `{ requestId, status: "rejected", reason: "not-in-builder-mode" }`.
  - Em `builder`: executa ação solicitada na `ShowPlayback` / `ShowStore`; se `play_preview` encontrar `AudioContext` suspenso, inicia reprodução visual normalmente, mostra toast discreto (*"Prévia iniciada pela IA — clique na tela para liberar o áudio."*) e reporta `audioNeedsGesture: true` no `POST /ack`.

4. `event: session_replaced`
```json
{
  "reason": "Outra aba do PyroLab conectou com o código de pareamento."
}
```

---

### 2.2 `POST /state` (Espelhamento Bidirecional Navegador → MCP)

Enviado pelo navegador:
1. Imediatamente após abrir o stream SSE (`event: connected`);
2. Após edições manuais do usuário na `ShowStore` (debounce de `150ms`), incluindo após clicar em **"Desfazer"**;
3. Em mudanças de modo (`builder` / `sandbox` / `play-show`) ou estado de reprodução (`playing` / `paused` / `stopped`).

- **Headers**: `Content-Type: application/json`, `X-PyroLab-Token: <PAIRING_CODE>`
- **Body**:
```json
{
  "reason": "manual_edit",
  "fwBase64": "UFlGVwIAAAA...",
  "mode": "builder",
  "playbackState": "stopped",
  "playheadSec": 12.5,
  "isDirty": true,
  "audioUnlocked": true,
  "includeProject": true
}
```
- `reason`: `'handshake' | 'manual_edit' | 'status'`
- `includeProject`: `true` quando o show foi modificado manualmente no navegador (`manual_edit`) ou no handshake inicial (`handshake`), `false` quando apenas status de modo/playback mudou (`status`, evitando retransmitir `.fw` desnecessariamente).
- **Resposta `200 OK`**:
```json
{
  "ok": true,
  "serverRevision": 5
}
```
- O servidor decodifica `fwBase64` com `decodeFwFile()` (garantindo validação CRC-32) e armazena sempre o último snapshot do navegador em `lastBrowserProject` (acessível via `pull_from_browser`):
  - Quando `reason === 'manual_edit'` e `includeProject === true`: atualiza imediatamente o rascunho ativo `McpShowSession`, mantendo a IA sempre alinhada com as edições manuais do usuário.
  - Quando `reason === 'handshake'` e `includeProject === true`: só popula `McpShowSession` se o rascunho do MCP ainda estiver vazio/intocado (`revision === 0` e `cues.length === 0`), **nunca sobrescrevendo** um show já criado pela IA antes de o usuário conectar uma aba vazia do navegador.

---

### 2.3 `POST /ack` (Confirmação de Comandos e Atualizações)

Enviado pelo navegador em resposta a `show_update` ou `preview_command` para que a ferramenta MCP aguarde (timeout curto de `3s`) e devolva feedback real para a IA.

- **Headers**: `Content-Type: application/json`, `X-PyroLab-Token: <PAIRING_CODE>`
- **Body**:
```json
{
  "requestId": "req-1734730001-1",
  "status": "applied",
  "reason": null,
  "mode": "builder",
  "playbackState": "playing",
  "playheadSec": 10.0,
  "audioNeedsGesture": false
}
```
- `status`: `'applied' | 'rejected' | 'error'`
- **Resposta `200 OK`**: `{ "ok": true }`

---

## 3. Garantias de Resiliência & Desconexão

1. **Zero rede por padrão**: Enquanto o usuário não clicar em **Conectar**, `McpBridgeClient` não instancia `EventSource` nem chama `fetch`.
2. **Falha ao conectar**: Se o servidor MCP não estiver rodando ou a porta/código falhar, o cliente volta para `disconnected` e exibe aviso claro lembrando que abrir/arrastar arquivos `.fw` funciona normalmente sem ponte.
3. **Queda inesperada**: Se o processo MCP for encerrado enquanto conectado, `EventSource` detecta erro, fecha a conexão sem loop infinito agressivo (máx 1 tentativa breve ou desconexão limpa com aviso discreto) e preserva **100%** do show atual na `ShowStore`.
4. **Limpeza de payload**: Limite máximo de corpo HTTP de `2 MB` (um show `.fw` com 2000 fogos ocupa ~120 KB em Base64), prevenindo abuso local de memória.
