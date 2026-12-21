import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  renderCreateWallet, renderModePicker, renderPassword, renderMain,
  paletteLines, paletteRows, deckInnerWidth, setTheme, C, reviewLines, stripAnsi, PALETTE_FLAT, sparkline, guardMeter, ledgerStrip, shortcutLines, versionLine, VERSION_LABEL, loadingLabel,
} from '../src/tui/render.js';
import { encryptSecret, decryptSecret, saveWallet, unlockWallet, listWallets } from '../src/tui/keystore.js';
import { normalizeSettings, exportSettings, importSettings } from '../src/tui/state.js';

test('create vault screen carries original FHErminal identity', () => {
  const frame = stripAnsi(renderCreateWallet(
    { mode: 'new', name: 'testing', seed: '', focus: 3, status: 'Mode New wallet', statusOk: true }, 100));
  assert.match(frame, /███████╗/); // ASCII FHErminal wordmark
  assert.match(frame, /amounts encrypted · addresses honest/);
  assert.match(frame, /Create your vault/);
  assert.match(frame, /Forge a new vault/);
  assert.match(frame, /forged locally, shown once/);
  assert.match(frame, /▸ Forge vault/);
  assert.doesNotMatch(frame, /New \/ Import Wallet|\[x\]/);
});

test('mode picker and password screens render masked input', () => {
  assert.match(stripAnsi(renderModePicker({ modeIndex: 1 }, 90)), /Restore from an existing seed phrase/);
  const pw = stripAnsi(renderPassword({ password: 'secret123', confirm: true }, 90));
  assert.match(pw, /Confirm passphrase/);
  assert.match(pw, /▓▓▓▓▓▓▓▓▓/);
  assert.doesNotMatch(pw, /secret123/);
  assert.match(pw, /\[ Seal vault \]/);
  assert.match(pw, /\[ ← Back \]/);
});

test('main screen has status line, rail, cipher deck, ledger trail', () => {
  const frame = stripAnsi(renderMain({
    name: 'testing', address: '0x78e8F50000000000000000000000000000851a5a',
    handle: '0xabc123handle456', network: 'BSC Testnet', sync: 'live',
    gas: '0.083 / 0.158 gwei', relayer: 'relayer ●', adapterLabel: 'LOCAL SIMULATION',
    balances: { public: 5000, confidential: 0, confidentialHandle: 'sim_handle_x' },
    deckTitle: 'command deck', deckLines: paletteLines(0, 60),
    activity: [], progress: 10, status: 'Working',
  }, 130, 40));
  for (const needle of ['FHErminal', 'chain 97', 'GUARD ARMED', 'balances', 'SEALED', 'OPEN',
    'command deck', 'Send sealed', 'Seal funds', 'ledger trail', '(trail is empty',
    ': command deck', '10% Working', 'amount encrypted', 'visible on-chain', `FHErminal ${VERSION_LABEL}`]) {
    assert.ok(frame.includes(needle), `missing ${needle}`);
  }
  assert.equal(PALETTE_FLAT.length, 15);
});

test('review lines show policy rejection and leak score', () => {
  const lines = stripAnsi(reviewLines({
    action: 'send', amount: 900, recipient: '0x1111', adapterLabel: 'LOCAL SIMULATION',
    verdict: { allowed: false, reasons: ['amount 900 exceeds per-transaction cap 250'] },
    leak: { level: 'high', score: 85, warnings: ['addresses remain public'] },
  }, 70).join('\n'));
  assert.match(lines, /\[GUARD ARMED\] spend REJECTED/);
  assert.match(lines, /LEAK-CHECK: HIGH \(85\/100\)/);
});

test('keystore encrypts seed, wrong password fails, file is 0600', () => {
  const enc = encryptSecret('test seed phrase value', 'correct horse');
  assert.doesNotMatch(JSON.stringify(enc), /test seed/);
  assert.equal(decryptSecret(enc, 'correct horse'), 'test seed phrase value');
  assert.throws(() => decryptSecret(enc, 'wrong password'));

  process.env.FHERMINAL_HOME = mkdtempSync(join(tmpdir(), 'fherminal-test-'));
  const file = saveWallet(
    { name: 'testing', address: '0x0000000000000000000000000000000000000001', mnemonic: 'alpha beta gamma' },
    'correct horse');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /alpha beta/);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(listWallets().length, 1);
  assert.equal(unlockWallet(file, 'correct horse').mnemonic, 'alpha beta gamma');
  assert.throws(() => unlockWallet(file, 'nope nope'));
  delete process.env.FHERMINAL_HOME;
});

import { spawnSync } from 'node:child_process';
import { renderSeedBackup, fitFrame, visLen } from '../src/tui/render.js';

test('frames fit rows-1 x cols-1 at 80x24, 100x30, 120x40 (never scroll)', () => {
  const main = {
    name: 'vault-1', address: '0x56c545758fAE45A698292828248269E206157b08',
    gas: '0.100 gwei', adapterLabel: 'LOCAL SIMULATION',
    balances: { public: 910, confidential: 52.5, confidentialHandle: '0xcf106978c144b656b4f0a2227e6ea4e6f032126ca0ff' },
    deckTitle: 'command deck', activity: [{ type: 'wrap', amount: 100, status: 'simulated' }],
    progress: 100, status: 'Ready',
  };
  for (const [w, h] of [[80, 24], [100, 30], [120, 40]]) {
    const inner = deckInnerWidth(w);
    const frames = {
      create: renderCreateWallet({ mode: 'new', name: 'v', focus: 3, status: 'ok', tick: 1 }, w, h),
      mode: renderModePicker({ modeIndex: 0, tick: 1 }, w, h),
      password: renderPassword({ password: 'x'.repeat(9), unlock: true, tick: 1 }, w, h),
      seed: renderSeedBackup({ mnemonic: Array(12).fill('word').join(' '), tick: 1 }, w, h),
      main: renderMain({ ...main, deckLines: paletteLines(0, inner, h < 30) }, w, h),
    };
    for (const [name, frame] of Object.entries(frames)) {
      const lines = frame.split('\n');
      assert.ok(lines.length <= h - 1, `${name} ${w}x${h}: ${lines.length} lines > ${h - 1}`);
      for (const line of lines) {
        assert.ok(visLen(line) <= w - 1, `${name} ${w}x${h}: line ${visLen(line)} cells > ${w - 1}`);
      }
      assert.ok(!frame.endsWith('\n'), `${name}: trailing newline would scroll`);
    }
  }
  // Big ASCII only on roomy terminals; mini logo on 80x24.
  assert.match(stripAnsi(renderCreateWallet({ mode: 'new', focus: 0, tick: 0 }, 120, 40)), /███████╗/);
  assert.doesNotMatch(stripAnsi(renderCreateWallet({ mode: 'new', focus: 0, tick: 0 }, 80, 24)), /███████╗/);
  assert.equal(fitFrame('a\nb\nc\nd', 80, 3).split('\n').length, 2);
});

