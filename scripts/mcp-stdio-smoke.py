#!/usr/bin/env python3
"""Stdio JSON-RPC smoke test for the PyroLab MCP bundle (no MCP client needed).

Usage: python3 mcp-stdio-smoke.py [--mjs PATH] [--node PATH] [--expect-tools N]
  --mjs           bundle to run (default: <repo>/dist-mcp/index.mjs; repo auto-detected
                  from cwd or /home/otame/dev/fireworks-project)
  --expect-tools  assert tools/list length (e.g. 18)

Verifies: handshake, tool count + names, and one live duplicate_layer call against
the default session (exercises the strict guard path). Exits non-zero on failure.
"""
import argparse
import json
import os
import subprocess
import sys


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--mjs', default=None)
    ap.add_argument('--node', default=os.path.expanduser('~/.local/node/bin/node'))
    ap.add_argument('--expect-tools', type=int, default=None)
    ap.add_argument('--repo', default=None)
    args = ap.parse_args()

    repo = args.repo or os.environ.get('PYROLAB_REPO')
    if repo is None:
        for cand in (os.getcwd(), '/home/otame/dev/fireworks-project'):
            if os.path.isfile(os.path.join(cand, 'dist-mcp', 'index.mjs')):
                repo = cand
                break
    if repo is None:
        print('ERROR: repo with dist-mcp/index.mjs not found (pass --repo)', file=sys.stderr)
        return 2
    mjs = args.mjs or os.path.join(repo, 'dist-mcp', 'index.mjs')
    if not os.path.isfile(mjs):
        print(f'ERROR: bundle missing: {mjs} (run npm run build:mcp)', file=sys.stderr)
        return 2

    proc = subprocess.Popen(
        [args.node, mjs],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env={**os.environ, 'PYROLAB_APP_URL': 'http://localhost:5173'},
    )

    def send(obj):
        proc.stdin.write((json.dumps(obj) + '\n').encode())
        proc.stdin.flush()

    def recv(expect_id):
        while True:
            line = proc.stdout.readline()
            if not line:
                raise RuntimeError('server closed stdout')
            msg = json.loads(line)
            if msg.get('id') == expect_id:
                return msg

    try:
        send({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
            'protocolVersion': '2024-11-05',
            'capabilities': {},
            'clientInfo': {'name': 'stdio-smoke', 'version': '1.0'},
        }})
        init = recv(1)
        print('server:', init['result']['serverInfo'])

        send({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        send({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'})
        names = [t['name'] for t in recv(2)['result']['tools']]
        print(f'tools ({len(names)}):', names)
        if args.expect_tools is not None:
            assert len(names) == args.expect_tools, f'expected {args.expect_tools} tools, got {len(names)}'
        assert 'duplicate_layer' in names, 'duplicate_layer missing from tools/list'

        # Live call against the default session: exercises duplicateLayer + guard path.
        send({'jsonrpc': '2.0', 'id': 3, 'method': 'tools/call',
              'params': {'name': 'duplicate_layer', 'arguments': {'layerId': 'layer-1'}}})
        res = recv(3)['result']
        payload = json.loads(res['content'][0]['text'])
        assert payload.get('position') == 1, f'unexpected position: {payload}'
        print('duplicate_layer live call OK:', payload.get('name'), '@', payload.get('position'))
    finally:
        proc.terminate()

    print('SMOKE OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
