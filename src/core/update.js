// Auto-update: check the latest GitHub release, download the asset for
// this platform with progress, verify its SHA-256 against the digest
// GitHub publishes for the asset, and only then hand the verified file
// to the restart step. No checksum, no install — a download whose digest
// is missing or mismatched is deleted and never executed.
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync, rmSync, chmodSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const CURRENT_VERSION = '0.2.6';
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

/**
 * Download `asset` into the updates dir, reporting percent via onProgress.
 * Verifies SHA-256 against asset.digest ("sha256:<hex>", published by
 * GitHub). Throws and deletes the file on missing/mismatched digest.
 */
export async function downloadVerified(asset, { fetchFn = fetch, onProgress = () => {}, dir } = {}) {
  const expected = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest || '')?.[1]?.toLowerCase();
  if (!expected) throw new Error('release asset has no SHA-256 digest — refusing to install unverified download');
  const outDir = dir || process.env.FHERMINAL_UPDATE_DIR || join(homedir(), '.fherminal', 'updates');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, basename(asset.name));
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
  return { file, sha256: actual, bytes: done };
}

/** Command that launches the freshly downloaded build. */
export function restartCommand(file) {
  if (/\.exe$/i.test(file) || basename(file) === 'fherminal-linux') {
    return { cmd: file, args: process.argv.slice(2) };
  }
  // Script bundle: extract beside the download, run its CLI with Node.
  const dir = join(file.replace(/\.(tar\.gz|zip)$/, ''), '');
  const cli = join(dir, 'fherminal', 'fherminal.mjs');
  return { cmd: process.execPath, args: [cli, ...process.argv.slice(2)], extractTo: dir, cliExists: () => existsSync(cli) };
}