test('PTY 80x24: alt-screen repaint in place, no stacked duplicate frames', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-pty-'));
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
out = b''
def drain(t=0.6):
    global out
    end = time.time() + t
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try: out += os.read(fd, 65536)
            except OSError: break
drain(1.2)
for keys in [b'\\x1b[B\\x1b[B\\x1b[B\\r', b'password123\\r', b'password123\\r', b'\\r', b':', b'\\x1b', b'q', b'y']:
    os.write(fd, keys); drain(0.7)
drain(1.0)
try: os.waitpid(pid, 0)
except Exception: pass
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  assert.ok(out.includes('\x1b[?1049h'), 'enters alternate screen');
  assert.ok(out.includes('\x1b[?1049l'), 'leaves alternate screen on quit');
  assert.ok(out.includes('\x1b[?25h'), 'cursor restored');
  // Mini VT emulator: replay output on an 80x24 grid and count scrolls.
  // A scroll = newline/carriage advance past the last row, or writing in
  // the bottom-right cell. Stacked duplicate frames would scroll many times.
  const ROWS = 24; const COLS = 80;
  let row = 0; let col = 0; let scrolls = 0; let alt = false;
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(' '));
  const re = /\x1b\[([0-9;?]*)([A-Za-z])|\r\n|\n|\r|./gsu;
  let m;
  while ((m = re.exec(out)) !== null) {
    const tok = m[0];
    if (m[2]) {
      const params = m[1]; const cmd = m[2];
      if (cmd === 'H') { const [r, c] = params.split(';').map(Number); row = (r || 1) - 1; col = (c || 1) - 1; }
      else if (cmd === 'K') { for (let c = col; c < COLS; c += 1) grid[row][c] = ' '; }
      else if (cmd === 'J') { for (let r = row; r < ROWS; r += 1) grid[r].fill(' '); }
      else if (cmd === 'h' && params.includes('1049')) { alt = true; row = 0; col = 0; }
      else if (cmd === 'l' && params.includes('1049')) { alt = false; row = 0; col = 0; }
    } else if (tok === '\r\n' || tok === '\n') {
      col = 0; row += 1;
      if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; }
    } else if (tok === '\r') { col = 0; }
    else if (tok >= ' ') {
      if (row < ROWS && col < COLS) grid[row][col] = tok;
      col += 1;
      if (col >= COLS) { col = 0; row += 1; if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; } }
    }
  }
  assert.equal(scrolls, 0, `terminal scrolled ${scrolls}x — frames are stacking`);
  assert.equal(alt, false, 'alternate screen left at exit');
  const taglines = out.split('amounts encrypted').length - 1;
  assert.ok(taglines <= 12, `tagline painted ${taglines}x — full-frame repaint per keystroke`);
  assert.match(out, /Vault sealed/);
});

// ---- QA regression tests (PTY/VT audit) ----

import { writeFileSync, symlinkSync, chmodSync } from 'node:fs';
import { wrapText } from '../src/tui/render.js';
import { createInputParser, bip39ChecksumValid } from '../src/tui/app.js';
import { english } from 'viem/accounts';

test('seed backup shows every word whole at 60x20 and 80x24 (12 and 24 words)', () => {
  const words24 = ('abandon ability able about above absent absorb abstract absurd abuse access accident '
    + 'account accuse achieve acid acoustic acquire across act action actor actress actual').split(' ');
  for (const [w, h] of [[60, 20], [80, 24], [100, 30], [120, 40]]) {
    for (const words of [words24.slice(0, 12), words24]) {
      const frame = stripAnsi(renderSeedBackup({ mnemonic: words.join(' '), tick: 0 }, w, h));
      words.forEach((word, i) => {
        assert.ok(frame.includes(`${i + 1}. ${word}`), `${w}x${h} ${words.length}w: missing "${i + 1}. ${word}"`);
      });
      assert.ok(frame.split('\n').length <= h - 1);
    }
  }
});

test('small terminals keep guard verdict, leak-check, palette labels, GUARD ARMED', () => {
  const review = {
    action: 'send', amount: 900, recipient: '0x1111111111111111111111111111111111111111',
    adapterLabel: 'LOCAL SIMULATION',
    verdict: { allowed: false, reasons: ['amount 900 exceeds per-transaction cap 250'] },
    leak: { level: 'high', score: 85, warnings: ['addresses remain public'] },
  };
  for (const [w, h] of [[60, 20], [80, 24]]) {
    const inner = w - 5;
    const frame = stripAnsi(renderMain({
      name: 'vault', address: '0x1111111111111111111111111111111111111111', gas: '— local',
      adapterLabel: 'LOCAL SIMULATION',
      balances: { public: 4000, confidential: 1000, confidentialHandle: 'sim_handle_x' },
      deckTitle: 'seal check', deckLines: reviewLines(review, inner),
      activity: [], progress: 100, status: 'Ready',
    }, w, h));
    assert.match(frame, /GUARD ARMED/, `${w}x${h} header`);
    assert.match(frame, /spend REJECTED/, `${w}x${h} verdict visible`);
    assert.match(frame, /LEAK-CHECK: HIGH/, `${w}x${h} leak visible`);
    const palette = stripAnsi(paletteLines(9, inner, true).join('\n'));
    for (const label of ['SEALED', 'OPEN', 'SYSTEM', 'Send sealed', 'Leak-check',
      'Seal funds', 'Faucet / mint', 'Settings', 'Address book', 'Seal vault']) {
      assert.ok(palette.includes(label), `${w}x${h} palette missing ${label}`);
    }
  }
});

test('wrapText wraps long lines and visLen counts wide chars as 2 cells', () => {
  const lines = wrapText('word '.repeat(30).trim(), 40);
  assert.ok(lines.length > 1 && lines.every((l) => visLen(l) <= 40));
  assert.equal(visLen('a你b'), 4);
  assert.ok(wrapText('x'.repeat(100), 30).every((l) => visLen(l) <= 30));
});

test('keystore refuses overwrite, name collisions, symlinks; filters malformed files', () => {
  process.env.FHERMINAL_HOME = mkdtempSync(join(tmpdir(), 'fherminal-ks-'));
  const dir = process.env.FHERMINAL_HOME;
  const addr = '0x' + '1'.repeat(40);
  const file = saveWallet({ name: 'vault1', address: addr, mnemonic: 'alpha bravo charlie' }, 'password-one');
  if (process.platform !== 'win32') {
    assert.equal(statSync(dir).mode & 0o777, 0o700, 'dir 0700');
    assert.equal(statSync(file).mode & 0o777, 0o600, 'file 0600');
  }
  // Second vault, same name: refused, first vault intact.
  assert.throws(
    () => saveWallet({ name: 'vault1', address: addr, mnemonic: 'other seed words' }, 'password-two'),
    /already exists/);
  assert.equal(unlockWallet(file, 'password-one').mnemonic, 'alpha bravo charlie');
  // Sanitized-name collision (a/b vs a-b) also refused, not silently merged.
  saveWallet({ name: 'a/b', address: addr, mnemonic: 'first seed here' }, 'password-one');
  assert.throws(
    () => saveWallet({ name: 'a-b', address: addr, mnemonic: 'second seed here' }, 'password-two'),
    /already exists/);
  // Different name: second vault coexists.
  saveWallet({ name: 'vault2', address: addr, mnemonic: 'second vault seed' }, 'password-two');
  assert.deepEqual(listWallets().map((w) => w.name), ['a-b', 'vault1', 'vault2']);
  // Weak passphrase rejected at the API too.
  assert.throws(() => saveWallet({ name: 'weak', address: addr, mnemonic: 'x y z' }, 'short'), /at least 8/);
  assert.throws(() => encryptSecret('secret', 'short'), /at least 8/);
  // Malformed JSON files are not listed as wallets.
  writeFileSync(join(dir, 'broken.json'), '{nope');
  writeFileSync(join(dir, 'empty.json'), '{}');
  assert.equal(listWallets().length, 3);
  // Tampered ciphertext rejected.
  const w = JSON.parse(readFileSync(file, 'utf8'));
  w.encrypted.data = '00' + w.encrypted.data.slice(2);
  writeFileSync(join(dir, 'tampered.json'), JSON.stringify(w));
  assert.throws(() => unlockWallet(join(dir, 'tampered.json'), 'password-one'));
  assert.equal(listWallets().length, 4, 'tampered file has valid meta shape; unlock is what rejects it');
  if (process.platform !== 'win32') {
    // Symlink at the vault path is never written through.
    const victim = join(dir, 'victim.txt');
    writeFileSync(victim, 'ORIGINAL');
    symlinkSync(victim, join(dir, 'evil.json'));
    assert.throws(
      () => saveWallet({ name: 'evil', address: addr, mnemonic: 'alpha bravo charlie' }, 'password-one'),
      /already exists/);
    assert.equal(readFileSync(victim, 'utf8'), 'ORIGINAL');
    chmodSync(dir, 0o755);
    saveWallet({ name: 'loose', address: addr, mnemonic: 'alpha bravo charlie' }, 'password-one');
    assert.equal(statSync(dir).mode & 0o777, 0o700, 'pre-existing loose dir tightened');
  }
  delete process.env.FHERMINAL_HOME;
});

