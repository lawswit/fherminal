// Auto-update: check the latest GitHub release, download the asset for
// this platform with progress, verify its SHA-256 against the digest
// GitHub publishes for the asset, and only then hand the verified file
// to the restart step. No checksum, no install — a download whose digest
// is missing or mismatched is deleted and never executed.
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, rmSync, chmodSync, existsSync, readFileSync, writeFileSync, copyFileSync, renameSync, readdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join, basename, dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const CURRENT_VERSION = '0.2.8';
export const RELEASE_API = 'https://api.github.com/repos/lawswit/fherminal/releases/latest';

export function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export function isNewer(latest, current = CURRENT_VERSION) {
  const a = parseVersion(latest); const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) { if (a[i] !== b[i]) return a[i] > b[i]; }
  return false;
}

/** Asset for this platform/install shape, or null when none matches. */
export function pickAsset(release, { platform = process.platform, execPath = process.execPath } = {}) {
  const assets = release?.assets || [];
  const byName = (n) => assets.find((a) => a.name === n) || null;
  if (platform === 'win32') {
    return byName(/small/i.test(basename(execPath)) ? 'FHErminal-small.exe' : 'FHErminal.exe')
      || byName('FHErminal.exe');
  }
  if (platform === 'darwin') return byName('fherminal-script.zip');
  return byName('fherminal-script.tar.gz');
}

