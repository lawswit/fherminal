// Package FHErminal as a lightweight script distribution (needs Node >= 22):
//   dist/fherminal-script.tar.gz / dist/fherminal-script.zip   (< 1 MB)
// Contents: single-file bundle fherminal.mjs (viem bundled in,
// @zama-fhe/sdk external + dynamic-imported), minimal package.json,
// run.sh / run.bat / run.ps1 launchers, README.txt.
// No node_modules, no .env.local, no keys. Without installing anything the
// TUI + labeled local simulation run; live Zama needs one `npm install`
// (fetches @zama-fhe/sdk) and a testnet burn key in .env.local.
// The big SEA binaries from scripts/package.mjs are left untouched.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, chmodSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const stageParent = join(dist, '.script-build');
const stage = join(stageParent, 'fherminal');
rmSync(stageParent, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

// Bundle: viem in, @zama-fhe/sdk external (dynamic import in zama adapter).
run('npx', ['-y', 'esbuild', 'src/cli.js', '--bundle', '--platform=node', '--format=esm',
  '--target=node22', '--minify', '--external:@zama-fhe/sdk', '--external:@zama-fhe/sdk/*',
  `--outfile=${join(stage, 'fherminal.mjs')}`, '--log-level=error']);
chmodSync(join(stage, 'fherminal.mjs'), 0o755);

writeFileSync(join(stage, 'package.json'), JSON.stringify({
  name: 'fherminal',
  version: '0.2.5',
  description: 'Terminal-first confidential wallet on BNB Chain (Zama FHE, BSC testnet). Script distribution — needs Node >= 22.',
  type: 'module',
  license: 'MIT',
  engines: { node: '>=22' },
  bin: { fherminal: 'fherminal.mjs' },
  scripts: { start: 'node fherminal.mjs', demo: 'node fherminal.mjs demo' },
  // Only needed for live Zama mode; TUI + local simulation run without it.
  dependencies: { '@zama-fhe/sdk': '^3.9.2' },
}, null, 2) + '\n');

writeFileSync(join(stage, 'run.sh'), `#!/bin/sh
# FHErminal launcher (Linux/macOS) — needs Node >= 22.
set -e
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if ! command -v node >/dev/null 2>&1; then
  echo "FHErminal needs Node.js >= 22. Install it from https://nodejs.org then rerun." >&2
  exit 1
fi
MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$MAJOR" -lt 22 ]; then
  echo "FHErminal needs Node.js >= 22 (found $(node --version)). Upgrade from https://nodejs.org" >&2
  exit 1
fi
exec node "$DIR/fherminal.mjs" "$@"
`);
chmodSync(join(stage, 'run.sh'), 0o755);

writeFileSync(join(stage, 'run.bat'), `@echo off
rem FHErminal launcher (Windows) - needs Node >= 22.
rem UTF-8 codepage so block/box glyphs render; Windows Terminal recommended
rem for the full-screen TUI (alternate screen buffer + ANSI colors).
chcp 65001 >nul
where node >nul 2>nul
if errorlevel 1 (
  echo FHErminal needs Node.js ^>= 22. Install it from https://nodejs.org then rerun.
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo FHErminal needs Node.js ^>= 22. Upgrade from https://nodejs.org
  node --version
  exit /b 1
)
node "%~dp0fherminal.mjs" %*
`);

writeFileSync(join(stage, 'run.ps1'), `# FHErminal launcher (Windows PowerShell) — needs Node >= 22.
$ErrorActionPreference = 'Stop'
# UTF-8 so block/box glyphs render; Windows Terminal recommended for the TUI.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
chcp 65001 | Out-Null
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error 'FHErminal needs Node.js >= 22. Install it from https://nodejs.org then rerun.'
  exit 1
}
$major = [int](node -p 'process.versions.node.split(".")[0]')
if ($major -lt 22) {
  Write-Error "FHErminal needs Node.js >= 22 (found $(node --version)). Upgrade from https://nodejs.org"
  exit 1
}
node (Join-Path $PSScriptRoot 'fherminal.mjs') @args
exit $LASTEXITCODE
`);

writeFileSync(join(stage, 'README.txt'), `FHErminal — terminal confidential wallet (BNB Chain, Zama FHE, BSC testnet)
Script distribution: one bundled file, no installer. Needs Node.js >= 22
(https://nodejs.org). Check with: node --version

Run (no install needed):
  Linux/macOS:  ./run.sh              (full-screen TUI)
  Windows:      run.bat               (or: powershell -File run.ps1)
                Windows Terminal recommended; enlarge the window if the
                ASCII logo shows in mini form (adaptive layout).
  Any OS:       node fherminal.mjs    (full-screen TUI)
  Demo:         node fherminal.mjs demo
  Help:         node fherminal.mjs --help

What runs without installing:
  The full TUI (create/restore vault, password, command deck) and the
  clearly-labeled LOCAL SIMULATION adapter. Simulated receipts are marked
  simulated; there are no fake tx hashes.

Live Zama mode (BSC testnet, chain 97):
  1. npm install
     (fetches @zama-fhe/sdk, the only dependency; viem is already bundled)
  2. Create .env.local next to fherminal.mjs with a TESTNET burn wallet:
       FHERMINAL_PRIVATE_KEY=0x<testnet-only key, never a mainnet key>
     Fund that wallet with a little tBNB from a BSC testnet faucet.
  3. node fherminal.mjs tui --adapter zama
  Live proof loop is VERIFIED from source (mint, shield, decrypt,
  confidential transfer, unshield on BSC testnet).

Honest limits:
  - Amounts/balances are encrypted under Zama FHE; addresses and timing
    remain public. The leak-check screen scores what stays visible.
  - Auditor ACL grant/view on-chain is NOT VERIFIED yet.
  - Keystore lives in ~/.fherminal/ (scrypt + AES-256-GCM); the seed is
    shown once at creation and never stored in plaintext.
  - Testnet only. Never put a mainnet key in .env.local.
`);

mkdirSync(dist, { recursive: true });
run('tar', ['-czf', join(dist, 'fherminal-script.tar.gz'), '-C', stageParent, 'fherminal']);
rmSync(join(dist, 'fherminal-script.zip'), { force: true });
run('zip', ['-q', '-r', join(dist, 'fherminal-script.zip'), 'fherminal'], { cwd: stageParent });

for (const f of ['fherminal.mjs', 'fherminal-script.tar.gz', 'fherminal-script.zip']) {
  const p = f === 'fherminal.mjs' ? join(stage, f) : join(dist, f);
  console.log(`${f}: ${(statSync(p).size / 1024).toFixed(1)} KiB (${statSync(p).size} bytes)`);
}
console.log('packaged script distribution in dist/ (binaries untouched)');