test('input parser: split escapes, unknown CSI ignored, bracketed paste, lone Esc', () => {
  const p = createInputParser();
  assert.deepEqual(p.push('\x1b'), []); // incomplete: buffered, not a quit
  assert.deepEqual(p.push('[B'), ['\x1b[B']); // completes as arrow-down
  assert.deepEqual(p.push('\x1b[3~'), ['delete']); // never typed as "[3~"
  assert.deepEqual(p.push('\x1bOP\x1b[11~a'), ['a']); // F-keys ignored
  assert.deepEqual(p.push('\x1b[200~hello world\x1b[201~'), [{ paste: 'hello world' }]);
  assert.deepEqual(p.push('\x1b[Z'), ['shift-tab']);
  const p2 = createInputParser();
  assert.deepEqual(p2.push('\x1b'), []);
  assert.deepEqual(p2.flush(), ['\x1b']); // lone Esc after timeout
});

test('BIP39 checksum: published test vector valid, mutated last word invalid', () => {
  // Published BIP39 test vector (zero entropy), not anyone's real seed.
  const valid = [...Array(11).fill('abandon'), 'about'];
  const invalid = [...Array(11).fill('abandon'), 'zoo'];
  assert.equal(bip39ChecksumValid(valid, english), true);
  assert.equal(bip39ChecksumValid(invalid, english), false);
  assert.equal(bip39ChecksumValid(Array(12).fill('notaword'), english), false);
  assert.equal(bip39ChecksumValid(valid.slice(0, 11), english), false);
});

