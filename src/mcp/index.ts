#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createPyroLabMcpServer } from './createMcpServer';
import { LiveBridgeServer } from './LiveBridgeServer';
import { McpShowSession } from './ShowSession';

const DEFAULT_HTTP_PORT = 47822;
const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024;

interface CliOptions {
  httpMode: boolean;
  httpPort: number;
  showHelp: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  let httpMode = false;
  let showHelp = false;
  const envPort = process.env.PYROLAB_MCP_PORT
    ? Number(process.env.PYROLAB_MCP_PORT)
    : NaN;
  let httpPort =
    Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535
      ? envPort
      : DEFAULT_HTTP_PORT;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--http') {
      httpMode = true;
    } else if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--port' && i + 1 < argv.length) {
      const parsed = Number(argv[++i]);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
        httpPort = parsed;
      }
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
        httpPort = parsed;
      }
    }
  }

  return { httpMode, httpPort, showHelp };
}

function printHelp(): void {
  const help = [
    'PyroLab MCP Server (100% local)',
    '',
    'Uso:',
    '  node pyrolab-mcp.mjs                  Inicia em modo padrão stdio (para Claude, Cursor, Antigravity, etc.)',
    '  node pyrolab-mcp.mjs --http           Inicia endpoint Streamable HTTP local em http://127.0.0.1:47822/mcp',
    '  node pyrolab-mcp.mjs --http --port N  Define porta HTTP local (ou env PYROLAB_MCP_PORT)',
    '',
    'Variáveis de ambiente opcionais:',
    '  PYROLAB_APP_URL      URL base do PyroLab web para link de pareamento (padrão: http://localhost:5173)',
    '  PYROLAB_BRIDGE_PORT  Porta da ponte live 127.0.0.1 (padrão: 47821)',
    '  PYROLAB_MCP_PORT     Porta do modo --http em 127.0.0.1 (padrão: 47822)',
  ].join('\n');
  console.error(help);
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_HTTP_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function runStdioMode(): Promise<void> {
  const { server, liveBridge } = createPyroLabMcpServer();
  const transport = new StdioServerTransport();

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await liveBridge.close();
    } catch {
      // Ignore
    }
    try {
      await server.close();
    } catch {
      // Ignore
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await server.connect(transport);
}

async function runHttpMode(port: number): Promise<void> {
  const sharedSession = new McpShowSession();
  const sharedBridge = new LiveBridgeServer(sharedSession);
  const transports = new Map<string, StreamableHTTPServerTransport>();

  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/health') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: true,
          service: 'pyrolab-mcp',
          transport: 'streamable-http',
          host: '127.0.0.1',
          endpoint: '/mcp',
        })
      );
      return;
    }

    if (url.pathname !== '/mcp') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'NOT_FOUND', hint: 'Use /mcp' }));
      return;
    }

    const sessionIdHeader = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(sessionIdHeader)
      ? sessionIdHeader[0]
      : sessionIdHeader;

    try {
      if (req.method === 'POST') {
        const parsedBody = await readJsonBody(req);

        let transport: StreamableHTTPServerTransport | undefined;
        if (sessionId && transports.has(sessionId)) {
          transport = transports.get(sessionId);
        } else if (!sessionId && isInitializeRequest(parsedBody)) {
          const newTransport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (sid) => {
              transports.set(sid, newTransport);
            },
          });
          newTransport.onclose = () => {
            if (newTransport.sessionId) {
              transports.delete(newTransport.sessionId);
            }
          };
          const { server } = createPyroLabMcpServer({
            session: sharedSession,
            liveBridge: sharedBridge,
          });
          await server.connect(newTransport);
          transport = newTransport;
        } else {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32000,
                message: 'Sessão MCP inválida ou não inicializada.',
              },
              id: null,
            })
          );
          return;
        }

        await transport!.handleRequest(req, res, parsedBody);
        return;
      }

      if (req.method === 'GET' || req.method === 'DELETE') {
        if (!sessionId || !transports.has(sessionId)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: 'INVALID_SESSION',
              message: 'Cabeçalho mcp-session-id ausente ou desconhecido.',
            })
          );
          return;
        }
        const transport = transports.get(sessionId)!;
        await transport.handleRequest(req, res);
        return;
      }

      res.statusCode = 405;
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: {
              code: -32603,
              message: err instanceof Error ? err.message : 'Internal server error',
            },
            id: null,
          })
        );
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '127.0.0.1', () => {
      httpServer.removeAllListeners('error');
      resolve();
    });
  });

  const addr = httpServer.address() as AddressInfo;
  console.error(
    `[pyrolab-mcp] Streamable HTTP ativo em http://127.0.0.1:${addr.port}/mcp (somente loopback local)`
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const transport of transports.values()) {
      await transport.close().catch(() => {});
    }
    transports.clear();
    await sharedBridge.close().catch(() => {});
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.showHelp) {
    printHelp();
    process.exit(0);
  }
  if (opts.httpMode) {
    await runHttpMode(opts.httpPort);
  } else {
    await runStdioMode();
  }
}

main().catch((err) => {
  console.error('[pyrolab-mcp] Fatal error:', err);
  process.exit(1);
});