export async function checkLatest({ fetchFn = fetch, api = process.env.FHERMINAL_UPDATE_API || RELEASE_API } = {}) {
  const res = await fetchFn(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': `fherminal/${CURRENT_VERSION}` } });
  if (!res.ok) throw new Error(`GitHub release check failed (HTTP ${res.status})`);
  const release = await res.json();
  return { release, tag: release.tag_name, newer: isNewer(release.tag_name) };
}


export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}
export function updateDir(dir) {
  return dir || process.env.FHERMINAL_UPDATE_DIR || join(homedir(), '.fherminal', 'updates');
}
export function updateStatePath(dir) { return join(updateDir(dir), 'update-state.json'); }
export function readUpdateState(dir) {
  try { return JSON.parse(readFileSync(updateStatePath(dir), 'utf8')); } catch { return null; }
}
export function recordUpdateState(state, dir) {
  const d = updateDir(dir); mkdirSync(d, { recursive: true });
  const next = { ...state, at: new Date().toISOString() };
  writeFileSync(updateStatePath(dir), JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  return next;
}
/** Args to relaunch with. Node SEA argv is [exe, ...args]; node script
 * argv is [node, cli.js, ...args]. Slicing 2 unconditionally dropped the
 * first real arg (e.g. `tui`) from packaged binaries. */
export function restartArgs(argv = process.argv, execPath = process.execPath) {
  if (!argv[1]) return [];
  const same = resolve(argv[1]) === resolve(execPath) || basename(argv[1]).toLowerCase() === basename(execPath).toLowerCase();
  return argv.slice(same ? 1 : 2);
}
/** Run a downloaded build's --version and require the exact release tag.
 * A binary that does not report the expected embedded version is never
 * installed or spawned — this is what stops an update loop. */
export function verifyEmbeddedVersion({ cmd, args = ['--version'], expected, execFileFn = execFile, timeout = 15000 }) {
  return new Promise((resolveP, reject) => {
    execFileFn(cmd, args, { timeout, windowsHide: true }, (err, stdout = '', stderr = '') => {
      const text = `${stdout} ${stderr}`;
      const found = text.match(/FHErminal\s+v?(\d+\.\d+\.\d+)/i)?.[1] || parseVersion(text)?.join('.');
      const want = parseVersion(expected)?.join('.');
      if (err && !found) return reject(new Error(`downloaded build did not report a version (${err.message}) — not installed`));
      if (!found || found !== want) return reject(new Error(`downloaded build reports v${found || 'unknown'}, expected v${want} — not installed, no update loop`));
      resolveP(found);
    });
  });
}
/** Replace the running executable in place. Windows locks a running exe
 * against overwrite but allows renaming it, so: stage the verified file
 * beside the target, rename current -> .old-<pid>, rename staged -> target,
 * verify installed hash, roll back on any failure. */
export function installExecutable({ downloaded, target, expectedSha256, pid = process.pid }) {
  if (resolve(downloaded) === resolve(target)) return { installed: target, backup: null, already: true };
  if (existsSync(target) && expectedSha256 && sha256File(target) === expectedSha256) {
    return { installed: target, backup: null, already: true };
  }
  const staged = `${target}.new-${pid}`;
  const backup = target.replace(/(\.exe)?$/i, `.old-${pid}$1`);
  rmSync(staged, { force: true }); rmSync(backup, { force: true });
  copyFileSync(downloaded, staged);
  if (expectedSha256 && sha256File(staged) !== expectedSha256) {
    rmSync(staged, { force: true });
    throw new Error('staged update hash mismatch — current version untouched');
  }
  let movedCurrent = false;
  try {
    if (existsSync(target)) { renameSync(target, backup); movedCurrent = true; }
    renameSync(staged, target);
    if (expectedSha256 && sha256File(target) !== expectedSha256) throw new Error('installed update hash mismatch');
  } catch (e) {
    rmSync(staged, { force: true });
    if (movedCurrent && !existsSync(target) && existsSync(backup)) renameSync(backup, target);
    throw new Error(`could not replace ${basename(target)} (${e.message}) — current version kept`);
  }
  return { installed: target, backup: movedCurrent ? backup : null, already: false };
}
/** Best-effort removal of .old-<pid> backups beside the executable.
 * The old process must have exited first, so this runs on next start. */
export function cleanupUpdateBackups(execPath = process.execPath) {
  let removed = 0;
  try {
    const dir = dirname(execPath); const base = basename(execPath).replace(/\.exe$/i, '');
    for (const name of readdirSync(dir)) {
      if (name.startsWith(`${base}.old-`)) {
        try { rmSync(join(dir, name), { force: true }); removed += 1; } catch { /* still locked */ }
      }
    }
  } catch { /* updates dir may not exist */ }
  return removed;
}
export function isPackagedExecutable(execPath = process.execPath) {
  return /^fherminal(-small)?(\.exe)?$/i.test(basename(execPath)) || basename(execPath) === 'fherminal-linux';
}

/**
 * Download `asset` into the updates dir, reporting percent via onProgress.
 * Verifies SHA-256 against asset.digest ("sha256:<hex>", published by
 * GitHub). Throws and deletes the file on missing/mismatched digest.
 */
export async function downloadVerified(asset, { fetchFn = fetch, onProgress = () => {}, dir, tag } = {}) {
  const expected = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest || '')?.[1]?.toLowerCase();
  if (!expected) throw new Error('release asset has no SHA-256 digest — refusing to install unverified download');
  const outDir = updateDir(dir);
  mkdirSync(outDir, { recursive: true });
  // Versioned filename: never overwrite a possibly-running/locked copy,
  // and a verified cached download is reused instead of re-downloaded.
  const raw = basename(asset.name);
  const versioned = tag ? raw.replace(/(\.exe|\.tar\.gz|\.zip)$/i, `-${String(tag).replace(/^v/i, 'v')}$1`) : raw;
  const file = join(outDir, versioned);
  if (existsSync(file) && sha256File(file) === expected) {
    onProgress(100, asset.size || 0, asset.size || 0);
    return { file, sha256: expected, bytes: asset.size || 0, cached: true };
  }
  const res = await fetchFn(asset.browser_download_url, { headers: { 'user-agent': `fherminal/${CURRENT_VERSION}` } });
  if (!res.ok || !res.body) throw new Error(`download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  const hash = createHash('sha256');
  let done = 0; let lastPct = -1;
  const counter = async function* (src) {
    for await (const chunk of src) {
      hash.update(chunk); done += chunk.length;
      const pct = total ? Math.min(100, Math.floor((done / total) * 100)) : 0;
      if (pct !== lastPct) { lastPct = pct; onProgress(pct, done, total); }
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(res.body), counter, createWriteStream(file));
  } catch (e) { rmSync(file, { force: true }); throw e; }
  const actual = hash.digest('hex');
  if (actual !== expected) {
    rmSync(file, { force: true });
    throw new Error(`SHA-256 mismatch (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…) — download deleted, nothing installed`);
  }
  onProgress(100, done, total || done);
  if (process.platform !== 'win32' && !/\.(zip|tar\.gz)$/.test(file)) chmodSync(file, 0o755);
  return { file, sha256: actual, bytes: done, cached: false };
}

/** Command that launches the freshly downloaded build. */
export function restartCommand(file) {
  if (/\.exe$/i.test(file) || basename(file) === 'fherminal-linux') {
    return { cmd: file, args: restartArgs() };
  }
  // Script bundle: extract beside the download, run its CLI with Node.
  const dir = join(file.replace(/\.(tar\.gz|zip)$/, ''), '');
  const cli = join(dir, 'fherminal', 'fherminal.mjs');
  return { cmd: process.execPath, args: [cli, ...restartArgs()], extractTo: dir, cliExists: () => existsSync(cli) };
}