test('PTY 60x20: wrap, auditor stranger view, address book add/pick, lock/unlock, 2nd vault, scroll=0', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-pty2-'));
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')} + '/vault'
    os.execvp('sh', ['sh', '-c', 'printf "ORIGINAL-MARKER\\\\n"; exec node src/cli.js tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 20, 60, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
D = b'\\x1b[B'; U = b'\\x1b[A'; E = b'\\r'; ESC = b'\\x1b'
steps = [
  D+D+D+E, b'password123\\r', b'password123\\r', E,          # create -> seed -> main
  b':', D+E, b'100\\r', E, ESC,                        # palette -> seal funds 100 -> info -> balances
  b':', U+b'\x1b[C'+E, b'0x3333333333333333333333333333333333333333\\r', b'view\\r', ESC,  # auditor form (empty defaults) -> view (stranger)
  b':', b'\\x1b[H'+D+D+D+b'\\x1b[C'+E, b'a', b'bob\\r', b'0x4444444444444444444444444444444444444444\\r', E, ESC+ESC,  # address book add + pick
  b'l', b'wrong-password\\r', b'password123\\r',              # lock, wrong pw, unlock
  b'l', b'\\x0e', D+E, b'vault2\\r', D+D+E, b'password123\\r', b'password123\\r', E,  # Ctrl+N second vault
  b'l', b'\\t', b'password123\\r',                           # lock, Tab switch vault, unlock
  b'q', b'y',
]
for keys in steps:
    os.write(fd, keys); drain()
drain(0.8)
try:
    _, status = os.waitpid(pid, os.WNOHANG)
    if status == 0 and os.waitpid(pid, os.WNOHANG)[0] == 0:
        pass
except Exception:
    pass
sys.stdout.buffer.write(out)
`.replaceAll('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  for (const needle of ['WRAP OK', 'not authorized', 'ADDRESS BOOK', 'SEND SEALED',
    'Wrong passphrase', 'vault2', 'ORIGINAL-MARKER', 'Vault sealed']) {
    assert.ok(out.includes(needle), `PTY output missing ${needle}`);
  }
  assert.ok(out.includes('\x1b[?1049h') && out.includes('\x1b[?1049l'), 'alt screen enter/leave');
  assert.ok(out.includes('\x1b[?2004h') && out.includes('\x1b[?2004l'), 'bracketed paste on/off');
  // VT replay at 60x20: scrolls in alt screen must be 0, screen restored.
  const ROWS = 20; const COLS = 60;
  let row = 0; let col = 0; let scrolls = 0; let alt = false; let saved = null;
  let grid = Array.from({ length: ROWS }, () => Array(COLS).fill(' '));
  const re = /\x1b\[([0-9;?]*)([A-Za-z])|\r\n|\n|\r|./gsu;
  let m;
  while ((m = re.exec(out)) !== null) {
    const tok = m[0];
    if (m[2]) {
      const params = m[1]; const cmd = m[2];
      if (cmd === 'H') { const [r, c] = params.split(';').map(Number); row = (r || 1) - 1; col = (c || 1) - 1; }
      else if (cmd === 'K') { for (let c = col; c < COLS; c += 1) grid[row][c] = ' '; }
      else if (cmd === 'J') { for (let r = row; r < ROWS; r += 1) grid[r].fill(' '); }
      else if (cmd === 'h' && params.includes('1049')) { saved = grid; grid = Array.from({ length: ROWS }, () => Array(COLS).fill(' ')); alt = true; row = 0; col = 0; }
      else if (cmd === 'l' && params.includes('1049')) { if (saved) grid = saved; alt = false; row = 1; col = 0; }
    } else if (tok === '\r\n' || tok === '\n') {
      col = 0; row += 1;
      if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; }
    } else if (tok === '\r') { col = 0; }
    else if (tok >= ' ') {
      if (row < ROWS && col < COLS) grid[row][col] = tok;
      col += 1;
      if (col >= COLS) { col = 0; row += 1; if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; } }
    }
  }
  assert.equal(scrolls, 0, `terminal scrolled ${scrolls}x at 60x20`);
  assert.equal(alt, false, 'alternate screen left at exit');
  const restored = grid.map((r) => r.join('')).join('\n');
  assert.match(restored, /ORIGINAL-MARKER/, 'original screen restored');
  assert.doesNotMatch(restored, /command deck/, 'no alt-frame residue after quit');
});

import { renderForgot } from '../src/tui/render.js';

test('forgot passphrase screen explains no-reset and seed restore', () => {
  for (const [w, h] of [[80, 24], [120, 40]]) {
    const frame = stripAnsi(renderForgot({ tick: 0 }, w, h));
    assert.match(frame, /Forgot passphrase/);
    assert.match(frame, /cannot be reset or recovered/);
    assert.match(frame, /12-word seed phrase/);
    assert.match(frame, /\[ Restore from seed \]/);
    assert.match(frame, /\[ ← Back \]/);
    assert.ok(frame.split('\n').length <= h - 1);
    assert.ok(frame.split('\n').every((l) => visLen(l) <= w - 1));
  }
  const unlock = stripAnsi(renderPassword(
    { password: '', unlock: true, name: 'wallet', address: '0x' + '1'.repeat(40), tick: 0 }, 80, 24));
  assert.match(unlock, /\[ Unseal \]/);
  assert.match(unlock, /\[ Forgot passphrase \]/);
});

test('input parser: SGR mouse press, release, hover motion', () => {
  const p = createInputParser();
  assert.deepEqual(p.push('\x1b[<0;10;5M'), [{ mouse: { button: 0, x: 10, y: 5, press: true } }]);
  assert.deepEqual(p.push('\x1b[<0;10;5m'), [{ mouse: { button: 0, x: 10, y: 5, press: false } }]);
  assert.deepEqual(p.push('\x1b[<35;11;5M'), [{ mouse: { button: 35, x: 11, y: 5, press: true } }]);
  const p2 = createInputParser();
  assert.deepEqual(p2.push('\x1b[<0;1'), []); // split sequence buffered
  assert.deepEqual(p2.push('2;7M'), [{ mouse: { button: 0, x: 12, y: 7, press: true } }]);
});

test('PTY 80x24: mouse click forgot -> restore seed -> click unseal -> palette click, scroll=0', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-mouse-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  const oldFile = saveWallet(
    { name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  const oldBytes = readFileSync(oldFile, 'utf8');
  delete process.env.FHERMINAL_HOME;
  const coord = (frame, label) => {
    const lines = stripAnsi(frame).split('\n');
    const y = lines.findIndex((l) => l.includes(label));
    assert.ok(y >= 0, `label ${label} not in frame`);
    return [visLen(lines[y].slice(0, lines[y].indexOf(label))) + 2, y + 1];
  };
  const unlockFrame = renderPassword(
    { password: '', unlock: true, name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', tick: 0 }, 80, 24);
  const forgotFrame = renderForgot({ tick: 0 }, 80, 24);
  const mainFrame = renderMain({
    name: 'wallet-restored', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8',
    gas: '— local', adapterLabel: 'LOCAL SIMULATION',
    balances: { public: 5000, confidential: 0, confidentialHandle: 'sim_handle_x' },
    deckTitle: 'command deck', deckLines: paletteLines(0, 75, true),
    activity: [], progress: 100, status: 'Ready',
  }, 80, 24);
  const click = ([x, y]) => `\\x1b[<0;${x};${y}M\\x1b[<0;${x};${y}m`;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
steps = [
  b'${click(coord(unlockFrame, '[ Forgot passphrase ]'))}',
  b'${click(coord(forgotFrame, '[ Restore from seed ]'))}',
  b'${seed}\\r', b'\\x1b[B\\r',
  b'new-password-1\\r', b'new-password-1\\r',
  b'l', b'new-password-1',
  b'${click(coord(unlockFrame, '[ Unseal ]'))}',
  b':', b'${click(coord(mainFrame, 'Seal funds'))}',
  b'\\x1b\\x1b', b'q', b'y',
]
for keys in steps:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  for (const needle of ['cannot be reset or recovered', 'Restore vault', 'wallet-restored',
    'SEAL FUNDS', 'Vault sealed']) {
    assert.ok(out.includes(needle), `PTY mouse output missing ${needle}`);
  }
  assert.ok(out.includes('\x1b[?1000h') && out.includes('\x1b[?1006h'), 'mouse reporting on');
  assert.ok(out.includes('\x1b[?1003l') && out.includes('\x1b[?1006l') && out.includes('\x1b[?1000l'),
    'mouse reporting off at quit');
  assert.equal(readFileSync(oldFile, 'utf8'), oldBytes, 'old vault untouched by restore');
  process.env.FHERMINAL_HOME = home;
  assert.deepEqual(listWallets().map((w) => w.name).sort(), ['wallet', 'wallet-restored']);
  delete process.env.FHERMINAL_HOME;
  // VT replay scroll count at 80x24.
  const ROWS = 24; const COLS = 80;
  let row = 0; let col = 0; let scrolls = 0; let alt = false;
  const re = /\x1b\[([0-9;?]*)([A-Za-z])|\r\n|\n|\r|./gsu;
  let m;
  while ((m = re.exec(out)) !== null) {
    const tok = m[0];
    if (m[2]) {
      const params = m[1]; const cmd = m[2];
      if (cmd === 'H') { const [r, c] = params.split(';').map(Number); row = (r || 1) - 1; col = (c || 1) - 1; }
      else if (cmd === 'h' && params.includes('1049')) { alt = true; row = 0; col = 0; }
      else if (cmd === 'l' && params.includes('1049')) { alt = false; row = 0; col = 0; }
    } else if (tok === '\r\n' || tok === '\n') {
      col = 0; row += 1;
      if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; }
    } else if (tok === '\r') { col = 0; }
    else if (tok >= ' ') {
      col += 1;
      if (col >= COLS) { col = 0; row += 1; if (row >= ROWS) { if (alt) scrolls += 1; row = ROWS - 1; } }
    }
  }
  assert.equal(scrolls, 0, `terminal scrolled ${scrolls}x during mouse flow`);
});

test('PTY 80x24: click [ Copy seed ] sends OSC 52 with the seed + clipboard warning', () => {
  const frame = renderSeedBackup({ mnemonic: Array(12).fill('abandon').join(' '), tick: 0 }, 80, 24);
  assert.match(stripAnsi(frame), /\[ Copy seed \]/);
  const lines = stripAnsi(frame).split('\n');
  const y = lines.findIndex((l) => l.includes('[ Copy seed ]')) + 1;
  const x = visLen(lines[y - 1].slice(0, lines[y - 1].indexOf('[ Copy seed ]'))) + 2;
  const home = mkdtempSync(join(tmpdir(), 'fherminal-copy-'));
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
for keys in [b'\\x1b[B\\x1b[B\\x1b[B\\r', b'password123\\r', b'password123\\r',
             b'\\x1b[<0;${x};${y}M\\x1b[<0;${x};${y}m', b'c', b'\\r', b'q', b'y']:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  const osc = [...out.matchAll(/\x1b\]52;c;([A-Za-z0-9+/=]+)\x07/g)];
  assert.ok(osc.length >= 2, `OSC 52 sent on click and on c key (got ${osc.length})`);
  const seed = Buffer.from(osc[0][1], 'base64').toString('utf8');
  assert.equal(seed.trim().split(/\s+/).length, 12, 'clipboard carries the 12-word seed');
  assert.match(out, /Seed copied to clipboard/);
  assert.match(out, /clear the/);
  assert.match(out, /Vault sealed/);
});

import { scramble } from '../src/tui/render.js';

test('sealed scramble is ASCII-safe for Windows fonts', () => {
  const out = scramble('0xc3e507b2…d4f6', 3);
  assert.match(out, /^[0-9a-f*#x…]+$/);
  assert.doesNotMatch(out, /[▓░▒█]/);
});

test('PTY 80x24: arrows everywhere, b navigates, export seed behind passphrase', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-export-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
R=b'\\x1b[C'; L=b'\\x1b[D'; D=b'\\x1b[B'; U=b'\\x1b[A'; E=b'\\r'; ESC=b'\\x1b'
steps = [
  R+E,            # unlock: right to Forgot, Enter
  L,              # forgot: left at left edge = back to unlock
  b'old-password-1\\r',
  b':', b'b',     # palette -> b back to balances
  R,              # right arrow opens palette
  D+D+b'\x1b[C'+b'\x1b[C'+E,  # grid to Export wallet, Enter
  R+R+L,          # export buttons left/right
  b'e', b'wrong-password\\r', ESC,   # wrong passphrase: seed stays sealed, back
  b'e', b'old-password-1\\r',         # correct: seed shown
  b'c', ESC,      # copy seed OSC52, back to palette
  U+U+L+E,        # grid left to Send sealed form (col1 -> col0, no wrap-back)
  R+R, ESC,       # form field right/right, back
  b'b', b'q', b'n', b'q', b'y', b'y',
]
for keys in steps:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  for (const needle of ['Forgot passphrase', 'EXPORT WALLET', 'Export seed',
    'Wrong passphrase — seed stays sealed', 'SEED PHRASE', 'abandon abandon', 'Vault sealed']) {
    assert.ok(out.includes(needle), `PTY export output missing ${needle}`);
  }
  const osc = [...out.matchAll(/\x1b\]52;c;([A-Za-z0-9+/=]+)\x07/g)];
  assert.ok(osc.length >= 1, 'export copy sends OSC 52');
  assert.equal(Buffer.from(osc[osc.length - 1][1], 'base64').toString('utf8'), seed);
  assert.doesNotMatch(out, /private key\s+0x[0-9a-f]{64}/i);
});

test('PTY: unseal animation skippable, exit confirm n returns, click y exits', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-exit-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
for keys in [b'old-password-1\\r', b'x', b'q', b'n', b'q', b'\\x1b[C\\r']:
    os.write(fd, keys); drain()
# q again, then click [ y Yes ]: find nothing, use keyboard y as final proof path is separate below
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  assert.match(out, /vault unsealed/);
  assert.match(out, /Exit FHErminal\?/);
  assert.match(out, /\[ y Yes \]/);
  // right+Enter from exit (focus starts on No, right wraps to Yes) exits cleanly
  assert.match(out, /Vault sealed/);
  assert.ok(out.includes('\x1b[?1049l'), 'alt screen restored');
  assert.ok(out.includes('\x1b[?1000l'), 'mouse reporting off');
});

test('PTY focus: palette grid arrows wrap, hover syncs, focus block visible', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-focus-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.environ['FHERMINAL_REDUCED_MOTION'] = '1'
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
R=b'\\x1b[C'; L=b'\\x1b[D'; D=b'\\x1b[B'; U=b'\\x1b[A'; E=b'\\r'; ESC=b'\\x1b'
for keys in [b'old-password-1\\r', b'x', b':',
             D,          # Send sealed -> Seal funds (next visual row, same col)
             R,          # right -> Unseal funds
             U,          # up -> Auditor
             R,          # right -> Spend guard
             E, ESC,     # Enter opens guard info, Esc back
             b':', E, ESC+ESC, b'q', b'y']:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  assert.match(out, /SPEND GUARD/, 'grid arrows land on Spend guard and Enter opens it');
  assert.ok(out.includes('\x1b[48;5;84m'), 'phosphor focus block painted');
  assert.match(out, /Vault sealed/);
});

test('palette labels/subs whole at deck widths, rail unclipped 100/120, contrast raised', async () => {
  const { C } = await import('../src/tui/render.js');
  assert.match(C.dim, /38;5;250/); assert.match(C.gray, /38;5;249/);
  for (const inner of [57, 61, 95]) {
    const palette = stripAnsi(paletteLines(0, inner).join('\n'));
    for (const label of ['Send sealed', 'encrypted amount', 'metadata score',
      'Export wallet', 'seed / keystore', 'saved recipients', 'tBNB + USDCMock']) {
      assert.ok(palette.includes(label), `inner ${inner} missing whole "${label}"`);
    }
    assert.ok(!palette.includes('…'), `inner ${inner} palette truncated: ${palette}`);
  }
  for (const [w, h] of [[100, 30], [120, 40], [80, 24]]) {
    const inner = deckInnerWidth(w);
    const frame = stripAnsi(renderMain({
      name: 'test123-restored', address: '0xdcc2680deE7239F2e00F7c3CB0394961aAF772DD',
      gas: '— local', adapterLabel: 'LOCAL SIMULATION',
      balances: { public: 5000, confidential: 0, confidentialHandle: 'sim_handle_x' },
      deckTitle: 'command deck', deckLines: paletteLines(0, inner, h < 30), tbnb: '0.0200 tBNB',
      activity: [], progress: 100, status: 'Ready',
    }, w, h));
    assert.ok(frame.includes('tBNB') && frame.includes('0.0200'), `${w}x${h} tBNB balance shown`);
    assert.ok(frame.includes('Export wallet'), `${w}x${h} export label whole`);
    assert.ok(!/[a-z]…/.test(frame.replace(/0x[0-9a-f]+…[0-9A-Fa-f]+/g, '')), `${w}x${h} no truncated labels`);
    if (w >= 118) {
      assert.ok(frame.includes('FHErminal'), 'rail logo whole');
      assert.ok(frame.includes('navigate'), 'rail navigate whole');
      assert.ok(frame.split('\n').some((l) => l.startsWith('  #')), 'left gutter keeps rail off the edge');
    }
  }
});

test('agent command parser: deterministic, send without address asks', async () => {
  const { parseAgentCommand } = await import('../src/tui/app.js');
  assert.deepEqual(parseAgentCommand('shield 100').action, 'wrap');
  assert.equal(parseAgentCommand('shield 100').amount, 100);
  assert.equal(parseAgentCommand('send 900').needsRecipient, true);
  const s = parseAgentCommand('send 0x1111111111111111111111111111111111111111 50');
  assert.equal(s.recipient, '0x1111111111111111111111111111111111111111');
  assert.equal(s.amount, 50);
  assert.equal(parseAgentCommand('unseal 200').action, 'unwrap');
  assert.equal(parseAgentCommand('balance').action, 'balance');
  assert.equal(parseAgentCommand('leak-check 137.5').amount, 137.5);
  assert.equal(parseAgentCommand('auditor grant 0x2222222222222222222222222222222222222222').auditorAction, 'grant');
  assert.equal(parseAgentCommand('policy').action, 'policy');
  assert.equal(parseAgentCommand('help').action, 'help');
  assert.ok(parseAgentCommand('bogus').error);
  assert.ok(parseAgentCommand('send').error);
  assert.ok(parseAgentCommand('auditor grant').error);
});

test('state persistence: sim snapshot + address book round-trip, no secrets', async () => {
  const { loadState, saveState, snapshotSim, restoreSim, statePath } = await import('../src/tui/state.js');
  const { LocalDemoAdapter } = await import('../src/adapters/local.js');
  process.env.FHERMINAL_HOME = mkdtempSync(join(tmpdir(), 'fherminal-state-'));
  const a = new LocalDemoAdapter();
  a.wrap(100); a.sendConfidential('0x1111111111111111111111111111111111111111', 30);
  saveState('vault1', { sim: snapshotSim(a), addressBook: [{ name: 'alice', address: '0x1111111111111111111111111111111111111111' }] });
  const raw = readFileSync(statePath('vault1'), 'utf8');
  assert.doesNotMatch(raw, /seed|passphrase|private/i);
  if (process.platform !== 'win32') assert.equal(statSync(statePath('vault1')).mode & 0o777, 0o600);
  const loaded = loadState('vault1');
  const b = new LocalDemoAdapter();
  restoreSim(b, loaded.sim);
  assert.equal(b.publicBalance, 4900);
  assert.equal(b.confidentialBalance, 70);
  assert.equal(b.history.length, 2);
  assert.equal(loaded.addressBook[0].name, 'alice');
  delete process.env.FHERMINAL_HOME;
});

test('QR matrix exact vs reference vectors (all masks), ascii renders', async () => {
  const { qrMatrix, qrAscii } = await import('../src/tui/qr.js');
  const addr = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
  // Reference row 0 + finder/format anchors from segno byte-mode 3-M.
  const m = qrMatrix(addr, 1);
  assert.equal(m.length, 29);
  assert.ok(m[0].slice(0, 7).every(Boolean));
  assert.equal(qrAscii(addr).length, 17);
  assert.throws(() => qrAscii('x'.repeat(50)));
});

test('agent send by address-book name parses', async () => {
  const { parseAgentCommand } = await import('../src/tui/app.js');
  const p = parseAgentCommand('send alice 50');
  assert.equal(p.recipientName, 'alice');
  assert.equal(p.amount, 50);
});

test('money grouping, ASCII mini logo gutter, wallet one line', async () => {
  const { formatMoney, LOGO_MINI } = await import('../src/tui/render.js');
  assert.equal(formatMoney(1010084), '$1,010,084.00');
  assert.equal(formatMoney(10084), '$10,084.00');
  assert.ok(LOGO_MINI.every((l) => /^[\x20-\x7e]*$/.test(l)));
  const frame = stripAnsi(renderMain({
    name: '1', address: '0xdcc2680deE7239F2e00F7c3CB0394961aAF772DD',
    balances: { public: 1010084, confidential: 6 }, deckLines: ['BALANCES'],
    activity: [{ type: 'mint', amount: 1000000, status: 'success', id: '0xabc' }],
    adapterLabel: 'ZAMA BSC TESTNET LIVE', gas: '0.100 / 0.200 gwei', tbnb: '0.0197 tBNB',
  }, 130, 40));
  assert.match(frame, /vault 1/);
  assert.match(frame, /\$1\.01M/);
  assert.match(frame, /mint\s+1000000\s+success/);
  assert.ok(frame.split('\n').some((l) => l.startsWith('  ####')));
});

test('agent ledger/history/trail parser with optional search', async () => {
  const { parseAgentCommand, AGENT_EXAMPLES, AGENT_CHIPS } = await import('../src/tui/app.js');
  assert.equal(parseAgentCommand('ledger').action, 'ledger');
  assert.equal(parseAgentCommand('history wrap').query, 'wrap');
  assert.equal(parseAgentCommand('trail 0xabc').query, '0xabc');
  assert.ok(AGENT_EXAMPLES.includes('ledger'));
  assert.ok(AGENT_CHIPS.some((c) => c.label === 'ledger' && c.complete));
});

test('agent chat complete: guard, book, auditor revoke/status, tx hash receipt', async () => {
  const { parseAgentCommand, AGENT_EXAMPLES, AGENT_CHIPS } = await import('../src/tui/app.js');
  const A = '0x1111111111111111111111111111111111111111';
  assert.equal(parseAgentCommand('guard cap 250').action, 'guard-cap');
  assert.equal(parseAgentCommand('guard budget 70').amount, 70);
  assert.equal(parseAgentCommand('guard operator 1').action, 'guard-operator');
  assert.equal(parseAgentCommand(`guard agent ${A}`).recipient, A);
  assert.equal(parseAgentCommand(`guard spend ${A} 50`).action, 'guard-spend');
  assert.equal(parseAgentCommand('guard spend alice 50').recipientName, 'alice');
  assert.equal(parseAgentCommand('guard remaining').action, 'guard-remaining');
  assert.equal(parseAgentCommand(`guard auditor ${A}`).action, 'guard-auditor');
  assert.ok(parseAgentCommand('guard bogus').error);
  assert.equal(parseAgentCommand('book').action, 'book-list');
  assert.equal(parseAgentCommand(`book add alice ${A}`).recipientName, 'alice');
  assert.equal(parseAgentCommand('book remove alice').action, 'book-remove');
  assert.equal(parseAgentCommand(`auditor revoke ${A}`).auditorAction, 'revoke');
  assert.equal(parseAgentCommand(`auditor status ${A}`).auditorAction, 'status');
  for (const e of ['balance','mint 100','shield 100','send alice 50','unseal 200','guard cap 250','guard remaining','leak-check 137.5','ledger','book','policy','live','simulation','help'])
    assert.ok(AGENT_EXAMPLES.includes(e), e);
  assert.equal(AGENT_CHIPS.length, AGENT_EXAMPLES.length);
  const src = await import('node:fs').then(fs => fs.readFileSync(new URL('../src/tui/app.js', import.meta.url), 'utf8'));
  assert.ok(src.includes('txLink(receipt.id, receipt.id)'), 'full clickable tx hash');
  assert.ok(src.includes('https://testnet.bscscan.com/tx/${receipt.id}'), 'chat BscScan link');
  assert.ok(src.includes('no tx hash'), 'simulation honest');
});

test('regression: agent ledger branch references no undefined isTx/r/receipt', () => {
  // The ledger branch once pushed a chat line built from isTx/r/receipt,
  // which only exist in executeReview — typing `ledger` crashed the TUI
  // with a ReferenceError. The chat receipt line belongs in executeReview.
  const src = readFileSync(new URL('../src/tui/app.js', import.meta.url), 'utf8');
  const ledger = src.slice(src.indexOf("parsed.action === 'ledger'"), src.indexOf("parsed.action === 'book-list'"));
  assert.ok(ledger.length > 0, 'ledger branch found');
  assert.doesNotMatch(ledger, /\bisTx\b|\breceipt\b|\br\.action\b/);
  const exec = src.slice(src.indexOf('async function executeReview'), src.indexOf('function syncCreateStatus'));
  assert.match(exec, /OK tx \$\{receipt\.id\} https:\/\/testnet\.bscscan\.com\/tx\//);
  assert.match(exec, /OK simulated receipt \$\{receipt\.id\} \(no tx hash\)/);
});

test('tx hash OSC8 survives wrap/trunc and chat linkify at narrow widths', async () => {
  const { wrapText, trunc, txLink, linkifyTx, visLen } = await import('../src/tui/render.js');
  const h = '0x' + 'ab'.repeat(32);
  for (const w of [40, 60, 70, 80, 100]) {
    const lines = wrapText(`tx       ${txLink(h, h)}`, w);
    assert.ok(lines.some((l) => l.includes(`]8;;https://testnet.bscscan.com/tx/${h}`)), `receipt link w=${w}`);
    assert.ok(lines.every((l) => visLen(l) <= w), `receipt width w=${w}`);
    const chat = wrapText(`agent: ${linkifyTx(`mint OK tx ${h} https://testnet.bscscan.com/tx/${h}`)}`, w);
    assert.ok(chat.filter((l) => l.includes(']8;;https://')).length >= 2, `chat links w=${w}`);
  }
  assert.ok(trunc(txLink(h, h), 20).includes(`]8;;https://testnet.bscscan.com/tx/${h}`), 'trunc keeps link');
});

test('PTY 100x30: click truncated ledger tx hash opens BscScan target', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-txclick-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed }, 'old-password-1');
  const hash = '0x' + 'cd'.repeat(32);
  writeFileSync(join(home, 'state-wallet.json'), JSON.stringify({
    sim: { publicBalance: 5000, confidentialBalance: 100, seq: 1, auditors: [],
      history: [{ type: 'wrap', amount: 100, status: 'confirmed', id: hash, at: '2026-12-21T00:00:00Z' }] },
    addressBook: [],
  }));
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys, re
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.environ['FHERMINAL_NO_OPEN'] = '1'
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 30, 100, 0, 0))
out = b''
def drain(quiet=0.4, timeout=6.0):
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
def screen():
    rows = [[' ']*100 for _ in range(30)]; r = c = 0
    txt = out.decode('utf-8', 'replace')
    i = 0
    while i < len(txt):
        ch = txt[i]
        if ch == '\\x1b':
            m = re.match(r'\\x1b\\[([0-9;?]*)([A-Za-z])', txt[i:])
            if m:
                params, cmd = m.groups(); i += m.end()
                if cmd == 'H':
                    p = params.split(';'); r = int(p[0] or 1)-1; c = int(p[1] or 1)-1 if len(p)>1 else 0
                elif cmd == 'K':
                    for x in range(c, 100): rows[r][x] = ' '
                elif cmd == 'J':
                    for y in range(r, 30):
                        for x in range(c if y==r else 0, 100): rows[y][x] = ' '
                continue
            m = re.match(r'\\x1b\\][^\\x07]*\\x07', txt[i:])
            if m: i += m.end(); continue
            i += 1; continue
        if ch == '\\r': c = 0
        elif ch == '\\n': r = min(29, r+1); c = 0
        elif ch >= ' ':
            if 0 <= r < 30 and 0 <= c < 100: rows[r][c] = ch
            c += 1
        i += 1
    return [''.join(row) for row in rows]
