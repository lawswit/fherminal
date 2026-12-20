// FHErminal keystore — scrypt + AES-256-GCM encrypted wallet file.
// The seed phrase / private key is NEVER stored or logged in plaintext.
// Files live in ~/.fherminal/ (dir 0700, files 0600). Testnet wallets only.
// Saving NEVER overwrites an existing vault: a second vault with the same
// (sanitized) name is refused loudly instead of silently destroying the first.

import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const walletDir = () => process.env.FHERMINAL_HOME || join(homedir(), '.fherminal');
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const MIN_PASSWORD = 8;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`passphrase must be at least ${MIN_PASSWORD} characters`);
  }
}

export function encryptSecret(secret, password) {
  assertPassword(password);
  if (!secret || typeof secret !== 'string') throw new Error('secret required');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(password, salt, 32, SCRYPT);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return {
    kdf: 'scrypt', cipher: 'aes-256-gcm',
    salt: salt.toString('hex'), iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex'),
  };
}

const HEX = /^[0-9a-fA-F]*$/;
function hexField(enc, field, bytes) {
  const v = enc?.[field];
  if (typeof v !== 'string' || !HEX.test(v) || v.length % 2 !== 0
    || (bytes && v.length !== bytes * 2) || (!bytes && v.length === 0)) {
    throw new Error('malformed keystore: bad encrypted payload');
  }
  return Buffer.from(v, 'hex');
}

export function decryptSecret(enc, password) {
  if (!enc || typeof enc !== 'object') throw new Error('malformed keystore: missing encrypted payload');
  if (enc.kdf && enc.kdf !== 'scrypt') throw new Error('malformed keystore: unknown kdf');
  if (enc.cipher && enc.cipher !== 'aes-256-gcm') throw new Error('malformed keystore: unknown cipher');
  const salt = hexField(enc, 'salt', 16);
  const iv = hexField(enc, 'iv', 12);
  const tag = hexField(enc, 'tag', 16);
  const data = hexField(enc, 'data');
  const key = scryptSync(String(password ?? ''), salt, 32, SCRYPT);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  // Throws on wrong password / tampered ciphertext (GCM auth tag).
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

const safeName = (name) => String(name || 'wallet').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'wallet';
export const walletPath = (name) => join(walletDir(), `${safeName(name)}.json`);

export function saveWallet({ name, address, mnemonic }, password) {
  assertPassword(password);
  if (!mnemonic || typeof mnemonic !== 'string' || !mnemonic.trim()) {
    throw new Error('mnemonic required');
  }
  if (!ADDRESS_RE.test(String(address || ''))) throw new Error('valid wallet address required');
  mkdirSync(walletDir(), { recursive: true, mode: 0o700 });
  try { chmodSync(walletDir(), 0o700); } catch { /* windows */ }
  const file = walletPath(name);
  const payload = {
    app: 'fherminal', version: 1, name: safeName(name), address,
    network: 'BSC Testnet', chainId: 97, createdAt: new Date().toISOString(),
    encrypted: encryptSecret(mnemonic, password),
  };
  try {
    // 'wx': fail if the file (or a symlink at that path) already exists.
    // A vault is never silently overwritten or written through a symlink.
    writeFileSync(file, JSON.stringify(payload, null, 2), { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') {
      const err = new Error(`vault "${safeName(name)}" already exists — refusing to overwrite it; choose another vault name`);
      err.code = 'EEXIST';
      throw err;
    }
    throw e;
  }
  try { chmodSync(file, 0o600); } catch { /* windows */ }
  return file;
}

function readWalletMeta(file) {
  const w = JSON.parse(readFileSync(file, 'utf8'));
  if (!w || typeof w !== 'object' || typeof w.name !== 'string' || !w.name
    || !ADDRESS_RE.test(String(w.address || ''))
    || !w.encrypted || typeof w.encrypted !== 'object') return null;
  return { name: w.name, address: w.address, createdAt: w.createdAt || null, file };
}

export function listWallets() {
  let entries;
  try { entries = readdirSync(walletDir()); } catch { return []; }
  return entries.filter((f) => f.endsWith('.json')).sort()
    .map((f) => { try { return readWalletMeta(join(walletDir(), f)); } catch { return null; } })
    .filter(Boolean);
}

/** Unlock: returns mnemonic in memory only. Throws on wrong password. */
export function unlockWallet(file, password) {
  let w;
  try { w = JSON.parse(readFileSync(file, 'utf8')); }
  catch { throw new Error('malformed keystore: unreadable wallet file'); }
  if (!w || typeof w !== 'object' || !w.encrypted) {
    throw new Error('malformed keystore: missing encrypted payload');
  }
  const mnemonic = decryptSecret(w.encrypted, password);
  return { name: w.name, address: w.address, mnemonic };
}
