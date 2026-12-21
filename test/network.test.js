import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ZAMA_BSC_TESTNET } from '../src/config.js';
import {
  normalizeAdapterName, parseRpcUrls, rpcCandidates, displayRpcUrl,
  selectRpcUrl, friendlyError, RpcUnavailableError,
} from '../src/core/network.js';
import { saveWallet } from '../src/tui/keystore.js';

test('default RPC is bnbchain.org with verified public fallbacks', () => {
  assert.equal(ZAMA_BSC_TESTNET.rpcUrl, 'https://data-seed-prebsc-1-s1.bnbchain.org:8545');
  assert.equal(ZAMA_BSC_TESTNET.rpcUrls[0], ZAMA_BSC_TESTNET.rpcUrl);
  assert.ok(ZAMA_BSC_TESTNET.rpcUrls.length >= 5);
  assert.ok(ZAMA_BSC_TESTNET.rpcUrls.every((u) => !u.includes('binance.org')));
  assert.ok(ZAMA_BSC_TESTNET.rpcUrls.includes('https://bsc-testnet-rpc.publicnode.com'));
  assert.ok(ZAMA_BSC_TESTNET.rpcUrls.includes('https://bsc-testnet.drpc.org'));
});

test('adapter synonyms normalize (settings LIVE bug)', () => {
  for (const v of ['live', 'LIVE', ' Live ', 'zama', 'ZAMA']) {
    assert.equal(normalizeAdapterName(v), 'zama', v);
  }
  for (const v of ['local', 'LOCAL', 'simulation', 'Simulation', 'sim', 'SIM']) {
    assert.equal(normalizeAdapterName(v), 'local', v);
  }
  assert.equal(normalizeAdapterName('bogus'), null);
  assert.equal(normalizeAdapterName(''), null);
});

test('rpc candidates: preferred first, built-ins after, de-duplicated', () => {
  const list = rpcCandidates('https://example.invalid/rpc');
  assert.equal(list[0], 'https://example.invalid/rpc');
  assert.equal(list[1], ZAMA_BSC_TESTNET.rpcUrls[0]);
  assert.equal(new Set(list).size, list.length);
  assert.deepEqual(parseRpcUrls('https://a.example, https://b.example'),
    ['https://a.example', 'https://b.example']);
  // Custom RPC path/query (possible API key) is never displayed in full.
  assert.equal(displayRpcUrl('https://rpc.example.com/v2/secret-key?k=1'),
    'https://rpc.example.com/…');
  assert.equal(displayRpcUrl(ZAMA_BSC_TESTNET.rpcUrl), ZAMA_BSC_TESTNET.rpcUrl);
});

const mockFetch = (behavior) => async (url, opts) => {
  const method = JSON.parse(opts.body).method;
  const b = behavior[url];
  if (!b) throw new TypeError('fetch failed');
  if (b.throw) throw new TypeError('fetch failed');
  if (b.status) return { ok: false, status: b.status, json: async () => ({}) };
  const result = method === 'eth_chainId' ? (b.chainId ?? '0x61') : '0x1234';
  return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
};

test('selectRpcUrl: first endpoint fails, second succeeds', async () => {
  const fetchImpl = mockFetch({
    'https://dead.example': { throw: true },
    'https://http500.example': { status: 503 },
    'https://good.example': {},
  });
  const sel = await selectRpcUrl(
    ['https://dead.example', 'https://http500.example', 'https://good.example'],
    { fetchImpl, timeoutMs: 1000 });
  assert.equal(sel.rpcUrl, 'https://good.example');
  assert.equal(sel.blockNumber, 0x1234);
  assert.deepEqual(sel.attempts.map((a) => a.ok), [false, false, true]);
});

test('selectRpcUrl: wrong chain is skipped, all-fail is concise', async () => {
  const fetchImpl = mockFetch({
    'https://mainnet.example': { chainId: '0x38' },
    'https://dead.example': { throw: true },
  });
  await assert.rejects(
    selectRpcUrl(['https://mainnet.example', 'https://dead.example'], { fetchImpl }),
    (e) => {
      assert.ok(e instanceof RpcUnavailableError);
      const f = friendlyError(e);
      assert.match(f.cause, /every RPC endpoint failed/);
      assert.match(f.action, /internet connection/);
      assert.match(f.detail, /tried 2 endpoint/);
      assert.ok(f.lines.length <= 3);
      return true;
    });
});