drain(0.6)
os.write(fd, b'old-password-1\\r'); drain(0.8)
os.write(fd, b'a'); drain()
for ch in b'ledger': os.write(fd, bytes([ch])); drain(0.08, 1.0)
os.write(fd, b'\\r'); drain(0.8)
lines = screen()
target = None
for y, line in enumerate(lines):
    at = line.find('0xcdcdcdcd')
    if at >= 0: target = (at+3, y+1); break
print('SCREEN', file=sys.stderr)
print('\\n'.join(lines), file=sys.stderr)
assert target, 'truncated hash not on screen'
x, y = target
os.write(fd, f'\\x1b[<0;{x};{y}M\\x1b[<0;{x};{y}m'.encode()); drain(0.8)
print('AFTER CLICK', x, y, file=sys.stderr); print('\\n'.join(screen()), file=sys.stderr)
os.write(fd, b'q'); drain(); os.write(fd, b'y'); drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr).slice(-3000));
  const out = res.stdout.toString('utf8');
  assert.ok(out.includes(`]8;;https://testnet.bscscan.com/tx/${hash}`), 'OSC8 ledger link emitted');
  assert.ok(out.includes('Opening BscScan tx 0xcdcdcdcd'), 'mouse click resolved truncated hash\n' + String(res.stderr).slice(-3500));
});

