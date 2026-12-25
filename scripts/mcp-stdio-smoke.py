#!/usr/bin/env python3
"""Stdio JSON-RPC smoke test for the PyroLab MCP bundle (no MCP client needed).

Usage: python3 mcp-stdio-smoke.py [--mjs PATH] [--node PATH] [--expect-tools N]
  --mjs           bundle to run (default: <repo>/dist-mcp/index.mjs; repo auto-detected
                  from cwd or /home/otame/dev/fireworks-project)
  --expect-tools  assert tools/list length (e.g. 18)

Verifies: handshake, tool count + names, one live duplicate_layer call against
the default session (exercises the strict guard path), feature 015 burst-depth
live calls (set → refuse out-of-range → reset to automatic) and a live
manage_audio import_asset/delete_asset round-trip over a temporary WAV file
(exercises the offline duration parser). Exits non-zero on failure.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import wave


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

        # Feature 015 — live call with burstDepthCm through update_show_settings.
        send({'jsonrpc': '2.0', 'id': 4, 'method': 'tools/call',
              'params': {'name': 'update_show_settings',
                         'arguments': {'burstDepthCm': 1500}}})
        res4 = recv(4)['result']
        payload4 = json.loads(res4['content'][0]['text'])
        burst = payload4.get('burstDepth') or {}
        assert burst.get('mode') == 'fixed' and burst.get('effectiveCm') == 1500, \
            f'unexpected burstDepth: {burst}'
        print('update_show_settings burstDepthCm live call OK:', burst)

        # Out-of-range burst depth must be refused (no silent clamp at the edge).
        send({'jsonrpc': '2.0', 'id': 5, 'method': 'tools/call',
              'params': {'name': 'update_show_settings',
                         'arguments': {'burstDepthCm': 100}}})
        res5 = recv(5)['result']
        assert res5.get('isError') is True, f'expected isError for out-of-range burstDepthCm: {res5}'
        print('out-of-range burstDepthCm refused OK')

        # Restore automatic mode (net-zero state for the session).
        send({'jsonrpc': '2.0', 'id': 6, 'method': 'tools/call',
              'params': {'name': 'update_show_settings',
                         'arguments': {'burstDepthCm': None}}})
        res6 = recv(6)['result']
        payload6 = json.loads(res6['content'][0]['text'])
        burst6 = payload6.get('burstDepth') or {}
        assert burst6.get('mode') == 'auto', f'unexpected burstDepth after reset: {burst6}'
        print('burstDepthCm null reset OK:', burst6)

        # Feature 016 — live manage_audio round-trip: import a temporary WAV
        # (duration MUST be measured offline by the parser, never sent by us),
        # then delete the asset to keep the session net-zero.
        tmpdir = tempfile.mkdtemp(prefix='pyrolab-smoke-')
        wav_path = os.path.join(tmpdir, 'smoke-trilha.wav')
        with wave.open(wav_path, 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(8000)
            w.writeframes(b'\x00\x00' * 4000)  # 0.5 s of silence @ 8 kHz mono
        send({'jsonrpc': '2.0', 'id': 7, 'method': 'tools/call',
              'params': {'name': 'manage_audio',
                         'arguments': {'action': 'import_asset', 'filePath': wav_path}}})
        res7 = recv(7)['result']
        assert res7.get('isError') is not True, f'manage_audio import failed: {res7}'
        payload7 = json.loads(res7['content'][0]['text'])
        asset7 = payload7.get('asset') or {}
        assert abs(asset7.get('durationSec', -1) - 0.5) < 1e-6, \
            f'unexpected offline durationSec: {asset7}'
        print('manage_audio import_asset live call OK:', asset7.get('name'),
              asset7.get('durationSec'), 's')

        send({'jsonrpc': '2.0', 'id': 8, 'method': 'tools/call',
              'params': {'name': 'manage_audio',
                         'arguments': {'action': 'delete_asset',
                                       'assetId': asset7.get('id')}}})
        res8 = recv(8)['result']
        assert res8.get('isError') is not True, f'manage_audio delete failed: {res8}'
        payload8 = json.loads(res8['content'][0]['text'])
        assert payload8.get('deletedAssetId') == asset7.get('id'), \
            f'unexpected deletedAssetId: {payload8}'
        print('manage_audio delete_asset live call OK (net-zero):', payload8.get('deletedAssetId'))
    finally:
        proc.terminate()

    print('SMOKE OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
