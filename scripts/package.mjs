// Package FHErminal as single-file binaries (Node SEA):
//   dist/FHErminal.exe      Windows x64 (runtime NOT VERIFIED on Windows)
//   dist/fherminal-linux    Linux x64
//   dist/FHErminal-windows.zip / dist/fherminal-linux.tar.gz (binary + README)
// Bundle: esbuild (CJS) -> SEA blob -> postject inject into Node binaries.
// Honest limit: @zama-fhe/sdk ships wasm/native assets; the packaged binary
// is verified for TUI + local simulation demo. Live Zama from the binary is
// NOT VERIFIED — use `node src/cli.js --adapter zama` from source for live.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, copyFileSync, chmodSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const build = join(dist, '.build');
mkdirSync(build, { recursive: true });
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

run('npx', ['-y', 'esbuild', 'src/cli.js', '--bundle', '--platform=node', '--format=cjs',
  '--target=node22', `--outfile=${join(build, 'fherminal.cjs')}`, '--log-level=error']);
writeFileSync(join(build, 'sea-config.json'), JSON.stringify({
  main: join(build, 'fherminal.cjs'), output: join(build, 'sea.blob'),
  disableExperimentalSEAWarning: true,
}, null, 2));
run(process.execPath, ['--experimental-sea-config', join(build, 'sea-config.json')]);

const inject = (bin) => run('npx', ['-y', 'postject', bin, 'NODE_SEA_BLOB', join(build, 'sea.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);

// Linux x64: inject into a copy of the current Node binary.
const linuxBin = join(dist, 'fherminal-linux');
copyFileSync(process.execPath, linuxBin); chmodSync(linuxBin, 0o755); inject(linuxBin);

// Windows x64: download the official Node win-x64 binary and inject.
const winBin = join(dist, 'FHErminal.exe');
const nodeVer = process.version;
run('curl', ['-fsSL', '-o', winBin, `https://nodejs.org/dist/${nodeVer}/win-x64/node.exe`]);
inject(winBin);

const readme = `FHErminal — terminal confidential wallet (BNB Chain, Zama FHE, BSC testnet)

Run:
  Windows:  FHErminal.exe            (full-screen TUI)
  Linux:    ./fherminal-linux        (full-screen TUI)
  Demo:     FHErminal.exe demo       /  ./fherminal-linux demo
  Help:     FHErminal.exe --help     /  ./fherminal-linux --help

First run creates a wallet (new seed or import) protected by a password.
Keystore: ~/.fherminal/ (scrypt + AES-256-GCM, seed never stored plaintext).
Testnet only. Amounts/balances encrypted under Zama FHE; addresses and
timing remain public — the leak-check screen scores what stays visible.

Honest limits:
  - Default adapter is a clearly-labeled LOCAL SIMULATION (no fake tx hashes).
  - Live Zama proof loop is VERIFIED from source (evidence/proof-loop.md);
    live Zama inside this packaged binary is NOT VERIFIED (wasm assets).
    For live: clone the repo, npm install, node src/cli.js tui --adapter zama
  - Windows runtime NOT VERIFIED (built on Linux, PE32+ checked only).
`;
writeFileSync(join(dist, 'README.txt'), readme);
run('tar', ['-czf', join(dist, 'fherminal-linux.tar.gz'), '-C', dist, 'fherminal-linux', 'README.txt']);
if (existsSync(join(dist, 'FHErminal-windows.zip'))) rmSync(join(dist, 'FHErminal-windows.zip'));
run('zip', ['-q', '-j', join(dist, 'FHErminal-windows.zip'), winBin, join(dist, 'README.txt')]);
console.log('packaged:', ['FHErminal.exe', 'fherminal-linux', 'FHErminal-windows.zip', 'fherminal-linux.tar.gz'].join(', '));