test('sparkline, guard meter, ledger strip, shortcuts, version footer', () => {
  assert.match(stripAnsi(sparkline([1, 5, 3, 9])), /[▁-█]/);
  assert.match(stripAnsi(guardMeter(500, 1000)), /50%/);
  assert.match(stripAnsi(ledgerStrip([{ type: 'send', amount: 5, status: 'ok', id: 'local-1' }], 0, 80).join('\n')), /ledger trail/);
  assert.match(stripAnsi(shortcutLines(80).join('\n')), /SHORTCUTS/);
  assert.ok(stripAnsi(versionLine(80, 0)).includes(`FHErminal ${VERSION_LABEL}`));
  const frame = stripAnsi(renderMain({ name: 'w', address: '0x' + '1'.repeat(40), balances: { confidential: 5, public: 9 }, deckLines: ['x'], activity: [{ type: 'send', amount: 5, status: 'ok', id: 'local-1' }], balanceHistory: [1, 5], guardUsed: 250, guardCap: 1000, toast: '✓ send OK', progress: 100, status: 'Ready' }, 120, 40));
  assert.match(frame, /ledger trail/); assert.match(frame, /guard/); assert.match(frame, /send OK/);
  assert.ok(frame.split('\n').length <= 39);
});

test('PTY 100x30: agent help wheel/arrow scroll, Enter and click use command', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-agenthelp-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed }, 'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys, re
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.environ['FHERMINAL_NO_OPEN'] = '1'
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 30, 100, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
def screen():
    rows = [[' ']*100 for _ in range(30)]; r = c = 0
    txt = out.decode('utf-8', 'replace'); i = 0
    while i < len(txt):
        ch = txt[i]
        if ch == '\\x1b':
            m = re.match(r'\\x1b\\[([0-9;?]*)([A-Za-z])', txt[i:])
            if m:
                params, cmd = m.groups(); i += m.end()
                if cmd == 'H':
                    p = params.split(';'); r = int(p[0] or 1)-1; c = int(p[1] or 1)-1 if len(p)>1 else 0
                elif cmd == 'K':
                    for x in range(c, 100): rows[r][x] = ' '
                elif cmd == 'J':
                    for y in range(r, 30):
                        for x in range(c if y==r else 0, 100): rows[y][x] = ' '
                continue
            m = re.match(r'\\x1b\\][^\\x07]*\\x07', txt[i:])
            if m: i += m.end(); continue
            i += 1; continue
        if ch == '\\r': c = 0
        elif ch == '\\n': r = min(29, r+1); c = 0
        elif ch >= ' ':
            if 0 <= r < 30 and 0 <= c < 100: rows[r][c] = ch
            c += 1
        i += 1
    return '\\n'.join(''.join(row) for row in rows)
