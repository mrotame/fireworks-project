import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const STATIC_BUNDLE_PATH = path.resolve(
  process.cwd(),
  'public/mcp/pyrolab-mcp.mjs'
);

async function waitForHttpReady(
  proc: ReturnType<typeof spawn>,
  timeoutMs = 5000
): Promise<number> {
  return new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for --http server. stderr:\n${stderr}`));
    }, timeoutMs);

    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      const match = stderr.match(/http:\/\/127\.0\.0\.1:(\d+)\/mcp/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });

    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}. stderr:\n${stderr}`));
    });
  });
}

describe('Standalone pyrolab-mcp.mjs bundle (zero node_modules, stdio + --http)', () => {
  let isolatedDir: string;
  let isolatedBundlePath: string;

  beforeEach(async () => {
    isolatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pyrolab-standalone-'));
    isolatedBundlePath = path.join(isolatedDir, 'pyrolab-mcp.mjs');
    await fs.copyFile(STATIC_BUNDLE_PATH, isolatedBundlePath);
  });

  afterEach(async () => {
    await fs.rm(isolatedDir, { recursive: true, force: true });
  });

  it('runs standalone outside repo over stdio with zero node_modules and answers get_pyrolab_catalog', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [isolatedBundlePath],
      cwd: isolatedDir,
    });
    const client = new Client({ name: 'standalone-stdio-test', version: '1.0.0' });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.length).toBe(21);

      const res = await client.callTool({
        name: 'get_pyrolab_catalog',
        arguments: {},
      });
      expect(res.isError).toBeFalsy();
      const text = (res.content as Array<{ type: string; text?: string }>)[0].text!;
      const catalog = JSON.parse(text) as { fireworks: unknown[]; colors: unknown[] };
      expect(catalog.fireworks).toHaveLength(17);
      expect(catalog.colors).toHaveLength(11);
    } finally {
      await client.close();
    }
  });

  it('runs standalone outside repo over --http loopback (127.0.0.1) and answers get_pyrolab_catalog', async () => {
    const proc = spawn(
      process.execPath,
      [isolatedBundlePath, '--http', '--port', '0'],
      {
        cwd: isolatedDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const client = new Client({ name: 'standalone-http-test', version: '1.0.0' });
    try {
      const boundPort = await waitForHttpReady(proc);
      expect(boundPort).toBeGreaterThan(0);

      const healthRes = await fetch(`http://127.0.0.1:${boundPort}/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { ok: boolean; host: string };
      expect(health.ok).toBe(true);
      expect(health.host).toBe('127.0.0.1');

      const transport = new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${boundPort}/mcp`)
      );
      await client.connect(transport);

      const tools = await client.listTools();
      expect(tools.tools.length).toBe(21);

      const res = await client.callTool({
        name: 'get_pyrolab_catalog',
        arguments: {},
      });
      expect(res.isError).toBeFalsy();
      const text = (res.content as Array<{ type: string; text?: string }>)[0].text!;
      const catalog = JSON.parse(text) as { fireworks: unknown[]; colors: unknown[] };
      expect(catalog.fireworks).toHaveLength(17);
      expect(catalog.colors).toHaveLength(11);
    } finally {
      await client.close().catch(() => {});
      proc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        proc.once('exit', () => resolve());
        setTimeout(() => {
          proc.kill('SIGKILL');
          resolve();
        }, 1500);
      });
    }
  });
});