test('friendlyError: viem HTTP dump becomes cause + step + one detail line', () => {
  // Shape of the Windows screenshot error (raw viem ContractFunctionExecutionError).
  const raw = new Error([
    'HTTP request failed.',
    '',
    'URL: https://data-seed-prebsc-1-s1.binance.org:8545/',
    'Request body: {"method":"eth_call","params":[{"data":"0x70a08231000000000000000000000000dcc2680de7239f2e00f7c3cb0394961aaf772dd","to":"0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC"},"latest"]}',
    '',
    'Raw Call Arguments:',
    '  to:        0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
    '  data:      0x70a08231000000000000000000000000dcc2680de7239f2e00f7c3cb0394961aaf772dd',
    '',
    'Contract Call:',
    '  address:   0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
    '  function:  balanceOf(address)',
    '  args:      (0xdcc2680deE7239F2e00F7c3CB0394961aAF772DD)',
    '',
    'Docs: https://viem.sh/docs/contract/readContract',
    'Details: fetch failed',
    'Version: viem@2.58.14',
  ].join('\n'));
  raw.functionName = 'balanceOf';
  const f = friendlyError(raw, { context: 'LIVE connect' });
  const text = f.lines.join('\n');
  assert.match(f.cause, /Could not reach BSC testnet/);
  assert.match(f.action, /internet connection/);
  assert.match(f.detail, /balanceOf via data-seed-prebsc-1-s1\.binance\.org:8545/);
  assert.ok(f.lines.length <= 3, `expected <=3 lines, got ${f.lines.length}`);
  for (const banned of ['Request body', 'Raw Call Arguments', 'args:', 'Docs:', 'Version:',
    '0x70a08231', 'dcc2680deE7239F2e00F7c3CB0394961aAF772DD']) {
    assert.ok(!text.includes(banned), `friendly error leaked: ${banned}`);
  }
});

test('PTY LIVE: settings Adapter=LIVE + first RPC dead, second mock RPC succeeds', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-live-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet(
    { name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  delete process.env.FHERMINAL_HOME;
  // Python driver: mock JSON-RPC server (/fail -> 503, /ok -> chain 97
  // answers), then PTY-drive the real TUI through Settings.
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys, json, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        body = self.rfile.read(n) if n else b'{}'
        if self.path.startswith('/fail'):
            self.send_response(503); self.end_headers(); self.wfile.write(b'down'); return
        try: req = json.loads(body)
        except Exception: req = {}
        def answer(r):
            m = r.get('method')
            vals = {
              'eth_chainId': '0x61', 'net_version': '97',
              'eth_blockNumber': '0x8ebdc01', 'eth_gasPrice': '0x2540be400',
              'eth_maxPriorityFeePerGas': '0x3b9aca00',
              'eth_getBalance': '0x470de4df820000',
              'eth_getTransactionCount': '0x0', 'eth_estimateGas': '0x5208',
              'eth_call': '0x' + '00' * 32,
              'web3_clientVersion': 'mock/1.0',
            }
            return {'jsonrpc': '2.0', 'id': r.get('id', 1), 'result': vals.get(m, '0x0')}
        out = [answer(r) for r in req] if isinstance(req, list) else answer(req)
        data = json.dumps(out).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers(); self.wfile.write(data)
srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
rpcs = ('http://127.0.0.1:%d/fail,http://127.0.0.1:%d/ok' % (port, port)).encode()
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(quiet=0.4, timeout=8.0):
    global out
    end = time.time() + timeout; last = time.time(); got = False
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: data = os.read(fd, 65536)
            except OSError: break
            if not data: break
            out += data; got = True; last = time.time()
        elif got and time.time() - last >= quiet:
            break
def drain_until(marker, timeout=25.0):
    global out
    end = time.time() + timeout
    while time.time() < end and marker not in out:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: data = os.read(fd, 65536)
            except OSError: break
            if not data: break
            out += data
drain(0.6)
E = b'\\r'
steps = [
  b'old-password-1\\r',  # unlock vault
  b'x',                  # skip unseal animation if shown
  b'u',                  # shortcut: command deck with Settings preselected
  E,                     # open Settings form
  b'LIVE' + E,           # Adapter field: synonym from the screenshot
  b'\\x15' + rpcs + E,   # RPC field: clear, dead endpoint first, mock second
  b'\\x1b[F' + E,        # End -> last settings field, Enter submits (theme/refresh/autolock/action keep defaults)
]
for keys in steps:
    os.write(fd, keys); drain(0.35, 3.0)
drain_until(b'ZAMA LIVE', 30.0)   # SDK load + fallback connect
drain(0.5, 3.0)
os.write(fd, b'q'); drain(0.35, 3.0)
os.write(fd, b'y'); drain(0.35, 3.0)
try: os.waitpid(pid, 0)
except Exception: pass
srv.shutdown()
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  assert.ok(!out.includes('adapter must be'), 'LIVE synonym must be accepted');
  assert.match(out, /ZAMA LIVE — BSC testnet/, 'live connect succeeds via fallback RPC');
  assert.match(out, /127\.0\.0\.1:\d+/, 'endpoint in use shown');
  assert.match(out, /fallback after 1/, 'fallback note shown');
  assert.ok(!out.includes('Request body'), 'no raw viem dump');
  assert.ok(!out.includes('LIVE NOT STARTED'), 'live must start');
});