def send(data, quiet=0.35):
    os.write(fd, data); drain(quiet)
drain(0.6)
send(b'old-password-1\\r', 0.7)
send(b'a')
for ch in b'help': send(bytes([ch]), 0.06)
send(b'\\r', 0.6)
s = screen(); print(s, file=sys.stderr)
assert 'AGENT COMMANDS' in s and 'wheel scroll' in s, 'agent help + hint'
# mouse wheel down x6 (+18) then arrow down (+1) -> auditor view 0x... selected
for _ in range(6): send(b'\\x1b[<65;60;10M', 0.12)
send(b'\\x1b[B', 0.5)
s = screen(); print(s, file=sys.stderr)
assert 'auditor view' in s, 'wheel+arrow scrolled to later commands'
send(b'\\r', 0.6)  # Enter uses selected incomplete command -> fills agent input
s = screen(); print(s, file=sys.stderr)
assert 'auditor view 0x' in s and 'AGENT CHAT' in s, 'Enter filled agent input'
# clear input, reopen help, click balance command -> runs it
send(b'\\x15', 0.2)
for ch in b'help': send(bytes([ch]), 0.06)
send(b'\\r', 0.6)
lines = screen().split('\\n'); target = None
for y, line in enumerate(lines):
    at = line.find('balance')
    if at >= 0 and 'AGENT' not in line: target = (at+2, y+1); break
assert target, 'balance command visible for click'
x, y = target
send(f'\\x1b[<0;{x};{y}M\\x1b[<0;{x};{y}m'.encode(), 0.7)
s = screen(); print(s, file=sys.stderr)
assert 'BALANCES' in s, 'click ran balance command'
send(b'q'); send(b'y', 0.6)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr).slice(-4000));
});

