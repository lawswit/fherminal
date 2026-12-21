import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isNewer, pickAsset, checkLatest, downloadVerified, CURRENT_VERSION } from '../src/core/update.js';

const payload = Buffer.from('fake-fherminal-binary-'.repeat(500));
const sha = createHash('sha256').update(payload).digest('hex');
const asset = (name, digest = `sha256:${sha}`) => ({
  name, size: payload.length, digest, browser_download_url: `https://example.test/${name}`,
});
const release = { tag_name: 'v99.0.0', assets: [asset('FHErminal.exe'), asset('FHErminal-small.exe'), asset('fherminal-script.tar.gz'), asset('fherminal-script.zip')] };

test('version compare', () => {
  assert.equal(isNewer('v99.0.0'), true);
  assert.equal(isNewer(CURRENT_VERSION), false);
  assert.equal(isNewer('v0.0.1'), false);
  assert.equal(isNewer('junk'), false);
});

test('pickAsset per platform', () => {
  assert.equal(pickAsset(release, { platform: 'win32', execPath: 'C:\\FHErminal.exe' }).name, 'FHErminal.exe');
  assert.equal(pickAsset(release, { platform: 'win32', execPath: 'C:\\FHErminal-small.exe' }).name, 'FHErminal-small.exe');
  assert.equal(pickAsset(release, { platform: 'linux' }).name, 'fherminal-script.tar.gz');
  assert.equal(pickAsset(release, { platform: 'darwin' }).name, 'fherminal-script.zip');
});

test('checkLatest + downloadVerified with progress and checksum', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fherminal-update-'));
  const fetchFn = async (url) => url.includes('api')
    ? { ok: true, json: async () => release }
    : { ok: true, headers: new Headers({ 'content-length': String(payload.length) }), body: new Response(payload).body };
  const { tag, newer } = await checkLatest({ fetchFn, api: 'https://example.test/api' });
  assert.equal(tag, 'v99.0.0'); assert.equal(newer, true);
  const pcts = [];
  const { file, sha256 } = await downloadVerified(pickAsset(release, { platform: 'linux' }),
    { fetchFn, dir, onProgress: (p) => pcts.push(p) });
  assert.equal(sha256, sha);
  assert.deepEqual(readFileSync(file), payload);
  assert.equal(pcts.at(-1), 100);
});

test('checksum mismatch deletes download, missing digest refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fherminal-update-'));
  const fetchFn = async () => ({ ok: true, headers: new Headers({ 'content-length': String(payload.length) }), body: new Response(payload).body });
  await assert.rejects(
    downloadVerified(asset('fherminal-script.tar.gz', `sha256:${'0'.repeat(64)}`), { fetchFn, dir }),
    /SHA-256 mismatch/);
  assert.equal(existsSync(join(dir, 'fherminal-script.tar.gz')), false);
  await assert.rejects(
    downloadVerified(asset('fherminal-script.tar.gz', null), { fetchFn, dir }),
    /no SHA-256 digest/);
});

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

test('PTY: z checks update, downloads with %, verified, restart text', async () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-pty-update-'));
  // Real script bundle: embedded-version verification runs its --version,
  // so the mock asset must be a genuine tar.gz reporting the release tag.
  const stage = join(home, 'stage', 'fherminal');
  mkdirSync(stage, { recursive: true });
  writeFileSync(join(stage, 'fherminal.mjs'), "console.log('FHErminal v99.0.0');\n");
  const tarPath = join(home, 'fherminal-script.tar.gz');
  execFileSync('tar', ['-czf', tarPath, '-C', join(home, 'stage'), 'fherminal']);
  const tarPayload = readFileSync(tarPath);
  const tarSha = createHash('sha256').update(tarPayload).digest('hex');
  let base = '';
  const server = createServer((req, res) => {
    if (req.url === '/api') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{
        name: 'fherminal-script.tar.gz', size: tarPayload.length, digest: `sha256:${tarSha}`,
        browser_download_url: `${base}/asset`,
      }] }));
    } else { res.setHeader('content-length', tarPayload.length); res.end(tarPayload); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  try {
    const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify(home)}
    os.environ['FHERMINAL_UPDATE_API'] = ${JSON.stringify(base + '/api')}
    os.environ['FHERMINAL_UPDATE_DIR'] = ${JSON.stringify(join(home, 'updates'))}
    os.environ['FHERMINAL_NO_RESTART'] = '1'
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(t=0.7):
    global out
    end = time.time() + t
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try: out += os.read(fd, 65536)
            except OSError: break
drain(1.2)
for keys in [b'\\x1b[B\\x1b[B\\x1b[B\\r', b'password123\\r', b'password123\\r', b'\\r', b'z']:
    os.write(fd, keys); drain(1.0)
drain(1.5)
os.write(fd, b'\\x1b'); drain(0.5)
os.write(fd, b'q'); drain(0.5)
os.write(fd, b'y'); drain(1.0)
try: os.waitpid(pid, 0)
except Exception: pass
sys.stdout.buffer.write(out)
`;
    const out = await new Promise((resolve, reject) => {
      const child = spawn('python3', ['-c', py]);
      const chunks = []; const timer = setTimeout(() => { child.kill(); reject(new Error('PTY timeout')); }, 60000);
      child.stdout.on('data', (c) => chunks.push(c));
      child.on('error', reject);
      child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve(Buffer.concat(chunks).toString('utf8')) : reject(new Error(`python exit ${code}`)); });
    });
    assert.match(out, /check update/);
    assert.match(out, /Downloading v99\.0\.0 — \d+%/);
    assert.match(out, /SHA-256 verified/);
    assert.match(out, /Restart FHErminal to see the new FHErminal/);
    assert.equal(existsSync(join(home, 'updates', 'fherminal-script-v99.0.0.tar.gz')), true);
  } finally { server.close(); }
});