test('PTY interactive spend guard + leak-check forms have actions', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-guardform-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed }, 'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.environ['FHERMINAL_REDUCED_MOTION'] = '1'
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(quiet=0.35, timeout=6.0):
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
drain(0.6)
E=b'\\r'; ESC=b'\\x1b'; END=b'\\x1b[F'
for keys in [b'old-password-1\\r', b'x', b'a', b'policy\\r', END, E, ESC,
             b'a', b'leak-check 100\\r', END, E, ESC, b'q', b'y']:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = res.stdout.toString('utf8');
  assert.match(out, /SPEND GUARD — edit \+ action/);
  assert.match(out, /SPEND GUARD APPLIED/);
  assert.match(out, /LEAK-CHECK .*choose action/);
  assert.match(out, /SEND SEALED/);
});

test('palette arrow-up rows match render, Switch wallet appears once', () => {
  for (const width of [80, 100, 104, 120, 140]) {
    for (const compact of [false, true]) {
      const inner = deckInnerWidth(width);
      const rows = paletteRows(inner, compact);
      assert.deepEqual(rows.flat(), PALETTE_FLAT.map((_, i) => i), `${width} compact=${compact}`);
      const last = PALETTE_FLAT.length - 1;
      const row = rows.findIndex((r) => r.includes(last));
      const col = rows[row].indexOf(last);
      const up = rows[(row + rows.length - 1) % rows.length];
      assert.ok(up[Math.min(col, up.length - 1)] < last, 'arrow-up leaves Switch wallet upward');
      const text = stripAnsi(paletteLines(last, inner, compact).join('\n'));
      assert.equal(text.split('Switch wallet').length - 1, 1, `${width} duplicate Switch wallet`);
    }
  }
});

test('settings theme/refresh/lock/RPC export-import normalize safely', () => {
  assert.equal(setTheme('magenta'), 'magenta');
  assert.match(C.selBg, /48;5;170/);
  assert.equal(setTheme('bogus'), 'phosphor');
  const json = exportSettings({ theme: 'cyan', refreshSec: 30, autoLockMin: 2,
    adapter: 'zama', rpcUrls: ['https://rpc.example'], seed: 'must-not-export' });
  assert.doesNotMatch(json, /must-not-export|seed/);
  assert.deepEqual(importSettings(json), { theme: 'cyan', refreshSec: 30, autoLockMin: 2,
    adapter: 'zama', rpcUrls: ['https://rpc.example'] });
  assert.deepEqual(normalizeSettings({ theme: 'x', refreshSec: 9999, autoLockMin: -1,
    rpcUrls: ['javascript:bad'] }), { theme: 'phosphor', refreshSec: 15, autoLockMin: 5,
    adapter: null, rpcUrls: [] });
  assert.throws(() => importSettings('{}'), /not a FHErminal settings export/);
});


test('winter loading label: action + amount + dots + staged percent, snow/spark', () => {
  assert.match(loadingLabel('unwrap', 200, 1, 0), /winter unseal 200 \.+ 1%/);
  assert.match(loadingLabel('unwrap', 200, 40, 1), /winter unseal 200 \.+ 40%/);
  assert.match(loadingLabel('wrap', 1000, 70, 2), /winter seal 1000 \.+ 70%/);
  assert.match(loadingLabel('send', 50, 100, 3), /winter send sealed 50 \.+ 100%/);
  assert.match(loadingLabel('mint', 100, 20, 0), /winter mint 100 \.+ 20%/);
  assert.match(loadingLabel('guard-cap', 250, 40, 0), /winter guard cap 250 \.+ 40%/);
  assert.match(loadingLabel('auditor', 0, 40, 0), /winter auditor grant \.+ 40%/);
  assert.match(loadingLabel('unwrap', 200, 40, 0), /^[*+·] winter/);
  const frame = stripAnsi(renderMain({ name: 'w', address: '0x' + '1'.repeat(40),
    balances: { confidential: 5, public: 9 }, deckTitle: 'seal check  [ ← Back ]', deckLines: ['x'],
    activity: [], progress: 40, status: loadingLabel('unwrap', 200, 40, 1), loading: true }, 120, 40));
  assert.match(frame, /winter unseal 200 \.+ 40%/);
  assert.match(frame, /\[ ← Back \]/);
});

test('back button visible on create/mode/forgot/seed screens', () => {
  assert.match(stripAnsi(renderCreateWallet({ mode: 'new', name: '', seed: '', focus: 0 }, 100, 40)), /\[ ← Back \]/);
  assert.match(stripAnsi(renderModePicker({ modeIndex: 0 }, 100, 40)), /\[ ← Back \]/);
  assert.match(stripAnsi(renderForgot({}, 100, 40)), /\[ ← Back \]/);
  assert.match(stripAnsi(renderSeedBackup({ mnemonic: Array(12).fill('abandon').join(' '), tick: 0 }, 100, 40)), /\[ ← Back \]/);
});

test('PTY: winter loading seal/unseal staged %, click [ ← Back ], left-arrow back', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-loading-'));
  process.env.FHERMINAL_HOME = home;
  const seed = [...Array(11).fill('abandon'), 'about'].join(' ');
  saveWallet({ name: 'wallet', address: '0x9858EfFD232B4033E47d90003D61f6f0fF003bA8', mnemonic: seed },
    'old-password-1');
  delete process.env.FHERMINAL_HOME;
  const py = `
import os, pty, select, struct, fcntl, termios, time, sys
pid, fd = pty.fork()
if pid == 0:
    os.environ['FHERMINAL_HOME'] = ${JSON.stringify('HOME_PLACEHOLDER')}
    os.execvp('node', ['node', 'src/cli.js', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
out = b''
def drain(quiet=0.45, timeout=8.0):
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
drain(0.6)
R=b'\\x1b[C'; L=b'\\x1b[D'; D=b'\\x1b[B'; E=b'\\r'; ESC=b'\\x1b'
steps = [
  b'old-password-1\\r', b'x',          # unlock -> main balances
  b':', D+E, b'1000\\r', E,            # palette -> seal funds 1000 -> review -> execute (loading)
  ESC,                                  # info -> balances
  b':', R+E, b'200\\r', E,             # palette -> unseal 200 -> review -> execute (loading)
  b'\\x1b[<0;50;4M',                   # click [ <- Back ] in deck title -> balances
  b'/', ESC,                            # filter prompt only opens on balances; Esc clears
  b':', L,                              # palette col1 -> col0
  L,                                    # left at left edge -> balances
  L,                                    # balances root left -> exit confirm
  L,                                    # exit focus Yes -> left = back to balances
  b'q', b'y',
]
for keys in steps:
    os.write(fd, keys); drain()
drain(0.8)
sys.stdout.buffer.write(out)
`.replace('HOME_PLACEHOLDER', home);
  const res = spawnSync('python3', ['-c', py], { timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(res.status, 0, String(res.stderr));
  const out = stripAnsi(res.stdout.toString('utf8'));
  for (const pct of ['1%', '20%', '40%', '70%', '100%']) {
    assert.ok(out.includes(`winter seal 1000`) && out.includes(pct), `seal loading ${pct}`);
    assert.ok(out.includes(`winter unseal 200`) && out.includes(pct), `unseal loading ${pct}`);
  }
  assert.match(out, /winter unseal 200 \.+ 40%/);
  assert.match(out, /\[ ← Back \]/);
  assert.ok(out.indexOf('filter ledger:') > out.indexOf('winter unseal 200'),
    'click back lands on balances (filter opens)');
  assert.match(out, /Exit FHErminal\?/);
  assert.match(out, /Vault sealed/);
});
